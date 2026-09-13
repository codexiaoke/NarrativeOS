import { describe, expect, it } from 'vitest';

import { characterImageSourceStatus } from './character-image-targets';

const current = {
  promptId: 'face-prompt',
  promptRevision: 2,
  visualVersionId: 'visual-v4',
  lookId: 'night-look',
};

describe('characterImageSourceStatus', () => {
  it('keeps a reference current when only an unrelated document version changed', () => {
    expect(
      characterImageSourceStatus(
        { ...current, visualVersionId: 'visual-v3' },
        current,
      ),
    ).toBe('current');
  });

  it('invalidates the image when its own prompt or character look changed', () => {
    expect(characterImageSourceStatus({ ...current, promptRevision: 1 }, current)).toBe('outdated');
    expect(characterImageSourceStatus({ ...current, lookId: 'day-look' }, current)).toBe('outdated');
  });
});
