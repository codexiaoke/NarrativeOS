import { z } from 'zod';

import {
  artifactIdSchema,
  artifactMediaTypeSchema,
  artifactSha256Schema,
  artifactStoreIdSchema,
} from './artifact';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const NARRATIVE_INITIALIZE_OPERATION = 'narrative.initialize' as const;
export const NARRATIVE_GET_OVERVIEW_OPERATION = 'narrative.getOverview' as const;
export const NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION =
  'narrative.registerSourceDocument' as const;
export const NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION =
  'narrative.registerTargetRealization' as const;

export const NARRATIVE_INITIALIZE_CHANNEL = 'narrativeos:narrative:initialize' as const;
export const NARRATIVE_GET_OVERVIEW_CHANNEL = 'narrativeos:narrative:get-overview' as const;
export const NARRATIVE_REGISTER_SOURCE_DOCUMENT_CHANNEL =
  'narrativeos:narrative:register-source-document' as const;
export const NARRATIVE_REGISTER_TARGET_REALIZATION_CHANNEL =
  'narrativeos:narrative:register-target-realization' as const;

export const narrativeModeSchema = z.enum(['adaptation', 'original']);
export const canonKindSchema = z.enum(['source', 'target']);
export const sourceDocumentTypeSchema = z.enum(['novel', 'reference', 'screenplay']);
export const narrativeRealizationTypeSchema = z.enum(['prose', 'screenplay']);
export const narrativeTitleSchema = z.string().trim().min(1).max(120);
export const narrativeLoglineSchema = z.string().trim().min(1).max(500);

export const narrativeArtifactRefSchema = z
  .object({
    artifactId: artifactIdSchema,
    byteSize: z.number().int().min(1).max(67_108_864),
    displayName: z.string().min(1).max(255),
    mediaType: artifactMediaTypeSchema,
    sha256: artifactSha256Schema,
    storeId: artifactStoreIdSchema,
  })
  .strict();

export const canonScopeSchema = z
  .object({
    canonScopeId: z.uuid(),
    kind: canonKindSchema,
    label: narrativeTitleSchema,
  })
  .strict();

export const storyCoreDocumentSchema = z
  .object({
    centralConflict: z
      .object({
        dilemma: z.string().trim().min(1).max(1_200),
        opposition: z.string().trim().min(1).max(1_200),
      })
      .strict(),
    dramaticQuestion: z.string().trim().min(1).max(800),
    emotionalPromise: z
      .object({
        audienceExperience: z.string().trim().min(1).max(1_000),
        endingDirection: z.string().trim().min(1).max(1_000),
      })
      .strict(),
    premise: z.string().trim().min(1).max(2_000),
    protagonistDrive: z
      .object({
        externalGoal: z.string().trim().min(1).max(1_000),
        innerNeed: z.string().trim().min(1).max(1_000),
        role: z.string().trim().min(1).max(500),
      })
      .strict(),
    stakes: z
      .object({
        personal: z.string().trim().min(1).max(800),
        relational: z.string().trim().min(1).max(800),
        wider: z.string().trim().min(1).max(800),
      })
      .strict(),
    storyEngine: z
      .object({
        escalationPattern: z.string().trim().min(1).max(1_200),
        recurringMechanism: z.string().trim().min(1).max(1_200),
      })
      .strict(),
    thematicArgument: z
      .object({
        counterPosition: z.string().trim().min(1).max(800),
        position: z.string().trim().min(1).max(800),
        transformation: z.string().trim().min(1).max(1_000),
      })
      .strict(),
  })
  .strict();

export const completeStoryEpisodeSchema = z
  .object({
    closingHook: z.string().trim().min(8).max(800),
    complication: z.string().trim().min(12).max(1_200),
    decision: z.string().trim().min(12).max(1_200),
    episodeGoal: z.string().trim().min(12).max(1_000),
    episodeNumber: z.number().int().min(1).max(1_000),
    openingHook: z.string().trim().min(8).max(800),
    revelation: z.string().trim().min(12).max(1_200),
    stateChange: z.string().trim().min(12).max(1_200),
    synopsis: z.string().trim().min(60).max(3_000),
    title: narrativeTitleSchema,
  })
  .strict();

export const completeStoryDocumentSchema = z
  .object({
    causalSpine: z
      .object({
        causalChain: z
          .array(
            z
              .object({
                cause: z.string().trim().min(12).max(800),
                effect: z.string().trim().min(12).max(800),
              })
              .strict(),
          )
          .min(3)
          .max(16),
        setupPayoffs: z
          .array(
            z
              .object({
                introducedInEpisode: z.number().int().min(1).max(1_000),
                payoff: z.string().trim().min(8).max(800),
                payoffEpisode: z.number().int().min(1).max(1_000),
                setup: z.string().trim().min(8).max(800),
              })
              .strict(),
          )
          .min(1)
          .max(24),
        storyTruth: z.string().trim().min(80).max(3_000),
      })
      .strict(),
    ending: z
      .object({
        centralQuestionAnswer: z.string().trim().min(40).max(2_000),
        cost: z.string().trim().min(12).max(1_000),
        finalState: z.string().trim().min(20).max(1_500),
        protagonistChoice: z.string().trim().min(20).max(1_500),
        relationshipOutcome: z.string().trim().min(20).max(1_500),
      })
      .strict(),
    episodes: z.array(completeStoryEpisodeSchema).min(1).max(1_000),
    synopsis: z.string().trim().min(120).max(8_000),
  })
  .strict();

export const storyDesignVersionSchema = z
  .object({
    completeStory: completeStoryDocumentSchema.nullable().default(null),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    logline: narrativeLoglineSchema,
    storyCore: storyCoreDocumentSchema.nullable().default(null),
    themeDirection: z.string().trim().min(1).max(500).nullable(),
    storyDesignVersionId: z.uuid(),
    title: narrativeTitleSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const storyBaselineSchema = z
  .object({
    canonScopeId: z.uuid(),
    createdAt: z.iso.datetime(),
    mainBranchId: z.uuid(),
    mainRealityFrameId: z.uuid(),
    ontologyVersionKey: z.literal('core:narrative:v1'),
    storyBaselineId: z.uuid(),
    storyDesignVersionId: z.uuid(),
    version: z.number().int().min(1),
  })
  .strict();

export const sourceDocumentVersionSchema = z
  .object({
    artifact: narrativeArtifactRefSchema,
    canonScopeId: z.uuid(),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    parentVersionId: z.uuid().nullable(),
    sourceDocumentType: sourceDocumentTypeSchema,
    sourceDocumentVersionId: z.uuid(),
    sourceWorkId: z.uuid(),
    title: narrativeTitleSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const narrativeRealizationVersionSchema = z
  .object({
    artifact: narrativeArtifactRefSchema,
    canonScopeId: z.uuid(),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    narrativeRealizationId: z.uuid(),
    narrativeRealizationVersionId: z.uuid(),
    parentVersionId: z.uuid().nullable(),
    realizationType: narrativeRealizationTypeSchema,
    storyBaselineId: z.uuid(),
    title: narrativeTitleSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const narrativeOverviewSchema = z
  .object({
    currentStoryBaseline: storyBaselineSchema,
    currentStoryDesign: storyDesignVersionSchema,
    initializedAt: z.iso.datetime(),
    mode: narrativeModeSchema,
    narrativeProjectId: z.uuid(),
    projectId: projectIdSchema,
    realizations: z.array(narrativeRealizationVersionSchema).max(100),
    sources: z.array(sourceDocumentVersionSchema).max(100),
    sourceCanons: z.array(canonScopeSchema).max(100),
    targetCanon: canonScopeSchema,
  })
  .strict();

function commandRequest<T extends z.ZodRawShape>(operation: string, payload: T) {
  return z
    .object({
      operation: z.literal(operation),
      payload: z.object(payload).strict(),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}

export const narrativeInitializeRequestSchema = commandRequest(NARRATIVE_INITIALIZE_OPERATION, {
  idempotencyKey: idempotencyKeySchema,
  logline: narrativeLoglineSchema,
  mode: narrativeModeSchema,
  projectId: projectIdSchema,
  title: narrativeTitleSchema,
});
export const narrativeGetOverviewRequestSchema = commandRequest(NARRATIVE_GET_OVERVIEW_OPERATION, {
  projectId: projectIdSchema,
});
export const narrativeRegisterSourceDocumentRequestSchema = commandRequest(
  NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION,
  {
    artifactId: artifactIdSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    sourceDocumentType: sourceDocumentTypeSchema,
    title: narrativeTitleSchema,
  },
);
export const narrativeRegisterTargetRealizationRequestSchema = commandRequest(
  NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
  {
    artifactId: artifactIdSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    realizationType: narrativeRealizationTypeSchema,
    title: narrativeTitleSchema,
  },
);

type NarrativeProtocolOperation =
  | typeof NARRATIVE_GET_OVERVIEW_OPERATION
  | typeof NARRATIVE_INITIALIZE_OPERATION
  | typeof NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION
  | typeof NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION;

function responseSchema<T extends NarrativeProtocolOperation, R extends z.ZodType>(
  operation: T,
  resultSchema: R,
) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result: resultSchema,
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

export const narrativeInitializeResponseSchema = responseSchema(
  NARRATIVE_INITIALIZE_OPERATION,
  narrativeOverviewSchema,
);
export const narrativeGetOverviewResponseSchema = responseSchema(
  NARRATIVE_GET_OVERVIEW_OPERATION,
  narrativeOverviewSchema.nullable(),
);
export const narrativeRegisterSourceDocumentResponseSchema = responseSchema(
  NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION,
  narrativeOverviewSchema,
);
export const narrativeRegisterTargetRealizationResponseSchema = responseSchema(
  NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
  narrativeOverviewSchema,
);

export type NarrativeOverview = z.infer<typeof narrativeOverviewSchema>;
export type NarrativeMode = z.infer<typeof narrativeModeSchema>;
export type StoryCoreDocument = z.infer<typeof storyCoreDocumentSchema>;
export type CompleteStoryDocument = z.infer<typeof completeStoryDocumentSchema>;
export type CompleteStoryEpisode = z.infer<typeof completeStoryEpisodeSchema>;
export type NarrativeInitializeRequest = z.infer<typeof narrativeInitializeRequestSchema>;
export type NarrativeGetOverviewRequest = z.infer<typeof narrativeGetOverviewRequestSchema>;
export type NarrativeRegisterSourceDocumentRequest = z.infer<
  typeof narrativeRegisterSourceDocumentRequestSchema
>;
export type NarrativeRegisterTargetRealizationRequest = z.infer<
  typeof narrativeRegisterTargetRealizationRequestSchema
>;
export type NarrativeResponse =
  | z.infer<typeof narrativeInitializeResponseSchema>
  | z.infer<typeof narrativeGetOverviewResponseSchema>
  | z.infer<typeof narrativeRegisterSourceDocumentResponseSchema>
  | z.infer<typeof narrativeRegisterTargetRealizationResponseSchema>;

export function createNarrativeInitializeRequest(
  requestId: string,
  payload: NarrativeInitializeRequest['payload'],
): NarrativeInitializeRequest {
  return narrativeInitializeRequestSchema.parse({
    operation: NARRATIVE_INITIALIZE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetOverviewRequest(
  requestId: string,
  projectId: string,
): NarrativeGetOverviewRequest {
  return narrativeGetOverviewRequestSchema.parse({
    operation: NARRATIVE_GET_OVERVIEW_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeRegisterSourceDocumentRequest(
  requestId: string,
  payload: NarrativeRegisterSourceDocumentRequest['payload'],
): NarrativeRegisterSourceDocumentRequest {
  return narrativeRegisterSourceDocumentRequestSchema.parse({
    operation: NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeRegisterTargetRealizationRequest(
  requestId: string,
  payload: NarrativeRegisterTargetRealizationRequest['payload'],
): NarrativeRegisterTargetRealizationRequest {
  return narrativeRegisterTargetRealizationRequestSchema.parse({
    operation: NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeErrorResponse(
  operation:
    | typeof NARRATIVE_GET_OVERVIEW_OPERATION
    | typeof NARRATIVE_INITIALIZE_OPERATION
    | typeof NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION
    | typeof NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
  requestId: string,
  error: ProtocolError,
): NarrativeResponse {
  const schema =
    operation === NARRATIVE_INITIALIZE_OPERATION
      ? narrativeInitializeResponseSchema
      : operation === NARRATIVE_GET_OVERVIEW_OPERATION
        ? narrativeGetOverviewResponseSchema
        : operation === NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION
          ? narrativeRegisterSourceDocumentResponseSchema
          : narrativeRegisterTargetRealizationResponseSchema;
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
