import { z } from 'zod';

import { plotPlanDraftSchema, plotPlanVersionSchema } from './narrative-plot';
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
  storyCandidateReviewReadinessSchema,
  storyAgentProviderSchema,
  storyAgentRunStatusSchema,
} from './story-agent';
import { creativeDecisionProposalSchema, creativeDecisionSchema } from './creative-decision';

export const NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION =
  'narrative.startStoryPlotStageAgentRun' as const;
export const NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION =
  'narrative.getStoryPlotStageAgentWorkspace' as const;
export const NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION =
  'narrative.cancelStoryPlotStageAgentRun' as const;
export const NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION =
  'narrative.adoptStoryPlotStageAgentCandidate' as const;
export const NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION =
  'narrative.rejectStoryPlotStageAgentCandidate' as const;

export const NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:start-story-plot-stage-agent-run' as const;
export const NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_CHANNEL =
  'narrativeos:narrative:get-story-plot-stage-agent-workspace' as const;
export const NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:cancel-story-plot-stage-agent-run' as const;
export const NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:adopt-story-plot-stage-agent-candidate' as const;
export const NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:reject-story-plot-stage-agent-candidate' as const;

export const executableStoryPlotStageIdSchema = z.enum(['plot_structure', 'scene_planning']);
export const storyPlotStageProposalSchema = z
  .object({
    decisionProposals: z.array(creativeDecisionProposalSchema).max(6).optional(),
    openQuestions: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
    plan: plotPlanDraftSchema,
    rationale: z.string().trim().min(1).max(2_000),
    stageId: executableStoryPlotStageIdSchema,
    summary: z.string().trim().min(1).max(500),
  })
  .strict();
export const storyPlotStageAgentRunSchema = z
  .object({
    agentPresetVersionId: z.string().min(1).max(160),
    attemptCount: z.number().int().min(0).max(10),
    basePlotPlanVersionId: z.uuid().nullable(),
    baseStoryBaselineId: z.uuid(),
    completedAt: z.iso.datetime().nullable(),
    contextSnapshotId: z.uuid(),
    createdAt: z.iso.datetime(),
    errorCode: z.string().min(1).max(80).nullable(),
    modelId: z.string().min(1).max(120),
    providerId: z.enum(['deepseek', 'loopback_openai']),
    promptTemplateVersionId: z.string().min(1).max(160),
    runId: z.uuid(),
    stageId: executableStoryPlotStageIdSchema,
    status: storyAgentRunStatusSchema,
  })
  .strict();
export const storyPlotStageAgentCandidateSchema = z
  .object({
    candidateId: z.uuid(),
    content: storyPlotStageProposalSchema,
    createdAt: z.iso.datetime(),
    runId: z.uuid(),
    stageId: executableStoryPlotStageIdSchema,
    status: storyAgentCandidateStatusSchema,
  })
  .strict();
export const storyPlotStageAgentMessageSchema = z
  .object({
    candidateId: z.uuid().nullable(),
    content: z.string().trim().min(1).max(8_000),
    createdAt: z.iso.datetime(),
    messageId: z.uuid(),
    role: z.enum(['user', 'assistant']),
    runId: z.uuid(),
  })
  .strict();
export const storyPlotStageAgentCandidateHistoryEntrySchema = z
  .object({
    candidate: storyPlotStageAgentCandidateSchema,
    instruction: z.string().trim().min(1).max(4_000).nullable(),
    revision: z.number().int().min(1),
  })
  .strict();
export const storyPlotStageAgentWorkspaceSchema = z
  .object({
    activeRun: storyPlotStageAgentRunSchema.nullable(),
    candidateHistory: z.array(storyPlotStageAgentCandidateHistoryEntrySchema).max(50).default([]),
    decisions: z.array(creativeDecisionSchema).max(100).default([]),
    latestCandidate: storyPlotStageAgentCandidateSchema.nullable(),
    messages: z.array(storyPlotStageAgentMessageSchema).max(100).default([]),
    reviewReadiness: storyCandidateReviewReadinessSchema.default({ state: 'none' }),
    stageId: executableStoryPlotStageIdSchema,
  })
  .strict();
export const storyPlotStageAgentAdoptionResultSchema = z
  .object({
    plotPlan: plotPlanVersionSchema,
    workspace: storyPlotStageAgentWorkspaceSchema,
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

export const narrativeStartStoryPlotStageAgentRunRequestSchema = requestSchema(
  NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
    stageId: executableStoryPlotStageIdSchema,
  },
);
export const narrativeGetStoryPlotStageAgentWorkspaceRequestSchema = requestSchema(
  NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION,
  { projectId: projectIdSchema, stageId: executableStoryPlotStageIdSchema },
);
export const narrativeCancelStoryPlotStageAgentRunRequestSchema = requestSchema(
  NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  { projectId: projectIdSchema, runId: z.uuid(), stageId: executableStoryPlotStageIdSchema },
);
export const narrativeAdoptStoryPlotStageAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  {
    candidateId: z.uuid(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    stageId: executableStoryPlotStageIdSchema,
  },
);
export const narrativeRejectStoryPlotStageAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  {
    candidateId: z.uuid(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    stageId: executableStoryPlotStageIdSchema,
  },
);

export const narrativeStartStoryPlotStageAgentRunResponseSchema = responseSchema(
  NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  storyPlotStageAgentWorkspaceSchema,
);
export const narrativeGetStoryPlotStageAgentWorkspaceResponseSchema = responseSchema(
  NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION,
  storyPlotStageAgentWorkspaceSchema,
);
export const narrativeCancelStoryPlotStageAgentRunResponseSchema = responseSchema(
  NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  storyPlotStageAgentWorkspaceSchema,
);
export const narrativeAdoptStoryPlotStageAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  storyPlotStageAgentAdoptionResultSchema,
);
export const narrativeRejectStoryPlotStageAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  storyPlotStageAgentWorkspaceSchema,
);

export type ExecutableStoryPlotStageId = z.infer<typeof executableStoryPlotStageIdSchema>;
export type StoryPlotStageProposal = z.infer<typeof storyPlotStageProposalSchema>;
export type StoryPlotStageAgentCandidateHistoryEntry = z.infer<
  typeof storyPlotStageAgentCandidateHistoryEntrySchema
>;
export type StoryPlotStageAgentMessage = z.infer<typeof storyPlotStageAgentMessageSchema>;
export type StoryPlotStageAgentWorkspace = z.infer<typeof storyPlotStageAgentWorkspaceSchema>;
export type StoryPlotStageAgentAdoptionResult = z.infer<
  typeof storyPlotStageAgentAdoptionResultSchema
>;
export type NarrativeStartStoryPlotStageAgentRunRequest = z.infer<
  typeof narrativeStartStoryPlotStageAgentRunRequestSchema
>;
export type NarrativeGetStoryPlotStageAgentWorkspaceRequest = z.infer<
  typeof narrativeGetStoryPlotStageAgentWorkspaceRequestSchema
>;
export type NarrativeCancelStoryPlotStageAgentRunRequest = z.infer<
  typeof narrativeCancelStoryPlotStageAgentRunRequestSchema
>;
export type NarrativeAdoptStoryPlotStageAgentCandidateRequest = z.infer<
  typeof narrativeAdoptStoryPlotStageAgentCandidateRequestSchema
>;
export type NarrativeRejectStoryPlotStageAgentCandidateRequest = z.infer<
  typeof narrativeRejectStoryPlotStageAgentCandidateRequestSchema
>;
export type StoryPlotStageAgentResponse =
  | z.infer<typeof narrativeStartStoryPlotStageAgentRunResponseSchema>
  | z.infer<typeof narrativeGetStoryPlotStageAgentWorkspaceResponseSchema>
  | z.infer<typeof narrativeCancelStoryPlotStageAgentRunResponseSchema>
  | z.infer<typeof narrativeAdoptStoryPlotStageAgentCandidateResponseSchema>
  | z.infer<typeof narrativeRejectStoryPlotStageAgentCandidateResponseSchema>;

function createRequest<O extends string, T>(operation: O, requestId: string, payload: T) {
  return { operation, payload, protocolVersion: PROTOCOL_VERSION, requestId };
}

export function createNarrativeStartStoryPlotStageAgentRunRequest(
  requestId: string,
  payload: NarrativeStartStoryPlotStageAgentRunRequest['payload'],
) {
  return narrativeStartStoryPlotStageAgentRunRequestSchema.parse(
    createRequest(NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION, requestId, payload),
  );
}
export function createNarrativeGetStoryPlotStageAgentWorkspaceRequest(
  requestId: string,
  payload: NarrativeGetStoryPlotStageAgentWorkspaceRequest['payload'],
) {
  return narrativeGetStoryPlotStageAgentWorkspaceRequestSchema.parse(
    createRequest(NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION, requestId, payload),
  );
}
export function createNarrativeCancelStoryPlotStageAgentRunRequest(
  requestId: string,
  payload: NarrativeCancelStoryPlotStageAgentRunRequest['payload'],
) {
  return narrativeCancelStoryPlotStageAgentRunRequestSchema.parse(
    createRequest(NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION, requestId, payload),
  );
}
export function createNarrativeAdoptStoryPlotStageAgentCandidateRequest(
  requestId: string,
  payload: NarrativeAdoptStoryPlotStageAgentCandidateRequest['payload'],
) {
  return narrativeAdoptStoryPlotStageAgentCandidateRequestSchema.parse(
    createRequest(NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION, requestId, payload),
  );
}
export function createNarrativeRejectStoryPlotStageAgentCandidateRequest(
  requestId: string,
  payload: NarrativeRejectStoryPlotStageAgentCandidateRequest['payload'],
) {
  return narrativeRejectStoryPlotStageAgentCandidateRequestSchema.parse(
    createRequest(NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION, requestId, payload),
  );
}

export function createStoryPlotStageAgentErrorResponse(
  operation:
    | typeof NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  requestId: string,
  error: ProtocolError,
): StoryPlotStageAgentResponse {
  const schemas = {
    [NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION]:
      narrativeStartStoryPlotStageAgentRunResponseSchema,
    [NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION]:
      narrativeGetStoryPlotStageAgentWorkspaceResponseSchema,
    [NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION]:
      narrativeCancelStoryPlotStageAgentRunResponseSchema,
    [NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION]:
      narrativeAdoptStoryPlotStageAgentCandidateResponseSchema,
    [NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION]:
      narrativeRejectStoryPlotStageAgentCandidateResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
