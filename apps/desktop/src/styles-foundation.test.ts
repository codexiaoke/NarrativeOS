import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const styles = readFileSync(new URL('./renderer/styles.css', import.meta.url), 'utf8');
const entry = readFileSync(new URL('./renderer/main.tsx', import.meta.url), 'utf8');
const dshTheme = readFileSync(new URL('../../../packages/ui/src/dsh.css', import.meta.url), 'utf8');

describe('Renderer style foundations', () => {
  it('loads the copied DSH theme through the public UI entry', () => {
    expect(entry).toContain("import '@narrativeos/ui/dsh.css'");
    expect(dshTheme).toContain("@import './vendor/deepseek/base.css'");
    expect(dshTheme).toContain("@import './vendor/deepseek/design-platform.css'");
  });

  it('keeps exactly one full-height workbench scroll owner', () => {
    const rootRule = styles.match(/html,[\s\S]*?#root\s*\{([^}]*)\}/u)?.[1] ?? '';
    const workbenchRule = styles.match(/\.ai-workbench\s*\{([^}]*)\}/u)?.[1] ?? '';

    expect(rootRule).toContain('height: 100%');
    expect(rootRule).toContain('overflow: hidden');
    expect(workbenchRule).toContain('height: 100%');
  });

  it('uses DSH semantic colors and removes the temporary blank home', () => {
    expect(styles).toContain('var(--dsw-alias-bg-base)');
    expect(styles).toContain('var(--dsw-alias-label-primary)');
    expect(styles).not.toContain('.blank-home');
  });
});
