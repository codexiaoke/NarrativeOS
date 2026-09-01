import { describe, expect, it } from 'vitest';

import { createScreenplayOutputParameters } from './screenplay-output-parameters';

describe('createScreenplayOutputParameters', () => {
  it('accepts a complete top-level tail or the real-model misnested scene tail', () => {
    const schema = createScreenplayOutputParameters() as {
      readonly anyOf: readonly unknown[];
      readonly properties: {
        readonly nextScope: { readonly anyOf: readonly Record<string, unknown>[] };
        readonly scenes: {
          readonly items: { readonly anyOf: readonly Record<string, unknown>[] };
        };
      };
      readonly required: readonly string[];
    };

    expect(schema.required).not.toContain('status');
    expect(schema.required).not.toContain('summary');
    expect(schema.required).not.toContain('title');
    expect(schema.anyOf).toHaveLength(2);
    expect(schema.properties.scenes.items.anyOf).toHaveLength(2);
    expect(
      schema.properties.nextScope.anyOf.find((variant) => variant.type === 'string')?.minLength,
    ).toBe(0);
  });
});
