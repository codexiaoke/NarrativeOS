type RecordValue = Readonly<Record<string, unknown>>;

/**
 * Decode a JSON string only when the loaded output schema unambiguously expects
 * an array or object at that exact path. Compatible tool-calling providers
 * sometimes serialize nested containers a second time. This changes transport
 * representation only; the complete result still passes the original schema
 * and semantic validation afterward.
 */
export function normalizeAgentOutputJsonContainers(output: RecordValue, schema: RecordValue) {
  const paths: string[] = [];
  const visit = (value: unknown, rawShape: unknown, path: string): unknown => {
    const shape = resolveShape(rawShape, schema);
    if (!shape) return value;

    if (typeof value === 'string') {
      const expected = unambiguousContainerKind(shape, schema);
      if (expected) {
        const decoded = parseContainer(value, expected);
        if (decoded !== undefined) {
          paths.push(path);
          value = decoded;
        }
      }
    }

    if (Array.isArray(value) && shape.type === 'array') {
      const itemShape = resolveShape(shape.items, schema);
      return itemShape
        ? value.map((entry, index) => visit(entry, itemShape, `${path}/${index}`))
        : value;
    }
    if (record(value) && shape.type === 'object' && record(shape.properties)) {
      const properties = shape.properties;
      return Object.fromEntries(
        Object.entries(value).map(([key, entry]) => [
          key,
          Object.hasOwn(properties, key)
            ? visit(
                entry,
                properties[key],
                `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`,
              )
            : entry,
        ]),
      );
    }
    return value;
  };

  return { output: visit(output, schema, '$') as RecordValue, paths };
}

function parseContainer(value: string, expected: 'array' | 'object'): unknown {
  const trimmed = value.trim();
  if (
    (expected === 'array' &&
      !(
        (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
        (trimmed.startsWith('{') && trimmed.endsWith('}'))
      )) ||
    (expected === 'object' && (!trimmed.startsWith('{') || !trimmed.endsWith('}')))
  )
    return undefined;
  try {
    const decoded: unknown = JSON.parse(trimmed);
    if (expected === 'array' ? Array.isArray(decoded) : record(decoded)) return decoded;
    if (expected === 'array' && record(decoded)) {
      const entries = Object.entries(decoded);
      if (
        entries.length === 1 &&
        ['entries', 'items'].includes(entries[0]![0]) &&
        Array.isArray(entries[0]![1])
      )
        return entries[0]![1];
    }
  } catch {
    // The original value remains available to the normal schema diagnostics.
  }
  return undefined;
}

function unambiguousContainerKind(
  shape: RecordValue,
  root: RecordValue,
): 'array' | 'object' | undefined {
  const alternatives = Array.isArray(shape.anyOf)
    ? shape.anyOf
    : Array.isArray(shape.oneOf)
      ? shape.oneOf
      : undefined;
  const kinds = alternatives
    ? alternatives.flatMap((alternative) => declaredKinds(resolveShape(alternative, root)))
    : declaredKinds(shape);
  const material = new Set(kinds.filter((kind) => kind !== 'null'));
  if (material.size !== 1 || material.has('string')) return undefined;
  if (material.has('array')) return 'array';
  if (material.has('object')) return 'object';
  return undefined;
}

function declaredKinds(shape: RecordValue | undefined): string[] {
  if (!shape) return [];
  if (typeof shape.type === 'string') return [shape.type];
  if (Array.isArray(shape.type))
    return shape.type.filter((type): type is string => typeof type === 'string');
  return [];
}

function resolveShape(value: unknown, root: RecordValue): RecordValue | undefined {
  if (!record(value)) return undefined;
  const shape = value;
  if (typeof shape.$ref !== 'string' || !shape.$ref.startsWith('#/')) return shape;
  let resolved: unknown = root;
  for (const part of shape.$ref.slice(2).split('/')) {
    if (!record(resolved)) return undefined;
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
    resolved = resolved[key];
  }
  return record(resolved) ? resolved : undefined;
}

function record(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
