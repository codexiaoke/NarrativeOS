// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest';

import { readSessionProjectBinding, writeSessionProjectBinding } from './session-project-bindings';

describe('session project bindings', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('persists, replaces, and clears a session project binding', () => {
    writeSessionProjectBinding(window.localStorage, 'story-1', 'project-a');
    expect(readSessionProjectBinding(window.localStorage, 'story-1')).toBe('project-a');

    writeSessionProjectBinding(window.localStorage, 'story-1', 'project-b');
    expect(readSessionProjectBinding(window.localStorage, 'story-1')).toBe('project-b');

    writeSessionProjectBinding(window.localStorage, 'story-1', null);
    expect(readSessionProjectBinding(window.localStorage, 'story-1')).toBeNull();
  });

  it('ignores malformed storage instead of inventing a project relationship', () => {
    window.localStorage.setItem('narrativeos.ui.session-project-bindings', '{broken');
    expect(readSessionProjectBinding(window.localStorage, 'story-1')).toBeNull();
  });

  it('keeps the UI usable when local storage is unavailable', () => {
    expect(
      readSessionProjectBinding(
        {
          getItem: () => {
            throw new Error('blocked');
          },
        },
        'story-1',
      ),
    ).toBeNull();
    expect(() =>
      writeSessionProjectBinding(
        {
          getItem: () => null,
          setItem: () => {
            throw new Error('blocked');
          },
        },
        'story-1',
        'project-a',
      ),
    ).not.toThrow();
  });
});
