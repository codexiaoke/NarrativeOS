import { describe, expect, it } from 'vitest';

import { readComposerSubmitShortcut, writeComposerSubmitShortcut } from './preferences';

describe('composer preferences', () => {
  it('defaults safely when stored input is missing or malformed', () => {
    expect(readComposerSubmitShortcut({ getItem: () => null })).toBe('enter');
    expect(readComposerSubmitShortcut({ getItem: () => '{broken' })).toBe('enter');
    expect(
      readComposerSubmitShortcut({
        getItem: () => JSON.stringify({ submitShortcut: 'unsupported', version: 1 }),
      }),
    ).toBe('enter');
  });

  it('writes and reads the versioned shortcut preference', () => {
    let stored: string | null = null;
    writeComposerSubmitShortcut(
      {
        setItem: (_key, value) => {
          stored = value;
        },
      },
      'mod-enter',
    );
    expect(readComposerSubmitShortcut({ getItem: () => stored })).toBe('mod-enter');
  });
});
