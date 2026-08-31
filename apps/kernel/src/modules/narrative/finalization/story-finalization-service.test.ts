import type { WorldStateSnapshot } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { blockingStoryGraphConflicts } from './story-finalization-service';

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
