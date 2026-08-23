import { z } from 'zod';

import {
  factChangeSetSchema,
  narrativeTimeRangeSchema,
  storyEvidenceInputSchema,
  storyEvidenceSchema,
  storyGraphBaselineSchema,
  storyNodeRefSchema,
  storyReviewStatusSchema,
  storyScalarValueSchema,
  worldOrdinalSchema,
} from './narrative-graph';
import { ontologyDefinitionIdSchema } from './narrative-ontology';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const NARRATIVE_CREATE_PROPOSITION_OPERATION = 'narrative.createProposition' as const;
export const NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION =
  'narrative.setCharacterEpistemicState' as const;
export const NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION =
  'narrative.setAudienceDisclosureState' as const;
export const NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION =
  'narrative.getCharacterKnowledgeAt' as const;
export const NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION =
  'narrative.getAudienceDisclosureAt' as const;

export const NARRATIVE_CREATE_PROPOSITION_CHANNEL =
  'narrativeos:narrative:create-proposition' as const;
export const NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_CHANNEL =
  'narrativeos:narrative:set-character-epistemic-state' as const;
export const NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_CHANNEL =
  'narrativeos:narrative:set-audience-disclosure-state' as const;
export const NARRATIVE_GET_CHARACTER_KNOWLEDGE_CHANNEL =
  'narrativeos:narrative:get-character-knowledge-at' as const;
export const NARRATIVE_GET_AUDIENCE_DISCLOSURE_CHANNEL =
  'narrativeos:narrative:get-audience-disclosure-at' as const;

export const epistemicStanceSchema = z.enum([
  'believes',
  'denies',
  'forgotten',
  'knows',
  'misinformed',
  'suspects',
  'unknown',
]);
export const epistemicCauseKindSchema = z.enum([
  'deceived',
  'discovers',
  'forgets',
  'infers',
  'perceives',
  'revises',
  'told',
]);
export const audienceDisclosureStateValueSchema = z.enum([
  'disconfirmed',
  'hidden',
  'hinted',
  'partial',
  'revealed',
]);
export const audienceScopeSchema = z.literal('general');

export const propositionClaimSchema = z.discriminatedUnion('predicateKind', [
  z
    .object({
      object: storyNodeRefSchema,
      predicateDefinitionId: ontologyDefinitionIdSchema,
      predicateKind: z.literal('relation'),
      subject: storyNodeRefSchema,
    })
    .strict(),
  z
    .object({
      predicateDefinitionId: ontologyDefinitionIdSchema,
      predicateKind: z.literal('field'),
      scalarValue: storyScalarValueSchema,
      subject: storyNodeRefSchema,
    })
    .strict(),
]);

export const epistemicCauseSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('author_decision'), note: z.string().trim().min(1).max(500) })
    .strict(),
  z
    .object({
      cognitiveCause: epistemicCauseKindSchema,
      kind: z.literal('story_event'),
      storyEventId: z.uuid(),
    })
    .strict(),
]);
export const audienceDisclosureSourceSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('author_decision'), note: z.string().trim().min(1).max(500) })
    .strict(),
  z.object({ kind: z.literal('story_event'), storyEventId: z.uuid() }).strict(),
]);

export const propositionVersionSchema = z
  .object({
    canonScopeId: z.uuid(),
    canonicalExpression: z.string().trim().min(1).max(500),
    claim: propositionClaimSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    evidence: z.array(storyEvidenceSchema).min(1).max(20),
    ontologyReleaseId: z.literal('core:narrative:v1'),
    propositionId: z.uuid(),
    propositionVersionId: z.uuid(),
    reviewStatus: storyReviewStatusSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const characterEpistemicStateSchema = z
  .object({
    branchId: z.uuid(),
    canonScopeId: z.uuid(),
    cause: epistemicCauseSchema,
    confidence: z.number().min(0).max(1),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    endedAtWorldOrdinal: worldOrdinalSchema.nullable(),
    epistemicStateId: z.uuid(),
    evidence: z.array(storyEvidenceSchema).min(1).max(20),
    holderCharacterId: z.uuid(),
    propositionId: z.uuid(),
    realityFrameId: z.uuid(),
    reviewStatus: storyReviewStatusSchema,
    stance: epistemicStanceSchema,
    supersedesEpistemicStateId: z.uuid().nullable(),
    worldRange: narrativeTimeRangeSchema,
  })
  .strict();

export const audienceDisclosureStateSchema = z
  .object({
    audienceScope: audienceScopeSchema,
    branchId: z.uuid(),
    canonScopeId: z.uuid(),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    disclosureState: audienceDisclosureStateValueSchema,
    disclosureStateId: z.uuid(),
    discourseRange: narrativeTimeRangeSchema,
    endedAtDiscourseOrdinal: worldOrdinalSchema.nullable(),
    evidence: z.array(storyEvidenceSchema).min(1).max(20),
    propositionId: z.uuid(),
    realityFrameId: z.uuid(),
    reviewStatus: storyReviewStatusSchema,
    source: audienceDisclosureSourceSchema,
    supersedesDisclosureStateId: z.uuid().nullable(),
  })
  .strict();

export const epistemicConflictSchema = z
  .object({
    epistemicStateIds: z.array(z.uuid()).min(2).max(100),
    holderCharacterId: z.uuid(),
    propositionId: z.uuid(),
  })
  .strict();
export const disclosureConflictSchema = z
  .object({
    audienceScope: audienceScopeSchema,
    disclosureStateIds: z.array(z.uuid()).min(2).max(100),
    propositionId: z.uuid(),
  })
  .strict();

const mutationMetadataShape = {
  canonScopeId: z.uuid(),
  expectedStoryBaselineId: z.uuid(),
  idempotencyKey: idempotencyKeySchema,
  projectId: projectIdSchema,
  reason: z.string().trim().min(1).max(500),
};
const graphCoordinatesShape = {
  branchId: z.uuid(),
  realityFrameId: z.uuid(),
};

function requestSchema<T extends z.ZodRawShape, O extends string>(operation: O, payload: T) {
  return z
    .object({
      operation: z.literal(operation),
      payload: z.object(payload).strict(),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}

function responseSchema<O extends string, R extends z.ZodType>(operation: O, result: R) {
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

export const narrativeCreatePropositionRequestSchema = requestSchema(
  NARRATIVE_CREATE_PROPOSITION_OPERATION,
  {
    ...mutationMetadataShape,
    canonicalExpression: z.string().trim().min(1).max(500),
    claim: propositionClaimSchema,
    evidence: z.array(storyEvidenceInputSchema).min(1).max(20),
  },
);
export const narrativeSetCharacterEpistemicStateRequestSchema = requestSchema(
  NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION,
  {
    ...mutationMetadataShape,
    ...graphCoordinatesShape,
    cause: epistemicCauseSchema,
    confidence: z.number().min(0).max(1),
    evidence: z.array(storyEvidenceInputSchema).min(1).max(20),
    holderCharacterId: z.uuid(),
    propositionId: z.uuid(),
    stance: epistemicStanceSchema,
    supersedesEpistemicStateId: z.uuid().nullable(),
    worldRange: narrativeTimeRangeSchema,
  },
);
export const narrativeSetAudienceDisclosureStateRequestSchema = requestSchema(
  NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION,
  {
    ...mutationMetadataShape,
    ...graphCoordinatesShape,
    audienceScope: audienceScopeSchema,
    disclosureState: audienceDisclosureStateValueSchema,
    discourseRange: narrativeTimeRangeSchema,
    evidence: z.array(storyEvidenceInputSchema).min(1).max(20),
    propositionId: z.uuid(),
    source: audienceDisclosureSourceSchema,
    supersedesDisclosureStateId: z.uuid().nullable(),
  },
);

const queryCoordinatesShape = {
  branchId: z.uuid(),
  canonScopeId: z.uuid(),
  projectId: projectIdSchema,
  realityFrameId: z.uuid(),
  reviewScope: z.enum(['accepted', 'all']),
  storyBaselineId: z.uuid(),
};
export const narrativeGetCharacterKnowledgeRequestSchema = requestSchema(
  NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION,
  {
    ...queryCoordinatesShape,
    characterIds: z.array(z.uuid()).max(200),
    propositionIds: z.array(z.uuid()).max(200),
    worldOrdinal: worldOrdinalSchema,
  },
);
export const narrativeGetAudienceDisclosureRequestSchema = requestSchema(
  NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION,
  {
    ...queryCoordinatesShape,
    audienceScope: audienceScopeSchema,
    discourseOrdinal: worldOrdinalSchema,
    propositionIds: z.array(z.uuid()).max(200),
  },
);

export const cognitionMutationResultSchema = z
  .object({
    baseline: storyGraphBaselineSchema,
    changeSet: factChangeSetSchema,
    changedAudienceDisclosureState: audienceDisclosureStateSchema.nullable(),
    changedCharacterEpistemicState: characterEpistemicStateSchema.nullable(),
    changedProposition: propositionVersionSchema.nullable(),
  })
  .strict();
export const characterKnowledgeSnapshotSchema = z
  .object({
    baseline: storyGraphBaselineSchema,
    conflicts: z.array(epistemicConflictSchema).max(200),
    cursor: z
      .object({
        ...queryCoordinatesShape,
        characterIds: z.array(z.uuid()).max(200),
        propositionIds: z.array(z.uuid()).max(200),
        worldOrdinal: worldOrdinalSchema,
      })
      .strict(),
    propositions: z.array(propositionVersionSchema).max(1_000),
    states: z.array(characterEpistemicStateSchema).max(1_000),
  })
  .strict();
export const audienceDisclosureSnapshotSchema = z
  .object({
    baseline: storyGraphBaselineSchema,
    conflicts: z.array(disclosureConflictSchema).max(200),
    cursor: z
      .object({
        ...queryCoordinatesShape,
        audienceScope: audienceScopeSchema,
        discourseOrdinal: worldOrdinalSchema,
        propositionIds: z.array(z.uuid()).max(200),
      })
      .strict(),
    propositions: z.array(propositionVersionSchema).max(1_000),
    states: z.array(audienceDisclosureStateSchema).max(1_000),
  })
  .strict();

export const narrativeCreatePropositionResponseSchema = responseSchema(
  NARRATIVE_CREATE_PROPOSITION_OPERATION,
  cognitionMutationResultSchema,
);
export const narrativeSetCharacterEpistemicStateResponseSchema = responseSchema(
  NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION,
  cognitionMutationResultSchema,
);
export const narrativeSetAudienceDisclosureStateResponseSchema = responseSchema(
  NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION,
  cognitionMutationResultSchema,
);
export const narrativeGetCharacterKnowledgeResponseSchema = responseSchema(
  NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION,
  characterKnowledgeSnapshotSchema,
);
export const narrativeGetAudienceDisclosureResponseSchema = responseSchema(
  NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION,
  audienceDisclosureSnapshotSchema,
);

export type NarrativeCreatePropositionRequest = z.infer<
  typeof narrativeCreatePropositionRequestSchema
>;
export type NarrativeSetCharacterEpistemicStateRequest = z.infer<
  typeof narrativeSetCharacterEpistemicStateRequestSchema
>;
export type NarrativeSetAudienceDisclosureStateRequest = z.infer<
  typeof narrativeSetAudienceDisclosureStateRequestSchema
>;
export type NarrativeGetCharacterKnowledgeRequest = z.infer<
  typeof narrativeGetCharacterKnowledgeRequestSchema
>;
export type NarrativeGetAudienceDisclosureRequest = z.infer<
  typeof narrativeGetAudienceDisclosureRequestSchema
>;
export type PropositionVersion = z.infer<typeof propositionVersionSchema>;
export type CharacterEpistemicState = z.infer<typeof characterEpistemicStateSchema>;
export type AudienceDisclosureState = z.infer<typeof audienceDisclosureStateSchema>;
export type CognitionMutationResult = z.infer<typeof cognitionMutationResultSchema>;
export type CharacterKnowledgeSnapshot = z.infer<typeof characterKnowledgeSnapshotSchema>;
export type AudienceDisclosureSnapshot = z.infer<typeof audienceDisclosureSnapshotSchema>;
export type NarrativeCognitionResponse =
  | z.infer<typeof narrativeCreatePropositionResponseSchema>
  | z.infer<typeof narrativeSetCharacterEpistemicStateResponseSchema>
  | z.infer<typeof narrativeSetAudienceDisclosureStateResponseSchema>
  | z.infer<typeof narrativeGetCharacterKnowledgeResponseSchema>
  | z.infer<typeof narrativeGetAudienceDisclosureResponseSchema>;

export function createNarrativeCreatePropositionRequest(
  requestId: string,
  payload: NarrativeCreatePropositionRequest['payload'],
): NarrativeCreatePropositionRequest {
  return narrativeCreatePropositionRequestSchema.parse({
    operation: NARRATIVE_CREATE_PROPOSITION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeSetCharacterEpistemicStateRequest(
  requestId: string,
  payload: NarrativeSetCharacterEpistemicStateRequest['payload'],
): NarrativeSetCharacterEpistemicStateRequest {
  return narrativeSetCharacterEpistemicStateRequestSchema.parse({
    operation: NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeSetAudienceDisclosureStateRequest(
  requestId: string,
  payload: NarrativeSetAudienceDisclosureStateRequest['payload'],
): NarrativeSetAudienceDisclosureStateRequest {
  return narrativeSetAudienceDisclosureStateRequestSchema.parse({
    operation: NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetCharacterKnowledgeRequest(
  requestId: string,
  payload: NarrativeGetCharacterKnowledgeRequest['payload'],
): NarrativeGetCharacterKnowledgeRequest {
  return narrativeGetCharacterKnowledgeRequestSchema.parse({
    operation: NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetAudienceDisclosureRequest(
  requestId: string,
  payload: NarrativeGetAudienceDisclosureRequest['payload'],
): NarrativeGetAudienceDisclosureRequest {
  return narrativeGetAudienceDisclosureRequestSchema.parse({
    operation: NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeCognitionErrorResponse(
  operation:
    | typeof NARRATIVE_CREATE_PROPOSITION_OPERATION
    | typeof NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION
    | typeof NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION
    | typeof NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION
    | typeof NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION,
  requestId: string,
  error: ProtocolError,
): NarrativeCognitionResponse {
  const schemas = {
    [NARRATIVE_CREATE_PROPOSITION_OPERATION]: narrativeCreatePropositionResponseSchema,
    [NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION]: narrativeGetAudienceDisclosureResponseSchema,
    [NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION]: narrativeGetCharacterKnowledgeResponseSchema,
    [NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION]:
      narrativeSetAudienceDisclosureStateResponseSchema,
    [NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION]:
      narrativeSetCharacterEpistemicStateResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as NarrativeCognitionResponse;
}
