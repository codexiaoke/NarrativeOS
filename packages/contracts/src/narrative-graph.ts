import { z } from 'zod';

import { ontologyDefinitionIdSchema } from './narrative-ontology';
import { projectIdSchema } from './project';
import { mainAgentCharacterDesignSnapshotSchema } from './main-agent-character';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const NARRATIVE_CREATE_STORY_ENTITY_OPERATION = 'narrative.createStoryEntity' as const;
export const NARRATIVE_RECORD_STORY_EVENT_OPERATION = 'narrative.recordStoryEvent' as const;
export const NARRATIVE_ASSERT_STORY_FACT_OPERATION = 'narrative.assertStoryFact' as const;
export const NARRATIVE_END_STORY_ASSERTION_OPERATION = 'narrative.endStoryAssertion' as const;
export const NARRATIVE_GET_WORLD_STATE_OPERATION = 'narrative.getWorldStateAt' as const;

export const NARRATIVE_CREATE_STORY_ENTITY_CHANNEL =
  'narrativeos:narrative:create-story-entity' as const;
export const NARRATIVE_RECORD_STORY_EVENT_CHANNEL =
  'narrativeos:narrative:record-story-event' as const;
export const NARRATIVE_ASSERT_STORY_FACT_CHANNEL =
  'narrativeos:narrative:assert-story-fact' as const;
export const NARRATIVE_END_STORY_ASSERTION_CHANNEL =
  'narrativeos:narrative:end-story-assertion' as const;
export const NARRATIVE_GET_WORLD_STATE_CHANNEL =
  'narrativeos:narrative:get-world-state-at' as const;

export const storyEntityTypeIdSchema = z.enum([
  'nos.core.character',
  'nos.core.concept',
  'nos.core.location',
  'nos.core.organization',
  'nos.core.prop',
  'nos.core.world_rule',
]);
export const storyEventTypeSchema = z.enum([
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
]);
export const storyEventRoleSchema = z.enum([
  'actor',
  'affected',
  'beneficiary',
  'instigator',
  'observer',
  'recipient',
  'target',
]);
export const storyReviewStatusSchema = z.enum(['accepted', 'proposed', 'rejected']);
export const storyAssertionKindSchema = z.enum([
  'adaptation_decision',
  'author_decision',
  'event_effect',
  'rule_derived',
  'source_explicit',
  'source_inferred',
]);
export const worldOrdinalSchema = z.number().int().min(0).max(2_147_483_647);
export const narrativeTimeRangeSchema = z
  .object({ endOrdinal: worldOrdinalSchema.nullable(), startOrdinal: worldOrdinalSchema })
  .strict()
  .superRefine((range, context) => {
    if (range.endOrdinal !== null && range.endOrdinal <= range.startOrdinal) {
      context.addIssue({
        code: 'custom',
        message: 'Time range must be a non-empty half-open range.',
      });
    }
  });

export const storyNodeRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('entity'), storyEntityId: z.uuid() }).strict(),
  z.object({ kind: z.literal('event'), storyEventId: z.uuid() }).strict(),
]);

export const storyScalarValueSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('boolean'), value: z.boolean() }).strict(),
  z.object({ kind: z.literal('decimal'), value: z.number().finite() }).strict(),
  z.object({ kind: z.literal('integer'), value: z.number().int() }).strict(),
  z.object({ kind: z.literal('string'), value: z.string().trim().min(1).max(2_000) }).strict(),
]);

export const storyEvidenceSchema = z.discriminatedUnion('kind', [
  z
    .object({
      evidenceId: z.uuid(),
      kind: z.literal('author_decision'),
      note: z.string().trim().min(1).max(500),
    })
    .strict(),
  z
    .object({
      evidenceId: z.uuid(),
      kind: z.literal('source_document'),
      locatorLabel: z.string().trim().min(1).max(200),
      sourceDocumentVersionId: z.uuid(),
    })
    .strict(),
]);
export const storyEvidenceInputSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('author_decision'), note: z.string().trim().min(1).max(500) })
    .strict(),
  z
    .object({
      kind: z.literal('source_document'),
      locatorLabel: z.string().trim().min(1).max(200),
      sourceDocumentVersionId: z.uuid(),
    })
    .strict(),
]);

const dossierTextSchema = z.string().trim().min(1).max(1_000);
const dossierTextListSchema = z.array(z.string().trim().min(1).max(500)).max(12);

export const characterAppearanceStateSchema = z
  .object({
    continuityRequirements: dossierTextListSchema,
    description: dossierTextSchema,
    forbiddenElements: dossierTextListSchema,
    label: z.string().trim().min(1).max(120),
    stateKey: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{0,39}$/u),
    trigger: dossierTextSchema,
  })
  .strict();

export const characterNarrativeProfileSchema = z
  .object({
    appearance: z
      .object({
        everydayStyle: dossierTextSchema,
        hairAndMakeup: dossierTextSchema,
        identityMarkers: dossierTextListSchema,
        stablePhysicalTraits: dossierTextListSchema,
        states: z.array(characterAppearanceStateSchema).max(12),
      })
      .strict(),
    arcDirection: dossierTextSchema,
    centralConflict: dossierTextSchema,
    externalGoal: dossierTextSchema,
    internalNeed: dossierTextSchema,
    personalityTraits: dossierTextListSchema,
    profileKind: z.literal('character'),
    secrets: dossierTextListSchema,
    speechStyle: dossierTextSchema,
    storyFunction: dossierTextSchema,
  })
  .strict();

export const locationNarrativeProfileSchema = z
  .object({
    atmosphere: dossierTextSchema,
    dramaticFunction: dossierTextSchema,
    profileKind: z.literal('location'),
    socialMeaning: dossierTextSchema,
    spatialRules: dossierTextListSchema,
  })
  .strict();

export const organizationNarrativeProfileSchema = z
  .object({
    dramaticFunction: dossierTextSchema,
    hiddenGoal: dossierTextSchema,
    membershipRules: dossierTextListSchema,
    profileKind: z.literal('organization'),
    publicGoal: dossierTextSchema,
    values: dossierTextListSchema,
  })
  .strict();

export const propNarrativeProfileSchema = z
  .object({
    continuityRequirements: dossierTextListSchema,
    dramaticFunction: dossierTextSchema,
    profileKind: z.literal('prop'),
    significance: dossierTextSchema,
  })
  .strict();

export const conceptNarrativeProfileSchema = z
  .object({
    definition: dossierTextSchema,
    dramaticFunction: dossierTextSchema,
    profileKind: z.literal('concept'),
  })
  .strict();

export const worldRuleNarrativeProfileSchema = z
  .object({
    consequences: dossierTextListSchema,
    constraint: dossierTextSchema,
    exceptions: dossierTextListSchema,
    profileKind: z.literal('world_rule'),
  })
  .strict();

export const storyEntityNarrativeProfileSchema = z.discriminatedUnion('profileKind', [
  characterNarrativeProfileSchema,
  conceptNarrativeProfileSchema,
  locationNarrativeProfileSchema,
  organizationNarrativeProfileSchema,
  propNarrativeProfileSchema,
  worldRuleNarrativeProfileSchema,
]);

export const storyEntityVersionSchema = z
  .object({
    aliases: z.array(z.string().trim().min(1).max(120)).max(20),
    canonScopeId: z.uuid(),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    description: z.string().trim().max(2_000),
    displayName: z.string().trim().min(1).max(120),
    entityTypeId: storyEntityTypeIdSchema,
    narrativeProfile: storyEntityNarrativeProfileSchema.nullable().default(null),
    storyEntityId: z.uuid(),
    storyEntityVersionId: z.uuid(),
    version: z.number().int().min(1),
  })
  .strict();

export const storyEventStateDeltaSchema = z.discriminatedUnion('kind', [
  z
    .object({
      assertionId: z.uuid(),
      deltaId: z.uuid(),
      kind: z.literal('assert_fact'),
      ordinal: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      assertionId: z.uuid(),
      deltaId: z.uuid(),
      endWorldOrdinal: worldOrdinalSchema,
      kind: z.literal('end_fact'),
      ordinal: z.number().int().min(0),
    })
    .strict(),
]);

export const storyEventVersionSchema = z
  .object({
    action: z.string().trim().min(1).max(2_000).nullable().default(null),
    branchId: z.uuid(),
    causalPredecessorEventIds: z.array(z.uuid()).max(30).default([]),
    canonScopeId: z.uuid(),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    discourseRange: narrativeTimeRangeSchema.nullable(),
    eventType: storyEventTypeSchema,
    evidence: z.array(storyEvidenceSchema).min(1).max(20),
    locationEntityId: z.uuid().nullable(),
    objective: z.string().trim().min(1).max(1_000).nullable().default(null),
    outcome: z.string().trim().min(1).max(2_000).nullable().default(null),
    participants: z
      .array(z.object({ role: storyEventRoleSchema, storyEntityId: z.uuid() }).strict())
      .max(100),
    realityFrameId: z.uuid(),
    reviewStatus: storyReviewStatusSchema,
    storyEventId: z.uuid(),
    storyEventVersionId: z.uuid(),
    stateDeltas: z.array(storyEventStateDeltaSchema).max(60).default([]),
    title: z.string().trim().min(1).max(160),
    trigger: z.string().trim().min(1).max(1_000).nullable().default(null),
    turn: z.string().trim().min(1).max(1_000).nullable().default(null),
    version: z.number().int().min(1),
    worldRange: narrativeTimeRangeSchema,
  })
  .strict()
  .superRefine((event, context) => {
    const predecessorIds = new Set(event.causalPredecessorEventIds);
    if (predecessorIds.size !== event.causalPredecessorEventIds.length) {
      context.addIssue({ code: 'custom', message: 'Causal predecessors must be unique.' });
    }
    if (predecessorIds.has(event.storyEventId)) {
      context.addIssue({ code: 'custom', message: 'An event cannot cause itself.' });
    }
  });

const assertionBaseShape = {
  assertionId: z.uuid(),
  assertionKind: storyAssertionKindSchema,
  branchId: z.uuid(),
  canonScopeId: z.uuid(),
  confidence: z.number().min(0).max(1),
  createdAt: z.iso.datetime(),
  createdBy: z.literal('user'),
  discourseRange: narrativeTimeRangeSchema.nullable(),
  endedAtWorldOrdinal: worldOrdinalSchema.nullable(),
  evidence: z.array(storyEvidenceSchema).min(1).max(20),
  ontologyReleaseId: z.literal('core:narrative:v1'),
  realityFrameId: z.uuid(),
  reviewStatus: storyReviewStatusSchema,
  subject: storyNodeRefSchema,
  supersedesAssertionId: z.uuid().nullable(),
  worldRange: narrativeTimeRangeSchema,
};
export const storyAssertionSchema = z.discriminatedUnion('predicateKind', [
  z
    .object({
      ...assertionBaseShape,
      object: storyNodeRefSchema,
      predicateDefinitionId: ontologyDefinitionIdSchema,
      predicateKind: z.literal('relation'),
    })
    .strict(),
  z
    .object({
      ...assertionBaseShape,
      predicateDefinitionId: ontologyDefinitionIdSchema,
      predicateKind: z.literal('field'),
      scalarValue: storyScalarValueSchema,
    })
    .strict(),
]);

export const factChangeSetSchema = z
  .object({
    actor: z.literal('user'),
    createdAt: z.iso.datetime(),
    factChangeSetId: z.uuid(),
    fromStoryBaselineId: z.uuid(),
    reason: z.string().trim().min(1).max(500),
    toStoryBaselineId: z.uuid(),
  })
  .strict();
export const storyGraphBaselineSchema = z
  .object({
    canonScopeId: z.uuid(),
    createdAt: z.iso.datetime(),
    factChangeSetId: z.uuid().nullable(),
    mainBranchId: z.uuid(),
    mainRealityFrameId: z.uuid(),
    ontologyReleaseId: z.literal('core:narrative:v1'),
    parentStoryBaselineId: z.uuid().nullable(),
    storyBaselineId: z.uuid(),
    storyDesignVersionId: z.uuid(),
    version: z.number().int().min(1),
  })
  .strict();
export const storyFactMutationResultSchema = z
  .object({
    baseline: storyGraphBaselineSchema,
    changeSet: factChangeSetSchema,
    changedAssertion: storyAssertionSchema.nullable(),
    changedEntity: storyEntityVersionSchema.nullable(),
    changedEvent: storyEventVersionSchema.nullable(),
  })
  .strict();

export const worldStateConflictSchema = z
  .object({
    assertionIds: z.array(z.uuid()).min(2).max(100),
    conflictStrategy: z.enum(['allow_conflict_set', 'reject_overlap', 'replace_current']),
    predicateDefinitionId: ontologyDefinitionIdSchema,
    subject: storyNodeRefSchema,
  })
  .strict();
export const storyInverseRelationViewSchema = z
  .object({
    inversePredicateDefinitionId: ontologyDefinitionIdSchema,
    object: storyNodeRefSchema,
    sourceAssertionId: z.uuid(),
    sourcePredicateDefinitionId: ontologyDefinitionIdSchema,
    subject: storyNodeRefSchema,
  })
  .strict();
export const worldStateSnapshotSchema = z
  .object({
    assertions: z.array(storyAssertionSchema).max(1_000),
    baseline: storyGraphBaselineSchema,
    characterDesign: mainAgentCharacterDesignSnapshotSchema.nullable().optional(),
    conflicts: z.array(worldStateConflictSchema).max(200),
    cursor: z
      .object({
        branchId: z.uuid(),
        canonScopeId: z.uuid(),
        projectId: projectIdSchema,
        realityFrameId: z.uuid(),
        reviewScope: z.enum(['accepted', 'all']),
        storyBaselineId: z.uuid(),
        worldOrdinal: worldOrdinalSchema,
      })
      .strict(),
    entities: z.array(storyEntityVersionSchema).max(1_000),
    events: z.array(storyEventVersionSchema).max(1_000),
    inverseRelations: z.array(storyInverseRelationViewSchema).max(1_000),
  })
  .strict();

const mutationMetadataShape = {
  canonScopeId: z.uuid(),
  expectedStoryBaselineId: z.uuid(),
  idempotencyKey: idempotencyKeySchema,
  projectId: projectIdSchema,
  reason: z.string().trim().min(1).max(500),
};
function requestSchema<T extends z.ZodRawShape>(operation: string, payload: T) {
  return z
    .object({
      operation: z.literal(operation),
      payload: z.object(payload).strict(),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}
function responseSchema<T extends string, R extends z.ZodType>(operation: T, result: R) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result,
      })
      .strict(),
    z
      .object({
        error: protocolErrorSchema,
        ok: z.literal(false),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
      })
      .strict(),
  ]);
}

export const narrativeCreateStoryEntityRequestSchema = requestSchema(
  NARRATIVE_CREATE_STORY_ENTITY_OPERATION,
  {
    ...mutationMetadataShape,
    aliases: z.array(z.string().trim().min(1).max(120)).max(20),
    description: z.string().trim().max(2_000),
    displayName: z.string().trim().min(1).max(120),
    entityTypeId: storyEntityTypeIdSchema,
    narrativeProfile: storyEntityNarrativeProfileSchema.nullable().optional(),
  },
);
export const narrativeRecordStoryEventRequestSchema = requestSchema(
  NARRATIVE_RECORD_STORY_EVENT_OPERATION,
  {
    ...mutationMetadataShape,
    branchId: z.uuid(),
    discourseRange: narrativeTimeRangeSchema.nullable(),
    eventType: storyEventTypeSchema,
    evidence: z.array(storyEvidenceInputSchema).min(1).max(20),
    locationEntityId: z.uuid().nullable(),
    participants: z
      .array(z.object({ role: storyEventRoleSchema, storyEntityId: z.uuid() }).strict())
      .max(100),
    realityFrameId: z.uuid(),
    title: z.string().trim().min(1).max(160),
    worldRange: narrativeTimeRangeSchema,
  },
);
const assertionInputShape = {
  ...mutationMetadataShape,
  assertionKind: z.enum(['adaptation_decision', 'author_decision', 'source_explicit']),
  branchId: z.uuid(),
  confidence: z.number().min(0).max(1),
  discourseRange: narrativeTimeRangeSchema.nullable(),
  evidence: z.array(storyEvidenceInputSchema).min(1).max(20),
  realityFrameId: z.uuid(),
  subject: storyNodeRefSchema,
  supersedesAssertionId: z.uuid().nullable(),
  worldRange: narrativeTimeRangeSchema,
};
export const narrativeAssertStoryFactRequestSchema = requestSchema(
  NARRATIVE_ASSERT_STORY_FACT_OPERATION,
  {
    ...assertionInputShape,
    assertion: z.discriminatedUnion('predicateKind', [
      z
        .object({
          object: storyNodeRefSchema,
          predicateDefinitionId: ontologyDefinitionIdSchema,
          predicateKind: z.literal('relation'),
        })
        .strict(),
      z
        .object({
          predicateDefinitionId: ontologyDefinitionIdSchema,
          predicateKind: z.literal('field'),
          scalarValue: storyScalarValueSchema,
        })
        .strict(),
    ]),
  },
);
export const narrativeEndStoryAssertionRequestSchema = requestSchema(
  NARRATIVE_END_STORY_ASSERTION_OPERATION,
  {
    ...mutationMetadataShape,
    assertionId: z.uuid(),
    endWorldOrdinal: worldOrdinalSchema,
  },
);
export const narrativeGetWorldStateRequestSchema = requestSchema(
  NARRATIVE_GET_WORLD_STATE_OPERATION,
  {
    branchId: z.uuid(),
    canonScopeId: z.uuid(),
    entityIds: z.array(z.uuid()).max(200),
    projectId: projectIdSchema,
    realityFrameId: z.uuid(),
    reviewScope: z.enum(['accepted', 'all']),
    storyBaselineId: z.uuid(),
    worldOrdinal: worldOrdinalSchema,
  },
);

export const narrativeCreateStoryEntityResponseSchema = responseSchema(
  NARRATIVE_CREATE_STORY_ENTITY_OPERATION,
  storyFactMutationResultSchema,
);
export const narrativeRecordStoryEventResponseSchema = responseSchema(
  NARRATIVE_RECORD_STORY_EVENT_OPERATION,
  storyFactMutationResultSchema,
);
export const narrativeAssertStoryFactResponseSchema = responseSchema(
  NARRATIVE_ASSERT_STORY_FACT_OPERATION,
  storyFactMutationResultSchema,
);
export const narrativeEndStoryAssertionResponseSchema = responseSchema(
  NARRATIVE_END_STORY_ASSERTION_OPERATION,
  storyFactMutationResultSchema,
);
export const narrativeGetWorldStateResponseSchema = responseSchema(
  NARRATIVE_GET_WORLD_STATE_OPERATION,
  worldStateSnapshotSchema,
);

export type NarrativeCreateStoryEntityRequest = z.infer<
  typeof narrativeCreateStoryEntityRequestSchema
>;
export type NarrativeRecordStoryEventRequest = z.infer<
  typeof narrativeRecordStoryEventRequestSchema
>;
export type NarrativeAssertStoryFactRequest = z.infer<typeof narrativeAssertStoryFactRequestSchema>;
export type NarrativeEndStoryAssertionRequest = z.infer<
  typeof narrativeEndStoryAssertionRequestSchema
>;
export type NarrativeGetWorldStateRequest = z.infer<typeof narrativeGetWorldStateRequestSchema>;
export type CharacterAppearanceState = z.infer<typeof characterAppearanceStateSchema>;
export type CharacterNarrativeProfile = z.infer<typeof characterNarrativeProfileSchema>;
export type StoryEntityNarrativeProfile = z.infer<typeof storyEntityNarrativeProfileSchema>;
export type StoryEntityVersion = z.infer<typeof storyEntityVersionSchema>;
export type StoryEvidenceInput = z.infer<typeof storyEvidenceInputSchema>;
export type StoryEventVersion = z.infer<typeof storyEventVersionSchema>;
export type StoryEventStateDelta = z.infer<typeof storyEventStateDeltaSchema>;
export type StoryAssertion = z.infer<typeof storyAssertionSchema>;
export type StoryGraphBaseline = z.infer<typeof storyGraphBaselineSchema>;
export type StoryInverseRelationView = z.infer<typeof storyInverseRelationViewSchema>;
export type StoryFactMutationResult = z.infer<typeof storyFactMutationResultSchema>;
export type WorldStateSnapshot = z.infer<typeof worldStateSnapshotSchema>;
export type NarrativeGraphResponse =
  | z.infer<typeof narrativeCreateStoryEntityResponseSchema>
  | z.infer<typeof narrativeRecordStoryEventResponseSchema>
  | z.infer<typeof narrativeAssertStoryFactResponseSchema>
  | z.infer<typeof narrativeEndStoryAssertionResponseSchema>
  | z.infer<typeof narrativeGetWorldStateResponseSchema>;

export function createNarrativeCreateStoryEntityRequest(
  requestId: string,
  payload: NarrativeCreateStoryEntityRequest['payload'],
): NarrativeCreateStoryEntityRequest {
  return narrativeCreateStoryEntityRequestSchema.parse({
    operation: NARRATIVE_CREATE_STORY_ENTITY_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeRecordStoryEventRequest(
  requestId: string,
  payload: NarrativeRecordStoryEventRequest['payload'],
): NarrativeRecordStoryEventRequest {
  return narrativeRecordStoryEventRequestSchema.parse({
    operation: NARRATIVE_RECORD_STORY_EVENT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeAssertStoryFactRequest(
  requestId: string,
  payload: NarrativeAssertStoryFactRequest['payload'],
): NarrativeAssertStoryFactRequest {
  return narrativeAssertStoryFactRequestSchema.parse({
    operation: NARRATIVE_ASSERT_STORY_FACT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeEndStoryAssertionRequest(
  requestId: string,
  payload: NarrativeEndStoryAssertionRequest['payload'],
): NarrativeEndStoryAssertionRequest {
  return narrativeEndStoryAssertionRequestSchema.parse({
    operation: NARRATIVE_END_STORY_ASSERTION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetWorldStateRequest(
  requestId: string,
  payload: NarrativeGetWorldStateRequest['payload'],
): NarrativeGetWorldStateRequest {
  return narrativeGetWorldStateRequestSchema.parse({
    operation: NARRATIVE_GET_WORLD_STATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGraphRequest(
  requestId: string,
  request:
    | NarrativeCreateStoryEntityRequest['payload']
    | NarrativeRecordStoryEventRequest['payload']
    | NarrativeAssertStoryFactRequest['payload']
    | NarrativeEndStoryAssertionRequest['payload']
    | NarrativeGetWorldStateRequest['payload'],
  operation:
    | typeof NARRATIVE_CREATE_STORY_ENTITY_OPERATION
    | typeof NARRATIVE_RECORD_STORY_EVENT_OPERATION
    | typeof NARRATIVE_ASSERT_STORY_FACT_OPERATION
    | typeof NARRATIVE_END_STORY_ASSERTION_OPERATION
    | typeof NARRATIVE_GET_WORLD_STATE_OPERATION,
) {
  const schemas = {
    [NARRATIVE_ASSERT_STORY_FACT_OPERATION]: narrativeAssertStoryFactRequestSchema,
    [NARRATIVE_CREATE_STORY_ENTITY_OPERATION]: narrativeCreateStoryEntityRequestSchema,
    [NARRATIVE_END_STORY_ASSERTION_OPERATION]: narrativeEndStoryAssertionRequestSchema,
    [NARRATIVE_GET_WORLD_STATE_OPERATION]: narrativeGetWorldStateRequestSchema,
    [NARRATIVE_RECORD_STORY_EVENT_OPERATION]: narrativeRecordStoryEventRequestSchema,
  } as const;
  return schemas[operation].parse({
    operation,
    payload: request,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGraphErrorResponse(
  operation:
    | typeof NARRATIVE_CREATE_STORY_ENTITY_OPERATION
    | typeof NARRATIVE_RECORD_STORY_EVENT_OPERATION
    | typeof NARRATIVE_ASSERT_STORY_FACT_OPERATION
    | typeof NARRATIVE_END_STORY_ASSERTION_OPERATION
    | typeof NARRATIVE_GET_WORLD_STATE_OPERATION,
  requestId: string,
  error: ProtocolError,
): NarrativeGraphResponse {
  const schemas = {
    [NARRATIVE_ASSERT_STORY_FACT_OPERATION]: narrativeAssertStoryFactResponseSchema,
    [NARRATIVE_CREATE_STORY_ENTITY_OPERATION]: narrativeCreateStoryEntityResponseSchema,
    [NARRATIVE_END_STORY_ASSERTION_OPERATION]: narrativeEndStoryAssertionResponseSchema,
    [NARRATIVE_GET_WORLD_STATE_OPERATION]: narrativeGetWorldStateResponseSchema,
    [NARRATIVE_RECORD_STORY_EVENT_OPERATION]: narrativeRecordStoryEventResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as NarrativeGraphResponse;
}
