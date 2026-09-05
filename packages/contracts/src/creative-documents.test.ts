import { describe, expect, it } from 'vitest';

import {
  CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL,
  createCreativeDocumentCheckStoryContinuityRequest,
  createCreativeDocumentGetSeriesContextRequest,
  createCreativeDocumentPatchStoryRequest,
  createCreativeDocumentWriteCharactersRequest,
  creativeDocumentPatchStoryRequestSchema,
  characterDocumentContentSchema,
  storyDocumentPatchSchema,
} from './creative-documents';
import { kernelRequestSchema } from './kernel-protocol';
import { PROTOCOL_VERSION } from './protocol';

describe('creative document protocol', () => {
  it('adds versioned series context and continuity queries to the Kernel union', () => {
    const projectId = uuid(1);
    const context = createCreativeDocumentGetSeriesContextRequest(uuid(2), { projectId });
    const continuity = createCreativeDocumentCheckStoryContinuityRequest(uuid(3), {
      projectId,
    });

    expect(kernelRequestSchema.parse(context)).toMatchObject({
      operation: 'creativeDocument.getSeriesContext',
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(kernelRequestSchema.parse(continuity)).toMatchObject({
      operation: 'creativeDocument.checkStoryContinuity',
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL).toBe(
      'narrativeos:creative-document:get-series-context',
    );
  });

  it('requires optimistic-lock identity and a domain-shaped story patch', () => {
    const request = createCreativeDocumentPatchStoryRequest(uuid(4), {
      changeSummary: '只修改第二集的结尾钩子。',
      changes: {
        completeStory: {
          episodeChanges: [
            {
              episodeNumber: 2,
              updates: { closingHook: '门外传来本该失踪的人的脚步声。' },
            },
          ],
        },
        storyCore: { centralConflict: { dilemma: '放下过去，还是让全城继续付出代价。' } },
      },
      documentId: uuid(5),
      expectedCurrentVersionId: uuid(6),
      idempotencyKey: uuid(7),
      modelId: 'mimo-v2.5-pro',
      projectId: uuid(8),
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });

    expect(creativeDocumentPatchStoryRequestSchema.parse(request)).toEqual(request);
    expect(
      storyDocumentPatchSchema.safeParse({
        completeStory: {
          episodeChanges: [{ episodeNumber: 2, unknownField: true, updates: {} }],
        },
      }).success,
    ).toBe(false);
  });

  it('accepts one formal character-and-relationship package as separate version targets', () => {
    const request = createCreativeDocumentWriteCharactersRequest(uuid(9), {
      changeSummary: '建立核心人物与关系。',
      content: characterContent(),
      expectedCharacterVersionId: null,
      expectedRelationshipVersionId: null,
      idempotencyKey: uuid(10),
      modelId: 'mimo-v2.5-pro',
      projectId: uuid(11),
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });

    expect(kernelRequestSchema.parse(request)).toMatchObject({
      operation: 'creativeDocument.writeCharacters',
      payload: {
        content: { characters: [{ characterKey: 'lin' }, { characterKey: 'zhou' }] },
      },
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it('accepts a long-form ensemble larger than twelve characters', () => {
    const seed = characterContent();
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
      relationshipKey: `lin_support_${String(index + 1)}`,
      toCharacterKey: character.characterKey,
    }));
    const request = createCreativeDocumentWriteCharactersRequest(uuid(12), {
      changeSummary: '建立适配长篇项目的分层群像。',
      content: { characters, relationships, summary: '四十位人物按核心、常驻与单元分层。' },
      expectedCharacterVersionId: null,
      expectedRelationshipVersionId: null,
      idempotencyKey: uuid(13),
      modelId: 'mimo-v2.5-pro',
      projectId: uuid(14),
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });

    expect(request.payload.content!.characters).toHaveLength(40);
    expect(request.payload.content!.relationships).toHaveLength(39);
  });

  it('supports a long-form ensemble instead of imposing the old 12-character ceiling', () => {
    const base = characterContent().characters[0]!;
    const characters = Array.from({ length: 47 }, (_, index) => ({
      ...base,
      characterKey: `cast-${String(index + 1)}`,
      name: `人物${String(index + 1)}`,
    }));

    expect(
      characterDocumentContentSchema.safeParse({ characters, summary: '长篇群像人物包。' }).success,
    ).toBe(true);
  });
});

function characterContent() {
  const episodeState = {
    action: '追查停摆真相。',
    consequence: '被迫直面旧日选择。',
    episodeNumber: 1,
    knownFacts: ['全城时钟会同时停摆。'],
    mistakenBeliefs: [],
    relationshipPosition: '彼此戒备。',
    resistance: '不愿相信对方。',
    resources: ['中央钟室钥匙。'],
    trigger: '钟声突然消失。',
  };
  const baseCharacter = {
    aliases: [],
    appearance: {
      everydayStyle: '旧工装。',
      hairAndMakeup: '自然短发。',
      identityMarkers: ['铜制怀表。'],
      stablePhysicalTraits: ['右手有旧伤。'],
    },
    arcDirection: '从逃避走向承担。',
    blindSpot: '把沉默当成保护。',
    bottomLine: '不牺牲无辜者。',
    centralConflict: '真相与亲情不可兼得。',
    description: '守着旧钟表铺的修表师。',
    desire: '留住父亲的记忆。',
    episodeStates: [episodeState],
    externalGoal: '恢复全城时间。',
    fear: '再次失去家人。',
    internalNeed: '承认失去并继续生活。',
    limitations: ['无法独自打开钟室。'],
    personalityTraits: ['克制。'],
    prohibitedBehaviors: ['不会伤害无辜者。'],
    resources: ['修表技术。'],
    secrets: ['父亲制造了停摆。'],
    speechStyle: '句子短，常用钟表作比喻。',
    storyFunction: '推动真相调查并完成最终选择。',
  };
  return {
    characters: [
      { ...baseCharacter, characterKey: 'lin', name: '林钟', role: 'protagonist' as const },
      {
        ...baseCharacter,
        characterKey: 'zhou',
        name: '周岚',
        role: 'opponent' as const,
        storyFunction: '迫使主角在记忆与公共代价之间选择。',
      },
    ],
    relationships: [
      {
        changes: [
          {
            after: '共同承担真相。',
            before: '彼此隐瞒。',
            cause: '主角打开中央钟室。',
            episodeNumber: 1,
          },
        ],
        coreTension: '一人要公开真相，一人要保住记忆。',
        finalState: '共同承担真相。',
        fromCharacterKey: 'lin',
        fromWants: '恢复时间。',
        label: '守钟同盟',
        relationshipKey: 'lin_zhou',
        startState: '彼此隐瞒。',
        toCharacterKey: 'zhou',
        toWants: '保住记忆。',
        type: 'opposition' as const,
        withheldTruth: ['停摆来自父亲的装置。'],
      },
    ],
    summary: '两名守钟人围绕记忆代价形成对抗。',
  };
}

function uuid(value: number): string {
  return `00000000-0000-4000-8000-${value.toString().padStart(12, '0')}`;
}
