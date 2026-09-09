type RecordValue = Readonly<Record<string, unknown>>;

export interface NumericEnumNormalization {
  readonly path: string;
  readonly received: string;
  readonly value: number;
}

/** Correct only exact integer enum encodings, never infer or change a selection.
 * Follow unconditional properties/items only. The caller must still validate the
 * complete result, including unions, conditional rules and semantic constraints.
 */
export function normalizeAgentOutputNumericEnums(output: RecordValue, schema: RecordValue) {
  const normalizations: NumericEnumNormalization[] = [];
  const visit = (value: unknown, shape: unknown, path: string): unknown => {
    if (!isRecord(shape)) return value;
    if (typeof value === 'string' && (shape.type === 'integer' || shape.type === 'number')) {
      const members = Array.isArray(shape.enum)
        ? shape.enum
        : Object.hasOwn(shape, 'const')
          ? [shape.const]
          : [];
      const matches = members.filter(
        (member): member is number =>
          typeof member === 'number' && Number.isSafeInteger(member) && String(member) === value,
      );
      if (matches.length === 1) {
        const normalized = matches[0]!;
        normalizations.push({ path, received: value, value: normalized });
        return normalized;
      }
    }
    if (Array.isArray(value) && shape.type === 'array' && isRecord(shape.items))
      return value.map((entry, index) => visit(entry, shape.items, `${path}/${index}`));
    if (isRecord(value) && shape.type === 'object' && isRecord(shape.properties)) {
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
  return { output: visit(output, schema, '$') as RecordValue, normalizations };
}

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
