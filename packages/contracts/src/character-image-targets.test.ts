import { describe, expect, it } from 'vitest';

import { characterImageRoleMatches, characterImageSourceStatus } from './character-image-targets';
import type { CharacterVisualCreativeDocument } from './character-visuals';

const current = {
  promptId: 'face-prompt',
  promptRevision: 2,
  visualVersionId: 'visual-v4',
  lookId: 'night-look',
};

describe('characterImageSourceStatus', () => {
  it('keeps a reference current when only an unrelated document version changed', () => {
    expect(characterImageSourceStatus({ ...current, visualVersionId: 'visual-v3' }, current)).toBe(
      'current',
    );
  });

  it('invalidates the image when its own prompt or character look changed', () => {
    expect(characterImageSourceStatus({ ...current, promptRevision: 1 }, current)).toBe('outdated');
    expect(characterImageSourceStatus({ ...current, lookId: 'day-look' }, current)).toBe(
      'outdated',
    );
  });
});

describe('characterImageRoleMatches', () => {
  it('accepts an unambiguous consumer-facing asset name', () => {
    const prompt = {
      assetKind: 'costume_reference',
      view: 'costume_reference',
    } as CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number];
    expect(characterImageRoleMatches('服装拆解图', prompt, '周扬')).toBe(true);
    expect(characterImageRoleMatches('周扬服装拆解图', prompt, '周扬')).toBe(true);
    expect(characterImageRoleMatches('动作表', prompt, '周扬')).toBe(false);
  });
});
