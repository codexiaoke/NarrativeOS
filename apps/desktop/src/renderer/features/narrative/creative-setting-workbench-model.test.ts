import { describe, expect, it } from 'vitest';

import { classificationSelectionTags } from './creative-setting-workbench-model';

describe('classificationSelectionTags', () => {
  it('keeps stable term identities when different dimensions use the same visible label', () => {
    const tags = classificationSelectionTags(
      [
        { label: '近未来', termId: 'nos.narrative.era.near_future' },
        { label: '科幻世界', termId: 'nos.narrative.world.science_fiction' },
        { label: '治愈', termId: 'nos.narrative.genre.healing' },
        { label: '治愈', termId: 'nos.narrative.tone.healing' },
      ],
      {
        primaryGenreTermId: 'nos.narrative.genre.healing',
        secondaryGenreTermIds: [],
        settingTermIds: [],
        storyEraTermId: 'nos.narrative.era.near_future',
        toneTermIds: ['nos.narrative.tone.healing'],
        worldModeTermId: 'nos.narrative.world.science_fiction',
      },
    );

    expect(tags.filter(({ label }) => label === '治愈')).toEqual([
      { id: 'nos.narrative.genre.healing', label: '治愈' },
      { id: 'nos.narrative.tone.healing', label: '治愈' },
    ]);
    expect(new Set(tags.map(({ id }) => id)).size).toBe(tags.length);
  });
});
