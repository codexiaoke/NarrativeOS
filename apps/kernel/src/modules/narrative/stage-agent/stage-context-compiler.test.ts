import type { StoryStageAgentProposal, WorldStateSnapshot } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import {
  compactPreviousCandidateContext,
  compactRecentCandidateContext,
  compactWorldStateContext,
} from './stage-context-compiler';

describe('stage context compiler', () => {
  it('keeps review history compact instead of replaying complete candidate payloads', () => {
    const largeCandidatePayload = '候选正文'.repeat(5_000);
    const history = Array.from({ length: 8 }, (_, index) => ({
      candidate: {
        candidateId: `candidate-${index}`,
        content: {
          assertions: [largeCandidatePayload],
          rationale: `理由 ${index}`,
          summary: `摘要 ${index}`,
        },
        stageId: 'world_building' as const,
        status: 'adopted' as const,
      },
      revision: index + 1,
    }));

    const compact = compactRecentCandidateContext(history);

    expect(compact).toHaveLength(5);
    expect(JSON.stringify(compact)).not.toContain(largeCandidatePayload);
    expect(compact[0]).toEqual({
      candidateId: 'candidate-0',
      rationale: '理由 0',
      revision: 1,
      stageId: 'world_building',
      status: 'adopted',
      summary: '摘要 0',
    });
  });

  it('keeps creative facts and stable identities while removing assertion audit payloads', () => {
    const worldState = {
      assertions: [
        {
          assertionId: '00000000-0000-4000-8000-000000000001',
          assertionKind: 'author_decision',
          branchId: '00000000-0000-4000-8000-000000000002',
          canonScopeId: '00000000-0000-4000-8000-000000000003',
          confidence: 1,
          createdAt: '2026-08-26T00:00:00.000Z',
          createdBy: 'user',
          discourseRange: null,
          endedAtWorldOrdinal: null,
          evidence: [
            {
              evidenceId: '00000000-0000-4000-8000-000000000004',
              kind: 'author_decision',
              note: '不应进入模型上下文的长审计备注'.repeat(100),
            },
          ],
          object: { kind: 'entity', storyEntityId: '00000000-0000-4000-8000-000000000005' },
          ontologyReleaseId: 'core:narrative:v1',
          predicateDefinitionId: 'nos.rel.related_to',
          predicateKind: 'relation',
          realityFrameId: '00000000-0000-4000-8000-000000000006',
          reviewStatus: 'accepted',
          subject: { kind: 'entity', storyEntityId: '00000000-0000-4000-8000-000000000007' },
          supersedesAssertionId: null,
          worldRange: { endOrdinal: null, startOrdinal: 0 },
        },
      ],
      conflicts: [],
      entities: [
        {
          aliases: ['守灯人'],
          canonScopeId: '00000000-0000-4000-8000-000000000003',
          createdAt: '2026-08-26T00:00:00.000Z',
          createdBy: 'user',
          description: '年轻的灯塔守望员。',
          displayName: '顾鸣',
          entityTypeId: 'nos.core.character',
          narrativeProfile: null,
          storyEntityId: '00000000-0000-4000-8000-000000000007',
          storyEntityVersionId: '00000000-0000-4000-8000-000000000008',
          version: 1,
        },
      ],
      events: [],
    } as Pick<WorldStateSnapshot, 'assertions' | 'conflicts' | 'entities' | 'events'>;

    const compact = compactWorldStateContext(worldState as WorldStateSnapshot);
    const serialized = JSON.stringify(compact);

    expect(compact.assertions[0]).toMatchObject({
      assertionId: '00000000-0000-4000-8000-000000000001',
      object: { storyEntityId: '00000000-0000-4000-8000-000000000005' },
      predicateDefinitionId: 'nos.rel.related_to',
    });
    expect(compact.entities[0]).toMatchObject({
      displayName: '顾鸣',
      storyEntityVersionId: '00000000-0000-4000-8000-000000000008',
    });
    expect(serialized).not.toContain('evidence');
    expect(serialized).not.toContain('createdAt');
    expect(serialized).not.toContain('长审计备注');
    expect(
      compactWorldStateContext(worldState as WorldStateSnapshot, {
        includeNarrativeProfiles: false,
      }).entities[0],
    ).not.toHaveProperty('narrativeProfile');
  });

  it('keeps retry identifiers and deltas without replaying the previous candidate prose', () => {
    const longProse = '不应再次塞进提示词的事件散文'.repeat(500);
    const candidate = {
      eventRevisions: [],
      events: [
        {
          action: longProse,
          causalPredecessors: [],
          discourseRange: null,
          eventType: 'action',
          evidenceNote: longProse,
          location: null,
          objective: longProse,
          outcome: longProse,
          participants: [],
          proposedEventKey: 'repair_storyline',
          stateDeltas: [
            {
              assertionId: '00000000-0000-4000-8000-000000000010',
              endWorldOrdinal: 7,
              kind: 'end_fact',
            },
          ],
          title: '收敛故事线',
          trigger: longProse,
          turn: longProse,
          worldRange: { endOrdinal: 7, startOrdinal: 6 },
        },
      ],
      openQuestions: [],
      rationale: '只保留修复依据。',
      stageId: 'storyline',
      summary: '收敛重复事实。',
    } as StoryStageAgentProposal;

    const compact = compactPreviousCandidateContext(candidate);
    const serialized = JSON.stringify(compact);

    expect(serialized).toContain('repair_storyline');
    expect(serialized).toContain('00000000-0000-4000-8000-000000000010');
    expect(serialized).not.toContain(longProse);
    expect(serialized.length).toBeLessThan(JSON.stringify(candidate).length / 4);
  });
});
