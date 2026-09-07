import { z } from 'zod';

import { directingSceneOptionSchema } from './directing-plans';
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
  shotPlanDraftSchema,
  shotPlanVersionSchema,
  shotSequenceVersionSchema,
  shotTransitionSchema,
  shotUpstreamSnapshotSchema,
} from './shot-contracts';
import {
  storyAgentCandidateStatusSchema,
  storyAgentProviderIdSchema,
  storyAgentProviderSchema,
  storyAgentRunStatusSchema,
} from './story-agent';

export const PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION =
  'production.startSceneShotAgentRun' as const;
export const PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION =
  'production.getSceneShotAgentWorkspace' as const;
export const PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_OPERATION =
  'production.listSceneShotAgentWorkspaces' as const;
export const PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION =
  'production.cancelSceneShotAgentRun' as const;
export const PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION =
  'production.adoptSceneShotAgentCandidate' as const;
export const PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION =
  'production.rejectSceneShotAgentCandidate' as const;

export const PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL =
  'narrativeos:production:start-scene-shot-agent-run' as const;
export const PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_CHANNEL =
  'narrativeos:production:get-scene-shot-agent-workspace' as const;
export const PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_CHANNEL =
  'narrativeos:production:list-scene-shot-agent-workspaces' as const;
export const PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_CHANNEL =
  'narrativeos:production:cancel-scene-shot-agent-run' as const;
export const PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:production:adopt-scene-shot-agent-candidate' as const;
export const PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:production:reject-scene-shot-agent-candidate' as const;

const stableIdSchema = z.uuid();
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);

export const sceneShotAgentCandidatePlanSchema = shotPlanDraftSchema;
export const sceneShotAgentSequenceItemSchema = z
  .object({
    shotId: stableIdSchema,
    targetDurationFrames: z.number().int().min(1).max(1_000_000),
    transitionIn: shotTransitionSchema,
    transitionOut: shotTransitionSchema,
  })
  .strict();
export const sceneShotAgentProposalSchema = z
  .object({
    openQuestions: z.array(boundedText(500)).max(10),
    sequence: z.array(sceneShotAgentSequenceItemSchema).min(1).max(80),
    // A sequence-only reorder reuses current immutable plans; adoption resolves
    // every sequence reference against the locked current sequence.
    shots: z.array(sceneShotAgentCandidatePlanSchema).max(80),
    split: z
      .object({
        sourceShotId: stableIdSchema,
        sourceShotPlanVersionId: stableIdSchema,
        sourceSequenceItemId: stableIdSchema,
        childShotIds: z.tuple([stableIdSchema, stableIdSchema]),
      })
      .strict()
      .optional(),
    summary: boundedText(500),
  })
  .strict()
  .superRefine((proposal, context) => {
    const shotIds = proposal.shots.map((shot) => shot.shotId);
    const sequenceShotIds = proposal.sequence.map((item) => item.shotId);
    if (proposal.split !== undefined) {
      const { sourceShotId, childShotIds } = proposal.split;
      if (
        childShotIds[0] === childShotIds[1] ||
        sequenceShotIds.includes(sourceShotId) ||
        shotIds.length !== 2 ||
        childShotIds.some((id) => !shotIds.includes(id)) ||
        sequenceShotIds.indexOf(childShotIds[1]) !== sequenceShotIds.indexOf(childShotIds[0]) + 1
      )
        context.addIssue({
          code: 'custom',
          message: 'A split must replace its source with exactly two adjacent new Shot plans.',
        });
    }
    if (new Set(shotIds).size !== shotIds.length) {
      context.addIssue({ code: 'custom', message: 'Candidate Shot IDs must be unique.' });
    }
    if (
      new Set(sequenceShotIds).size !== sequenceShotIds.length ||
      shotIds.some((shotId) => !sequenceShotIds.includes(shotId))
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Candidate sequence must use every proposed Shot exactly once.',
      });
    }
    for (const item of proposal.sequence) {
      const shot = proposal.shots.find((candidate) => candidate.shotId === item.shotId);
      if (
        shot !== undefined &&
        (shot.reviewState !== 'approved' ||
          item.targetDurationFrames < shot.timing.minimumDurationFrames ||
          item.targetDurationFrames > shot.timing.maximumDurationFrames)
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Candidate sequence requires approved Shots with valid durations.',
        });
      }
    }
  });

export const sceneShotAgentRunSchema = z
  .object({
    agentPresetVersionId: boundedText(160),
    attemptCount: z.number().int().min(0).max(10),
    baseShotSequenceVersionId: stableIdSchema.nullable(),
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
    upstream: shotUpstreamSnapshotSchema,
  })
  .strict();

export const sceneShotAgentCandidateSchema = z
  .object({
    baseShotSequenceVersionId: stableIdSchema.nullable(),
    candidateId: stableIdSchema,
    content: sceneShotAgentProposalSchema,
    createdAt: z.iso.datetime(),
    runId: stableIdSchema,
    sceneRef: z
      .object({ scriptSceneId: stableIdSchema, version: z.number().int().min(1) })
      .strict(),
    status: storyAgentCandidateStatusSchema,
    upstream: shotUpstreamSnapshotSchema,
  })
  .strict()
  .superRefine((candidate, context) => {
    const upstream = JSON.stringify(candidate.upstream);
    const proposedShotIds = candidate.content.shots.map((shot) => shot.shotId);
    const sequenceShotIds = candidate.content.sequence.map((item) => item.shotId);
    if (
      candidate.baseShotSequenceVersionId === null &&
      (proposedShotIds.length !== sequenceShotIds.length ||
        sequenceShotIds.some((shotId) => !proposedShotIds.includes(shotId)))
    ) {
      context.addIssue({
        code: 'custom',
        message: 'An initial candidate sequence cannot reference existing Shots.',
      });
    }
    for (const shot of candidate.content.shots) {
      if (
        shot.baseSequenceVersionId !== candidate.baseShotSequenceVersionId ||
        (candidate.baseShotSequenceVersionId === null && shot.expectedCurrentVersionId !== null) ||
        shot.scriptSceneRef.scriptSceneId !== candidate.sceneRef.scriptSceneId ||
        shot.scriptSceneRef.version !== candidate.sceneRef.version ||
        JSON.stringify(shot.upstream) !== upstream
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Candidate Shot does not lock the candidate Scene and baseline.',
        });
      }
    }
  });

export const sceneShotCandidateStaleReasonSchema = z.enum([
  'scene_changed',
  'shot_baseline_changed',
  'upstream_changed',
]);
export const sceneShotCandidateReviewReadinessSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('actionable') }).strict(),
  z.object({ state: z.literal('closed') }).strict(),
  z.object({ state: z.literal('none') }).strict(),
  z
    .object({
      reason: sceneShotCandidateStaleReasonSchema,
      state: z.literal('stale'),
    })
    .strict(),
]);

export const sceneShotAgentWorkspaceSchema = z
  .object({
    activeRun: sceneShotAgentRunSchema.nullable(),
    candidateHistory: z.array(sceneShotAgentCandidateSchema).max(20),
    latestCandidate: sceneShotAgentCandidateSchema.nullable(),
    projectId: projectIdSchema,
    reviewReadiness: sceneShotCandidateReviewReadinessSchema,
    scene: directingSceneOptionSchema.nullable(),
  })
  .strict();
export const sceneShotAgentProjectWorkspaceSchema = z
  .object({
    items: z.array(sceneShotAgentWorkspaceSchema).max(100),
    projectId: projectIdSchema,
    truncated: z.boolean(),
  })
  .strict();
export const sceneShotAgentAdoptionResultSchema = z
  .object({
    plans: z.array(shotPlanVersionSchema).min(1).max(80),
    sequence: shotSequenceVersionSchema,
    workspace: sceneShotAgentWorkspaceSchema,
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

export const productionStartSceneShotAgentRunRequestSchema = requestSchema(
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: boundedText(8_000),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
    scriptSceneId: stableIdSchema,
  },
);
export const productionGetSceneShotAgentWorkspaceRequestSchema = requestSchema(
  PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION,
  { projectId: projectIdSchema, scriptSceneId: stableIdSchema },
);
export const productionListSceneShotAgentWorkspacesRequestSchema = requestSchema(
  PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_OPERATION,
  { limit: z.number().int().min(1).max(100), projectId: projectIdSchema },
);
export const productionCancelSceneShotAgentRunRequestSchema = requestSchema(
  PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION,
  { projectId: projectIdSchema, runId: stableIdSchema },
);
export const productionAdoptSceneShotAgentCandidateRequestSchema = requestSchema(
  PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
  { candidateId: stableIdSchema, idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);
export const productionRejectSceneShotAgentCandidateRequestSchema = requestSchema(
  PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
  { candidateId: stableIdSchema, idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);

export const productionStartSceneShotAgentRunResponseSchema = responseSchema(
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
  sceneShotAgentWorkspaceSchema,
);
export const productionGetSceneShotAgentWorkspaceResponseSchema = responseSchema(
  PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION,
  sceneShotAgentWorkspaceSchema,
);
export const productionListSceneShotAgentWorkspacesResponseSchema = responseSchema(
  PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_OPERATION,
  sceneShotAgentProjectWorkspaceSchema,
);
export const productionCancelSceneShotAgentRunResponseSchema = responseSchema(
  PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION,
  sceneShotAgentWorkspaceSchema,
);
export const productionAdoptSceneShotAgentCandidateResponseSchema = responseSchema(
  PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
  sceneShotAgentAdoptionResultSchema,
);
export const productionRejectSceneShotAgentCandidateResponseSchema = responseSchema(
  PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
  sceneShotAgentWorkspaceSchema,
);

export type SceneShotAgentProposal = z.infer<typeof sceneShotAgentProposalSchema>;
export type SceneShotAgentRun = z.infer<typeof sceneShotAgentRunSchema>;
export type SceneShotAgentCandidate = z.infer<typeof sceneShotAgentCandidateSchema>;
export type SceneShotAgentWorkspace = z.infer<typeof sceneShotAgentWorkspaceSchema>;
export type SceneShotAgentProjectWorkspace = z.infer<typeof sceneShotAgentProjectWorkspaceSchema>;
export type SceneShotCandidateReviewReadiness = z.infer<
  typeof sceneShotCandidateReviewReadinessSchema
>;
export type SceneShotAgentAdoptionResult = z.infer<typeof sceneShotAgentAdoptionResultSchema>;
export type ProductionStartSceneShotAgentRunRequest = z.infer<
  typeof productionStartSceneShotAgentRunRequestSchema
>;
export type ProductionGetSceneShotAgentWorkspaceRequest = z.infer<
  typeof productionGetSceneShotAgentWorkspaceRequestSchema
>;
export type ProductionListSceneShotAgentWorkspacesRequest = z.infer<
  typeof productionListSceneShotAgentWorkspacesRequestSchema
>;
export type ProductionCancelSceneShotAgentRunRequest = z.infer<
  typeof productionCancelSceneShotAgentRunRequestSchema
>;
export type ProductionAdoptSceneShotAgentCandidateRequest = z.infer<
  typeof productionAdoptSceneShotAgentCandidateRequestSchema
>;
export type ProductionRejectSceneShotAgentCandidateRequest = z.infer<
  typeof productionRejectSceneShotAgentCandidateRequestSchema
>;

export type SceneShotAgentResponse =
  | z.infer<typeof productionStartSceneShotAgentRunResponseSchema>
  | z.infer<typeof productionGetSceneShotAgentWorkspaceResponseSchema>
  | z.infer<typeof productionListSceneShotAgentWorkspacesResponseSchema>
  | z.infer<typeof productionCancelSceneShotAgentRunResponseSchema>
  | z.infer<typeof productionAdoptSceneShotAgentCandidateResponseSchema>
  | z.infer<typeof productionRejectSceneShotAgentCandidateResponseSchema>;
export type SceneShotAgentOperation = SceneShotAgentResponse['operation'];

export function createProductionStartSceneShotAgentRunRequest(
  requestId: string,
  payload: ProductionStartSceneShotAgentRunRequest['payload'],
): ProductionStartSceneShotAgentRunRequest {
  return productionStartSceneShotAgentRunRequestSchema.parse({
    operation: PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionGetSceneShotAgentWorkspaceRequest(
  requestId: string,
  payload: ProductionGetSceneShotAgentWorkspaceRequest['payload'],
): ProductionGetSceneShotAgentWorkspaceRequest {
  return productionGetSceneShotAgentWorkspaceRequestSchema.parse({
    operation: PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionListSceneShotAgentWorkspacesRequest(
  requestId: string,
  payload: ProductionListSceneShotAgentWorkspacesRequest['payload'],
): ProductionListSceneShotAgentWorkspacesRequest {
  return productionListSceneShotAgentWorkspacesRequestSchema.parse({
    operation: PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionCancelSceneShotAgentRunRequest(
  requestId: string,
  payload: ProductionCancelSceneShotAgentRunRequest['payload'],
): ProductionCancelSceneShotAgentRunRequest {
  return productionCancelSceneShotAgentRunRequestSchema.parse({
    operation: PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionAdoptSceneShotAgentCandidateRequest(
  requestId: string,
  payload: ProductionAdoptSceneShotAgentCandidateRequest['payload'],
): ProductionAdoptSceneShotAgentCandidateRequest {
  return productionAdoptSceneShotAgentCandidateRequestSchema.parse({
    operation: PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionRejectSceneShotAgentCandidateRequest(
  requestId: string,
  payload: ProductionRejectSceneShotAgentCandidateRequest['payload'],
): ProductionRejectSceneShotAgentCandidateRequest {
  return productionRejectSceneShotAgentCandidateRequestSchema.parse({
    operation: PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createSceneShotAgentErrorResponse(
  operation: SceneShotAgentOperation,
  requestId: string,
  error: ProtocolError,
): SceneShotAgentResponse {
  const schemas = {
    [PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION]:
      productionStartSceneShotAgentRunResponseSchema,
    [PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION]:
      productionGetSceneShotAgentWorkspaceResponseSchema,
    [PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_OPERATION]:
      productionListSceneShotAgentWorkspacesResponseSchema,
    [PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION]:
      productionCancelSceneShotAgentRunResponseSchema,
    [PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION]:
      productionAdoptSceneShotAgentCandidateResponseSchema,
    [PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION]:
      productionRejectSceneShotAgentCandidateResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as SceneShotAgentResponse;
}
