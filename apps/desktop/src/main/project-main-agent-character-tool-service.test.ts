import {
  mainAgentCharacterDesignContentSchema,
  type MainAgentCharacterDesignContent,
} from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { FLAT_CHARACTER_TOOLS } from './flat-character-tools';
import { ProjectAgentToolError } from './project-agent-query-service';
import {
  characterSaveDesignArgumentsSchema,
  characterReviseDesignArgumentsSchema,
  mergeCharacterDesignContent,
  normalizeCharacterDesignContent,
} from './project-main-agent-character-tool-service';

describe('flat character edits', () => {
  const command = (name: string, fields: Record<string, unknown>) => {
    const tool = FLAT_CHARACTER_TOOLS.find((item) => item.name === `characters.${name}`)!;
    return tool.assemble({ changeKey: 'test-edit', instruction: '测试局部编辑', ...fields })
      .changes;
  };

  it('changes one appearance field without erasing the remaining profile or appearance', () => {
    const current = characterDesign();
    const characterKey = current.characters[1]!.characterKey;
    const next = mergeCharacterDesignContent(current, {
      changeKey: 'hair',
      instruction: '修改发型',
      ...command('update_character', { characterKey, hairAndMakeup: '扎起头发' }),
    });
    expect(next.characters[1]).toEqual({
      ...current.characters[1],
      appearance: { ...current.characters[1]!.appearance, hairAndMakeup: '扎起头发' },
    });
    expect(next.characters[0]).toEqual(current.characters[0]);
    expect(next.relationships).toEqual(current.relationships);
  });

  it('rejects nested updates, object lists, empty edits and encoded object payloads', () => {
    const characterKey = characterDesign().characters[1]!.characterKey;
    for (const fields of [
      { characterKey },
      { characterKey, appearance: { hairAndMakeup: '短发' } },
      { characterKey, updates: '{"hairAndMakeup":"短发"}' },
      { characterKey, identityMarkers: [{ text: '旧表' }] },
      { characterKey, 'appearance.hairAndMakeup': '短发' },
    ])
      expect(() => command('update_character', fields)).toThrow();
  });

  it('removes an added character and its links while preserving the original design', () => {
    const current = characterDesign();
    const added = {
      ...current.characters[1]!,
      characterKey: 'clerk',
      name: '售票阿姨',
      role: 'supporting' as const,
    };
    const edge = {
      ...current.relationships[0]!,
      relationshipKey: 'daughter-clerk',
      toCharacterKey: 'clerk',
    };
    const expanded = mergeCharacterDesignContent(
      current,
      characterReviseDesignArgumentsSchema.parse({
        changeKey: 'add',
        instruction: '新增',
        addedCharacters: [added],
        addedRelationships: [edge],
      }),
    );
    const restored = mergeCharacterDesignContent(expanded, {
      changeKey: 'remove',
      instruction: '删除',
      ...command('remove_character', { characterKey: 'clerk' }),
    });
    expect(restored).toEqual(current);
    expect(() =>
      mergeCharacterDesignContent(current, {
        changeKey: 'missing',
        instruction: '删除',
        ...command('remove_character', { characterKey: 'missing' }),
      }),
    ).toThrow('不存在');
    expect(() =>
      mergeCharacterDesignContent(
        expanded,
        characterReviseDesignArgumentsSchema.parse({
          changeKey: 'conflict',
          instruction: '冲突',
          removedCharacterKeys: ['clerk'],
          characters: [{ characterKey: 'clerk', updates: { name: '改名' } }],
        }),
      ),
    ).toThrow('同时删除和修改');
  });

  it('edits a relationship change and preserves other episodes', () => {
    const current = characterDesign();
    const edge = current.relationships[0]!;
    const original = edge.changes[0]!;
    const next = mergeCharacterDesignContent(current, {
      changeKey: 'relationship',
      instruction: '修改关系变化',
      ...command('set_relationship_change', {
        relationshipKey: edge.relationshipKey,
        ...original,
        after: '双方重新建立信任',
      }),
    });
    expect(next.relationships[0]!.changes[0]).toEqual({ ...original, after: '双方重新建立信任' });
    expect(next.relationships[0]!.changes.slice(1)).toEqual(edge.changes.slice(1));
    expect(next.characters).toEqual(current.characters);
  });
});

describe('mergeCharacterDesignContent', () => {
  it('只提交新增人物和关系，原档案、关系与总纲保持不变', () => {
    const current = characterDesign();
    const added = {
      ...current.characters[1]!,
      characterKey: 'clerk',
      name: '售票阿姨',
      role: 'supporting',
    };
    const relationship = {
      ...current.relationships[0]!,
      relationshipKey: 'daughter-clerk',
      toCharacterKey: 'clerk',
    };
    const revision = characterReviseDesignArgumentsSchema.parse({
      changeKey: 'add-clerk',
      instruction: '加一位售票阿姨。',
      addedCharacters: [added],
      addedRelationships: [relationship],
    });
    const merged = mergeCharacterDesignContent(current, revision);
    expect(merged.characters.slice(0, 2)).toEqual(current.characters);
    expect(merged.relationships.slice(0, 1)).toEqual(current.relationships);
    expect(merged.characters[2]).toEqual(added);
    expect(merged.relationships[1]).toEqual(relationship);
    expect(merged.summary).toBe(current.summary);
    expect(current.characters).toHaveLength(2);
    expect(() => mergeCharacterDesignContent(merged, revision)).toThrow('已存在');
  });

  it('拒绝新增的重复键、重复姓名和不完整功能性人物', () => {
    const current = characterDesign();
    const input = {
      changeKey: 'add-clerk',
      instruction: '加一位人物。',
      addedCharacters: [current.characters[1]],
    };
    expect(() =>
      mergeCharacterDesignContent(current, characterReviseDesignArgumentsSchema.parse(input)),
    ).toThrow('已存在');
    expect(() =>
      mergeCharacterDesignContent(
        current,
        characterReviseDesignArgumentsSchema.parse({
          ...input,
          addedCharacters: [{ ...current.characters[1], characterKey: 'other' }],
        }),
      ),
    ).toThrow('已存在');
    expect(() =>
      characterReviseDesignArgumentsSchema.parse({
        ...input,
        addedCharacters: [current.characters[1], current.characters[1]],
      }),
    ).toThrow();
    expect(() =>
      characterReviseDesignArgumentsSchema.parse({
        ...input,
        addedCharacters: [{ ...current.characters[1], centralConflict: '' }],
      }),
    ).toThrow();
    expect(() =>
      mergeCharacterDesignContent(
        current,
        characterReviseDesignArgumentsSchema.parse({
          changeKey: 'add-edge',
          instruction: '加关系。',
          addedRelationships: current.relationships,
        }),
      ),
    ).toThrow('已存在');
  });

  it('完整保存保留长篇稀疏状态的真实集号', () => {
    const current = characterDesign();
    current.characters[0]!.episodeStates = [
      current.characters[0]!.episodeStates[0]!,
      current.characters[0]!.episodeStates[2]!,
    ];
    expect(
      normalizeCharacterDesignContent(current).characters[0]?.episodeStates.map(
        (state) => state.episodeNumber,
      ),
    ).toEqual([1, 3]);
  });
  it('允许长篇项目一次保存超过十二位人物', () => {
    const seed = characterDesign();
    const supportingTemplate = seed.characters[1]!;
    const characters = [
      seed.characters[0]!,
      ...Array.from({ length: 39 }, (_, index) => ({
        ...supportingTemplate,
        characterKey: `support_${String(index + 1)}`,
        name: `阶段人物${String(index + 1)}`,
      })),
    ];
    const relationships = characters.slice(1).map((character, index) => ({
      ...seed.relationships[0]!,
      relationshipKey: `daughter_support_${String(index + 1)}`,
      toCharacterKey: character.characterKey,
    }));

    const parsed = characterSaveDesignArgumentsSchema.parse({
      ...seed,
      changeKey: 'long-form-ensemble',
      characters,
      instruction: '保存适配长篇项目的分层群像。',
      relationships,
    });

    expect(parsed.characters).toHaveLength(40);
    expect(parsed.relationships).toHaveLength(39);
  });

  it('只合并 AI 提交的人物、单集状态与关系变化', () => {
    const current = characterDesign();
    const revision = characterReviseDesignArgumentsSchema.parse({
      changeKey: 'character-dialogue-v2',
      characters: [
        {
          characterKey: 'daughter',
          updates: { speechStyle: '只问事实，不替别人下结论。' },
        },
      ],
      episodeStates: [
        {
          characterKey: 'daughter',
          episodeNumber: 3,
          updates: { action: '先沉默，再拨通弟弟的电话。' },
        },
      ],
      instruction: '让林遥说话更克制，同时纠正补偿债务方向。',
      relationships: [
        {
          relationshipKey: 'daughter-father',
          changes: [
            {
              after: '克制地要求事实',
              before: '仍保持表面客气',
              cause: '发现关键证据',
              episodeNumber: 2,
            },
          ],
          updates: {
            fromCharacterKey: 'father',
            fromWants: '要求对方承认并补偿欠下的损失。',
            toCharacterKey: 'daughter',
            toWants: '向被伤害的人完成补偿。',
            type: 'debt',
          },
        },
      ],
    });

    const merged = mergeCharacterDesignContent(current, revision);

    expect(merged.characters[0]).toMatchObject({
      name: '林遥',
      speechStyle: '只问事实，不替别人下结论。',
    });
    expect(merged.characters[0]?.episodeStates[1]).toEqual(current.characters[0]?.episodeStates[1]);
    expect(merged.characters[0]?.episodeStates[2]).toMatchObject({
      action: '先沉默，再拨通弟弟的电话。',
      episodeNumber: 3,
      knownFacts: ['已确认第3层信息。'],
    });
    expect(merged.characters[1]).toEqual(current.characters[1]);
    expect(merged.relationships[0]).toMatchObject({
      fromCharacterKey: 'father',
      relationshipKey: 'daughter-father',
      toCharacterKey: 'daughter',
      type: 'debt',
    });
    expect(merged.relationships[0]?.changes).toEqual([
      current.relationships[0]?.changes[0],
      {
        after: '克制地要求事实',
        before: '仍保持表面客气',
        cause: '发现关键证据',
        episodeNumber: 2,
      },
      current.relationships[0]?.changes[2],
    ]);
    expect(merged.summary).toBe(current.summary);
  });

  it('忽略模型多传的空人物占位并继续合并有效分集修改', () => {
    const current = characterDesign();
    const revision = characterReviseDesignArgumentsSchema.parse({
      changeKey: 'episode-action-with-placeholder',
      characters: [{ characterKey: 'daughter', updates: {} }],
      episodeStates: [
        {
          characterKey: 'daughter',
          episodeNumber: 3,
          updates: { action: '带着下架记录当面道歉。' },
        },
      ],
      instruction: '只修改第三集行动。',
    });

    expect(revision.characters).toEqual([]);
    expect(
      mergeCharacterDesignContent(current, revision).characters[0]?.episodeStates[2],
    ).toMatchObject({ action: '带着下架记录当面道歉。' });
  });

  it('空人物占位不能单独构成一次修改', () => {
    expect(() =>
      characterReviseDesignArgumentsSchema.parse({
        changeKey: 'empty-character-placeholder',
        characters: [{ characterKey: 'daughter', updates: {} }],
        instruction: '没有实际修改。',
      }),
    ).toThrow();
  });

  it('拒绝修改不存在的人物、关系或分集状态', () => {
    const current = characterDesign();
    const missingCharacter = characterReviseDesignArgumentsSchema.parse({
      changeKey: 'missing-character',
      characters: [{ characterKey: 'stranger', updates: { speechStyle: '沉默。' } }],
      instruction: '修改不存在的人物。',
    });
    expect(() => mergeCharacterDesignContent(current, missingCharacter)).toThrowError(
      ProjectAgentToolError,
    );

    const missingRelationship = characterReviseDesignArgumentsSchema.parse({
      changeKey: 'missing-relationship',
      instruction: '修改不存在的关系。',
      relationships: [{ relationshipKey: 'missing', updates: { finalState: '彻底断联。' } }],
    });
    expect(() => mergeCharacterDesignContent(current, missingRelationship)).toThrowError(
      ProjectAgentToolError,
    );

    const missingEpisode = characterReviseDesignArgumentsSchema.parse({
      changeKey: 'missing-episode',
      episodeStates: [
        {
          characterKey: 'daughter',
          episodeNumber: 4,
          updates: { action: '不应发生。' },
        },
      ],
      instruction: '修改不存在的分集状态。',
    });
    expect(() => mergeCharacterDesignContent(current, missingEpisode)).toThrowError(
      ProjectAgentToolError,
    );
  });

  it('允许按集号补回关系变化并保持时间顺序', () => {
    const current = characterDesign();
    current.relationships[0]!.changes = [current.relationships[0]!.changes[1]!];
    const revision = characterReviseDesignArgumentsSchema.parse({
      changeKey: 'restore-relationship-episodes',
      instruction: '补回第1集和第3集关系变化。',
      relationships: [
        {
          changes: [
            {
              after: '开始对质',
              before: '彼此回避',
              cause: '新证据出现',
              episodeNumber: 1,
            },
            {
              after: '明确边界后开始诚实对话。',
              before: '关系进入克制对质。',
              cause: '全部事实公开',
              episodeNumber: 3,
            },
          ],
          relationshipKey: 'daughter-father',
        },
      ],
    });

    const merged = mergeCharacterDesignContent(current, revision);

    expect(merged.relationships[0]?.changes.map((change) => change.episodeNumber)).toEqual([
      1, 2, 3,
    ]);
    expect(merged.relationships[0]?.changes[1]).toEqual(current.relationships[0]?.changes[0]);
  });

  it('拒绝重复修改同一人物、关系或分集状态', () => {
    expect(() =>
      characterReviseDesignArgumentsSchema.parse({
        changeKey: 'duplicate-character',
        characters: [
          { characterKey: 'daughter', updates: { speechStyle: '先问证据。' } },
          { characterKey: 'daughter', updates: { speechStyle: '再说感受。' } },
        ],
        instruction: '重复修改。',
      }),
    ).toThrow();
    expect(() =>
      characterReviseDesignArgumentsSchema.parse({
        changeKey: 'duplicate-relationship-episode',
        instruction: '重复修改关系分集变化。',
        relationships: [
          {
            changes: [
              {
                after: '第一版结果。',
                before: '原状态。',
                cause: '第一版原因。',
                episodeNumber: 2,
              },
              {
                after: '第二版结果。',
                before: '原状态。',
                cause: '第二版原因。',
                episodeNumber: 2,
              },
            ],
            relationshipKey: 'daughter-father',
          },
        ],
      }),
    ).toThrow();
    expect(() =>
      characterReviseDesignArgumentsSchema.parse({
        changeKey: 'duplicate-episode',
        episodeStates: [
          {
            characterKey: 'daughter',
            episodeNumber: 2,
            updates: { action: '第一版行动。' },
          },
          {
            characterKey: 'daughter',
            episodeNumber: 2,
            updates: { action: '第二版行动。' },
          },
        ],
        instruction: '重复修改。',
      }),
    ).toThrow();
  });
});

function characterDesign(): MainAgentCharacterDesignContent {
  const character = (characterKey: string, name: string, role: 'opponent' | 'protagonist') => ({
    aliases: [],
    appearance: {
      everydayStyle: '简洁实用的日常穿着。',
      hairAndMakeup: '自然克制的日常状态。',
      identityMarkers: ['随身携带旧照片'],
      stablePhysicalTraits: ['长期睡眠不足的疲态'],
    },
    arcDirection: '从回避对质走向承担自己的选择。',
    blindSpot: '把沉默当成不会伤害别人的保护。',
    bottomLine: '不让无辜者继续承担错误。',
    centralConflict: '追查真相会撕裂最想保住的关系。',
    characterKey,
    description: `${name}是家庭真相线的核心人物。`,
    desire: '让自己对过去的解释成为唯一版本。',
    episodeStates: [1, 2, 3].map((episodeNumber) => ({
      action: `第${String(episodeNumber)}集采取一次不可撤回的查证行动。`,
      consequence: `第${String(episodeNumber)}集结束后失去一种逃避空间。`,
      episodeNumber,
      knownFacts: [`已确认第${String(episodeNumber)}层信息。`],
      mistakenBeliefs: episodeNumber === 3 ? [] : ['仍误判对方的真正动机。'],
      relationshipPosition: `关系进入第${String(episodeNumber)}阶段。`,
      resistance: '坚持旧叙述，拒绝暴露软弱。',
      resources: ['已持有的线索', '个人记忆'],
      trigger: '新证据推翻上一层解释。',
    })),
    externalGoal: '在时限前确认全部事实。',
    fear: '害怕真相证明自己一直误解亲近的人。',
    internalNeed: '学会区分理解动机与免除责任。',
    limitations: ['时间有限', '无法独自验证全部记录'],
    name,
    personalityTraits: ['敏锐', '克制', '固执'],
    prohibitedBehaviors: ['不能无证据地突然原谅'],
    resources: ['查证能力', '旧记录'],
    role,
    secrets: ['曾私下保留一份没有交出的证据。'],
    speechStyle: '短句，先问证据再谈感受。',
    storyFunction: role === 'protagonist' ? '主动追查并作出最终选择。' : '用隐瞒制造持续阻力。',
  });
  return mainAgentCharacterDesignContentSchema.parse({
    characters: [
      character('daughter', '林遥', 'protagonist'),
      character('father', '林正', 'opponent'),
    ],
    relationships: [
      {
        changes: [
          {
            after: '开始对质',
            before: '彼此回避',
            cause: '新证据出现',
            episodeNumber: 1,
          },
          {
            after: '关系进入克制对质。',
            before: '开始对质',
            cause: '关键证据出现',
            episodeNumber: 2,
          },
          {
            after: '明确边界后开始诚实对话。',
            before: '关系进入克制对质。',
            cause: '全部事实公开',
            episodeNumber: 3,
          },
        ],
        coreTension: '主角要真相，对手害怕承担责任。',
        finalState: '承认伤害后保持边界并开始诚实对话。',
        fromCharacterKey: 'daughter',
        fromWants: '要求对方完整说明旧事。',
        label: '破裂的家庭关系',
        relationshipKey: 'daughter-father',
        startState: '多年疏远且互不信任。',
        toCharacterKey: 'father',
        toWants: '保住对方对家庭最后的记忆。',
        type: 'opposition',
        withheldTruth: ['对手曾默许错误指控。'],
      },
    ],
    summary: '围绕真相知情权建立两人的对抗引擎。',
  });
}
