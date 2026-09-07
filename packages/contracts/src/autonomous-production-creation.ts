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
import { storyAgentProviderSchema } from './story-agent';

export const PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION =
  'production.startAutonomousSceneCreation' as const;
export const PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION =
  'production.getAutonomousSceneCreation' as const;
export const PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_OPERATION =
  'production.cancelAutonomousSceneCreation' as const;

export const PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL =
  'narrativeos:production:start-autonomous-scene-creation' as const;
export const PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL =
  'narrativeos:production:get-autonomous-scene-creation' as const;
export const PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL =
  'narrativeos:production:cancel-autonomous-scene-creation' as const;

export const autonomousSceneCreationStageIdSchema = z.enum([
  'directing',
  'shots',
  'storyboard_panels',
]);
export const autonomousSceneCreationRunStatusSchema = z.enum([
  'queued',
  'running',
  'blocked',
  'completed',
  'cancelled',
  'failed',
]);

export const autonomousSceneCreationRunSchema = z
  .object({
    activeStageId: autonomousSceneCreationStageIdSchema.nullable(),
    authorization: z.literal('user_scoped_auto_adopt'),
    blocked: z
      .object({
        code: z.string().trim().min(1).max(80),
        message: z.string().trim().min(1).max(500),
        stageId: autonomousSceneCreationStageIdSchema,
      })
      .strict()
      .nullable(),
    childRunId: z.uuid().nullable(),
    completedAt: z.iso.datetime().nullable(),
    completedStageIds: z.array(autonomousSceneCreationStageIdSchema).max(3),
    createdAt: z.iso.datetime(),
    failure: z
      .object({
        code: z.string().trim().min(1).max(80),
        message: z.string().trim().min(1).max(500),
      })
      .strict()
      .nullable(),
    policy: z.literal('auto_adopt_with_gates'),
    progress: z.object({ completed: z.number().int().min(0).max(3), total: z.literal(3) }).strict(),
    projectId: projectIdSchema,
    resumeCount: z.number().int().min(0).max(100),
    runId: z.uuid(),
    scriptSceneId: z.uuid(),
    stageAttempt: z.number().int().min(0).max(3),
    status: autonomousSceneCreationRunStatusSchema,
    target: z.literal('storyboard_formal'),
    updatedAt: z.iso.datetime(),
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((run, context) => {
    const stages = ['directing', 'shots', 'storyboard_panels'] as const;
    if (!run.completedStageIds.every((stageId, index) => stages[index] === stageId)) {
      context.addIssue({
        code: 'custom',
        message: 'Completed production stages must be a strict workflow prefix.',
        path: ['completedStageIds'],
      });
    }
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
    if (new Set(run.completedStageIds).size !== run.completedStageIds.length) {
      context.addIssue({
        code: 'custom',
        message: 'Completed production stages must be unique.',
        path: ['completedStageIds'],
      });
    }
    if (run.status === 'completed' && run.completedStageIds.length !== 3) {
      context.addIssue({
        code: 'custom',
        message: 'Completed runs must include every production stage.',
        path: ['completedStageIds'],
      });
    }
    const terminal =
      run.status === 'cancelled' || run.status === 'completed' || run.status === 'failed';
    if (terminal !== (run.completedAt !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'Terminal run status must agree with completion time.',
        path: ['completedAt'],
      });
    }
    if (terminal && run.activeStageId !== null) {
      context.addIssue({
        code: 'custom',
        message: 'Terminal runs cannot retain an active stage.',
        path: ['activeStageId'],
      });
    }
    if (!terminal) {
      const expectedStage = stages[run.completedStageIds.length] ?? null;
      if (run.activeStageId !== expectedStage) {
        context.addIssue({
          code: 'custom',
          message: 'Active production stage must follow the completed stage prefix.',
          path: ['activeStageId'],
        });
      }
    }
    if (run.childRunId !== null && run.status !== 'running') {
      context.addIssue({
        code: 'custom',
        message: 'Only running production can retain a child run.',
        path: ['childRunId'],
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
        result: autonomousSceneCreationRunSchema,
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

export const productionStartAutonomousSceneCreationRequestSchema = requestSchema(
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    directingScope: z.enum(['auto', 'full', 'staging_descriptions']).optional(),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
    restartFromStageId: autonomousSceneCreationStageIdSchema.nullable().optional(),
    scriptSceneId: z.uuid(),
    target: z.literal('storyboard_formal'),
  },
);
export const productionGetAutonomousSceneCreationRequestSchema = requestSchema(
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
  { projectId: projectIdSchema, runId: z.uuid().nullable(), scriptSceneId: z.uuid() },
);
export const productionCancelAutonomousSceneCreationRequestSchema = requestSchema(
  PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_OPERATION,
  { idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema, runId: z.uuid() },
);

export const productionStartAutonomousSceneCreationResponseSchema = responseSchema(
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
);
export const productionGetAutonomousSceneCreationResponseSchema = responseSchema(
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
);
export const productionCancelAutonomousSceneCreationResponseSchema = responseSchema(
  PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_OPERATION,
);

export function createProductionStartAutonomousSceneCreationRequest(
  requestId: string,
  payload: ProductionStartAutonomousSceneCreationRequest['payload'],
) {
  return productionStartAutonomousSceneCreationRequestSchema.parse({
    operation: PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionGetAutonomousSceneCreationRequest(
  requestId: string,
  payload: ProductionGetAutonomousSceneCreationRequest['payload'],
) {
  return productionGetAutonomousSceneCreationRequestSchema.parse({
    operation: PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionCancelAutonomousSceneCreationRequest(
  requestId: string,
  payload: ProductionCancelAutonomousSceneCreationRequest['payload'],
) {
  return productionCancelAutonomousSceneCreationRequestSchema.parse({
    operation: PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

function errorResponse<O extends string>(operation: O, requestId: string, error: ProtocolError) {
  return {
    error: protocolErrorSchema.parse(error),
    ok: false as const,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  };
}

export function createProductionStartAutonomousSceneCreationErrorResponse(
  requestId: string,
  error: ProtocolError,
) {
  return productionStartAutonomousSceneCreationResponseSchema.parse(
    errorResponse(PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION, requestId, error),
  );
}

export function createProductionGetAutonomousSceneCreationErrorResponse(
  requestId: string,
  error: ProtocolError,
) {
  return productionGetAutonomousSceneCreationResponseSchema.parse(
    errorResponse(PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION, requestId, error),
  );
}

export function createProductionCancelAutonomousSceneCreationErrorResponse(
  requestId: string,
  error: ProtocolError,
) {
  return productionCancelAutonomousSceneCreationResponseSchema.parse(
    errorResponse(PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_OPERATION, requestId, error),
  );
}

export type AutonomousSceneCreationStageId = z.infer<typeof autonomousSceneCreationStageIdSchema>;
export type AutonomousSceneCreationRun = z.infer<typeof autonomousSceneCreationRunSchema>;
export type ProductionStartAutonomousSceneCreationRequest = z.infer<
  typeof productionStartAutonomousSceneCreationRequestSchema
>;
export type ProductionGetAutonomousSceneCreationRequest = z.infer<
  typeof productionGetAutonomousSceneCreationRequestSchema
>;
export type ProductionCancelAutonomousSceneCreationRequest = z.infer<
  typeof productionCancelAutonomousSceneCreationRequestSchema
>;
export type ProductionStartAutonomousSceneCreationResponse = z.infer<
  typeof productionStartAutonomousSceneCreationResponseSchema
>;
export type ProductionGetAutonomousSceneCreationResponse = z.infer<
  typeof productionGetAutonomousSceneCreationResponseSchema
>;
export type ProductionCancelAutonomousSceneCreationResponse = z.infer<
  typeof productionCancelAutonomousSceneCreationResponseSchema
>;
