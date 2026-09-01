import type { WorldStateSnapshot } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import {
  blockingStoryGraphConflicts,
  missingEventParticipantFindings,
} from './story-finalization-service';

const SUBJECT = {
  kind: 'entity',
  storyEntityId: '10000000-0000-4000-8000-000000000001',
} as const;

describe('blockingStoryGraphConflicts', () => {
  it('allows plural relations while keeping exclusive current-value conflicts blocking', () => {
    const conflicts: WorldStateSnapshot['conflicts'] = [
      conflict('nos.rel.possesses', 'allow_conflict_set', 1),
      conflict('nos.rel.causes', 'allow_conflict_set', 3),
      conflict('nos.rel.located_at', 'reject_overlap', 5),
      conflict('nos.rel.primary_contact', 'replace_current', 7),
    ];

    expect(blockingStoryGraphConflicts(conflicts)).toEqual([conflicts[2], conflicts[3]]);
  });
});

describe('missingEventParticipantFindings', () => {
  it('creates a hard storyline finding when adopted event prose names an omitted character', () => {
    const world = {
      entities: [
        {
          aliases: ['儿子'],
          displayName: '陈明',
          entityTypeId: 'nos.core.character',
          storyEntityId: '10000000-0000-4000-8000-000000000002',
        },
      ],
      events: [
        {
          action: '陈明质问父亲为何出租房间。',
          objective: '保护母亲留下的空间。',
          outcome: '陈明愤怒离开。',
          participants: [],
          storyEventId: '10000000-0000-4000-8000-000000000003',
          title: '家庭争执',
          trigger: '发现房间被出租。',
          turn: '误解加深。',
        },
      ],
    } as unknown as WorldStateSnapshot;

    expect(missingEventParticipantFindings(world)).toEqual([
      {
        code: 'EVENT_PARTICIPANT_MISSING',
        message: '故事事件“家庭争执”明确提到人物“陈明”，但参与者未包含该人物。',
        ownerId: '10000000-0000-4000-8000-000000000003',
        ownerKind: 'story_graph',
        severity: 'hard',
      },
    ]);
  });
});

function conflict(
  predicateDefinitionId: string,
  conflictStrategy: WorldStateSnapshot['conflicts'][number]['conflictStrategy'],
  sequence: number,
): WorldStateSnapshot['conflicts'][number] {
  return {
    assertionIds: [assertionId(sequence), assertionId(sequence + 1)],
    conflictStrategy,
    predicateDefinitionId,
    subject: SUBJECT,
  };
}

function assertionId(sequence: number): string {
  return `20000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
}
