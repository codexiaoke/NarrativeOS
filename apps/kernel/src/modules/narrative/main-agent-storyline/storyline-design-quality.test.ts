import type {
  MainAgentCharacterDesignContent,
  MainAgentStorylineDesignContent,
} from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { storylineDesignQualityError } from './storyline-design-quality';

describe('storylineDesignQualityError', () => {
  it('accepts an episode-complete forward causal chain', () => {
    expect(storylineDesignQualityError(storyline(), characters(), 3)).toBeNull();
  });

  it('rejects missing causes, missing decisions, and premature episode hooks', () => {
    const design = storyline();
    expect(
      storylineDesignQualityError(
        {
          ...design,
          events: design.events.map((event) =>
            event.eventKey === 'e1b' ? { ...event, predecessorEventKeys: [] } : event,
          ),
        },
        characters(),
        3,
      ),
    ).toContain('直接前因');
    expect(
      storylineDesignQualityError(
        {
          ...design,
          events: design.events.map((event) =>
            event.episodeNumber >= 2
              ? {
                  ...event,
                  stateChanges: event.stateChanges.map((change) => ({
                    ...change,
                    kind: 'information' as const,
                  })),
                }
              : event,
          ),
        },
        characters(),
        3,
      ),
    ).toBe('第 2 集必须改变至少一个人物决定；第 3 集必须改变至少一个人物决定。');
    expect(
      storylineDesignQualityError(
        {
          ...design,
          events: design.events.map((event) =>
            event.eventKey === 'e1a' ? { ...event, episodeEndHook: '过早钩子' } : event,
          ),
        },
        characters(),
        3,
      ),
    ).toContain('只有最后一个事件');
  });
});

function storyline(): MainAgentStorylineDesignContent {
  return {
    events: [1, 2, 3].flatMap((episodeNumber) =>
      [1, 2].map((sequenceInEpisode) => {
        const ordinal = (episodeNumber - 1) * 2 + sequenceInEpisode;
        return {
          action: `林遥执行第${String(ordinal)}次查证行动。`,
          episodeEndHook: sequenceInEpisode === 2 ? `第${String(episodeNumber)}集状态锁定。` : null,
          episodeNumber,
          eventKey: `e${String(episodeNumber)}${sequenceInEpisode === 1 ? 'a' : 'b'}`,
          eventType: sequenceInEpisode === 1 ? ('discovery' as const) : ('decision' as const),
          knowledgeChange: {
            audienceLearns: [`观众确认第${String(ordinal)}层事实。`],
            characterUpdates: [
              {
                characterKey: 'daughter',
                discardsBeliefs: [],
                learns: [`确认第${String(ordinal)}层事实。`],
              },
            ],
            withheld: [],
          },
          objective: '确认底片与账本的对应关系。',
          outcome: `旧解释的第${String(ordinal)}个漏洞被固定为证据。`,
          participants: [
            { characterKey: 'daughter', role: 'actor' as const },
            { characterKey: 'father', role: 'affected' as const },
          ],
          predecessorEventKeys: ordinal === 1 ? [] : [eventKey(ordinal - 1)],
          sequenceInEpisode,
          stakes: '错误判断会让证据永久失效。',
          stateChanges: [
            {
              after: `决定推进第${String(ordinal)}层查证。`,
              before: ordinal === 1 ? null : `仍停留在第${String(ordinal - 1)}层判断。`,
              kind: 'decision' as const,
            },
          ],
          title: `第${String(ordinal)}个因果节点`,
          trigger: '上一证据产生了可验证的新矛盾。',
          turn: '父亲的解释与编号记录不一致。',
        };
      }),
    ),
    summary: '六个事件把三集的查证、选择与关系变化连成单向因果链。',
  };
}

function eventKey(ordinal: number): string {
  const episodeNumber = Math.ceil(ordinal / 2);
  return `e${String(episodeNumber)}${ordinal % 2 === 1 ? 'a' : 'b'}`;
}

function characters(): MainAgentCharacterDesignContent {
  const character = (
    characterKey: string,
    name: string,
    role: 'opponent' | 'protagonist',
  ): MainAgentCharacterDesignContent['characters'][number] => ({
    aliases: [],
    appearance: {
      everydayStyle: '朴素日常穿着。',
      hairAndMakeup: '自然状态。',
      identityMarkers: ['旧照片'],
      stablePhysicalTraits: ['疲态'],
    },
    arcDirection: '从回避走向承担。',
    blindSpot: '把沉默当成保护。',
    bottomLine: '不让无辜者承担错误。',
    centralConflict: '真相会撕裂关系。',
    characterKey,
    description: `${name}是核心人物。`,
    desire: '维持自己的解释。',
    episodeStates: [1, 2, 3].map((episodeNumber) => ({
      action: '采取查证行动。',
      consequence: '失去逃避空间。',
      episodeNumber,
      knownFacts: ['当前事实'],
      mistakenBeliefs: [],
      relationshipPosition: '持续对抗。',
      resistance: '坚持旧叙述。',
      resources: ['记录'],
      trigger: '新证据出现。',
    })),
    externalGoal: '确认事实。',
    fear: '面对责任。',
    internalNeed: '区分动机与责任。',
    limitations: ['时间有限'],
    name,
    personalityTraits: ['克制'],
    prohibitedBehaviors: ['突然原谅'],
    resources: ['查证能力'],
    role,
    secrets: [],
    speechStyle: '短句。',
    storyFunction: '推动真相与关系选择。',
  });
  return {
    characters: [
      character('daughter', '林遥', 'protagonist'),
      character('father', '林正', 'opponent'),
    ],
    relationships: [
      {
        changes: [{ after: '开始对质', before: '彼此回避', cause: '证据出现', episodeNumber: 1 }],
        coreTension: '真相与逃避冲突。',
        finalState: '承认伤害并保持边界。',
        fromCharacterKey: 'father',
        fromWants: '继续隐瞒。',
        label: '父女关系',
        relationshipKey: 'father-daughter',
        startState: '互不信任。',
        toCharacterKey: 'daughter',
        toWants: '查明真相。',
        type: 'parent_child',
        withheldTruth: [],
      },
    ],
    summary: '父女围绕事实形成对抗。',
  };
}
