import { z } from 'zod';

import {
  coveragePlanContentSchema,
  coveragePlanVersionSchema,
  directingProfileContentSchema,
  directingProfileVersionSchema,
  directingSceneOptionSchema,
  directingUpstreamSnapshotSchema,
  sceneDramaticAnalysisContentSchema,
  sceneDramaticAnalysisVersionSchema,
  stagingPlanContentSchema,
  stagingPlanVersionSchema,
} from './directing-plans';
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
  storyAgentProviderIdSchema,
  storyAgentProviderSchema,
  storyAgentRunStatusSchema,
} from './story-agent';

export const PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION =
  'production.startSceneDirectingAgentRun' as const;
export const PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION =
  'production.getSceneDirectingAgentWorkspace' as const;
export const PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_OPERATION =
  'production.listSceneDirectingAgentWorkspaces' as const;
export const PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION =
  'production.cancelSceneDirectingAgentRun' as const;
export const PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION =
  'production.adoptSceneDirectingAgentCandidate' as const;
export const PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION =
  'production.rejectSceneDirectingAgentCandidate' as const;

export const PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL =
  'narrativeos:production:start-scene-directing-agent-run' as const;
export const PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_CHANNEL =
  'narrativeos:production:get-scene-directing-agent-workspace' as const;
export const PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL =
  'narrativeos:production:list-scene-directing-agent-workspaces' as const;
export const PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_CHANNEL =
  'narrativeos:production:cancel-scene-directing-agent-run' as const;
export const PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:production:adopt-scene-directing-agent-candidate' as const;
export const PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:production:reject-scene-directing-agent-candidate' as const;

const stableIdSchema = z.uuid();
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);

export const sceneDirectingAgentProposalSchema = z
  .object({
    analysis: sceneDramaticAnalysisContentSchema,
    approach: boundedText(1_000),
    coverage: coveragePlanContentSchema,
    openQuestions: z.array(boundedText(500)).max(10),
    profile: directingProfileContentSchema.nullable(),
    staging: stagingPlanContentSchema,
    summary: boundedText(500),
  })
  .strict();

export const sceneDirectingAgentRunSchema = z
  .object({
    agentPresetVersionId: boundedText(160),
    attemptCount: z.number().int().min(0).max(10),
    baseCoveragePlanVersionId: stableIdSchema.nullable(),
    baseDirectingProfileVersionId: stableIdSchema.nullable(),
    baseSceneDramaticAnalysisVersionId: stableIdSchema.nullable(),
    baseStagingPlanVersionId: stableIdSchema.nullable(),
    completedAt: z.iso.datetime().nullable(),
    contextSnapshotId: stableIdSchema,
    createdAt: z.iso.datetime(),
    errorCode: boundedText(80).nullable(),
    errorMessage: boundedText(4_000).nullable().optional(),
    modelId: boundedText(120),
    promptTemplateVersionId: boundedText(160),
    providerId: storyAgentProviderIdSchema,
    runId: stableIdSchema,
    sceneRef: z
      .object({ scriptSceneId: stableIdSchema, version: z.number().int().min(1) })
      .strict(),
    status: storyAgentRunStatusSchema,
    upstream: directingUpstreamSnapshotSchema,
  })
  .strict();

export const sceneDirectingAgentCandidateSchema = z
  .object({
    baseCoveragePlanVersionId: stableIdSchema.nullable(),
    baseDirectingProfileVersionId: stableIdSchema.nullable(),
    baseSceneDramaticAnalysisVersionId: stableIdSchema.nullable(),
    baseStagingPlanVersionId: stableIdSchema.nullable(),
    candidateId: stableIdSchema,
    content: sceneDirectingAgentProposalSchema,
    createdAt: z.iso.datetime(),
    runId: stableIdSchema,
    sceneRef: z
      .object({ scriptSceneId: stableIdSchema, version: z.number().int().min(1) })
      .strict(),
    status: storyAgentCandidateStatusSchema,
    upstream: directingUpstreamSnapshotSchema,
  })
  .strict();

export const sceneDirectingCandidateStaleReasonSchema = z.enum([
  'directing_baseline_changed',
  'scene_changed',
  'upstream_changed',
]);
export const sceneDirectingCandidateReviewReadinessSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('actionable') }).strict(),
  z.object({ state: z.literal('closed') }).strict(),
  z.object({ state: z.literal('none') }).strict(),
  z
    .object({
      reason: sceneDirectingCandidateStaleReasonSchema,
      state: z.literal('stale'),
    })
    .strict(),
]);

export const sceneDirectingAgentWorkspaceSchema = z
  .object({
    activeRun: sceneDirectingAgentRunSchema.nullable(),
    candidateHistory: z.array(sceneDirectingAgentCandidateSchema).max(20),
    latestCandidate: sceneDirectingAgentCandidateSchema.nullable(),
    projectId: projectIdSchema,
    reviewReadiness: sceneDirectingCandidateReviewReadinessSchema,
    scene: directingSceneOptionSchema.nullable(),
  })
  .strict();
export const sceneDirectingAgentProjectWorkspaceSchema = z
  .object({
    items: z.array(sceneDirectingAgentWorkspaceSchema).max(100),
    projectId: projectIdSchema,
    truncated: z.boolean(),
  })
  .strict();

export const sceneDirectingAgentAdoptionResultSchema = z
  .object({
    analysis: sceneDramaticAnalysisVersionSchema,
    coverage: coveragePlanVersionSchema,
    profile: directingProfileVersionSchema,
    staging: stagingPlanVersionSchema,
    workspace: sceneDirectingAgentWorkspaceSchema,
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

export const productionStartSceneDirectingAgentRunRequestSchema = requestSchema(
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: boundedText(8_000),
    directingScope: z.enum(['auto', 'full', 'staging_descriptions', 'staging_spatial']).optional(),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
    scriptSceneId: stableIdSchema,
  },
);
export const productionGetSceneDirectingAgentWorkspaceRequestSchema = requestSchema(
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
  { projectId: projectIdSchema, scriptSceneId: stableIdSchema },
);
export const productionListSceneDirectingAgentWorkspacesRequestSchema = requestSchema(
  PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_OPERATION,
  { limit: z.number().int().min(1).max(100), projectId: projectIdSchema },
);
export const productionCancelSceneDirectingAgentRunRequestSchema = requestSchema(
  PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  { projectId: projectIdSchema, runId: stableIdSchema },
);
export const productionAdoptSceneDirectingAgentCandidateRequestSchema = requestSchema(
  PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  { candidateId: stableIdSchema, idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);
export const productionRejectSceneDirectingAgentCandidateRequestSchema = requestSchema(
  PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  { candidateId: stableIdSchema, idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);

export const productionStartSceneDirectingAgentRunResponseSchema = responseSchema(
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  sceneDirectingAgentWorkspaceSchema,
);
export const productionGetSceneDirectingAgentWorkspaceResponseSchema = responseSchema(
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
  sceneDirectingAgentWorkspaceSchema,
);
export const productionListSceneDirectingAgentWorkspacesResponseSchema = responseSchema(
  PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_OPERATION,
  sceneDirectingAgentProjectWorkspaceSchema,
);
export const productionCancelSceneDirectingAgentRunResponseSchema = responseSchema(
  PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  sceneDirectingAgentWorkspaceSchema,
);
export const productionAdoptSceneDirectingAgentCandidateResponseSchema = responseSchema(
  PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  sceneDirectingAgentAdoptionResultSchema,
);
export const productionRejectSceneDirectingAgentCandidateResponseSchema = responseSchema(
  PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  sceneDirectingAgentWorkspaceSchema,
);

export type SceneDirectingAgentProposal = z.infer<typeof sceneDirectingAgentProposalSchema>;
export type SceneDirectingAgentRun = z.infer<typeof sceneDirectingAgentRunSchema>;
export type SceneDirectingAgentCandidate = z.infer<typeof sceneDirectingAgentCandidateSchema>;
export type SceneDirectingAgentWorkspace = z.infer<typeof sceneDirectingAgentWorkspaceSchema>;
export type SceneDirectingAgentProjectWorkspace = z.infer<
  typeof sceneDirectingAgentProjectWorkspaceSchema
>;
export type SceneDirectingCandidateStaleReason = z.infer<
  typeof sceneDirectingCandidateStaleReasonSchema
>;
export type SceneDirectingCandidateReviewReadiness = z.infer<
  typeof sceneDirectingCandidateReviewReadinessSchema
>;
export type SceneDirectingAgentAdoptionResult = z.infer<
  typeof sceneDirectingAgentAdoptionResultSchema
>;
export type ProductionStartSceneDirectingAgentRunRequest = z.infer<
  typeof productionStartSceneDirectingAgentRunRequestSchema
>;
export type ProductionGetSceneDirectingAgentWorkspaceRequest = z.infer<
  typeof productionGetSceneDirectingAgentWorkspaceRequestSchema
>;
export type ProductionListSceneDirectingAgentWorkspacesRequest = z.infer<
  typeof productionListSceneDirectingAgentWorkspacesRequestSchema
>;
export type ProductionCancelSceneDirectingAgentRunRequest = z.infer<
  typeof productionCancelSceneDirectingAgentRunRequestSchema
>;
export type ProductionAdoptSceneDirectingAgentCandidateRequest = z.infer<
  typeof productionAdoptSceneDirectingAgentCandidateRequestSchema
>;
export type ProductionRejectSceneDirectingAgentCandidateRequest = z.infer<
  typeof productionRejectSceneDirectingAgentCandidateRequestSchema
>;

export type SceneDirectingAgentResponse =
  | z.infer<typeof productionStartSceneDirectingAgentRunResponseSchema>
  | z.infer<typeof productionGetSceneDirectingAgentWorkspaceResponseSchema>
  | z.infer<typeof productionListSceneDirectingAgentWorkspacesResponseSchema>
  | z.infer<typeof productionCancelSceneDirectingAgentRunResponseSchema>
  | z.infer<typeof productionAdoptSceneDirectingAgentCandidateResponseSchema>
  | z.infer<typeof productionRejectSceneDirectingAgentCandidateResponseSchema>;

export type SceneDirectingAgentOperation = SceneDirectingAgentResponse['operation'];

export function createProductionStartSceneDirectingAgentRunRequest(
  requestId: string,
  payload: ProductionStartSceneDirectingAgentRunRequest['payload'],
): ProductionStartSceneDirectingAgentRunRequest {
  return productionStartSceneDirectingAgentRunRequestSchema.parse({
    operation: PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionGetSceneDirectingAgentWorkspaceRequest(
  requestId: string,
  payload: ProductionGetSceneDirectingAgentWorkspaceRequest['payload'],
): ProductionGetSceneDirectingAgentWorkspaceRequest {
  return productionGetSceneDirectingAgentWorkspaceRequestSchema.parse({
    operation: PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionListSceneDirectingAgentWorkspacesRequest(
  requestId: string,
  payload: ProductionListSceneDirectingAgentWorkspacesRequest['payload'],
): ProductionListSceneDirectingAgentWorkspacesRequest {
  return productionListSceneDirectingAgentWorkspacesRequestSchema.parse({
    operation: PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionCancelSceneDirectingAgentRunRequest(
  requestId: string,
  payload: ProductionCancelSceneDirectingAgentRunRequest['payload'],
): ProductionCancelSceneDirectingAgentRunRequest {
  return productionCancelSceneDirectingAgentRunRequestSchema.parse({
    operation: PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionAdoptSceneDirectingAgentCandidateRequest(
  requestId: string,
  payload: ProductionAdoptSceneDirectingAgentCandidateRequest['payload'],
): ProductionAdoptSceneDirectingAgentCandidateRequest {
  return productionAdoptSceneDirectingAgentCandidateRequestSchema.parse({
    operation: PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionRejectSceneDirectingAgentCandidateRequest(
  requestId: string,
  payload: ProductionRejectSceneDirectingAgentCandidateRequest['payload'],
): ProductionRejectSceneDirectingAgentCandidateRequest {
  return productionRejectSceneDirectingAgentCandidateRequestSchema.parse({
    operation: PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createSceneDirectingAgentErrorResponse(
  operation: SceneDirectingAgentOperation,
  requestId: string,
  error: ProtocolError,
): SceneDirectingAgentResponse {
  const schema = {
    [PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION]:
      productionStartSceneDirectingAgentRunResponseSchema,
    [PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION]:
      productionGetSceneDirectingAgentWorkspaceResponseSchema,
    [PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_OPERATION]:
      productionListSceneDirectingAgentWorkspacesResponseSchema,
    [PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION]:
      productionCancelSceneDirectingAgentRunResponseSchema,
    [PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION]:
      productionAdoptSceneDirectingAgentCandidateResponseSchema,
    [PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION]:
      productionRejectSceneDirectingAgentCandidateResponseSchema,
  }[operation];
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as SceneDirectingAgentResponse;
}
