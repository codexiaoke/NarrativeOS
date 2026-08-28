import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const styles = readFileSync(new URL('./renderer/styles.css', import.meta.url), 'utf8');
const entry = readFileSync(new URL('./renderer/main.tsx', import.meta.url), 'utf8');
const dshTheme = readFileSync(new URL('../../../packages/ui/src/dsh.css', import.meta.url), 'utf8');
const tokens = readFileSync(
  new URL('../../../packages/ui/src/tokens.css', import.meta.url),
  'utf8',
);

describe('Renderer style foundations', () => {
  it('loads the copied DSH theme through the public UI entry', () => {
    expect(entry).toContain("import '@narrativeos/ui/dsh.css'");
    expect(dshTheme).toContain("@import './tokens.css'");
    expect(dshTheme).toContain("@import './vendor/deepseek/base.css'");
    expect(dshTheme).toContain("@import './vendor/deepseek/design-platform.css'");
  });

  it('maps DSH compatibility colors to the NarrativeOS token source', () => {
    expect(dshTheme).toContain('--dsw-alias-bg-base: var(--nos-sys-color-surface-base)');
    expect(dshTheme).toContain(
      '--dsw-specific-sidebar-fill: var(--nos-sys-color-background-shell)',
    );
    expect(dshTheme).toContain('--dsw-specific-bubble: var(--nos-sys-color-surface-user-message)');
    expect(dshTheme).toContain(
      '--dsw-alias-state-business-primary: var(--nos-sys-color-action-primary)',
    );
    expect(dshTheme).not.toMatch(/#[\da-f]{3,8}/iu);
  });

  it('defines distinct night-voyage surfaces and AI activity roles', () => {
    expect(tokens).toContain('--nos-sys-color-background-canvas:');
    expect(tokens).toContain('--nos-sys-color-background-shell:');
    expect(tokens).toContain('--nos-sys-color-surface-user-message:');
    expect(tokens).toContain('--nos-sys-color-surface-ai-soft:');
    expect(tokens).toContain('--nos-sys-color-text-ai:');
    expect(tokens).toContain('--nos-sys-color-creative-branch:');
  });

  it('keeps exactly one full-height workbench scroll owner', () => {
    const rootRule = styles.match(/html,[\s\S]*?#root\s*\{([^}]*)\}/u)?.[1] ?? '';
    const workbenchRule = styles.match(/\.ai-workbench\s*\{([^}]*)\}/u)?.[1] ?? '';

    expect(rootRule).toContain('height: 100%');
    expect(rootRule).toContain('overflow: hidden');
    expect(workbenchRule).toContain('height: 100%');
  });

  it('uses NarrativeOS semantic colors and removes the temporary blank home', () => {
    expect(styles).toContain('var(--nos-sys-color-background-canvas)');
    expect(styles).toContain('var(--nos-sys-color-text-primary)');
    expect(styles).not.toContain('.blank-home');
  });
});
