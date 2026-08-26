import { describe, expect, it } from 'vitest';

import type {
  NarrativeOntologySnapshot,
  StoryStageAgentProposal,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import { worldProposalOntologyIssues } from './stage-proposal-ontology-validator';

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

function proposal(
  subjectType: 'nos.core.character' | 'nos.core.location',
): StoryStageAgentProposal {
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
