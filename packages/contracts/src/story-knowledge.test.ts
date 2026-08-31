import { describe, expect, it } from 'vitest';

import { storyKnowledgeChangeSetInputSchema } from './story-knowledge';

const id = (suffix: number) => `123e4567-e89b-42d3-a456-${String(suffix).padStart(12, '0')}`;

describe('Story Knowledge contracts', () => {
  it('accepts an atomic relationship-changing event ChangeSet', () => {
    const changeSet = validChangeSet();

    expect(storyKnowledgeChangeSetInputSchema.parse(changeSet)).toEqual(changeSet);
  });

  it('rejects empty ChangeSets and duplicate relationship participant ordinals', () => {
    const changeSet = validChangeSet();

    expect(
      storyKnowledgeChangeSetInputSchema.safeParse({
        ...changeSet,
        effects: [],
        events: [],
        evidence: [],
        facts: [],
        nodes: [],
        relationships: [],
      }).success,
    ).toBe(false);
    expect(
      storyKnowledgeChangeSetInputSchema.safeParse({
        ...changeSet,
        relationships: [
          {
            ...changeSet.relationships[0],
            participants: [
              changeSet.relationships[0]?.participants[0],
              { ...changeSet.relationships[0]?.participants[1], ordinal: 0 },
            ],
          },
        ],
      }).success,
    ).toBe(false);
  });
});

function validChangeSet() {
  return {
    baseRevisionId: id(1),
    branchId: id(2),
    changeSetId: id(3),
    editIntentId: id(4),
    effects: [{ effectId: id(5), eventId: id(6), factId: id(7), kind: 'assert_fact' }],
    events: [
      {
        causalPredecessorIds: [],
        discourseRange: { endOrdinal: 2, startOrdinal: 1 },
        eventId: id(6),
        eventRevisionId: id(8),
        eventTypeKey: 'nos.event.relationship_change',
        evidenceIds: [id(9)],
        locationNodeId: null,
        participants: [
          { nodeId: id(10), ordinal: 0, roleKey: 'nos.role.event.actor' },
          { nodeId: id(11), ordinal: 1, roleKey: 'nos.role.event.affected' },
        ],
        summary: '父亲决定停止回避儿子。',
        title: '父子第一次坦白',
        worldRange: { endOrdinal: 11, startOrdinal: 10 },
      },
    ],
    evidence: [{ evidenceId: id(9), kind: 'author_decision', note: '关系弧硬节点。' }],
    facts: [
      {
        assertionKind: 'event_effect',
        confidence: 1,
        discourseRange: { endOrdinal: 2, startOrdinal: 1 },
        evidenceIds: [id(9)],
        factId: id(7),
        predicateKey: 'nos.predicate.relationship.status',
        reviewStatus: 'accepted',
        subjectNodeId: id(12),
        value: { kind: 'string', value: '克制合作' },
        worldRange: { endOrdinal: null, startOrdinal: 10 },
      },
    ],
    idempotencyKey: id(13),
    intent: '让父子关系从敌对转为克制合作。',
    nodes: [
      {
        description: '守着旧房间的父亲。',
        displayName: '父亲',
        nodeId: id(10),
        nodeRevisionId: id(14),
        nodeTypeKey: 'nos.core.character',
      },
      {
        description: '准备出租父亲房间的儿子。',
        displayName: '儿子',
        nodeId: id(11),
        nodeRevisionId: id(15),
        nodeTypeKey: 'nos.core.character',
      },
    ],
    origin: 'ai',
    projectId: id(16),
    reason: '建立人物、关系、事件和关系状态事实。',
    relationships: [
      {
        description: '血缘明确，但当前关系紧张。',
        displayName: '父子关系',
        participants: [
          { nodeId: id(10), ordinal: 0, roleKey: 'nos.role.kinship.parent' },
          { nodeId: id(11), ordinal: 1, roleKey: 'nos.role.kinship.child' },
        ],
        relationshipId: id(12),
        relationshipNodeRevisionId: id(17),
        relationshipTypeKey: 'nos.relationship.kinship.parent_child',
      },
    ],
  } as const;
}
