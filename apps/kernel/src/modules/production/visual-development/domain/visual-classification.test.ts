import { describe, expect, it } from 'vitest';

import { VISUAL_CREATIVE_CLASSIFICATION_TERMS } from '../../../../platform/creative-classification/visual-vocabulary';
import {
  assessVisualClassificationChanges,
  createVisualClassificationChanges,
  normalizeVisualClassificationSelection,
} from './visual-classification';

const classification = {
  motionStyleTermIds: ['nos.visual.motion.limited_animation'],
  paletteMoodTermIds: ['nos.visual.palette.cool', 'nos.visual.palette.muted'],
  realismLevelTermId: 'nos.visual.realism.stylized',
  renderTechniqueTermIds: ['nos.visual.render.cel_shaded'],
  styleFamilyTermIds: ['nos.visual.style.anime_inspired'],
  visualMediumTermId: 'nos.visual.medium.two_d_animation',
};

describe('Visual Classification domain rules', () => {
  it('normalizes six orthogonal dimensions and scopes impacts', () => {
    const normalized = normalizeVisualClassificationSelection(
      classification,
      VISUAL_CREATIVE_CLASSIFICATION_TERMS,
    );
    const changes = createVisualClassificationChanges(null, normalized);
    const impacts = assessVisualClassificationChanges(changes);

    expect(changes.map((item) => item.dimensionId)).toEqual([
      'visual.medium',
      'visual.style_family',
      'visual.render_technique',
      'visual.motion_style',
      'visual.realism_level',
      'visual.palette_mood',
    ]);
    expect(impacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ area: 'visual-bible', severity: 'review' }),
        expect.objectContaining({ area: 'storyboard', severity: 'review' }),
        expect.objectContaining({ area: 'workflows', severity: 'review' }),
      ]),
    );
  });

  it('records only Palette Mood when no other dimension changes', () => {
    const normalized = normalizeVisualClassificationSelection(
      classification,
      VISUAL_CREATIVE_CLASSIFICATION_TERMS,
    );
    const next = normalizeVisualClassificationSelection(
      { ...classification, paletteMoodTermIds: ['nos.visual.palette.warm'] },
      VISUAL_CREATIVE_CLASSIFICATION_TERMS,
    );
    const changes = createVisualClassificationChanges(normalized, next);

    expect(changes).toEqual([
      {
        dimensionId: 'visual.palette_mood',
        newTermIds: ['nos.visual.palette.warm'],
        oldTermIds: ['nos.visual.palette.cool', 'nos.visual.palette.muted'],
      },
    ]);
    expect(assessVisualClassificationChanges(changes)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ area: 'visual-bible', severity: 'advisory' }),
      ]),
    );
  });

  it('rejects cross-dimension and duplicate Terms', () => {
    expect(() =>
      normalizeVisualClassificationSelection(
        { ...classification, visualMediumTermId: 'nos.visual.style.anime_inspired' },
        VISUAL_CREATIVE_CLASSIFICATION_TERMS,
      ),
    ).toThrow(/another dimension/u);
    expect(() =>
      normalizeVisualClassificationSelection(
        {
          ...classification,
          styleFamilyTermIds: [
            'nos.visual.style.anime_inspired',
            'nos.visual.style.anime_inspired',
          ],
        },
        VISUAL_CREATIVE_CLASSIFICATION_TERMS,
      ),
    ).toThrow(/duplicate/u);
  });
});
