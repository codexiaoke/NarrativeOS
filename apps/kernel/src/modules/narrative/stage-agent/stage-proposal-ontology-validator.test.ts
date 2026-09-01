import { describe, expect, it } from 'vitest';

import type {
  NarrativeOntologySnapshot,
  StoryAssertion,
  StoryStageAgentProposal,
  StorylineProposal,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import {
  normalizeWorldProposal,
  normalizeStorylineStateDeltas,
  storylineProposalOntologyIssues,
  worldProposalOntologyIssues,
} from './stage-proposal-ontology-validator';

const ASSERTION_ID = '123e4567-e89b-42d3-a456-426614174010';
const UNKNOWN_ASSERTION_ID = '123e4567-e89b-42d3-a456-426614174099';

describe('worldProposalOntologyIssues', () => {
  it('rejects a relation whose subject is outside the ontology domain before adoption', () => {
    expect(
      worldProposalOntologyIssues(proposal('nos.core.location'), ontology(), {
        assertions: [],
        entities: [],
      } as unknown as WorldStateSnapshot),
    ).toContain('关系“位于”不允许该主体类型。');
  });

  it('accepts a relation whose subject and object match the ontology', () => {
    expect(
      worldProposalOntologyIssues(proposal('nos.core.character'), ontology(), {
        assertions: [],
        entities: [],
      } as unknown as WorldStateSnapshot),
    ).toEqual([]);
  });
});

describe('normalizeWorldProposal', () => {
  it('keeps valid location entities while dropping only a relation with a wrong object type', () => {
    const input = proposal('nos.core.character');
    const baseAssertion = input.assertions[0];
    if (baseAssertion === undefined) throw new Error('test assertion missing');
    const invalidLocatedAt = {
      ...baseAssertion,
      object: { kind: 'proposed' as const, proposedEntityKey: 'subject' },
    };
    const result = normalizeWorldProposal(
      { ...input, assertions: [baseAssertion, invalidLocatedAt] },
      ontology(),
      { assertions: [], entities: [] } as unknown as WorldStateSnapshot,
    );

    expect(result.proposal.entities).toEqual(input.entities);
    expect(result.proposal.assertions).toEqual([baseAssertion]);
    expect(result.repairs).toEqual([
      {
        assertionIndex: 1,
        kind: 'dropped_invalid_assertion',
        predicateDefinitionId: 'nos.rel.located_at',
        reason: 'range_mismatch',
      },
    ]);
    expect(
      worldProposalOntologyIssues(result.proposal, ontology(), {
        assertions: [],
        entities: [],
      } as unknown as WorldStateSnapshot),
    ).toEqual([]);
  });

  it('drops duplicate formal identities and every assertion that treats them as new', () => {
    const input = proposal('nos.core.character');
    const duplicateCharacter = input.entities[0];
    if (duplicateCharacter === undefined) throw new Error('test entity missing');
    const result = normalizeWorldProposal(input, ontology(), {
      assertions: [],
      entities: [
        {
          displayName: ` ${duplicateCharacter.displayName} `,
          entityTypeId: duplicateCharacter.entityTypeId,
          storyEntityId: '123e4567-e89b-42d3-a456-426614174030',
        },
      ],
    } as unknown as WorldStateSnapshot);

    expect(result.proposal.entities).toEqual([input.entities[1]]);
    expect(result.proposal.assertions).toEqual([]);
    expect(result.repairs).toEqual([
      {
        entityIndex: 0,
        kind: 'dropped_duplicate_entity',
        proposedEntityKey: duplicateCharacter.proposedEntityKey,
        reason: 'matches_formal_entity',
      },
      {
        assertionIndex: 0,
        kind: 'dropped_invalid_assertion',
        predicateDefinitionId: 'nos.rel.located_at',
        reason: 'unknown_reference',
      },
    ]);
  });
});

describe('normalizeStorylineStateDeltas', () => {
  it('moves an asserted fact to the event outcome instead of rejecting the model batch', () => {
    const proposal = storylineProposal([
      {
        discourseRange: null,
        kind: 'assert_fact',
        predicateDefinitionId: 'nos.field.character.status',
        predicateKind: 'field',
        subject: { storyEntityId: '123e4567-e89b-42d3-a456-426614174024' },
        supersedesAssertionId: null,
        value: { kind: 'string', value: '释怀' },
        worldRange: { endOrdinal: 8, startOrdinal: 5 },
      },
    ]);
    const event = proposal.events[0];
    if (event === undefined) throw new Error('test event missing');
    const result = normalizeStorylineStateDeltas(
      {
        ...proposal,
        events: [{ ...event, worldRange: { endOrdinal: 7, startOrdinal: 6 } }],
      },
      [],
    );

    expect(result.proposal.events[0]?.stateDeltas[0]).toMatchObject({
      kind: 'assert_fact',
      worldRange: { endOrdinal: 8, startOrdinal: 7 },
    });
    expect(result.repairs).toContainEqual({
      eventIndex: 0,
      fromStartWorldOrdinal: 5,
      kind: 'adjusted_assertion_start',
      reason: 'event_outcome',
      toStartWorldOrdinal: 7,
    });
  });

  it('moves a fact ending after the assertion start instead of adopting a zero-length fact', () => {
    const result = normalizeStorylineStateDeltas(
      storylineProposal([{ assertionId: ASSERTION_ID, endWorldOrdinal: 6, kind: 'end_fact' }]),
      [storyAssertion()],
    );

    expect(result.proposal.events[0]?.stateDeltas).toEqual([
      { assertionId: ASSERTION_ID, endWorldOrdinal: 7, kind: 'end_fact' },
    ]);
    expect(result.repairs).toEqual([
      expect.objectContaining({
        assertionId: ASSERTION_ID,
        fromEndWorldOrdinal: 6,
        kind: 'adjusted_end_ordinal',
        toEndWorldOrdinal: 7,
      }),
    ]);
  });

  it('drops an ending that resolves to the fact termination already stored in SQLite', () => {
    const result = normalizeStorylineStateDeltas(
      storylineProposal([{ assertionId: ASSERTION_ID, endWorldOrdinal: 6, kind: 'end_fact' }]),
      [storyAssertion({ endedAtWorldOrdinal: 7 })],
    );

    expect(result.proposal.events[0]?.stateDeltas).toEqual([]);
    expect(result.repairs).toEqual([
      expect.objectContaining({
        assertionId: ASSERTION_ID,
        kind: 'dropped_redundant_end',
        reason: 'already_ended',
      }),
    ]);
  });

  it('drops a second ending of the same assertion in one proposal', () => {
    const result = normalizeStorylineStateDeltas(
      storylineProposal([
        { assertionId: ASSERTION_ID, endWorldOrdinal: 7, kind: 'end_fact' },
        { assertionId: ASSERTION_ID, endWorldOrdinal: 8, kind: 'end_fact' },
      ]),
      [storyAssertion()],
    );

    expect(result.proposal.events[0]?.stateDeltas).toEqual([
      { assertionId: ASSERTION_ID, endWorldOrdinal: 7, kind: 'end_fact' },
    ]);
    expect(result.repairs).toEqual([
      expect.objectContaining({
        kind: 'dropped_redundant_end',
        reason: 'duplicate_in_proposal',
      }),
    ]);
  });
});

describe('storylineProposalOntologyIssues', () => {
  it('rejects an event that names a formal character but omits that character from participants', () => {
    const input = storylineProposal([]);
    const event = input.events[0];
    if (event === undefined) throw new Error('test event missing');
    const fatherId = '123e4567-e89b-42d3-a456-426614174024';
    const sonId = '123e4567-e89b-42d3-a456-426614174025';
    const proposal: StorylineProposal = {
      ...input,
      events: [
        {
          ...event,
          action: '陈明与父亲发生争执。',
          participants: [{ role: 'actor', storyEntityId: fatherId }],
        },
      ],
    };
    const state = {
      ...worldState(),
      entities: [
        {
          aliases: ['父亲'],
          displayName: '陈建国',
          entityTypeId: 'nos.core.character',
          storyEntityId: fatherId,
        },
        {
          aliases: ['儿子'],
          displayName: '陈明',
          entityTypeId: 'nos.core.character',
          storyEntityId: sonId,
        },
      ],
    } as unknown as WorldStateSnapshot;

    expect(storylineProposalOntologyIssues(proposal, ontology(), state)).toContain(
      '第 1 个事件正文提到人物“陈明”，但参与者未包含该人物。',
    );
  });

  it('validates historical fact references against the complete baseline, not only final state', () => {
    const proposal = storylineProposal([
      { assertionId: ASSERTION_ID, endWorldOrdinal: 7, kind: 'end_fact' },
    ]);

    expect(
      storylineProposalOntologyIssues(proposal, ontology(), worldState(), [storyAssertion()]),
    ).toEqual([]);
  });

  it('keeps an unknown fact ending visible as an actionable ontology issue', () => {
    const proposal = storylineProposal([
      { assertionId: UNKNOWN_ASSERTION_ID, endWorldOrdinal: 7, kind: 'end_fact' },
    ]);
    const normalized = normalizeStorylineStateDeltas(proposal, []);

    expect(normalized.proposal).toEqual(proposal);
    expect(
      storylineProposalOntologyIssues(normalized.proposal, ontology(), worldState(), []),
    ).toContain('第 1 个事件的第 1 个变化终止了不存在的事实。');
  });
});

function proposal(
  subjectType: 'nos.core.character' | 'nos.core.location',
): Extract<StoryStageAgentProposal, { readonly stageId: 'world_building' }> {
  return {
    assertions: [
      {
        discourseRange: null,
        object: { kind: 'proposed', proposedEntityKey: 'harbor' },
        predicateDefinitionId: 'nos.rel.located_at',
        predicateKind: 'relation',
        subject: { kind: 'proposed', proposedEntityKey: 'subject' },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      },
    ],
    decisionProposals: [],
    assertionEnds: [],
    entities: [
      {
        aliases: [],
        description: '',
        displayName: '主体',
        entityTypeId: subjectType,
        narrativeProfile: null,
        proposedEntityKey: 'subject',
      },
      {
        aliases: [],
        description: '',
        displayName: '港口',
        entityTypeId: 'nos.core.location',
        narrativeProfile: null,
        proposedEntityKey: 'harbor',
      },
    ],
    entityRevisions: [],
    openQuestions: [],
    rationale: '验证本体约束。',
    stageId: 'world_building',
    summary: '测试候选',
  };
}

function ontology(): NarrativeOntologySnapshot {
  return {
    binding: {},
    projectId: '123e4567-e89b-42d3-a456-426614174000',
    release: {
      fields: [],
      relations: [
        {
          canonicalKey: 'located_at',
          cardinality: 'many_to_one',
          conflictStrategy: 'reject_overlap',
          description: '人物或道具位于地点。',
          direction: 'directed',
          domainTypeIds: ['nos.core.character', 'nos.core.prop'],
          inverseRelationId: null,
          label: '位于',
          rangeTypeIds: ['nos.core.location'],
          relationId: 'nos.rel.located_at',
          status: 'published',
          temporal: true,
        },
      ],
      types: [
        typeDefinition('nos.core.character', 'character'),
        typeDefinition('nos.core.location', 'location'),
        typeDefinition('nos.core.prop', 'prop'),
      ],
    },
    state: 'ready',
  } as unknown as NarrativeOntologySnapshot;
}

function storylineProposal(
  stateDeltas: StorylineProposal['events'][number]['stateDeltas'],
): StorylineProposal {
  return {
    decisionProposals: [],
    eventRevisions: [],
    events: [
      {
        action: '终止重复事实。',
        causalPredecessors: [],
        discourseRange: null,
        eventType: 'revelation',
        evidenceNote: '故事事实修复。',
        location: null,
        objective: '保持事实唯一。',
        outcome: '重复事实终止。',
        participants: [],
        proposedEventKey: 'repair_fact',
        stateDeltas,
        title: '修复事实',
        trigger: '发现重复事实。',
        turn: '事实恢复一致。',
        worldRange: { endOrdinal: null, startOrdinal: 6 },
      },
    ],
    openQuestions: [],
    rationale: '以最小变更恢复一致性。',
    stageId: 'storyline',
    summary: '修复重复事实。',
  };
}

function storyAssertion(
  overrides: Partial<Pick<StoryAssertion, 'endedAtWorldOrdinal' | 'worldRange'>> = {},
): StoryAssertion {
  return {
    assertionId: ASSERTION_ID,
    assertionKind: 'author_decision',
    branchId: '123e4567-e89b-42d3-a456-426614174020',
    canonScopeId: '123e4567-e89b-42d3-a456-426614174021',
    confidence: 1,
    createdAt: '2026-09-01T00:00:00.000Z',
    createdBy: 'user',
    discourseRange: null,
    endedAtWorldOrdinal: null,
    evidence: [],
    object: { kind: 'entity', storyEntityId: '123e4567-e89b-42d3-a456-426614174022' },
    ontologyReleaseId: 'core:narrative:v1',
    predicateDefinitionId: 'nos.rel.possesses',
    predicateKind: 'relation',
    realityFrameId: '123e4567-e89b-42d3-a456-426614174023',
    reviewStatus: 'accepted',
    subject: { kind: 'entity', storyEntityId: '123e4567-e89b-42d3-a456-426614174024' },
    supersedesAssertionId: null,
    worldRange: { endOrdinal: null, startOrdinal: 6 },
    ...overrides,
  } as StoryAssertion;
}

function worldState(): WorldStateSnapshot {
  return {
    assertions: [],
    entities: [],
    events: [],
  } as unknown as WorldStateSnapshot;
}

function typeDefinition(typeId: string, canonicalKey: string) {
  return {
    baseTypeId: null,
    canonicalKey,
    description: canonicalKey,
    label: canonicalKey,
    status: 'published' as const,
    typeId,
  };
}
