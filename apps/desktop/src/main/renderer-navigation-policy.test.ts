import { describe, expect, it } from 'vitest';

import { isTrustedRendererNavigation } from './renderer-navigation-policy';

describe('isTrustedRendererNavigation', () => {
  it('allows the configured development origin', () => {
    expect(
      isTrustedRendererNavigation(
        'http://localhost:43123/story?draft=1',
        'http://localhost:43123/',
      ),
    ).toBe(true);
  });

  it('rejects a different development origin', () => {
    expect(isTrustedRendererNavigation('http://localhost:43124/', 'http://localhost:43123/')).toBe(
      false,
    );
  });

  it('allows only the packaged renderer file while preserving hash navigation', () => {
    const rendererEntry = 'file:///Applications/NarrativeOS.app/Contents/Resources/app/index.html';

    expect(isTrustedRendererNavigation(`${rendererEntry}#/story`, rendererEntry)).toBe(true);
    expect(
      isTrustedRendererNavigation(
        'file:///Applications/NarrativeOS.app/Contents/Resources/app/other.html',
        rendererEntry,
      ),
    ).toBe(false);
  });

  it('rejects malformed URLs', () => {
    expect(isTrustedRendererNavigation('not a URL', 'file:///app/index.html')).toBe(false);
  });
});
