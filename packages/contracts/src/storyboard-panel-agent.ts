import { z } from 'zod';

import { directingSceneOptionSchema, directingScriptSceneRefSchema } from './directing-plans';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';
import { shotUpstreamSnapshotSchema } from './shot-contracts';
import {
  storyboardDraftContentSchema,
  storyboardPanelVersionSchema,
  storyboardTimingPlanVersionSchema,
} from './storyboard-panels';
import {
  storyAgentCandidateStatusSchema,
  storyAgentProviderIdSchema,
  storyAgentProviderSchema,
  storyAgentRunStatusSchema,
} from './story-agent';

export const PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION =
  'production.startStoryboardPanelAgentRun' as const;
export const PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION =
  'production.getStoryboardPanelAgentWorkspace' as const;
export const PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_OPERATION =
  'production.listStoryboardPanelAgentWorkspaces' as const;
export const PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION =
  'production.cancelStoryboardPanelAgentRun' as const;
export const PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION =
  'production.adoptStoryboardPanelAgentCandidate' as const;
export const PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION =
  'production.rejectStoryboardPanelAgentCandidate' as const;

export const PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL =
  'narrativeos:production:start-storyboard-panel-agent-run' as const;
export const PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_CHANNEL =
  'narrativeos:production:get-storyboard-panel-agent-workspace' as const;
export const PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_CHANNEL =
  'narrativeos:production:list-storyboard-panel-agent-workspaces' as const;
export const PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_CHANNEL =
  'narrativeos:production:cancel-storyboard-panel-agent-run' as const;
export const PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:production:adopt-storyboard-panel-agent-candidate' as const;
export const PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:production:reject-storyboard-panel-agent-candidate' as const;

const stableIdSchema = z.uuid();
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const uniqueStableIds = (maximum: number) =>
  z
    .array(stableIdSchema)
    .min(1)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Stable IDs must be unique.');

export const storyboardPanelAgentUpstreamSchema = z
  .object({
    baseTimingPlanVersionId: stableIdSchema.nullable(),
    shotPlanVersionIds: uniqueStableIds(2_000),
    shotSequenceVersionId: stableIdSchema,
    shotUpstream: shotUpstreamSnapshotSchema,
  })
  .strict();

export const storyboardPanelAgentRunSchema = z
  .object({
    agentPresetVersionId: boundedText(160),
    attemptCount: z.number().int().min(0).max(10),
    completedAt: z.iso.datetime().nullable(),
    contextSnapshotId: stableIdSchema,
    createdAt: z.iso.datetime(),
    errorCode: boundedText(80).nullable(),
    errorMessage: boundedText(4_000).nullable().optional(),
    modelId: boundedText(120),
    promptTemplateVersionId: boundedText(160),
    providerId: storyAgentProviderIdSchema,
    runId: stableIdSchema,
    sceneRef: directingScriptSceneRefSchema,
    status: storyAgentRunStatusSchema,
    upstream: storyboardPanelAgentUpstreamSchema,
  })
  .strict();

export const storyboardPanelAgentProposalSchema = z
  .object({
    content: storyboardDraftContentSchema,
    openQuestions: z.array(boundedText(500)).max(10),
    summary: boundedText(500),
  })
  .strict();

export const storyboardPanelAgentCandidateSchema = z
  .object({
    candidateId: stableIdSchema,
    content: storyboardPanelAgentProposalSchema.shape.content,
    createdAt: z.iso.datetime(),
    openQuestions: storyboardPanelAgentProposalSchema.shape.openQuestions,
    runId: stableIdSchema,
    sceneRef: directingScriptSceneRefSchema,
    status: storyAgentCandidateStatusSchema,
    summary: storyboardPanelAgentProposalSchema.shape.summary,
    upstream: storyboardPanelAgentUpstreamSchema,
  })
  .strict()
  .superRefine((candidate, context) => {
    const planIds = new Set(candidate.upstream.shotPlanVersionIds);
    if (
      candidate.content.panels.some(
        (panel) => panel.artifact !== null || !planIds.has(panel.shotPlanVersionId),
      ) ||
      candidate.content.timingItems.some((item) => !planIds.has(item.shotPlanVersionId))
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Generated Panels must remain artifact-free and use the locked Shot Plans.',
      });
    }
  });

export const storyboardPanelCandidateStaleReasonSchema = z.enum([
  'shot_baseline_changed',
  'storyboard_baseline_changed',
  'upstream_changed',
]);
export const storyboardPanelCandidateReviewReadinessSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('actionable') }).strict(),
  z.object({ state: z.literal('closed') }).strict(),
  z.object({ state: z.literal('none') }).strict(),
  z
    .object({
      reason: storyboardPanelCandidateStaleReasonSchema,
      state: z.literal('stale'),
    })
    .strict(),
]);

export const storyboardPanelAgentWorkspaceSchema = z
  .object({
    activeRun: storyboardPanelAgentRunSchema.nullable(),
    candidateHistory: z.array(storyboardPanelAgentCandidateSchema).max(20),
    latestCandidate: storyboardPanelAgentCandidateSchema.nullable(),
    projectId: projectIdSchema,
    reviewReadiness: storyboardPanelCandidateReviewReadinessSchema,
    scene: directingSceneOptionSchema.nullable(),
  })
  .strict();
export const storyboardPanelAgentProjectWorkspaceSchema = z
  .object({
    items: z.array(storyboardPanelAgentWorkspaceSchema).max(100),
    projectId: projectIdSchema,
    truncated: z.boolean(),
  })
  .strict();
export const storyboardPanelAgentAdoptionResultSchema = z
  .object({
    panelVersions: z.array(storyboardPanelVersionSchema).min(1).max(10_000),
    timingPlanVersion: storyboardTimingPlanVersionSchema,
    workspace: storyboardPanelAgentWorkspaceSchema,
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

export const productionStartStoryboardPanelAgentRunRequestSchema = requestSchema(
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: boundedText(8_000),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
    scriptSceneId: stableIdSchema,
  },
);
export const productionGetStoryboardPanelAgentWorkspaceRequestSchema = requestSchema(
  PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION,
  { projectId: projectIdSchema, scriptSceneId: stableIdSchema },
);
export const productionListStoryboardPanelAgentWorkspacesRequestSchema = requestSchema(
  PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_OPERATION,
  { limit: z.number().int().min(1).max(100), projectId: projectIdSchema },
);
export const productionCancelStoryboardPanelAgentRunRequestSchema = requestSchema(
  PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  { projectId: projectIdSchema, runId: stableIdSchema },
);
export const productionAdoptStoryboardPanelAgentCandidateRequestSchema = requestSchema(
  PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
  { candidateId: stableIdSchema, idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);
export const productionRejectStoryboardPanelAgentCandidateRequestSchema = requestSchema(
  PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
  { candidateId: stableIdSchema, idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);

export const productionStartStoryboardPanelAgentRunResponseSchema = responseSchema(
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  storyboardPanelAgentWorkspaceSchema,
);
export const productionGetStoryboardPanelAgentWorkspaceResponseSchema = responseSchema(
  PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION,
  storyboardPanelAgentWorkspaceSchema,
);
export const productionListStoryboardPanelAgentWorkspacesResponseSchema = responseSchema(
  PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_OPERATION,
  storyboardPanelAgentProjectWorkspaceSchema,
);
export const productionCancelStoryboardPanelAgentRunResponseSchema = responseSchema(
  PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  storyboardPanelAgentWorkspaceSchema,
);
export const productionAdoptStoryboardPanelAgentCandidateResponseSchema = responseSchema(
  PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
  storyboardPanelAgentAdoptionResultSchema,
);
export const productionRejectStoryboardPanelAgentCandidateResponseSchema = responseSchema(
  PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
  storyboardPanelAgentWorkspaceSchema,
);

export type StoryboardPanelAgentUpstream = z.infer<typeof storyboardPanelAgentUpstreamSchema>;
export type StoryboardPanelAgentRun = z.infer<typeof storyboardPanelAgentRunSchema>;
export type StoryboardPanelAgentProposal = z.infer<typeof storyboardPanelAgentProposalSchema>;
export type StoryboardPanelAgentCandidate = z.infer<typeof storyboardPanelAgentCandidateSchema>;
export type StoryboardPanelAgentWorkspace = z.infer<typeof storyboardPanelAgentWorkspaceSchema>;
export type StoryboardPanelAgentProjectWorkspace = z.infer<
  typeof storyboardPanelAgentProjectWorkspaceSchema
>;
export type StoryboardPanelCandidateReviewReadiness = z.infer<
  typeof storyboardPanelCandidateReviewReadinessSchema
>;
export type StoryboardPanelAgentAdoptionResult = z.infer<
  typeof storyboardPanelAgentAdoptionResultSchema
>;
export type ProductionStartStoryboardPanelAgentRunRequest = z.infer<
  typeof productionStartStoryboardPanelAgentRunRequestSchema
>;
export type ProductionGetStoryboardPanelAgentWorkspaceRequest = z.infer<
  typeof productionGetStoryboardPanelAgentWorkspaceRequestSchema
>;
export type ProductionListStoryboardPanelAgentWorkspacesRequest = z.infer<
  typeof productionListStoryboardPanelAgentWorkspacesRequestSchema
>;
export type ProductionCancelStoryboardPanelAgentRunRequest = z.infer<
  typeof productionCancelStoryboardPanelAgentRunRequestSchema
>;
export type ProductionAdoptStoryboardPanelAgentCandidateRequest = z.infer<
  typeof productionAdoptStoryboardPanelAgentCandidateRequestSchema
>;
export type ProductionRejectStoryboardPanelAgentCandidateRequest = z.infer<
  typeof productionRejectStoryboardPanelAgentCandidateRequestSchema
>;

export type StoryboardPanelAgentResponse =
  | z.infer<typeof productionStartStoryboardPanelAgentRunResponseSchema>
  | z.infer<typeof productionGetStoryboardPanelAgentWorkspaceResponseSchema>
  | z.infer<typeof productionListStoryboardPanelAgentWorkspacesResponseSchema>
  | z.infer<typeof productionCancelStoryboardPanelAgentRunResponseSchema>
  | z.infer<typeof productionAdoptStoryboardPanelAgentCandidateResponseSchema>
  | z.infer<typeof productionRejectStoryboardPanelAgentCandidateResponseSchema>;
export type StoryboardPanelAgentOperation = StoryboardPanelAgentResponse['operation'];

export function createProductionStartStoryboardPanelAgentRunRequest(
  requestId: string,
  payload: ProductionStartStoryboardPanelAgentRunRequest['payload'],
): ProductionStartStoryboardPanelAgentRunRequest {
  return productionStartStoryboardPanelAgentRunRequestSchema.parse({
    operation: PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionGetStoryboardPanelAgentWorkspaceRequest(
  requestId: string,
  payload: ProductionGetStoryboardPanelAgentWorkspaceRequest['payload'],
): ProductionGetStoryboardPanelAgentWorkspaceRequest {
  return productionGetStoryboardPanelAgentWorkspaceRequestSchema.parse({
    operation: PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionListStoryboardPanelAgentWorkspacesRequest(
  requestId: string,
  payload: ProductionListStoryboardPanelAgentWorkspacesRequest['payload'],
): ProductionListStoryboardPanelAgentWorkspacesRequest {
  return productionListStoryboardPanelAgentWorkspacesRequestSchema.parse({
    operation: PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionCancelStoryboardPanelAgentRunRequest(
  requestId: string,
  payload: ProductionCancelStoryboardPanelAgentRunRequest['payload'],
): ProductionCancelStoryboardPanelAgentRunRequest {
  return productionCancelStoryboardPanelAgentRunRequestSchema.parse({
    operation: PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionAdoptStoryboardPanelAgentCandidateRequest(
  requestId: string,
  payload: ProductionAdoptStoryboardPanelAgentCandidateRequest['payload'],
): ProductionAdoptStoryboardPanelAgentCandidateRequest {
  return productionAdoptStoryboardPanelAgentCandidateRequestSchema.parse({
    operation: PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionRejectStoryboardPanelAgentCandidateRequest(
  requestId: string,
  payload: ProductionRejectStoryboardPanelAgentCandidateRequest['payload'],
): ProductionRejectStoryboardPanelAgentCandidateRequest {
  return productionRejectStoryboardPanelAgentCandidateRequestSchema.parse({
    operation: PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createStoryboardPanelAgentErrorResponse(
  operation: StoryboardPanelAgentOperation,
  requestId: string,
  error: ProtocolError,
): StoryboardPanelAgentResponse {
  const schemas = {
    [PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION]:
      productionStartStoryboardPanelAgentRunResponseSchema,
    [PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION]:
      productionGetStoryboardPanelAgentWorkspaceResponseSchema,
    [PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_OPERATION]:
      productionListStoryboardPanelAgentWorkspacesResponseSchema,
    [PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION]:
      productionCancelStoryboardPanelAgentRunResponseSchema,
    [PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION]:
      productionAdoptStoryboardPanelAgentCandidateResponseSchema,
    [PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION]:
      productionRejectStoryboardPanelAgentCandidateResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as StoryboardPanelAgentResponse;
}
