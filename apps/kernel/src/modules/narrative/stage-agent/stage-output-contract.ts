import {
  storylineProposalSchema,
  worldBuildingProposalSchema,
  type ExecutableStoryStageAgentStageId,
  type StoryStageAgentProposal,
} from '@narrativeos/contracts';

const rangeSchema = {
  additionalProperties: false,
  properties: {
    endOrdinal: { anyOf: [{ minimum: 1, type: 'integer' }, { type: 'null' }] },
    startOrdinal: { minimum: 0, type: 'integer' },
  },
  required: ['startOrdinal', 'endOrdinal'],
  type: 'object',
} as const;

const entityRefSchema = {
  oneOf: [
    {
      additionalProperties: false,
      properties: {
        kind: { const: 'existing' },
        storyEntityId: { format: 'uuid', type: 'string' },
      },
      required: ['kind', 'storyEntityId'],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: {
        kind: { const: 'proposed' },
        proposedEntityKey: { pattern: '^[a-z][a-z0-9_]{0,39}$', type: 'string' },
      },
      required: ['kind', 'proposedEntityKey'],
      type: 'object',
    },
  ],
} as const;

const dossierTextSchema = { maxLength: 300, minLength: 1, type: 'string' } as const;
const dossierTextListSchema = {
  items: dossierTextSchema,
  maxItems: 6,
  type: 'array',
} as const;
const characterProfileSchema = {
  additionalProperties: false,
  properties: {
    appearance: {
      additionalProperties: false,
      properties: {
        everydayStyle: dossierTextSchema,
        hairAndMakeup: dossierTextSchema,
        identityMarkers: dossierTextListSchema,
        stablePhysicalTraits: dossierTextListSchema,
        states: {
          items: {
            additionalProperties: false,
            properties: {
              continuityRequirements: dossierTextListSchema,
              description: dossierTextSchema,
              forbiddenElements: dossierTextListSchema,
              label: { maxLength: 120, minLength: 1, type: 'string' },
              stateKey: { pattern: '^[a-z][a-z0-9_]{0,39}$', type: 'string' },
              trigger: dossierTextSchema,
            },
            required: [
              'stateKey',
              'label',
              'description',
              'trigger',
              'continuityRequirements',
              'forbiddenElements',
            ],
            type: 'object',
          },
          maxItems: 4,
          type: 'array',
        },
      },
      required: [
        'stablePhysicalTraits',
        'everydayStyle',
        'identityMarkers',
        'hairAndMakeup',
        'states',
      ],
      type: 'object',
    },
    arcDirection: dossierTextSchema,
    centralConflict: dossierTextSchema,
    externalGoal: dossierTextSchema,
    internalNeed: dossierTextSchema,
    personalityTraits: dossierTextListSchema,
    profileKind: { const: 'character' },
    secrets: dossierTextListSchema,
    speechStyle: dossierTextSchema,
    storyFunction: dossierTextSchema,
  },
  required: [
    'profileKind',
    'storyFunction',
    'externalGoal',
    'internalNeed',
    'centralConflict',
    'arcDirection',
    'personalityTraits',
    'speechStyle',
    'secrets',
    'appearance',
  ],
  type: 'object',
} as const;
const narrativeProfileSchema = {
  oneOf: [
    characterProfileSchema,
    {
      additionalProperties: false,
      properties: {
        definition: dossierTextSchema,
        dramaticFunction: dossierTextSchema,
        profileKind: { const: 'concept' },
      },
      required: ['profileKind', 'definition', 'dramaticFunction'],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: {
        atmosphere: dossierTextSchema,
        dramaticFunction: dossierTextSchema,
        profileKind: { const: 'location' },
        socialMeaning: dossierTextSchema,
        spatialRules: dossierTextListSchema,
      },
      required: ['profileKind', 'dramaticFunction', 'atmosphere', 'spatialRules', 'socialMeaning'],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: {
        dramaticFunction: dossierTextSchema,
        hiddenGoal: dossierTextSchema,
        membershipRules: dossierTextListSchema,
        profileKind: { const: 'organization' },
        publicGoal: dossierTextSchema,
        values: dossierTextListSchema,
      },
      required: [
        'profileKind',
        'dramaticFunction',
        'publicGoal',
        'hiddenGoal',
        'values',
        'membershipRules',
      ],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: {
        continuityRequirements: dossierTextListSchema,
        dramaticFunction: dossierTextSchema,
        profileKind: { const: 'prop' },
        significance: dossierTextSchema,
      },
      required: ['profileKind', 'dramaticFunction', 'significance', 'continuityRequirements'],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: {
        consequences: dossierTextListSchema,
        constraint: dossierTextSchema,
        exceptions: dossierTextListSchema,
        profileKind: { const: 'world_rule' },
      },
      required: ['profileKind', 'constraint', 'exceptions', 'consequences'],
      type: 'object',
    },
  ],
} as const;

const proposedEntityProperties = {
  aliases: {
    items: { maxLength: 120, minLength: 1, type: 'string' },
    maxItems: 4,
    type: 'array',
  },
  description: { maxLength: 200, type: 'string' },
  displayName: { maxLength: 120, minLength: 1, type: 'string' },
  entityTypeId: {
    enum: [
      'nos.core.character',
      'nos.core.location',
      'nos.core.organization',
      'nos.core.prop',
      'nos.core.concept',
      'nos.core.world_rule',
    ],
  },
  narrativeProfile: narrativeProfileSchema,
} as const;

export const WORLD_BUILDING_OUTPUT_TOOL = {
  description:
    'Submit one self-contained review batch with at most 4 new entities and 4 entity revisions. Assertions may reference only entities included in this batch or existing entities from context. This never writes Story Bible facts until the user adopts it.',
  label: '提交人物与世界候选',
  name: 'submit_world_building_proposal',
  parameters: {
    additionalProperties: false,
    properties: {
      assertions: {
        items: {
          oneOf: [
            {
              additionalProperties: false,
              properties: {
                discourseRange: { anyOf: [rangeSchema, { type: 'null' }] },
                object: entityRefSchema,
                predicateDefinitionId: {
                  pattern: '^nos\\.rel\\.[a-z0-9_]+(?:\\.[a-z0-9_]+)*$',
                  type: 'string',
                },
                predicateKind: { const: 'relation' },
                subject: entityRefSchema,
                supersedesAssertionId: {
                  anyOf: [{ format: 'uuid', type: 'string' }, { type: 'null' }],
                },
                worldRange: rangeSchema,
              },
              required: [
                'predicateKind',
                'predicateDefinitionId',
                'subject',
                'object',
                'supersedesAssertionId',
                'worldRange',
                'discourseRange',
              ],
              type: 'object',
            },
            {
              additionalProperties: false,
              properties: {
                discourseRange: { anyOf: [rangeSchema, { type: 'null' }] },
                predicateDefinitionId: {
                  pattern: '^nos\\.field\\.[a-z0-9_]+(?:\\.[a-z0-9_]+)*$',
                  type: 'string',
                },
                predicateKind: { const: 'field' },
                subject: entityRefSchema,
                supersedesAssertionId: {
                  anyOf: [{ format: 'uuid', type: 'string' }, { type: 'null' }],
                },
                value: {
                  oneOf: [
                    {
                      additionalProperties: false,
                      properties: { kind: { const: 'boolean' }, value: { type: 'boolean' } },
                      required: ['kind', 'value'],
                      type: 'object',
                    },
                    {
                      additionalProperties: false,
                      properties: { kind: { const: 'decimal' }, value: { type: 'number' } },
                      required: ['kind', 'value'],
                      type: 'object',
                    },
                    {
                      additionalProperties: false,
                      properties: { kind: { const: 'integer' }, value: { type: 'integer' } },
                      required: ['kind', 'value'],
                      type: 'object',
                    },
                    {
                      additionalProperties: false,
                      properties: {
                        kind: { const: 'string' },
                        value: { maxLength: 240, minLength: 1, type: 'string' },
                      },
                      required: ['kind', 'value'],
                      type: 'object',
                    },
                  ],
                },
                worldRange: rangeSchema,
              },
              required: [
                'predicateKind',
                'predicateDefinitionId',
                'subject',
                'value',
                'supersedesAssertionId',
                'worldRange',
                'discourseRange',
              ],
              type: 'object',
            },
          ],
        },
        maxItems: 10,
        type: 'array',
      },
      assertionEnds: {
        items: {
          additionalProperties: false,
          properties: {
            assertionId: { format: 'uuid', type: 'string' },
            endWorldOrdinal: { minimum: 1, type: 'integer' },
          },
          required: ['assertionId', 'endWorldOrdinal'],
          type: 'object',
        },
        maxItems: 10,
        type: 'array',
      },
      decisionProposals: {
        items: {
          additionalProperties: false,
          properties: {
            allowCustom: { type: 'boolean' },
            context: { maxLength: 160, minLength: 1, type: 'string' },
            options: {
              items: {
                additionalProperties: false,
                properties: {
                  description: { maxLength: 160, minLength: 1, type: 'string' },
                  impact: { maxLength: 160, minLength: 1, type: 'string' },
                  label: { maxLength: 120, minLength: 1, type: 'string' },
                  optionId: { pattern: '^[a-z][a-z0-9_-]{0,63}$', type: 'string' },
                },
                required: ['optionId', 'label', 'description', 'impact'],
                type: 'object',
              },
              maxItems: 4,
              minItems: 2,
              type: 'array',
            },
            question: { maxLength: 160, minLength: 1, type: 'string' },
            recommendationReason: { maxLength: 160, minLength: 1, type: 'string' },
            recommendedOptionId: {
              pattern: '^[a-z][a-z0-9_-]{0,63}$',
              type: 'string',
            },
          },
          required: [
            'question',
            'context',
            'options',
            'recommendedOptionId',
            'recommendationReason',
            'allowCustom',
          ],
          type: 'object',
        },
        maxItems: 2,
        type: 'array',
      },
      entities: {
        items: {
          additionalProperties: false,
          properties: {
            ...proposedEntityProperties,
            proposedEntityKey: { pattern: '^[a-z][a-z0-9_]{0,39}$', type: 'string' },
          },
          required: [
            'proposedEntityKey',
            'entityTypeId',
            'displayName',
            'aliases',
            'description',
            'narrativeProfile',
          ],
          type: 'object',
        },
        maxItems: 4,
        type: 'array',
      },
      entityRevisions: {
        items: {
          additionalProperties: false,
          properties: {
            ...proposedEntityProperties,
            expectedStoryEntityVersionId: { format: 'uuid', type: 'string' },
            storyEntityId: { format: 'uuid', type: 'string' },
          },
          required: [
            'storyEntityId',
            'expectedStoryEntityVersionId',
            'entityTypeId',
            'displayName',
            'aliases',
            'description',
            'narrativeProfile',
          ],
          type: 'object',
        },
        maxItems: 4,
        type: 'array',
      },
      openQuestions: {
        items: { maxLength: 500, minLength: 1, type: 'string' },
        maxItems: 5,
        type: 'array',
      },
      rationale: { maxLength: 320, minLength: 1, type: 'string' },
      stageId: { const: 'world_building' },
      summary: { maxLength: 500, minLength: 1, type: 'string' },
    },
    required: [
      'stageId',
      'summary',
      'rationale',
      'entities',
      'entityRevisions',
      'assertions',
      'assertionEnds',
      'openQuestions',
      'decisionProposals',
    ],
    type: 'object',
  },
} as const;

const eventReferenceSchema = {
  oneOf: [
    {
      additionalProperties: false,
      properties: {
        kind: { const: 'existing' },
        storyEventId: { format: 'uuid', type: 'string' },
      },
      required: ['kind', 'storyEventId'],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: {
        kind: { const: 'proposed' },
        proposedEventKey: { pattern: '^[a-z][a-z0-9_]{0,39}$', type: 'string' },
      },
      required: ['kind', 'proposedEventKey'],
      type: 'object',
    },
  ],
} as const;

const scalarSchema = {
  oneOf: [
    {
      additionalProperties: false,
      properties: { kind: { const: 'boolean' }, value: { type: 'boolean' } },
      required: ['kind', 'value'],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: { kind: { const: 'decimal' }, value: { type: 'number' } },
      required: ['kind', 'value'],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: { kind: { const: 'integer' }, value: { type: 'integer' } },
      required: ['kind', 'value'],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: {
        kind: { const: 'string' },
        value: { maxLength: 2000, minLength: 1, type: 'string' },
      },
      required: ['kind', 'value'],
      type: 'object',
    },
  ],
} as const;

const storylineStateDeltaSchema = {
  oneOf: [
    {
      additionalProperties: false,
      properties: {
        discourseRange: { anyOf: [rangeSchema, { type: 'null' }] },
        kind: { const: 'assert_fact' },
        object: {
          additionalProperties: false,
          properties: { storyEntityId: { format: 'uuid', type: 'string' } },
          required: ['storyEntityId'],
          type: 'object',
        },
        predicateDefinitionId: {
          pattern: '^nos\\.rel\\.[a-z0-9_]+(?:\\.[a-z0-9_]+)*$',
          type: 'string',
        },
        predicateKind: { const: 'relation' },
        subject: {
          additionalProperties: false,
          properties: { storyEntityId: { format: 'uuid', type: 'string' } },
          required: ['storyEntityId'],
          type: 'object',
        },
        supersedesAssertionId: { anyOf: [{ format: 'uuid', type: 'string' }, { type: 'null' }] },
        worldRange: rangeSchema,
      },
      required: [
        'kind',
        'predicateKind',
        'predicateDefinitionId',
        'subject',
        'object',
        'supersedesAssertionId',
        'worldRange',
        'discourseRange',
      ],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: {
        discourseRange: { anyOf: [rangeSchema, { type: 'null' }] },
        kind: { const: 'assert_fact' },
        predicateDefinitionId: {
          pattern: '^nos\\.field\\.[a-z0-9_]+(?:\\.[a-z0-9_]+)*$',
          type: 'string',
        },
        predicateKind: { const: 'field' },
        subject: {
          additionalProperties: false,
          properties: { storyEntityId: { format: 'uuid', type: 'string' } },
          required: ['storyEntityId'],
          type: 'object',
        },
        supersedesAssertionId: { anyOf: [{ format: 'uuid', type: 'string' }, { type: 'null' }] },
        value: scalarSchema,
        worldRange: rangeSchema,
      },
      required: [
        'kind',
        'predicateKind',
        'predicateDefinitionId',
        'subject',
        'value',
        'supersedesAssertionId',
        'worldRange',
        'discourseRange',
      ],
      type: 'object',
    },
    {
      additionalProperties: false,
      properties: {
        assertionId: { format: 'uuid', type: 'string' },
        endWorldOrdinal: { minimum: 1, type: 'integer' },
        kind: { const: 'end_fact' },
      },
      required: ['kind', 'assertionId', 'endWorldOrdinal'],
      type: 'object',
    },
  ],
} as const;

const eventCommonProperties = {
  action: { maxLength: 400, minLength: 1, type: 'string' },
  causalPredecessors: { items: eventReferenceSchema, maxItems: 8, type: 'array' },
  discourseRange: { anyOf: [rangeSchema, { type: 'null' }] },
  eventType: {
    enum: [
      'action',
      'decision',
      'death',
      'deception',
      'discovery',
      'injury',
      'movement',
      'relationship_change',
      'revelation',
      'rule_effect',
      'transfer',
    ],
  },
  evidenceNote: { maxLength: 240, minLength: 1, type: 'string' },
  location: {
    anyOf: [
      {
        additionalProperties: false,
        properties: { storyEntityId: { format: 'uuid', type: 'string' } },
        required: ['storyEntityId'],
        type: 'object',
      },
      { type: 'null' },
    ],
  },
  objective: { maxLength: 240, minLength: 1, type: 'string' },
  outcome: { maxLength: 400, minLength: 1, type: 'string' },
  participants: {
    items: {
      additionalProperties: false,
      properties: {
        role: {
          enum: [
            'actor',
            'affected',
            'beneficiary',
            'instigator',
            'observer',
            'recipient',
            'target',
          ],
        },
        storyEntityId: { format: 'uuid', type: 'string' },
      },
      required: ['storyEntityId', 'role'],
      type: 'object',
    },
    maxItems: 10,
    type: 'array',
  },
  stateDeltas: { items: storylineStateDeltaSchema, maxItems: 10, type: 'array' },
  title: { maxLength: 100, minLength: 1, type: 'string' },
  trigger: { maxLength: 240, minLength: 1, type: 'string' },
  turn: { maxLength: 240, minLength: 1, type: 'string' },
  worldRange: rangeSchema,
} as const;

const eventCommonRequired = [
  'eventType',
  'title',
  'objective',
  'trigger',
  'action',
  'turn',
  'outcome',
  'participants',
  'location',
  'worldRange',
  'discourseRange',
  'causalPredecessors',
  'stateDeltas',
  'evidenceNote',
] as const;

const storylineDecisionProposalsSchema = {
  items: {
    additionalProperties: false,
    properties: {
      allowCustom: { type: 'boolean' },
      context: { maxLength: 160, minLength: 1, type: 'string' },
      options: {
        items: {
          additionalProperties: false,
          properties: {
            description: { maxLength: 160, minLength: 1, type: 'string' },
            impact: { maxLength: 160, minLength: 1, type: 'string' },
            label: { maxLength: 120, minLength: 1, type: 'string' },
            optionId: { pattern: '^[a-z][a-z0-9_-]{0,63}$', type: 'string' },
          },
          required: ['optionId', 'label', 'description', 'impact'],
          type: 'object',
        },
        maxItems: 4,
        minItems: 2,
        type: 'array',
      },
      question: { maxLength: 160, minLength: 1, type: 'string' },
      recommendationReason: { maxLength: 160, minLength: 1, type: 'string' },
      recommendedOptionId: { pattern: '^[a-z][a-z0-9_-]{0,63}$', type: 'string' },
    },
    required: [
      'question',
      'context',
      'options',
      'recommendedOptionId',
      'recommendationReason',
      'allowCustom',
    ],
    type: 'object',
  },
  maxItems: 2,
  type: 'array',
} as const;

export const STORYLINE_OUTPUT_TOOL = {
  description:
    'Immediately submit one chronological, self-contained review batch with at most 6 total new or revised events. For a longer storyline, submit only the earliest or next batch and wait for user adoption before continuing. Do not emit analysis or the full plan as text.',
  label: '提交故事线候选',
  name: 'submit_storyline_proposal',
  parameters: {
    additionalProperties: false,
    properties: {
      decisionProposals: storylineDecisionProposalsSchema,
      eventRevisions: {
        items: {
          additionalProperties: false,
          properties: {
            ...eventCommonProperties,
            expectedStoryEventVersionId: { format: 'uuid', type: 'string' },
            storyEventId: { format: 'uuid', type: 'string' },
          },
          required: ['storyEventId', 'expectedStoryEventVersionId', ...eventCommonRequired],
          type: 'object',
        },
        maxItems: 6,
        type: 'array',
      },
      events: {
        items: {
          additionalProperties: false,
          properties: {
            ...eventCommonProperties,
            proposedEventKey: { pattern: '^[a-z][a-z0-9_]{0,39}$', type: 'string' },
          },
          required: ['proposedEventKey', ...eventCommonRequired],
          type: 'object',
        },
        maxItems: 6,
        type: 'array',
      },
      openQuestions: {
        items: { maxLength: 500, minLength: 1, type: 'string' },
        maxItems: 4,
        type: 'array',
      },
      rationale: { maxLength: 400, minLength: 1, type: 'string' },
      stageId: { const: 'storyline' },
      summary: { maxLength: 320, minLength: 1, type: 'string' },
    },
    required: [
      'stageId',
      'summary',
      'rationale',
      'events',
      'eventRevisions',
      'openQuestions',
      'decisionProposals',
    ],
    type: 'object',
  },
} as const;

export function outputToolFor(stageId: ExecutableStoryStageAgentStageId) {
  return stageId === 'world_building' ? WORLD_BUILDING_OUTPUT_TOOL : STORYLINE_OUTPUT_TOOL;
}

export function validateStageProposal(
  stageId: ExecutableStoryStageAgentStageId,
  value: unknown,
): StoryStageAgentProposal {
  return stageId === 'world_building'
    ? worldBuildingProposalSchema.parse(value)
    : storylineProposalSchema.parse(value);
}
