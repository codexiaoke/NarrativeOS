import { describe, expect, it } from 'vitest';

import { CORE_CREATIVE_CLASSIFICATION_TERMS } from './core-vocabulary';
import {
  VISUAL_CREATIVE_VOCABULARY_CONTENT_HASH,
  createVisualCreativeVocabularyRelease,
} from './visual-vocabulary';

describe('Visual Creative Vocabulary', () => {
  it('publishes six Production-owned dimensions with stable medium identities', () => {
    const release = createVisualCreativeVocabularyRelease();
    const dimensions = new Set(release.terms.map((term) => term.dimensionId));
    const oldMediumTerms = CORE_CREATIVE_CLASSIFICATION_TERMS.filter(
      (term) => term.dimensionId === 'visual.medium',
    );

    expect(release).toMatchObject({
      contentHash: VISUAL_CREATIVE_VOCABULARY_CONTENT_HASH,
      packageId: 'nos.core.visual',
      version: 1,
      vocabularyReleaseId: 'nos.core.visual:v1',
    });
    expect(dimensions).toEqual(
      new Set([
        'visual.medium',
        'visual.motion_style',
        'visual.palette_mood',
        'visual.realism_level',
        'visual.render_technique',
        'visual.style_family',
      ]),
    );
    expect(release.terms.filter((term) => term.dimensionId === 'visual.medium')).toEqual(
      expect.arrayContaining(oldMediumTerms),
    );
    expect(release.terms.every((term) => term.ownerContext === 'production')).toBe(true);
  });
});
