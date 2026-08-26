import { describe, expect, it } from 'vitest';

import {
  storyStageAgentWorkspaceSchema,
  type StoryAssertion,
  type StoryEntityVersion,
} from '@narrativeos/contracts';

import { projectWorldWorkbench } from './world-workbench-model';

const entityId = '11111111-1111-4111-8111-111111111111';
const entityVersionId = '22222222-2222-4222-8222-222222222222';
const assertionId = '33333333-3333-4333-8333-333333333333';

describe('projectWorldWorkbench', () => {
  it('keeps the formal graph when the latest candidate was already adopted', () => {
    const projection = projectWorldWorkbench(
      [formalCharacter()],
      [formalAssertion()],
      workspace('adopted'),
    );

    expect(projection.candidate).toBeNull();
    expect(projection.entities).toHaveLength(1);
    expect(projection.entities[0]).toMatchObject({
      changeKind: 'formal',
      displayName: '顾海',
      storyEntityId: entityId,
    });
    expect(projection.assertions).toHaveLength(1);
  });

  it('overlays pending revisions and new entities without hiding unchanged formal entities', () => {
    const projection = projectWorldWorkbench(
      [formalCharacter()],
      [formalAssertion()],
      workspace('pending'),
    );

    expect(projection.entities).toHaveLength(2);
    expect(projection.entities[0]).toMatchObject({
      changeKind: 'revised',
      displayName: '顾海（修订）',
      previousVersion: expect.objectContaining({ displayName: '顾海' }),
      storyEntityId: entityId,
    });
    expect(projection.entities[1]).toMatchObject({
      changeKind: 'created',
      displayName: '港务档案室',
    });
    expect(projection.assertions).toHaveLength(0);
  });
});

function formalCharacter(): StoryEntityVersion {
  return {
    aliases: [],
    canonScopeId: '44444444-4444-4444-8444-444444444444',
    createdAt: '2026-08-26T00:00:00.000Z',
    createdBy: 'user',
    description: '旧港调查员。',
    displayName: '顾海',
    entityTypeId: 'nos.core.character',
    narrativeProfile: null,
    storyEntityId: entityId,
    storyEntityVersionId: entityVersionId,
    version: 1,
  };
}

function formalAssertion(): StoryAssertion {
  return { assertionId } as StoryAssertion;
}

function workspace(status: 'adopted' | 'pending') {
  const candidate = {
    candidateId: '55555555-5555-4555-8555-555555555555',
    content: {
      assertions: [],
      assertionEnds: [{ assertionId, endWorldOrdinal: 1 }],
      entities: [
        {
          aliases: [],
          description: '保存旧港失踪记录的组织。',
          displayName: '港务档案室',
          entityTypeId: 'nos.core.organization',
          narrativeProfile: {
            dramaticFunction: '提供被篡改的失踪档案。',
            hiddenGoal: '保护旧港利益网络。',
            membershipRules: ['正式雇员才能进入内库。'],
            profileKind: 'organization',
            publicGoal: '保存港务历史资料。',
            values: ['秩序', '保密'],
          },
          proposedEntityKey: 'archive',
        },
      ],
      entityRevisions: [
        {
          aliases: ['老顾'],
          description: '追查父亲失踪真相的旧港调查员。',
          displayName: '顾海（修订）',
          entityTypeId: 'nos.core.character',
          expectedStoryEntityVersionId: entityVersionId,
          narrativeProfile: {
            appearance: {
              everydayStyle: '洗旧的深色工装。',
              hairAndMakeup: '短发，常有海风吹乱的痕迹。',
              identityMarkers: ['父亲遗留的铜哨'],
              stablePhysicalTraits: ['左眉有浅疤'],
              states: [],
            },
            arcDirection: '从独自追查到接受同伴。',
            centralConflict: '真相会摧毁他对父亲的记忆。',
            externalGoal: '找到父亲失踪证据。',
            internalNeed: '承认自己需要他人。',
            personalityTraits: ['克制', '固执'],
            profileKind: 'character',
            secrets: ['隐瞒铜哨来源。'],
            speechStyle: '短句，避免直接表达情绪。',
            storyFunction: '推动旧港秘密调查。',
          },
          storyEntityId: entityId,
        },
      ],
      openQuestions: [],
      rationale: '补齐人物档案并建立档案室。',
      stageId: 'world_building',
      summary: '人物与世界修订',
    },
    createdAt: '2026-08-26T01:00:00.000Z',
    runId: '66666666-6666-4666-8666-666666666666',
    stageId: 'world_building',
    status,
  };
  return storyStageAgentWorkspaceSchema.parse({
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: candidate,
    messages: [],
    reviewReadiness: { state: 'actionable' },
    stageId: 'world_building',
  });
}
