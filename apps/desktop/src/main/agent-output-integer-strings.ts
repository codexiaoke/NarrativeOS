type RecordValue = Readonly<Record<string, unknown>>;

export interface IntegerStringNormalization {
  readonly path: string;
  readonly received: string;
  readonly value: number;
}

/**
 * Decode canonical decimal strings only where the output schema unambiguously
 * requires an integer. This corrects a transport-format mismatch without
 * choosing a creative value or weakening the final schema validation.
 */
export function normalizeAgentOutputIntegerStrings(output: RecordValue, schema: RecordValue) {
  const normalizations: IntegerStringNormalization[] = [];
  const visit = (value: unknown, shape: unknown, path: string): unknown => {
    if (!record(shape)) return value;

    if (typeof value === 'string') {
      const integerShape = unambiguousIntegerShape(shape, value);
      const integer = canonicalInteger(value);
      if (
        isMeasurementPath(path) &&
        integerShape &&
        integer !== undefined &&
        satisfiesIntegerShape(integer, integerShape)
      ) {
        normalizations.push({ path, received: value, value: integer });
        return integer;
      }
    }

    if (Array.isArray(value) && shape.type === 'array' && record(shape.items))
      return value.map((entry, index) => visit(entry, shape.items, `${path}/${index}`));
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

  return { output: visit(output, schema, '$') as RecordValue, normalizations };
}

function isMeasurementPath(path: string): boolean {
  const field = path.slice(path.lastIndexOf('/') + 1);
  return /(?:Frames|Milliseconds|Seconds)$/u.test(field);
}

function unambiguousIntegerShape(shape: RecordValue, value: string): RecordValue | undefined {
  const union = Array.isArray(shape.anyOf)
    ? shape.anyOf
    : Array.isArray(shape.oneOf)
      ? shape.oneOf
      : undefined;
  if (union) {
    if (union.some((alternative) => acceptsString(alternative, value))) return undefined;
    const candidates = union.filter(
      (alternative): alternative is RecordValue =>
        record(alternative) && explicitlyAllowsInteger(alternative),
    );
    return candidates.length === 1 ? candidates[0] : undefined;
  }
  return explicitlyAllowsInteger(shape) && !explicitlyAllowsString(shape) ? shape : undefined;
}

function canonicalInteger(value: string): number | undefined {
  if (!/^-?(?:0|[1-9]\d*)$/u.test(value)) return undefined;
  const decoded = Number(value);
  return Number.isSafeInteger(decoded) && String(decoded) === value ? decoded : undefined;
}

function satisfiesIntegerShape(value: number, shape: RecordValue): boolean {
  if (Object.hasOwn(shape, 'const') && shape.const !== value) return false;
  if (Array.isArray(shape.enum) && !shape.enum.includes(value)) return false;
  if (typeof shape.minimum === 'number' && value < shape.minimum) return false;
  if (typeof shape.maximum === 'number' && value > shape.maximum) return false;
  if (typeof shape.exclusiveMinimum === 'number' && value <= shape.exclusiveMinimum) return false;
  if (typeof shape.exclusiveMaximum === 'number' && value >= shape.exclusiveMaximum) return false;
  if (typeof shape.multipleOf === 'number' && value % shape.multipleOf !== 0) return false;
  return true;
}

function explicitlyAllowsInteger(shape: RecordValue): boolean {
  return shape.type === 'integer' || (Array.isArray(shape.type) && shape.type.includes('integer'));
}

function explicitlyAllowsString(shape: RecordValue): boolean {
  return shape.type === 'string' || (Array.isArray(shape.type) && shape.type.includes('string'));
}

function acceptsString(shape: unknown, value: string): boolean {
  if (!record(shape) || !explicitlyAllowsString(shape)) return false;
  if (Object.hasOwn(shape, 'const') && shape.const !== value) return false;
  if (Array.isArray(shape.enum) && !shape.enum.includes(value)) return false;
  if (typeof shape.minLength === 'number' && value.length < shape.minLength) return false;
  if (typeof shape.maxLength === 'number' && value.length > shape.maxLength) return false;
  if (typeof shape.pattern === 'string' && !new RegExp(shape.pattern, 'u').test(value)) return false;
  return true;
}

function record(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
