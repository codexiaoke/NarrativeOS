import { describe, expect, it } from 'vitest';

import { validateCreativeBriefCandidate } from './creative-brief-output-contract';

describe('Creative Setting output contract', () => {
  it('rejects a generated candidate without a complete creative setting document', () => {
    expect(() =>
      validateCreativeBriefCandidate({
        briefAnalysis: {
          audienceDescription: null,
          avoid: [],
          creativePriorities: [],
          desiredExperience: '保持悬念并逐步建立人物处境。',
          mustKeep: [],
          productionConstraints: [],
          researchQuestions: [],
        },
        openQuestions: [],
        rationale: '只有分析和分类，缺少完整作品设定。',
        selection: {
          primaryGenreTermId: null,
          secondaryGenreTermIds: [],
          settingTermIds: [],
          storyEraTermId: 'nos.narrative.era.unspecified',
          toneTermIds: [],
          worldModeTermId: 'nos.narrative.world.unspecified',
        },
        summary: '不完整候选',
      }),
    ).toThrow();
  });
});
