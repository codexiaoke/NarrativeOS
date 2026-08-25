import { describe, expect, it } from 'vitest';

import {
  CREATIVE_BRIEF_OUTPUT_TOOL,
  validateCreativeBriefCandidate,
} from './creative-brief-output-contract';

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

  it('requires structured decision proposals in every newly generated snapshot', () => {
    expect(CREATIVE_BRIEF_OUTPUT_TOOL.parameters.required).toContain('decisionProposals');
    expect(() => validateCreativeBriefCandidate(completeCandidate())).toThrow();
    expect(
      validateCreativeBriefCandidate({
        ...completeCandidate(),
        decisionProposals: [],
      }).decisionProposals,
    ).toEqual([]);
  });
});

function completeCandidate(): Readonly<Record<string, unknown>> {
  return {
    briefAnalysis: {
      audienceDescription: null,
      avoid: [],
      creativePriorities: [],
      desiredExperience: '让观众逐步理解人物选择。',
      mustKeep: [],
      productionConstraints: [],
      researchQuestions: [],
    },
    creativeSetting: {
      backgroundAndWorld: {
        governingRules: ['世界遵循现实规则。'],
        timeAndPlace: '当代沿海城市。',
        worldPremise: '一座城市的公共记录开始与居民记忆冲突。',
      },
      creativeExpression: {
        pacing: '逐步升级。',
        pointOfView: '主角限制视角。',
        toneAndStyle: '克制写实。',
      },
      logline: '档案员必须在记录消失前证明自己的身份。',
      storyEngine: {
        centralConflict: '调查行为持续触发新的身份删除。',
        direction: '从个人异常追到城市系统。',
        protagonistFocus: '失去社会身份的档案员。',
        stakes: '他会从所有关系中消失。',
      },
      storyOverview: '档案员发现自己的记录被逐项删除并开始追查。',
      thematicDesign: {
        centralTheme: '身份与共同记忆。',
        dramaticQuestion: '没有记录的人如何证明自己。',
        emotionalExperience: '持续不安但保留希望。',
      },
      workingTitle: '失名档案',
    },
    openQuestions: [],
    rationale: '测试完整候选。',
    selection: {
      primaryGenreTermId: null,
      secondaryGenreTermIds: [],
      settingTermIds: [],
      storyEraTermId: 'nos.narrative.era.unspecified',
      toneTermIds: [],
      worldModeTermId: 'nos.narrative.world.unspecified',
    },
    summary: '测试候选。',
  };
}
