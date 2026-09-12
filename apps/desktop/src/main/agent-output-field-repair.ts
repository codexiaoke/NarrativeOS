import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const repairKey = '_outputRepair';
export const OUTPUT_FIELD_REPAIR_TOOL = 'submit_output_field_repair';
const envelopeSchema = z
  .object({
    _outputRepair: z
      .object({
        candidateId: z.uuid(),
        fields: z
          .array(
            z
              .object({
                path: z.string(),
                value: z
                  .union([
                    z.string(),
                    z.number(),
                    z.boolean(),
                    z.record(z.string(), z.json()),
                    z.null(),
                  ])
                  .optional(),
                arrayValue: z.array(z.json()).optional(),
                remove: z.literal(true).optional(),
              })
              .strict()
              .refine(
                (field) =>
                  Number(Object.hasOwn(field, 'value')) +
                    Number(Object.hasOwn(field, 'arrayValue')) +
                    Number(Object.hasOwn(field, 'remove')) ===
                  1,
              ),
          )
          .min(1)
          .max(32),
      })
      .strict(),
  })
  .strict();

interface Issue {
  readonly keyword: string;
  readonly path: string;
}

function segments(path: string): string[] | undefined {
  if (!path.startsWith('$/')) return undefined;
  const parts = path
    .slice(2)
    .split('/')
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
  return parts.some((part) => ['__proto__', 'prototype', 'constructor'].includes(part))
    ? undefined
    : parts;
}

function fieldParent(
  output: Record<string, unknown>,
  path: string,
): Record<string, unknown> | undefined {
  const parts = segments(path);
  if (!parts?.length) return undefined;
  let parent: unknown = output;
  for (const part of parts.slice(0, -1)) {
    if (typeof parent !== 'object' || parent === null || !Object.hasOwn(parent, part))
      return undefined;
    parent = (parent as Record<string, unknown>)[part];
  }
  return typeof parent === 'object' && parent !== null && !Array.isArray(parent)
    ? (parent as Record<string, unknown>)
    : undefined;
}

const repairableKeywords = new Set([
  'additionalProperties',
  'required',
  'type',
  'enum',
  'const',
  'maxItems',
  'minItems',
  'uniqueItems',
  'maxLength',
  'minLength',
  'pattern',
  'format',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
]);

function repairPath(output: Record<string, unknown>, issue: Issue): string | undefined {
  if (!repairableKeywords.has(issue.keyword)) return undefined;
  const parts = segments(issue.path);
  if (!parts) return undefined;
  while (parts.length) {
    const path =
      '$/' + parts.map((part) => part.replaceAll('~', '~0').replaceAll('/', '~1')).join('/');
    const parent = fieldParent(output, path);
    if (parent)
      return Object.hasOwn(parent, parts.at(-1)!) === (issue.keyword !== 'required')
        ? path
        : undefined;
    let array: unknown = output;
    for (const part of parts.slice(0, -1)) {
      if (typeof array !== 'object' || array === null || !Object.hasOwn(array, part))
        return undefined;
      array = (array as Record<string, unknown>)[part];
    }
    // Index errors in a scalar reference list can repair that list. Never
    // broaden a bad shot object to permission to rewrite the complete sequence.
    if (!Array.isArray(array) || !array.every((item) => item === null || typeof item !== 'object'))
      return undefined;
    parts.pop();
  }
  return undefined;
}

/** One rejected candidate; only validator-identified fields may change. */
export class AgentOutputFieldRepair {
  #pending:
    | { candidateId: string; output: Record<string, unknown>; paths: string[]; removals: string[] }
    | undefined;

  public clear(): void {
    this.#pending = undefined;
  }

  public feedback() {
    if (!this.#pending) return undefined;
    return {
      candidateId: this.#pending.candidateId,
      paths: [...this.#pending.paths],
      fields: this.#pending.paths.map((path) => ({
        path,
        action: this.#pending!.removals.includes(path) ? 'remove' : 'replace',
      })),
      toolName: OUTPUT_FIELD_REPAIR_TOOL,
      instruction:
        'Submit exactly one field for each listed path, and no other fields. For action=remove use {path,remove:true}; for action=replace use {path,value} or {path,arrayValue}. Do not revise an already valid field, even to improve the wording. Nothing from the rejected repair was applied; resend all listed fields with this candidateId. Also correct the supplied schema issues inside those replacements; do not add their nested paths to fields. The full original output schema still applies.',
    };
  }

  /** Diagnostics only: inspect allowed replacements without accepting or consuming a repair. */
  public preview(input: Record<string, unknown>): Record<string, unknown> | undefined {
    const parsed = envelopeSchema.safeParse(input);
    const pending = this.#pending;
    if (
      !parsed.success ||
      !pending ||
      parsed.data._outputRepair.candidateId !== pending.candidateId
    )
      return undefined;
    const fields = parsed.data._outputRepair.fields.map((field) => ({
      ...field,
      path: field.path.startsWith('/') ? `$${field.path}` : field.path,
    }));
    if (new Set(fields.map((field) => field.path)).size !== fields.length) return undefined;
    const output = structuredClone(pending.output);
    for (const field of fields) {
      if (!pending.paths.includes(field.path)) continue;
      const parent = fieldParent(output, field.path);
      if (!parent) return undefined;
      if (pending.removals.includes(field.path)) {
        if (field.remove !== true) continue;
        delete parent[segments(field.path)!.at(-1)!];
        continue;
      }
      if (field.remove === true) continue;
      parent[segments(field.path)!.at(-1)!] = Object.hasOwn(field, 'arrayValue')
        ? field.arrayValue
        : field.value;
    }
    return output;
  }

  public offer(output: Record<string, unknown>, issues: readonly Issue[]) {
    this.clear();
    const resolved = issues.map((issue) => repairPath(output, issue));
    const paths = [...new Set(resolved.filter((path): path is string => path !== undefined))];
    if (
      !issues.length ||
      paths.length > 32 ||
      resolved.some((path) => path === undefined) ||
      paths.some((path) => paths.some((other) => other !== path && other.startsWith(path + '/')))
    )
      return undefined;
    const candidateId = randomUUID();
    const removals = paths.filter((path) =>
      issues.some((issue) => issue.keyword === 'additionalProperties' && issue.path === path),
    );
    this.#pending = { candidateId, output: structuredClone(output), paths, removals };
    return {
      candidateId,
      paths,
      fields: paths.map((path) => ({
        path,
        action: removals.includes(path) ? 'remove' : 'replace',
      })),
      toolName: OUTPUT_FIELD_REPAIR_TOOL,
      instruction:
        'Call submit_output_field_repair with candidateId and exactly one entry per listed path. For action=remove use {path,remove:true} to remove that undeclared property. For action=replace use {path,value} for scalars/objects or {path,arrayValue} for native JSON arrays, never quoted JSON. Follow the original schema and supplied issues. All other fields are preserved and the complete result is validated. Prefer this repair over resending the full candidate.',
    };
  }

  public apply(input: Record<string, unknown>): Record<string, unknown> {
    if (!Object.hasOwn(input, repairKey)) {
      this.clear();
      return input;
    }
    const parsed = envelopeSchema.safeParse(input);
    const pending = this.#pending;
    if (
      !parsed.success ||
      !pending ||
      parsed.data._outputRepair.candidateId !== pending.candidateId
    )
      throw new Error(
        'OUTPUT_REPAIR_INVALID: use the current rejected candidateId and declared repair shape.',
      );
    // JSON Pointer uses /...; validation diagnostics also accept our $/... display form.
    // Normalize only this prefix before the exact allowlist and duplicate checks.
    const fields = parsed.data._outputRepair.fields.map((field) => ({
      ...field,
      path: field.path.startsWith('/') ? `$${field.path}` : field.path,
    }));
    const received = fields.map((field) => field.path);
    const missingPaths = pending.paths.filter((path) => !received.includes(path));
    const unlistedPaths = [...new Set(received.filter((path) => !pending.paths.includes(path)))];
    const duplicatePaths = [...new Set(received.filter((path, i) => received.indexOf(path) !== i))];
    if (missingPaths.length || unlistedPaths.length || duplicatePaths.length)
      throw new Error(
        `OUTPUT_REPAIR_INVALID: ${JSON.stringify({ missingPaths, unlistedPaths, duplicatePaths })}. Remove unlisted and duplicate entries, include every missing path. No changes were applied.`,
      );
    const wrongActions = fields
      .filter((field) => pending.removals.includes(field.path) !== (field.remove === true))
      .map((field) => field.path);
    if (wrongActions.length)
      throw new Error(
        `OUTPUT_REPAIR_INVALID: follow each declared remove/replace action at ${JSON.stringify(wrongActions)}. No changes were applied.`,
      );
    const output = structuredClone(pending.output);
    for (const field of fields) {
      const parent = fieldParent(output, field.path);
      if (!parent) throw new Error('OUTPUT_REPAIR_INVALID: field parent changed.');
      if (field.remove === true) {
        delete parent[segments(field.path)!.at(-1)!];
        continue;
      }
      parent[segments(field.path)!.at(-1)!] = Object.hasOwn(field, 'arrayValue')
        ? field.arrayValue
        : field.value;
    }
    this.clear();
    return output;
  }
}

export function outputFieldRepairParameters(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['candidateId', 'fields'],
    properties: {
      candidateId: { type: 'string', format: 'uuid' },
      fields: {
        type: 'array',
        minItems: 1,
        maxItems: 32,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['path'],
          description:
            'Provide exactly one of value (scalar/object), arrayValue (native JSON array), or remove:true (only for a listed undeclared property). Never encode an array as a string.',
          properties: {
            path: {
              type: 'string',
              description:
                'Exact listed field path, either /... JSON Pointer or the $/... diagnostic form.',
            },
            value: { description: 'Scalar or object replacement. For arrays use arrayValue.' },
            arrayValue: { type: 'array', items: {} },
            remove: { type: 'boolean', const: true },
          },
        },
      },
    },
  };
}

export function supportsOutputFieldRepair(parameters: Record<string, unknown>): boolean {
  // Keep reference-based contracts at their original root until that dialect is tested.
  return (
    parameters.type === 'object' &&
    parameters.additionalProperties === false &&
    typeof parameters.properties === 'object' &&
    parameters.properties !== null &&
    !/"(?:\$ref|\$id|\$dynamicRef|_outputRepair)"\s*:/u.test(JSON.stringify(parameters))
  );
}
