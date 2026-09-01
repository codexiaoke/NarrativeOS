import { z } from 'zod';

import { projectIdSchema } from './project';
import { storyAgentProviderSchema } from './story-agent';
import { storyWorkflowStageIdSchema } from './story-workflow';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const NARRATIVE_START_AUTONOMOUS_STORY_CREATION_OPERATION =
  'narrative.startAutonomousStoryCreation' as const;
export const NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_OPERATION =
  'narrative.getAutonomousStoryCreation' as const;
export const NARRATIVE_CANCEL_AUTONOMOUS_STORY_CREATION_OPERATION =
  'narrative.cancelAutonomousStoryCreation' as const;

export const NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL =
  'narrativeos:narrative:get-autonomous-story-creation' as const;

export const autonomousStoryCreationRunStatusSchema = z.enum([
  'queued',
  'running',
  'blocked',
  'completed',
  'cancelled',
  'failed',
]);
export const autonomousStoryCreationTargetSchema = z.enum(['story_core', 'story_handoff']);

export const autonomousStoryCreationBlockSchema = z
  .object({
    code: z.string().trim().min(1).max(80),
    message: z.string().trim().min(1).max(500),
    remediationStageId: storyWorkflowStageIdSchema.nullable(),
  })
  .strict();

export const autonomousStoryCreationRunSchema = z
  .object({
    activeStageId: storyWorkflowStageIdSchema.nullable(),
    authorization: z.literal('user_scoped_auto_adopt'),
    blocked: autonomousStoryCreationBlockSchema.nullable(),
    childRunId: z.uuid().nullable(),
    completedAt: z.iso.datetime().nullable(),
    completedStageIds: z.array(storyWorkflowStageIdSchema).max(8),
    createdAt: z.iso.datetime(),
    failure: z
      .object({
        code: z.string().trim().min(1).max(80),
        message: z.string().trim().min(1).max(500),
      })
      .strict()
      .nullable(),
    policy: z.literal('auto_adopt_with_gates'),
    progress: z
      .object({
        completed: z.number().int().min(0).max(8),
        total: z.union([z.literal(2), z.literal(8)]),
      })
      .strict(),
    projectId: projectIdSchema,
    resumeCount: z.number().int().min(0).max(100),
    runId: z.uuid(),
    stageAttempt: z.number().int().min(0).max(3),
    status: autonomousStoryCreationRunStatusSchema,
    target: autonomousStoryCreationTargetSchema,
    updatedAt: z.iso.datetime(),
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((run, context) => {
    const targetStages =
      run.target === 'story_core'
        ? (['creative_brief', 'story_core'] as const)
        : ([
            'creative_brief',
            'story_core',
            'world_building',
            'storyline',
            'plot_structure',
            'scene_planning',
            'validation',
            'script_handoff',
          ] as const);
    if ((run.status === 'blocked') !== (run.blocked !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'Blocked run status must agree with blocked details.',
        path: ['blocked'],
      });
    }
    if ((run.status === 'failed') !== (run.failure !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'Failed run status must agree with failure details.',
        path: ['failure'],
      });
    }
    if (run.progress.completed !== run.completedStageIds.length) {
      context.addIssue({
        code: 'custom',
        message: 'Run progress must agree with completed stages.',
        path: ['progress', 'completed'],
      });
    }
    if (run.progress.total !== targetStages.length) {
      context.addIssue({
        code: 'custom',
        message: 'Run progress total must agree with the requested story target.',
        path: ['progress', 'total'],
      });
    }
    if (!run.completedStageIds.every((stageId, index) => targetStages[index] === stageId)) {
      context.addIssue({
        code: 'custom',
        message: 'Completed story stages must be a strict target prefix.',
        path: ['completedStageIds'],
      });
    }
    if (new Set(run.completedStageIds).size !== run.completedStageIds.length) {
      context.addIssue({
        code: 'custom',
        message: 'Completed story stages must be unique.',
        path: ['completedStageIds'],
      });
    }
    if (run.status === 'completed' && run.completedStageIds.length !== targetStages.length) {
      context.addIssue({
        code: 'custom',
        message: 'Completed runs must include every story stage.',
        path: ['completedStageIds'],
      });
    }
  });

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
        result: autonomousStoryCreationRunSchema,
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

export const narrativeStartAutonomousStoryCreationRequestSchema = requestSchema(
  NARRATIVE_START_AUTONOMOUS_STORY_CREATION_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
    target: autonomousStoryCreationTargetSchema,
  },
);
export const narrativeGetAutonomousStoryCreationRequestSchema = requestSchema(
  NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_OPERATION,
  {
    projectId: projectIdSchema,
    runId: z.uuid().nullable(),
  },
);
export const narrativeCancelAutonomousStoryCreationRequestSchema = requestSchema(
  NARRATIVE_CANCEL_AUTONOMOUS_STORY_CREATION_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    runId: z.uuid(),
  },
);

export const narrativeStartAutonomousStoryCreationResponseSchema = responseSchema(
  NARRATIVE_START_AUTONOMOUS_STORY_CREATION_OPERATION,
);
export const narrativeGetAutonomousStoryCreationResponseSchema = responseSchema(
  NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_OPERATION,
);
export const narrativeCancelAutonomousStoryCreationResponseSchema = responseSchema(
  NARRATIVE_CANCEL_AUTONOMOUS_STORY_CREATION_OPERATION,
);

export function createNarrativeStartAutonomousStoryCreationRequest(
  requestId: string,
  payload: z.input<typeof narrativeStartAutonomousStoryCreationRequestSchema>['payload'],
) {
  return narrativeStartAutonomousStoryCreationRequestSchema.parse({
    operation: NARRATIVE_START_AUTONOMOUS_STORY_CREATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetAutonomousStoryCreationRequest(
  requestId: string,
  payload: z.input<typeof narrativeGetAutonomousStoryCreationRequestSchema>['payload'],
) {
  return narrativeGetAutonomousStoryCreationRequestSchema.parse({
    operation: NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeCancelAutonomousStoryCreationRequest(
  requestId: string,
  payload: z.input<typeof narrativeCancelAutonomousStoryCreationRequestSchema>['payload'],
) {
  return narrativeCancelAutonomousStoryCreationRequestSchema.parse({
    operation: NARRATIVE_CANCEL_AUTONOMOUS_STORY_CREATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetAutonomousStoryCreationErrorResponse(
  requestId: string,
  error: ProtocolError,
) {
  return narrativeGetAutonomousStoryCreationResponseSchema.parse({
    error: protocolErrorSchema.parse(error),
    ok: false,
    operation: NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export type AutonomousStoryCreationRun = z.infer<typeof autonomousStoryCreationRunSchema>;
export type NarrativeStartAutonomousStoryCreationRequest = z.infer<
  typeof narrativeStartAutonomousStoryCreationRequestSchema
>;
export type NarrativeGetAutonomousStoryCreationRequest = z.infer<
  typeof narrativeGetAutonomousStoryCreationRequestSchema
>;
export type NarrativeCancelAutonomousStoryCreationRequest = z.infer<
  typeof narrativeCancelAutonomousStoryCreationRequestSchema
>;
export type NarrativeStartAutonomousStoryCreationResponse =
  | {
      readonly ok: true;
      readonly operation: typeof NARRATIVE_START_AUTONOMOUS_STORY_CREATION_OPERATION;
      readonly protocolVersion: typeof PROTOCOL_VERSION;
      readonly requestId: string;
      readonly result: AutonomousStoryCreationRun;
    }
  | {
      readonly error: ProtocolError;
      readonly ok: false;
      readonly operation: typeof NARRATIVE_START_AUTONOMOUS_STORY_CREATION_OPERATION;
      readonly protocolVersion: typeof PROTOCOL_VERSION;
      readonly requestId: string;
    };
export type NarrativeGetAutonomousStoryCreationResponse = z.infer<
  typeof narrativeGetAutonomousStoryCreationResponseSchema
>;
export type NarrativeCancelAutonomousStoryCreationResponse = z.infer<
  typeof narrativeCancelAutonomousStoryCreationResponseSchema
>;
