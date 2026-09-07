import type { ErrorObject } from 'ajv';

/** Select diagnostics only; the original validator still rejects the whole output. */
export function selectAgentOutputErrors(
  errors: readonly ErrorObject[],
  schema: unknown,
  output: unknown,
): readonly ErrorObject[] {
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
  return errors.filter((error) =>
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
