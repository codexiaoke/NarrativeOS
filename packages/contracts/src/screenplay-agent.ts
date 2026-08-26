import { z } from 'zod';

import { structuredScriptDraftSchema, structuredScriptVersionSchema } from './narrative-script';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';
import {
  storyAgentCandidateStatusSchema,
  storyAgentProviderSchema,
  storyAgentRunStatusSchema,
  storyCandidateReviewReadinessSchema,
} from './story-agent';

export const NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION =
  'narrative.startScreenplayAgentRun' as const;
export const NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION =
  'narrative.getScreenplayAgentWorkspace' as const;
export const NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION =
  'narrative.cancelScreenplayAgentRun' as const;
export const NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION =
  'narrative.adoptScreenplayAgentCandidate' as const;
export const NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION =
  'narrative.rejectScreenplayAgentCandidate' as const;

export const NARRATIVE_START_SCREENPLAY_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:start-screenplay-agent-run' as const;
export const NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_CHANNEL =
  'narrativeos:narrative:get-screenplay-agent-workspace' as const;
export const NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:cancel-screenplay-agent-run' as const;
export const NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:adopt-screenplay-agent-candidate' as const;
export const NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:reject-screenplay-agent-candidate' as const;

export const screenplayAgentProposalSchema = z
  .object({
    coverage: z
      .object({
        nextScope: z.string().trim().min(1).max(500).nullable(),
        sceneContractIds: z.array(z.uuid()).min(1).max(6),
        status: z.enum(['complete', 'in_progress']),
      })
      .strict(),
    rationale: z.string().trim().min(1).max(2_000),
    script: structuredScriptDraftSchema,
    summary: z.string().trim().min(1).max(500),
  })
  .strict()
  .superRefine((value, context) => {
    const sceneContractIds = value.script.scenes.map((scene) => scene.sceneContractId);
    if (
      sceneContractIds.length !== value.coverage.sceneContractIds.length ||
      sceneContractIds.some((id, index) => id !== value.coverage.sceneContractIds[index])
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Coverage must list Script Scene Contract IDs in Script Scene order.',
        path: ['coverage', 'sceneContractIds'],
      });
    }
  });

export const screenplayAgentRunSchema = z
  .object({
    agentPresetVersionId: z.string().min(1).max(160),
    attemptCount: z.number().int().min(0).max(10),
    basePlotPlanVersionId: z.uuid(),
    baseScriptHandoffVersionId: z.uuid(),
    baseStoryBaselineId: z.uuid(),
    baseStructuredScriptVersionId: z.uuid().nullable(),
    completedAt: z.iso.datetime().nullable(),
    contextSnapshotId: z.uuid(),
    createdAt: z.iso.datetime(),
    errorCode: z.string().min(1).max(80).nullable(),
    modelId: z.string().min(1).max(120),
    promptTemplateVersionId: z.string().min(1).max(160),
    providerId: z.enum(['deepseek', 'loopback_openai']),
    runId: z.uuid(),
    status: storyAgentRunStatusSchema,
  })
  .strict();

export const screenplayAgentCandidateSchema = z
  .object({
    candidateId: z.uuid(),
    content: screenplayAgentProposalSchema,
    createdAt: z.iso.datetime(),
    runId: z.uuid(),
    status: storyAgentCandidateStatusSchema,
  })
  .strict();

export const screenplayAgentMessageSchema = z
  .object({
    candidateId: z.uuid().nullable(),
    content: z.string().trim().min(1).max(8_000),
    createdAt: z.iso.datetime(),
    messageId: z.uuid(),
    role: z.enum(['user', 'assistant']),
    runId: z.uuid(),
  })
  .strict();

export const screenplayAgentCandidateHistoryEntrySchema = z
  .object({
    candidate: screenplayAgentCandidateSchema,
    instruction: z.string().trim().min(1).max(4_000).nullable(),
    revision: z.number().int().min(1),
  })
  .strict();

export const screenplayAgentWorkspaceSchema = z
  .object({
    activeRun: screenplayAgentRunSchema.nullable(),
    candidateHistory: z.array(screenplayAgentCandidateHistoryEntrySchema).max(50).default([]),
    latestCandidate: screenplayAgentCandidateSchema.nullable(),
    messages: z.array(screenplayAgentMessageSchema).max(100).default([]),
    projectId: projectIdSchema,
    reviewReadiness: storyCandidateReviewReadinessSchema.default({ state: 'none' }),
  })
  .strict();

export const screenplayAgentAdoptionResultSchema = z
  .object({
    script: structuredScriptVersionSchema,
    workspace: screenplayAgentWorkspaceSchema,
  })
  .strict();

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

export const narrativeStartScreenplayAgentRunRequestSchema = requestSchema(
  NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
  },
);
export const narrativeGetScreenplayAgentWorkspaceRequestSchema = requestSchema(
  NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
  { projectId: projectIdSchema },
);
export const narrativeCancelScreenplayAgentRunRequestSchema = requestSchema(
  NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION,
  { projectId: projectIdSchema, runId: z.uuid() },
);
export const narrativeAdoptScreenplayAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  { candidateId: z.uuid(), idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);
export const narrativeRejectScreenplayAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  { candidateId: z.uuid(), idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);

export const narrativeStartScreenplayAgentRunResponseSchema = responseSchema(
  NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION,
  screenplayAgentWorkspaceSchema,
);
export const narrativeGetScreenplayAgentWorkspaceResponseSchema = responseSchema(
  NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
  screenplayAgentWorkspaceSchema,
);
export const narrativeCancelScreenplayAgentRunResponseSchema = responseSchema(
  NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION,
  screenplayAgentWorkspaceSchema,
);
export const narrativeAdoptScreenplayAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  screenplayAgentAdoptionResultSchema,
);
export const narrativeRejectScreenplayAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  screenplayAgentWorkspaceSchema,
);

export type ScreenplayAgentProposal = z.infer<typeof screenplayAgentProposalSchema>;
export type ScreenplayAgentWorkspace = z.infer<typeof screenplayAgentWorkspaceSchema>;
export type ScreenplayAgentAdoptionResult = z.infer<typeof screenplayAgentAdoptionResultSchema>;
export type NarrativeStartScreenplayAgentRunRequest = z.infer<
  typeof narrativeStartScreenplayAgentRunRequestSchema
>;
export type NarrativeGetScreenplayAgentWorkspaceRequest = z.infer<
  typeof narrativeGetScreenplayAgentWorkspaceRequestSchema
>;
export type NarrativeCancelScreenplayAgentRunRequest = z.infer<
  typeof narrativeCancelScreenplayAgentRunRequestSchema
>;
export type NarrativeAdoptScreenplayAgentCandidateRequest = z.infer<
  typeof narrativeAdoptScreenplayAgentCandidateRequestSchema
>;
export type NarrativeRejectScreenplayAgentCandidateRequest = z.infer<
  typeof narrativeRejectScreenplayAgentCandidateRequestSchema
>;
export type ScreenplayAgentResponse =
  | z.infer<typeof narrativeStartScreenplayAgentRunResponseSchema>
  | z.infer<typeof narrativeGetScreenplayAgentWorkspaceResponseSchema>
  | z.infer<typeof narrativeCancelScreenplayAgentRunResponseSchema>
  | z.infer<typeof narrativeAdoptScreenplayAgentCandidateResponseSchema>
  | z.infer<typeof narrativeRejectScreenplayAgentCandidateResponseSchema>;

function createRequest<O extends string, T>(operation: O, requestId: string, payload: T) {
  return { operation, payload, protocolVersion: PROTOCOL_VERSION, requestId };
}

export function createNarrativeStartScreenplayAgentRunRequest(
  requestId: string,
  payload: NarrativeStartScreenplayAgentRunRequest['payload'],
) {
  return narrativeStartScreenplayAgentRunRequestSchema.parse(
    createRequest(NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION, requestId, payload),
  );
}
export function createNarrativeGetScreenplayAgentWorkspaceRequest(
  requestId: string,
  payload: NarrativeGetScreenplayAgentWorkspaceRequest['payload'],
) {
  return narrativeGetScreenplayAgentWorkspaceRequestSchema.parse(
    createRequest(NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION, requestId, payload),
  );
}
export function createNarrativeCancelScreenplayAgentRunRequest(
  requestId: string,
  payload: NarrativeCancelScreenplayAgentRunRequest['payload'],
) {
  return narrativeCancelScreenplayAgentRunRequestSchema.parse(
    createRequest(NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION, requestId, payload),
  );
}
export function createNarrativeAdoptScreenplayAgentCandidateRequest(
  requestId: string,
  payload: NarrativeAdoptScreenplayAgentCandidateRequest['payload'],
) {
  return narrativeAdoptScreenplayAgentCandidateRequestSchema.parse(
    createRequest(NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION, requestId, payload),
  );
}
export function createNarrativeRejectScreenplayAgentCandidateRequest(
  requestId: string,
  payload: NarrativeRejectScreenplayAgentCandidateRequest['payload'],
) {
  return narrativeRejectScreenplayAgentCandidateRequestSchema.parse(
    createRequest(NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION, requestId, payload),
  );
}

export function createScreenplayAgentErrorResponse(
  operation:
    | typeof NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  requestId: string,
  error: ProtocolError,
): ScreenplayAgentResponse {
  const schemas = {
    [NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION]:
      narrativeStartScreenplayAgentRunResponseSchema,
    [NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION]:
      narrativeGetScreenplayAgentWorkspaceResponseSchema,
    [NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION]:
      narrativeCancelScreenplayAgentRunResponseSchema,
    [NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION]:
      narrativeAdoptScreenplayAgentCandidateResponseSchema,
    [NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION]:
      narrativeRejectScreenplayAgentCandidateResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
