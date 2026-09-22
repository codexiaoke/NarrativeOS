import type { ErrorObject } from 'ajv';

/** Select diagnostics only; the original validator still rejects the whole output. */
export function selectAgentOutputErrors(
  errors: readonly ErrorObject[],
  schema: unknown,
  output: unknown,
): readonly ErrorObject[] {
  const containsFailures = errors.filter((error) => error.keyword === 'contains');
  const selections = errors.flatMap((error) => {
    if (error.keyword !== 'oneOf' && error.keyword !== 'anyOf') return [];
    const alternatives = pointer(schema, error.schemaPath);
    const value = record(pointer(output, error.instancePath));
    if (!Array.isArray(alternatives) || value === undefined) return [];
    const branches = alternatives.map(record);
    const firstProperties = record(branches[0]?.properties);
    for (const key of Object.keys(firstProperties ?? {})) {
      const allowed = branches.map((branch) => {
        if (!Array.isArray(branch?.required) || !branch.required.includes(key)) return undefined;
        const property = record(record(branch.properties)?.[key]);
        if (property === undefined) return undefined;
        if (Object.hasOwn(property, 'const')) return [property.const];
        return Array.isArray(property.enum) ? property.enum : undefined;
      });
      if (allowed.some((values) => values === undefined)) continue;
      const matches = allowed.flatMap((values, index) =>
        values!.some((candidate) => Object.is(candidate, value[key])) ? [index] : [],
      );
      if (matches.length === 1)
        return [{ path: error.schemaPath, instancePath: error.instancePath, index: matches[0]! }];
    }
    return [];
  });
  return errors.filter(
    (error) =>
      !containsFailures.some(
        (failure) =>
          error.schemaPath.startsWith(`${failure.schemaPath}/`) &&
          error.instancePath.startsWith(`${failure.instancePath}/`),
      ) &&
      selections.every((selection) => {
        // Array elements share schema paths, but may choose different branches.
        if (
          error.instancePath !== selection.instancePath &&
          !error.instancePath.startsWith(`${selection.instancePath}/`)
        )
          return true;
        if (error.schemaPath === selection.path) return false;
        if (!error.schemaPath.startsWith(`${selection.path}/`)) return true;
        const chosen = `${selection.path}/${selection.index}`;
        return error.schemaPath === chosen || error.schemaPath.startsWith(`${chosen}/`);
      }),
  );
}

/**
 * Remove fields that the selected strict schema branch explicitly rejects.
 * Providers sometimes echo helper labels such as `index` from input material.
 * Those labels cannot affect the accepted creative contract, so the host can
 * discard them instead of spending another model step on the same payload.
 */
export function removeAgentOutputAdditionalProperties(
  output: unknown,
  errors: readonly ErrorObject[],
): { readonly output: unknown; readonly paths: readonly string[] } {
  const next = structuredClone(output);
  const paths: string[] = [];
  const harmlessModelNotes = new Set([
    'audienceIntentNote',
    'continuityStatesNote',
    'continuityNote',
    'depthNote',
    'dialogueElementIndicesNote',
    'purposeNote',
    'targetDurationNote',
    'turningPointNote',
  ]);
  for (const error of errors) {
    if (error.keyword !== 'additionalProperties') continue;
    const property = error.params.additionalProperty;
    if (typeof property !== 'string') continue;
    const safeHelperField =
      property === 'index' ||
      property === 'exitFromPreviousExit' ||
      property.endsWith('_repeat') ||
      harmlessModelNotes.has(property) ||
      (property === 'entryState' &&
        error.instancePath.match(/^\/shots\/\d+\/continuityStates\/\d+$/u) !== null &&
        record(pointer(next, error.instancePath))?.entryFromPreviousExit === true) ||
      (error.instancePath === '/analysis' && property === 'subtext');
    if (!safeHelperField) continue;
    const parent = pointer(next, error.instancePath);
    if (parent === null || typeof parent !== 'object' || Array.isArray(parent)) continue;
    if (!Object.hasOwn(parent, property)) continue;
    delete (parent as Record<string, unknown>)[property];
    paths.push(`${error.instancePath}/${property.replaceAll('~', '~0').replaceAll('/', '~1')}`);
  }
  return { output: next, paths };
}

/** Short diagnostics retain complete legal choices rather than truncating a long enum mid-value. */
export function describeAgentOutputEnumError(error: ErrorObject, output: unknown): string {
  const allowed: unknown[] = Array.isArray(error.params.allowedValues)
    ? error.params.allowedValues
    : [];
  const received = pointer(output, error.instancePath);
  const rendered = JSON.stringify(received) ?? 'undefined';
  const prefix = `Received ${rendered.length > 160 ? `${rendered.slice(0, 160)}… (truncated)` : rendered}. `;
  const all = `Must be one of ${JSON.stringify(allowed)}.`;
  if (prefix.length + all.length <= 800) return prefix + all;
  const score = (value: unknown): number => {
    if (typeof value !== 'string' || typeof received !== 'string') return 0;
    const wanted = received.split('.');
    const parts = value.split('.');
    let segments = 0;
    while (segments < Math.min(wanted.length, parts.length) && wanted[segments] === parts[segments])
      segments += 1;
    let chars = 0;
    while (chars < Math.min(value.length, received.length) && value[chars] === received[chars])
      chars += 1;
    return segments * 1000 + chars * 10 - Math.abs(value.length - received.length);
  };
  const nearest = [...allowed].sort((left, right) => score(right) - score(left));
  const choices: unknown[] = [];
  const label = `Closest allowed choices out of ${allowed.length} (full enum remains in the loaded tool schema): `;
  for (const value of nearest) {
    if (choices.length >= 8) break;
    if (prefix.length + label.length + JSON.stringify([...choices, value]).length + 1 <= 800)
      choices.push(value);
  }
  return prefix + label + JSON.stringify(choices) + '.';
}

export function describeAgentOutputContainsError(error: ErrorObject, schema: unknown): string {
  const condition = JSON.stringify(pointer(schema, error.schemaPath));
  return condition !== undefined && condition.length <= 650
    ? `At least one array item must satisfy ${condition}.`
    : `At least one array item must satisfy the loaded schema condition at ${error.schemaPath}.`;
}

/** Give models a measured reduction target; never truncate creative text on their behalf. */
export function describeAgentOutputLengthError(error: ErrorObject, output: unknown): string {
  const value = pointer(output, error.instancePath);
  const limit: unknown = error.params.limit;
  if (typeof value !== 'string' || typeof limit !== 'number')
    return error.message ?? 'Text exceeds the allowed character count.';
  const length = [...value].length;
  return `Received ${length} characters, including spaces and punctuation; maximum is ${limit}. Rewrite this field to at most ${Math.floor(limit * 0.8)} characters to leave a margin. Shorten phrases and remove repetition while preserving required meaning. This is a character limit, not a word limit. Do not merely remove a few words or truncate the ending.`;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function pointer(root: unknown, path: string): unknown {
  const source = path.startsWith('#') ? path.slice(1) : path;
  if (source === '') return root;
  if (!source.startsWith('/')) return undefined;
  let value = root;
  for (const part of source.slice(1).split('/')) {
    if (value === null || typeof value !== 'object') return undefined;
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
    if (!Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}
