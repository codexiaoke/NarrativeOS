import type { MainAgentCharacterDesignContent } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { characterDesignQualityError } from './character-design-quality';

describe('characterDesignQualityError', () => {
  it('accepts a complete connected character package', () => {
    expect(characterDesignQualityError(characterDesign(), 3)).toBeNull();
  });

  it('accepts a two-person drama whose supporting character supplies relationship pressure', () => {
    const design = characterDesign();
    design.characters[1] = { ...design.characters[1]!, role: 'supporting' };
    expect(characterDesignQualityError(design, 3)).toBeNull();
  });

  it('reports every isolated functional character in one rejection', () => {
    const design = characterDesign();
    design.characters.push(
      { ...design.characters[1]!, characterKey: 'clerk', name: '售票阿姨', role: 'supporting' },
      { ...design.characters[1]!, characterKey: 'passenger', name: '老乘客', role: 'supporting' },
    );
    const error = characterDesignQualityError(design, 3);
    expect(error).toContain('售票阿姨、老乘客');
    expect(error).toContain('一次补齐');
  });

  it('accepts sparse state changes and rejects unordered states or unchanged relationships', () => {
    const design = characterDesign();
    expect(
      characterDesignQualityError(
        {
          ...design,
          characters: [
            {
              ...design.characters[0]!,
              episodeStates: design.characters[0]!.episodeStates.slice(1),
            },
            design.characters[1]!,
          ],
        },
        3,
      ),
    ).toBeNull();
    expect(
      characterDesignQualityError(
        {
          ...design,
          characters: [
            {
              ...design.characters[0]!,
              episodeStates: design.characters[0]!.episodeStates.toReversed(),
            },
            design.characters[1]!,
          ],
        },
        3,
      ),
    ).toContain('严格递增');
    expect(
      characterDesignQualityError(
        {
          ...design,
          relationships: [
            {
              ...design.relationships[0]!,
              finalState: design.relationships[0]!.startState,
            },
          ],
        },
        3,
      ),
    ).toContain('可见变化');
  });
});

function characterDesign(): MainAgentCharacterDesignContent {
  return {
    characters: [
      character('daughter', '林遥', 'protagonist'),
      character('father', '林正', 'opponent'),
    ],
    relationships: [
      {
        changes: [{ after: '开始对质', before: '彼此回避', cause: '旧底片显影', episodeNumber: 1 }],
        coreTension: '女儿需要真相，父亲害怕承担责任。',
        finalState: '承认伤害后保持边界，并开始诚实对话。',
        fromCharacterKey: 'father',
        fromWants: '保住女儿对家庭最后的记忆。',
        label: '破裂的父女关系',
        relationshipKey: 'daughter-father',
        startState: '多年疏远且互不信任。',
        toCharacterKey: 'daughter',
        toWants: '要求父亲完整说明旧事。',
        type: 'parent_child',
        withheldTruth: ['父亲曾默许错误指控。'],
      },
    ],
    summary: '围绕真相知情权建立父女对抗，两人的选择逐集改变关系。',
  };
}

function character(
  characterKey: string,
  name: string,
  role: 'opponent' | 'protagonist',
): MainAgentCharacterDesignContent['characters'][number] {
  return {
    aliases: [],
    appearance: {
      everydayStyle: '保留职业习惯的朴素日常穿着。',
      hairAndMakeup: '自然、克制，不做刻意修饰。',
      identityMarkers: ['随身携带旧相片'],
      stablePhysicalTraits: ['长期熬夜留下的疲态'],
    },
    arcDirection: '从用防御代替沟通，转为主动承担选择后果。',
    blindSpot: '以为只要动机是保护，隐瞒就不会伤害别人。',
    bottomLine: '不允许无辜者继续承担错误指控。',
    centralConflict: '追查真相的行动会直接撕开最想保住的家庭关系。',
    characterKey,
    description: `${name}是推动旧底片真相线的核心人物。`,
    desire: '让自己对过去的解释成为唯一可信版本。',
    episodeStates: [1, 2, 3].map((episodeNumber) => ({
      action: `第${String(episodeNumber)}集采取不可撤回的查证行动。`,
      consequence: `第${String(episodeNumber)}集结束后失去一种逃避空间。`,
      episodeNumber,
      knownFacts: [`已确认第${String(episodeNumber)}层底片信息。`],
      mistakenBeliefs: episodeNumber === 3 ? [] : ['仍误判对方的真正动机。'],
      relationshipPosition: `关系进入第${String(episodeNumber)}阶段。`,
      resistance: '本能地坚持旧叙述，拒绝暴露软弱。',
      resources: ['底片线索', '个人记忆'],
      trigger: '新显影内容推翻上一层解释。',
    })),
    externalGoal: '在拆迁前确认最后一卷底片记录的事实。',
    fear: '害怕真相证明自己一直误解最亲近的人。',
    internalNeed: '学会区分理解动机与免除责任。',
    limitations: ['时间只剩三天', '无法单独验证全部旧记录'],
    name,
    personalityTraits: ['敏锐', '克制', '固执'],
    prohibitedBehaviors: ['不能无证据地突然原谅', '不能跳过对质直接和解'],
    resources: ['暗房技术', '旧账本线索'],
    role,
    secrets: ['曾私下保留一张没有交给家人的照片。'],
    speechStyle: '短句、先问证据再谈感受；激动时反而降低音量。',
    storyFunction:
      role === 'protagonist' ? '主动追查并作出最终选择的主角。' : '以隐瞒制造阻力的父亲。',
  };
}
