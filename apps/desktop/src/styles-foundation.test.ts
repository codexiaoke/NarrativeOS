import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const styles = readFileSync(new URL('./renderer/styles.css', import.meta.url), 'utf8');
const tokens = readFileSync(
  new URL('../../../packages/ui/src/tokens.css', import.meta.url),
  'utf8',
);

describe('Renderer style foundations', () => {
  it('uses only defined spacing tokens', () => {
    const definitions = new Set(
      [...tokens.matchAll(/(--nos-space-[a-z0-9-]+)\s*:/gu)].map((match) => match[1]),
    );
    const usages = new Set(
      [...styles.matchAll(/var\((--nos-space-[a-z0-9-]+)/gu)].map((match) => match[1]),
    );

    expect([...usages].filter((token) => !definitions.has(token))).toEqual([]);
  });

  it('prefers the operating system font stack', () => {
    expect(tokens).toMatch(/--nos-font-family-sans:\s*system-ui,/u);
    expect(tokens).not.toMatch(/--nos-font-family-sans:[^;]*Inter/u);
  });

  it('keeps the creative setting document flat on the main canvas', () => {
    const rule = styles.match(/\.creative-setting-document\s*\{([^}]*)\}/u)?.[1] ?? '';

    expect(rule).not.toBe('');
    expect(rule).not.toMatch(/\b(?:background|border|border-radius|box-shadow|overflow)\s*:/u);
  });
});
