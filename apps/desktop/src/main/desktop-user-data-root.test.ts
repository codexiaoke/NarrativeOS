import { describe, expect, it } from 'vitest';

import { desktopUserDataRoot } from './desktop-user-data-root';

describe('desktop user data profiles', () => {
  it('retains the ordinary profile unless explicitly overridden', () => {
    expect(desktopUserDataRoot('/profiles')).toBe('/profiles/NarrativeOS');
    expect(desktopUserDataRoot('/profiles', '/tmp/isolated-profile/')).toBe(
      '/tmp/isolated-profile/',
    );
  });

  it.each(['', './test', 'test'])('rejects an ambiguous profile path: %s', (value) => {
    expect(() => desktopUserDataRoot('/profiles', value)).toThrow('must be absolute');
  });
});
