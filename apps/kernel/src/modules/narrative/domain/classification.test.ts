import { describe, expect, it } from 'vitest';

import { CORE_CREATIVE_CLASSIFICATION_TERMS } from '../../../platform/creative-classification/core-vocabulary';
import {
  assessClassificationChanges,
  createClassificationChanges,
  normalizeNarrativeClassificationSelection,
} from './classification';

const ancientFantasy = {
  primaryGenreTermId: 'nos.narrative.genre.political_intrigue',
  secondaryGenreTermIds: ['nos.narrative.genre.romance', 'nos.narrative.genre.suspense'],
  settingTermIds: ['nos.narrative.setting.palace', 'nos.narrative.setting.jianghu'],
  storyEraTermId: 'nos.narrative.era.ancient',
  toneTermIds: ['nos.narrative.tone.restrained'],
  worldModeTermId: 'nos.narrative.world.fantasy_world',
};

describe('Narrative classification rules', () => {
  it('validates dimensions and creates scoped impacts', () => {
    const normalized = normalizeNarrativeClassificationSelection(
      ancientFantasy,
      CORE_CREATIVE_CLASSIFICATION_TERMS,
    );
    const changes = createClassificationChanges(null, normalized);
    const impacts = assessClassificationChanges(changes);

    expect(changes.map((change) => change.dimensionId)).toEqual([
      'narrative.story_era',
      'narrative.world_mode',
      'narrative.genre',
      'narrative.setting',
      'narrative.tone',
    ]);
    expect(impacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ area: 'story-baseline', severity: 'review' }),
        expect.objectContaining({ area: 'music-and-tone', severity: 'advisory' }),
      ]),
    );
  });

  it('rejects a visual or cross-dimension Term in Narrative fields', () => {
    expect(() =>
      normalizeNarrativeClassificationSelection(
        { ...ancientFantasy, storyEraTermId: 'nos.visual.medium.two_d_animation' },
        CORE_CREATIVE_CLASSIFICATION_TERMS,
      ),
    ).toThrow(/another dimension/u);
    expect(() =>
      normalizeNarrativeClassificationSelection(
        {
          ...ancientFantasy,
          primaryGenreTermId: 'nos.narrative.genre.suspense',
          secondaryGenreTermIds: ['nos.narrative.genre.suspense'],
        },
        CORE_CREATIVE_CLASSIFICATION_TERMS,
      ),
    ).toThrow(/Primary Genre/u);
  });

  it('does not create changes when only multi-select ordering differs', () => {
    const normalized = normalizeNarrativeClassificationSelection(
      ancientFantasy,
      CORE_CREATIVE_CLASSIFICATION_TERMS,
    );
    expect(
      createClassificationChanges(
        { ...normalized, settingTermIds: [...normalized.settingTermIds].reverse() },
        normalized,
      ),
    ).toEqual([]);
  });
});
