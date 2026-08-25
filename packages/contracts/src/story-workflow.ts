import { z } from 'zod';

import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID =
  'nos.workflow.story-development:v1' as const;

export const NARRATIVE_GET_STORY_WORKFLOW_OPERATION =
  'narrative.getStoryDevelopmentWorkflow' as const;
export const NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION =
  'narrative.activateStoryDevelopmentStage' as const;
export const NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION =
  'narrative.completeStoryDevelopmentStage' as const;

export const NARRATIVE_GET_STORY_WORKFLOW_CHANNEL =
  'narrativeos:narrative:get-story-development-workflow' as const;
export const NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_CHANNEL =
  'narrativeos:narrative:activate-story-development-stage' as const;
export const NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_CHANNEL =
  'narrativeos:narrative:complete-story-development-stage' as const;

export const storyWorkflowStageIdSchema = z.enum([
  'creative_brief',
  'story_core',
  'world_building',
  'storyline',
  'plot_structure',
  'scene_planning',
  'validation',
  'script_handoff',
]);
export const storyWorkflowStageReadinessSchema = z.enum(['blocked', 'complete', 'ready', 'stale']);
export const storyWorkflowRequirementSchema = z
  .object({
    kind: z.enum(['hard', 'soft']),
    label: z.string().trim().min(1).max(120),
    message: z.string().trim().min(1).max(500),
    requirementId: z.string().regex(/^nos\.workflow\.story\.[a-z0-9_.-]+$/u),
    satisfied: z.boolean(),
  })
  .strict();
export const storyWorkflowOutputRefSchema = z
  .object({
    kind: z.enum([
      'ontology_release',
      'narrative_classification_version',
      'plot_plan_version',
      'story_baseline',
      'story_design_version',
      'structured_script_version',
      'target_canon',
      'validation_report_version',
      'script_handoff_version',
    ]),
    refId: z.string().trim().min(1).max(160),
  })
  .strict();
export const storyWorkflowOutputSnapshotSchema = z
  .object({
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
    metrics: z
      .record(z.string().min(1).max(80), z.number().int().min(0))
      .superRefine((value, context) => {
        if (Object.keys(value).length > 20) {
          context.addIssue({ code: 'custom', message: 'Too many workflow output metrics.' });
        }
      }),
    refs: z.array(storyWorkflowOutputRefSchema).max(20),
  })
  .strict();
export const storyWorkflowStageCompletionSchema = z
  .object({
    completedAt: z.iso.datetime(),
    completedBy: z.literal('user'),
    completionId: z.uuid(),
    output: storyWorkflowOutputSnapshotSchema,
    reason: z.string().trim().min(1).max(500),
    stageId: storyWorkflowStageIdSchema,
    workflowVersion: z.number().int().min(1),
  })
  .strict();
export const storyWorkflowStageSchema = z
  .object({
    completion: storyWorkflowStageCompletionSchema.nullable(),
    description: z.string().trim().min(1).max(300),
    isActive: z.boolean(),
    label: z.string().trim().min(1).max(80),
    readiness: storyWorkflowStageReadinessSchema,
    requirements: z.array(storyWorkflowRequirementSchema).max(20),
    stageId: storyWorkflowStageIdSchema,
    staleReason: z.string().trim().min(1).max(500).nullable(),
  })
  .strict();
export const storyDevelopmentWorkflowSchema = z
  .object({
    activeStageId: storyWorkflowStageIdSchema,
    definitionReleaseId: z.literal(STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID),
    progress: z
      .object({
        completed: z.number().int().min(0).max(8),
        stale: z.number().int().min(0).max(8),
        total: z.literal(8),
      })
      .strict(),
    projectId: projectIdSchema,
    stages: z.array(storyWorkflowStageSchema).length(8),
    status: z.enum(['active', 'complete']),
    updatedAt: z.iso.datetime().nullable(),
    version: z.number().int().min(0),
    workflowRunId: z.uuid().nullable(),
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

function responseSchema<O extends string>(operation: O) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result: storyDevelopmentWorkflowSchema,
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

export const narrativeGetStoryWorkflowRequestSchema = requestSchema(
  NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
  { projectId: projectIdSchema },
);
export const narrativeActivateStoryWorkflowStageRequestSchema = requestSchema(
  NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
  {
    expectedWorkflowVersion: z.number().int().min(0),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    stageId: storyWorkflowStageIdSchema,
  },
);
export const narrativeCompleteStoryWorkflowStageRequestSchema = requestSchema(
  NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
  {
    expectedWorkflowVersion: z.number().int().min(0),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: z.string().trim().min(1).max(500),
    stageId: storyWorkflowStageIdSchema,
  },
);

export const narrativeGetStoryWorkflowResponseSchema = responseSchema(
  NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
);
export const narrativeActivateStoryWorkflowStageResponseSchema = responseSchema(
  NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
);
export const narrativeCompleteStoryWorkflowStageResponseSchema = responseSchema(
  NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
);

export type StoryWorkflowStageId = z.infer<typeof storyWorkflowStageIdSchema>;
export type StoryWorkflowOutputSnapshot = z.infer<typeof storyWorkflowOutputSnapshotSchema>;
export type StoryWorkflowStageCompletion = z.infer<typeof storyWorkflowStageCompletionSchema>;
export type StoryDevelopmentWorkflow = z.infer<typeof storyDevelopmentWorkflowSchema>;
export type NarrativeGetStoryWorkflowRequest = z.infer<
  typeof narrativeGetStoryWorkflowRequestSchema
>;
export type NarrativeActivateStoryWorkflowStageRequest = z.infer<
  typeof narrativeActivateStoryWorkflowStageRequestSchema
>;
export type NarrativeCompleteStoryWorkflowStageRequest = z.infer<
  typeof narrativeCompleteStoryWorkflowStageRequestSchema
>;
export type StoryWorkflowResponse =
  | z.infer<typeof narrativeGetStoryWorkflowResponseSchema>
  | z.infer<typeof narrativeActivateStoryWorkflowStageResponseSchema>
  | z.infer<typeof narrativeCompleteStoryWorkflowStageResponseSchema>;

export function createNarrativeGetStoryWorkflowRequest(requestId: string, projectId: string) {
  return narrativeGetStoryWorkflowRequestSchema.parse({
    operation: NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeActivateStoryWorkflowStageRequest(
  requestId: string,
  payload: NarrativeActivateStoryWorkflowStageRequest['payload'],
) {
  return narrativeActivateStoryWorkflowStageRequestSchema.parse({
    operation: NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeCompleteStoryWorkflowStageRequest(
  requestId: string,
  payload: NarrativeCompleteStoryWorkflowStageRequest['payload'],
) {
  return narrativeCompleteStoryWorkflowStageRequestSchema.parse({
    operation: NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createStoryWorkflowSuccessResponse(
  operation:
    | typeof NARRATIVE_GET_STORY_WORKFLOW_OPERATION
    | typeof NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION
    | typeof NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
  requestId: string,
  result: StoryDevelopmentWorkflow,
): StoryWorkflowResponse {
  return responseFor(operation).parse({
    ok: true,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
    result,
  });
}

export function createStoryWorkflowErrorResponse(
  operation:
    | typeof NARRATIVE_GET_STORY_WORKFLOW_OPERATION
    | typeof NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION
    | typeof NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
  requestId: string,
  error: ProtocolError,
): StoryWorkflowResponse {
  return responseFor(operation).parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

function responseFor(
  operation:
    | typeof NARRATIVE_GET_STORY_WORKFLOW_OPERATION
    | typeof NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION
    | typeof NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
) {
  return {
    [NARRATIVE_GET_STORY_WORKFLOW_OPERATION]: narrativeGetStoryWorkflowResponseSchema,
    [NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION]:
      narrativeActivateStoryWorkflowStageResponseSchema,
    [NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION]:
      narrativeCompleteStoryWorkflowStageResponseSchema,
  }[operation];
}
