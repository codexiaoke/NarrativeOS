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

  it('uses the native cross-platform font stacks', () => {
    expect(tokens).toMatch(
      /--nos-font-family-sans:\s*-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB',\s*'Microsoft YaHei', 'Helvetica Neue', Helvetica, Arial, sans-serif;/u,
    );
    expect(tokens).toMatch(
      /--nos-font-family-mono:\s*'SF Mono', 'JetBrains Mono', 'Fira Code', Consolas, 'Liberation Mono', Menlo, Courier,\s*'PingFang SC', 'Microsoft YaHei';/u,
    );
    expect(tokens).not.toMatch(/--nos-font-family-sans:[^;]*Inter/u);
  });

  it('defines and applies shared desktop typography roles', () => {
    for (const role of ['title-lg', 'title', 'subtitle', 'body', 'label', 'caption', 'micro']) {
      expect(tokens).toContain(`--nos-font-ui-${role}:`);
    }

    const bodyRule = styles.match(/body\s*\{([^}]*)\}/u)?.[1] ?? '';
    expect(bodyRule).toContain('font: var(--nos-font-ui-body)');
    expect(bodyRule).toContain('-webkit-font-smoothing: antialiased');
    expect(styles).toMatch(
      /h1,[\s\S]*strong,[\s\S]*b\s*\{\s*font-weight: var\(--nos-font-weight-medium\);/u,
    );
  });

  it('does not bypass typography tokens with raw sizes or weights', () => {
    expect(styles).not.toMatch(/font-size:\s*\d/u);
    expect(styles).not.toMatch(/font-weight:\s*\d/u);
  });

  it('keeps the creative setting document flat on the main canvas', () => {
    const rule =
      styles.match(
        /\.creative-setting-live-document,\s*\.creative-setting-side-document\s*\{([^}]*)\}/u,
      )?.[1] ?? '';

    expect(rule).not.toBe('');
    expect(rule).not.toMatch(/\b(?:background|border|border-radius|box-shadow|overflow)\s*:/u);
  });

  it('keeps creative setting headings within compact workbench sizes', () => {
    const documentHeading =
      styles.match(/\.creative-setting-live-document__hero h2,[^{]*\{([^}]*)\}/u)?.[1] ?? '';
    const summaryHeading =
      styles.match(/\.creative-setting-live-section > h3\s*\{([^}]*)\}/u)?.[1] ?? '';

    expect(documentHeading).toContain('font-size: var(--nos-font-size-14)');
    expect(documentHeading).toContain('font-weight: var(--nos-font-weight-medium)');
    expect(summaryHeading).toContain('font-size: var(--nos-font-size-11)');
  });
});
