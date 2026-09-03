import {
  canonicalJson,
  normalizeJsonObject,
  type JsonObject,
  type JsonPrimitive,
  type JsonValue,
} from '../../creative-document';

export const PROMPT_VARIABLE_NAMESPACES = [
  'canon',
  'profile',
  'state',
  'look',
  'directing',
  'shot',
  'generation',
  'user',
] as const;

export type PromptVariableType = 'array' | 'boolean' | 'number' | 'object' | 'string';

export interface PromptVariableDefinition {
  readonly path: string;
  readonly required: boolean;
  readonly type: PromptVariableType;
}

export interface PromptVariableSchema {
  readonly variables: readonly PromptVariableDefinition[];
}

export interface PromptIncludeAsset {
  readonly body: string;
  readonly versionId: string;
}

export interface PromptTemplateSource {
  readonly body: string;
  readonly maxOutputCharacters: number;
  readonly variableSchema: PromptVariableSchema;
}

export interface PromptCompilation {
  readonly assetVersionIds: readonly string[];
  readonly finalPrompt: string;
  readonly variableSnapshot: JsonObject;
}

export type PromptDslErrorCode =
  | 'INCLUDE_CYCLE'
  | 'INCLUDE_NOT_FOUND'
  | 'OUTPUT_TOO_LONG'
  | 'SYNTAX_ERROR'
  | 'TYPE_ERROR'
  | 'UNKNOWN_VARIABLE'
  | 'VALIDATION_ERROR';

export class PromptDslError extends Error {
  public constructor(
    public readonly code: PromptDslErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PromptDslError';
  }
}

type Token =
  | { readonly kind: 'expression'; readonly value: string }
  | { readonly kind: 'tag'; readonly value: string }
  | { readonly kind: 'text'; readonly value: string };

type PromptNode =
  | {
      readonly defaultValue: JsonPrimitive | undefined;
      readonly kind: 'expression';
      readonly path: string;
    }
  | {
      readonly alternate: readonly PromptNode[];
      readonly conditionPath: string;
      readonly consequent: readonly PromptNode[];
      readonly kind: 'if';
      readonly negated: boolean;
    }
  | { readonly assetKey: string; readonly kind: 'include' }
  | {
      readonly collectionPath: string;
      readonly itemName: string;
      readonly kind: 'for';
      readonly nodes: readonly PromptNode[];
    }
  | { readonly kind: 'text'; readonly value: string };

interface ParseBlockResult {
  readonly nodes: readonly PromptNode[];
  readonly nextIndex: number;
  readonly stopTag: string | undefined;
}

interface RenderState {
  readonly assetVersionIds: Set<string>;
  readonly includeStack: readonly string[];
  iterations: number;
  outputCharacters: number;
}

const PATH_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)*$/u;
const IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/u;
const ASSET_KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/u;
const MAX_TEMPLATE_CHARACTERS = 200_000;
const MAX_OUTPUT_CHARACTERS = 1_000_000;
const MAX_LOOP_ITERATIONS = 1_000;
const MAX_INCLUDE_DEPTH = 16;

export function validatePromptTemplate(source: PromptTemplateSource): void {
  validateSourceLimits(source);
  const schema = validateVariableSchema(source.variableSchema);
  const nodes = parseTemplate(source.body);
  validateNodes(nodes, schema, new Set());
}

export function compilePromptTemplate(input: {
  readonly includes?: Readonly<Record<string, PromptIncludeAsset>>;
  readonly source: PromptTemplateSource;
  readonly variables: unknown;
}): PromptCompilation {
  validatePromptTemplate(input.source);
  const variables = normalizeJsonObject(input.variables, 'Prompt variables');
  validateVariableValues(input.source.variableSchema, variables);
  const state: RenderState = {
    assetVersionIds: new Set(),
    includeStack: [],
    iterations: 0,
    outputCharacters: 0,
  };
  const finalPrompt = renderNodes(
    parseTemplate(input.source.body),
    variables,
    new Map(),
    input.includes ?? {},
    input.source.variableSchema,
    input.source.maxOutputCharacters,
    state,
  );
  return {
    assetVersionIds: [...state.assetVersionIds],
    finalPrompt,
    variableSnapshot: JSON.parse(canonicalJson(variables)) as JsonObject,
  };
}

function validateSourceLimits(source: PromptTemplateSource): void {
  if (source.body.length > MAX_TEMPLATE_CHARACTERS) {
    throw new PromptDslError('VALIDATION_ERROR', 'Prompt template is too large.');
  }
  if (
    !Number.isSafeInteger(source.maxOutputCharacters) ||
    source.maxOutputCharacters < 1 ||
    source.maxOutputCharacters > MAX_OUTPUT_CHARACTERS
  ) {
    throw new PromptDslError('VALIDATION_ERROR', 'Prompt output limit is invalid.');
  }
}

function validateVariableSchema(
  variableSchema: PromptVariableSchema,
): ReadonlyMap<string, PromptVariableDefinition> {
  if (!Array.isArray(variableSchema.variables) || variableSchema.variables.length > 1_000) {
    throw new PromptDslError('VALIDATION_ERROR', 'Prompt variable schema is invalid.');
  }
  const definitions = new Map<string, PromptVariableDefinition>();
  for (const definition of variableSchema.variables) {
    assertExternalPath(definition.path);
    if (!['array', 'boolean', 'number', 'object', 'string'].includes(definition.type)) {
      throw new PromptDslError('VALIDATION_ERROR', `Variable ${definition.path} has invalid type.`);
    }
    if (typeof definition.required !== 'boolean') {
      throw new PromptDslError(
        'VALIDATION_ERROR',
        `Variable ${definition.path} has invalid required flag.`,
      );
    }
    if (definitions.has(definition.path)) {
      throw new PromptDslError('VALIDATION_ERROR', `Variable ${definition.path} is duplicated.`);
    }
    definitions.set(definition.path, { ...definition });
  }
  return definitions;
}

function validateVariableValues(schema: PromptVariableSchema, variables: JsonObject): void {
  for (const root of Object.keys(variables)) {
    if (!(PROMPT_VARIABLE_NAMESPACES as readonly string[]).includes(root)) {
      throw new PromptDslError('UNKNOWN_VARIABLE', `Variable namespace ${root} is not allowed.`);
    }
  }
  for (const definition of schema.variables) {
    const value = readPath(variables, definition.path);
    if (value === undefined) {
      if (definition.required) {
        throw new PromptDslError(
          'VALIDATION_ERROR',
          `Required variable ${definition.path} is missing.`,
        );
      }
      continue;
    }
    if (!matchesType(value, definition.type)) {
      throw new PromptDslError(
        'TYPE_ERROR',
        `Variable ${definition.path} must be ${definition.type}.`,
      );
    }
  }
}

function tokenize(body: string): readonly Token[] {
  const tokens: Token[] = [];
  const pattern = /(\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\})/gu;
  let cursor = 0;
  for (const match of body.matchAll(pattern)) {
    const index = match.index;
    if (index > cursor) tokens.push(textToken(body.slice(cursor, index)));
    const raw = match[0];
    tokens.push({
      kind: raw.startsWith('{{') ? 'expression' : 'tag',
      value: raw.slice(2, -2).trim(),
    });
    cursor = index + raw.length;
  }
  if (cursor < body.length) tokens.push(textToken(body.slice(cursor)));
  return tokens;
}

function textToken(value: string): Token {
  if (
    value.includes('{{') ||
    value.includes('{%') ||
    value.includes('}}') ||
    value.includes('%}')
  ) {
    throw new PromptDslError('SYNTAX_ERROR', 'Prompt template contains an unmatched delimiter.');
  }
  return { kind: 'text', value };
}

function parseTemplate(body: string): readonly PromptNode[] {
  const tokens = tokenize(body);
  const result = parseBlock(tokens, 0, new Set());
  if (result.stopTag !== undefined || result.nextIndex !== tokens.length) {
    throw new PromptDslError('SYNTAX_ERROR', 'Prompt template block is not balanced.');
  }
  return result.nodes;
}

function parseBlock(
  tokens: readonly Token[],
  startIndex: number,
  stopTags: ReadonlySet<string>,
): ParseBlockResult {
  const nodes: PromptNode[] = [];
  let index = startIndex;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token === undefined) break;
    if (token.kind === 'text') {
      nodes.push(token);
      index += 1;
      continue;
    }
    if (token.kind === 'expression') {
      nodes.push(parseExpression(token.value));
      index += 1;
      continue;
    }
    if (stopTags.has(token.value)) {
      return { nextIndex: index + 1, nodes, stopTag: token.value };
    }
    if (token.value.startsWith('if ')) {
      const { negated, path } = parseCondition(token.value.slice(3).trim());
      const consequent = parseBlock(tokens, index + 1, new Set(['else', 'endif']));
      if (consequent.stopTag === undefined) {
        throw new PromptDslError('SYNTAX_ERROR', 'if block is missing endif.');
      }
      let alternate: readonly PromptNode[] = [];
      let nextIndex = consequent.nextIndex;
      if (consequent.stopTag === 'else') {
        const alternateResult = parseBlock(tokens, nextIndex, new Set(['endif']));
        if (alternateResult.stopTag !== 'endif') {
          throw new PromptDslError('SYNTAX_ERROR', 'if block is missing endif.');
        }
        alternate = alternateResult.nodes;
        nextIndex = alternateResult.nextIndex;
      }
      nodes.push({
        alternate,
        conditionPath: path,
        consequent: consequent.nodes,
        kind: 'if',
        negated,
      });
      index = nextIndex;
      continue;
    }
    if (token.value.startsWith('for ')) {
      const match = /^for\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+in\s+(.+)$/u.exec(token.value);
      if (match === null) {
        throw new PromptDslError('SYNTAX_ERROR', 'for directive is invalid.');
      }
      const itemName = match[1]!;
      const collectionPath = match[2]!.trim();
      assertPath(collectionPath);
      const body = parseBlock(tokens, index + 1, new Set(['endfor']));
      if (body.stopTag !== 'endfor') {
        throw new PromptDslError('SYNTAX_ERROR', 'for block is missing endfor.');
      }
      nodes.push({ collectionPath, itemName, kind: 'for', nodes: body.nodes });
      index = body.nextIndex;
      continue;
    }
    if (token.value.startsWith('include ')) {
      const match = /^include\s+(["'])([^"']+)\1$/u.exec(token.value);
      if (match === null || !ASSET_KEY_PATTERN.test(match[2]!)) {
        throw new PromptDslError('SYNTAX_ERROR', 'include directive has an invalid asset key.');
      }
      nodes.push({ assetKey: match[2]!, kind: 'include' });
      index += 1;
      continue;
    }
    throw new PromptDslError('SYNTAX_ERROR', `Unknown prompt directive: ${token.value}.`);
  }
  return { nextIndex: index, nodes, stopTag: undefined };
}

function parseExpression(expression: string): Extract<PromptNode, { readonly kind: 'expression' }> {
  const segments = expression.split('|').map((segment) => segment.trim());
  const path = segments[0] ?? '';
  if (segments.length > 2 || path.length === 0) {
    throw new PromptDslError('SYNTAX_ERROR', 'Prompt interpolation is invalid.');
  }
  assertPath(path);
  let defaultValue: JsonPrimitive | undefined;
  if (segments.length === 2) {
    const match = /^default\s*:\s*(.+)$/u.exec(segments[1]!);
    if (match === null) {
      throw new PromptDslError('SYNTAX_ERROR', 'Only the default filter is supported.');
    }
    defaultValue = parsePrimitive(match[1]!);
  }
  return { defaultValue, kind: 'expression', path };
}

function parsePrimitive(source: string): JsonPrimitive {
  try {
    const value: unknown = JSON.parse(source);
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    ) {
      return value;
    }
  } catch {
    // The deterministic syntax error below is the public contract.
  }
  throw new PromptDslError('SYNTAX_ERROR', 'Default value must be a JSON primitive.');
}

function parseCondition(source: string): { readonly negated: boolean; readonly path: string } {
  const negated = source.startsWith('not ');
  const path = negated ? source.slice(4).trim() : source;
  assertPath(path);
  return { negated, path };
}

function validateNodes(
  nodes: readonly PromptNode[],
  schema: ReadonlyMap<string, PromptVariableDefinition>,
  locals: ReadonlySet<string>,
): void {
  for (const node of nodes) {
    if (node.kind === 'text' || node.kind === 'include') continue;
    if (node.kind === 'expression') {
      assertKnownPath(node.path, schema, locals);
      continue;
    }
    if (node.kind === 'if') {
      assertKnownPath(node.conditionPath, schema, locals);
      validateNodes(node.consequent, schema, locals);
      validateNodes(node.alternate, schema, locals);
      continue;
    }
    assertKnownPath(node.collectionPath, schema, locals);
    if (!isLocalPath(node.collectionPath, locals)) {
      const definition = schema.get(node.collectionPath);
      if (definition?.type !== 'array') {
        throw new PromptDslError(
          'TYPE_ERROR',
          `Loop collection ${node.collectionPath} must be declared as array.`,
        );
      }
    }
    const nestedLocals = new Set(locals);
    nestedLocals.add(node.itemName);
    validateNodes(node.nodes, schema, nestedLocals);
  }
}

function assertKnownPath(
  path: string,
  schema: ReadonlyMap<string, PromptVariableDefinition>,
  locals: ReadonlySet<string>,
): void {
  if (isLocalPath(path, locals)) return;
  assertExternalPath(path);
  const covered = [...schema.values()].some(
    (definition) =>
      definition.path === path ||
      (path.startsWith(`${definition.path}.`) &&
        (definition.type === 'object' || definition.type === 'array')),
  );
  if (!covered) {
    throw new PromptDslError('UNKNOWN_VARIABLE', `Variable ${path} is not declared.`);
  }
}

function renderNodes(
  nodes: readonly PromptNode[],
  variables: JsonObject,
  locals: ReadonlyMap<string, JsonValue>,
  includes: Readonly<Record<string, PromptIncludeAsset>>,
  schema: PromptVariableSchema,
  maxOutputCharacters: number,
  state: RenderState,
): string {
  let result = '';
  for (const node of nodes) {
    let chunk = '';
    let countChunk = true;
    if (node.kind === 'text') {
      chunk = node.value;
    } else if (node.kind === 'expression') {
      const value = resolvePath(variables, locals, node.path) ?? node.defaultValue;
      if (value === undefined) {
        throw new PromptDslError('VALIDATION_ERROR', `Variable ${node.path} is missing.`);
      }
      if (typeof value === 'object' && value !== null) {
        throw new PromptDslError('TYPE_ERROR', `Variable ${node.path} cannot be rendered as text.`);
      }
      chunk = value === null ? '' : String(value);
    } else if (node.kind === 'if') {
      countChunk = false;
      const condition = truthy(resolvePath(variables, locals, node.conditionPath));
      chunk = renderNodes(
        condition !== node.negated ? node.consequent : node.alternate,
        variables,
        locals,
        includes,
        schema,
        maxOutputCharacters,
        state,
      );
    } else if (node.kind === 'for') {
      countChunk = false;
      const collection = resolvePath(variables, locals, node.collectionPath);
      if (!Array.isArray(collection)) {
        throw new PromptDslError(
          'TYPE_ERROR',
          `Loop collection ${node.collectionPath} is not an array.`,
        );
      }
      for (const item of collection) {
        state.iterations += 1;
        if (state.iterations > MAX_LOOP_ITERATIONS) {
          throw new PromptDslError('VALIDATION_ERROR', 'Prompt loop iteration limit was exceeded.');
        }
        const nestedLocals = new Map(locals);
        nestedLocals.set(node.itemName, item);
        chunk += renderNodes(
          node.nodes,
          variables,
          nestedLocals,
          includes,
          schema,
          maxOutputCharacters,
          state,
        );
      }
    } else {
      countChunk = false;
      chunk = renderInclude(
        node.assetKey,
        variables,
        locals,
        includes,
        schema,
        maxOutputCharacters,
        state,
      );
    }
    result += chunk;
    if (countChunk) {
      state.outputCharacters += chunk.length;
      if (state.outputCharacters > maxOutputCharacters) {
        throw new PromptDslError('OUTPUT_TOO_LONG', 'Compiled prompt exceeds its output limit.');
      }
    }
  }
  return result;
}

function renderInclude(
  assetKey: string,
  variables: JsonObject,
  locals: ReadonlyMap<string, JsonValue>,
  includes: Readonly<Record<string, PromptIncludeAsset>>,
  schema: PromptVariableSchema,
  maxOutputCharacters: number,
  state: RenderState,
): string {
  const asset = includes[assetKey];
  if (asset === undefined) {
    throw new PromptDslError('INCLUDE_NOT_FOUND', `Prompt asset ${assetKey} was not found.`);
  }
  if (state.includeStack.includes(assetKey)) {
    throw new PromptDslError(
      'INCLUDE_CYCLE',
      `Prompt include cycle: ${[...state.includeStack, assetKey].join(' -> ')}.`,
    );
  }
  if (state.includeStack.length >= MAX_INCLUDE_DEPTH) {
    throw new PromptDslError('INCLUDE_CYCLE', 'Prompt include depth limit was exceeded.');
  }
  const nodes = parseTemplate(asset.body);
  validateNodes(nodes, validateVariableSchema(schema), new Set(locals.keys()));
  state.assetVersionIds.add(asset.versionId);
  const nestedState: RenderState = {
    ...state,
    includeStack: [...state.includeStack, assetKey],
  };
  const result = renderNodes(
    nodes,
    variables,
    locals,
    includes,
    schema,
    maxOutputCharacters,
    nestedState,
  );
  state.iterations = nestedState.iterations;
  state.outputCharacters = nestedState.outputCharacters;
  return result;
}

function resolvePath(
  variables: JsonObject,
  locals: ReadonlyMap<string, JsonValue>,
  path: string,
): JsonValue | undefined {
  const [root = '', ...segments] = path.split('.');
  const local = locals.get(root);
  return readSegments(local === undefined ? variables[root] : local, segments);
}

function readPath(variables: JsonObject, path: string): JsonValue | undefined {
  const [root = '', ...segments] = path.split('.');
  return readSegments(variables[root], segments);
}

function readSegments(
  value: JsonValue | undefined,
  segments: readonly string[],
): JsonValue | undefined {
  let current = value;
  for (const segment of segments) {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return undefined;
    current = (current as JsonObject)[segment];
  }
  return current;
}

function matchesType(value: JsonValue, type: PromptVariableType): boolean {
  if (type === 'array') return Array.isArray(value);
  if (type === 'object')
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  return typeof value === type;
}

function truthy(value: JsonValue | undefined): boolean {
  if (value === undefined || value === null || value === false || value === '' || value === 0) {
    return false;
  }
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function assertPath(path: string): void {
  if (!PATH_PATTERN.test(path)) {
    throw new PromptDslError('SYNTAX_ERROR', `Variable path ${path} is invalid.`);
  }
}

function assertExternalPath(path: string): void {
  assertPath(path);
  const root = path.split('.')[0] ?? '';
  if (!(PROMPT_VARIABLE_NAMESPACES as readonly string[]).includes(root)) {
    throw new PromptDslError('UNKNOWN_VARIABLE', `Variable namespace ${root} is not allowed.`);
  }
}

function isLocalPath(path: string, locals: ReadonlySet<string>): boolean {
  const root = path.split('.')[0] ?? '';
  return IDENTIFIER_PATTERN.test(root) && locals.has(root);
}
