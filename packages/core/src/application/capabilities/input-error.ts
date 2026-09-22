import { Value, type TSchema } from '@narrativeos/contracts/common';

/** Describe a schema violation using trusted field names and limits, never input values. */
export function inputError(schema: TSchema, input: unknown, path = '$', depth = 0): string {
  const generic = `${path} 不符合工具定义，请按该字段的 Schema 修改。`;
  if (depth > 12) return generic;
  if (Array.isArray(schema.anyOf)) {
    const variants = schema.anyOf as TSchema[];
    if (input && typeof input === 'object' && !Array.isArray(input)) {
      const object = input as Record<string, unknown>;
      // Select a registered discriminated variant; do not print the supplied discriminator.
      const matching = variants.filter(variant => {
        const literals = Object.entries((variant.properties ?? {}) as Record<string, TSchema>).filter(([, field]) => 'const' in field);
        return literals.length > 0 && literals.every(([key, field]) => object[key] === field.const);
      });
      if (matching.length === 1) return inputError(matching[0]!, input, path, depth + 1);
    }
    const choices = variants.filter(v => 'const' in v).map(v => JSON.stringify(v.const));
    return choices.length === variants.length ? `${path} 可选值：${choices.join('、')}。` : generic;
  }
  if (schema.type === 'object' && input && typeof input === 'object' && !Array.isArray(input)) {
    const object = input as Record<string, unknown>;
    const fields = (schema.properties ?? {}) as Record<string, TSchema>;
    for (const key of (schema.required ?? []) as string[]) if (!Object.hasOwn(object, key)) return `${path}.${key} 是必填字段。`;
    if (schema.additionalProperties === false && Object.keys(object).some(key => !Object.hasOwn(fields, key))) return `${path} 包含未声明字段；允许字段：${Object.keys(fields).join('、')}。`;
    for (const [key, field] of Object.entries(fields)) if (Object.hasOwn(object, key) && !Value.Check(field, object[key])) return inputError(field, object[key], `${path}.${key}`, depth + 1);
  }
  if (schema.type === 'array' && Array.isArray(input)) {
    if (typeof schema.maxItems === 'number' && input.length > schema.maxItems) return `${path} 最多 ${schema.maxItems} 项。`;
    if (typeof schema.minItems === 'number' && input.length < schema.minItems) return `${path} 至少 ${schema.minItems} 项。`;
    if (schema.items && !Array.isArray(schema.items)) for (let i = 0; i < input.length; i++) if (!Value.Check(schema.items, input[i])) return inputError(schema.items, input[i], `${path}[${i}]`, depth + 1);
  }
  if (schema.type === 'integer' || schema.type === 'number') {
    if (typeof schema.minimum === 'number' && typeof schema.maximum === 'number') return `${path} 必须为 ${schema.minimum} 至 ${schema.maximum} 的${schema.type === 'integer' ? '整数' : '数值'}。`;
  }
  if (schema.type === 'string') {
    if (typeof input === 'string' && typeof schema.maxLength === 'number' && input.length > schema.maxLength) return `${path} 最多 ${schema.maxLength} 个字符。`;
    if (typeof input === 'string' && typeof schema.minLength === 'number' && input.length < schema.minLength) return `${path} 至少 ${schema.minLength} 个字符。`;
  }
  return generic;
}
