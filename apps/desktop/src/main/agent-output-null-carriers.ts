type RecordValue = Readonly<Record<string, unknown>>;

/** Decode only an exact XML-text null carrier at an explicitly nullable field.
 * No strings, absent values or business objects are coerced. The complete output
 * must still pass the caller's schema and semantic validation after decoding.
 */
export function normalizeAgentOutputNullCarriers(output: RecordValue, schema: RecordValue) {
  const paths = new Set<string>();
  const visit = (value: unknown, shape: unknown, path: string): unknown => {
    if (!record(shape)) return value;
    const union = Array.isArray(shape.anyOf)
      ? shape.anyOf
      : Array.isArray(shape.oneOf)
        ? shape.oneOf
        : undefined;
    if (record(value) && Object.keys(value).length === 1 && value.$text === 'null') {
      const alternatives = union ?? [shape];
      if (
        alternatives.some((item) => record(item) && item.type === 'null') &&
        alternatives.every(rejectsCarrierAsObject)
      ) {
        paths.add(path);
        return null;
      }
    }
    if (union) {
      // Only traverse a union when every alternative produces the same value.
      // This avoids choosing a business variant or a target on the model's behalf.
      const candidates = union.map((alternative) => {
        const before = new Set(paths);
        const result = visit(value, alternative, path);
        const added = [...paths].filter((item) => !before.has(item));
        for (const item of added) paths.delete(item);
        return { result, added };
      });
      const first = candidates[0];
      if (
        first &&
        candidates.every((item) => JSON.stringify(item.result) === JSON.stringify(first.result))
      ) {
        for (const item of first.added) paths.add(item);
        return first.result;
      }
      return value;
    }
    if (Array.isArray(value) && shape.type === 'array' && record(shape.items))
      return value.map((item, index) => visit(item, shape.items, `${path}/${index}`));
    if (record(value) && shape.type === 'object' && record(shape.properties)) {
      const properties = shape.properties;
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          Object.hasOwn(properties, key)
            ? visit(
                item,
                properties[key],
                `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`,
              )
            : item,
        ]),
      );
    }
    return value;
  };
  const normalized = visit(output, schema, '$') as RecordValue;
  return { output: normalized, paths: [...paths] };
}

function rejectsCarrierAsObject(shape: unknown): boolean {
  if (!record(shape) || typeof shape.type !== 'string') return false;
  if (shape.type !== 'object') return true;
  return (
    shape.additionalProperties === false &&
    record(shape.properties) &&
    !Object.hasOwn(shape.properties, '$text') &&
    !Object.hasOwn(shape, 'patternProperties')
  );
}

function record(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
