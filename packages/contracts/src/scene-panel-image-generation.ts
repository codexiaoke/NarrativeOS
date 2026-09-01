import { z } from 'zod';

import { artifactIdSchema, artifactSha256Schema } from './artifact';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_OPERATION =
  'production.startScenePanelImageGeneration' as const;
export const PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_OPERATION =
  'production.getScenePanelImageGeneration' as const;
export const PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_OPERATION =
  'production.retryScenePanelImageGeneration' as const;
export const PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_OPERATION =
  'production.cancelScenePanelImageGeneration' as const;

export const PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL =
  'narrativeos:production:start-scene-panel-image-generation' as const;
export const PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL =
  'narrativeos:production:get-scene-panel-image-generation' as const;
export const PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL =
  'narrativeos:production:retry-scene-panel-image-generation' as const;
export const PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL =
  'narrativeos:production:cancel-scene-panel-image-generation' as const;

const stableId = z.uuid();
const hash = artifactSha256Schema;
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);

export const scenePanelImageGenerationStatusSchema = z.enum([
  'queued',
  'running',
  'blocked',
  'completed',
  'cancelled',
  'failed',
]);

const issueSchema = z
  .object({
    code: boundedText(80),
    message: boundedText(500),
    retryable: z.boolean(),
  })
  .strict();

export const scenePanelImageGenerationUnitRunSchema = z
  .object({
    artifactId: artifactIdSchema.nullable(),
    boundPanelVersionId: stableId.nullable(),
    boundTimingPlanVersionId: stableId.nullable(),
    completedAt: z.iso.datetime().nullable(),
    executionRequestId: stableId,
    failure: issueSchema.nullable(),
    originalPanelVersionId: stableId,
    promptHash: hash,
    status: scenePanelImageGenerationStatusSchema,
    unitId: stableId,
    updatedAt: z.iso.datetime(),
  })
  .strict()
  .superRefine((unit, context) => {
    const completed = unit.status === 'completed';
    if (
      completed !==
      (unit.artifactId !== null &&
        unit.boundPanelVersionId !== null &&
        unit.boundTimingPlanVersionId !== null)
    ) {
      context.addIssue({ code: 'custom', message: 'Completed image output is incomplete.' });
    }
    const failed = unit.status === 'blocked' || unit.status === 'failed';
    if (failed !== (unit.failure !== null)) {
      context.addIssue({ code: 'custom', message: 'Image unit failure details are inconsistent.' });
    }
    const terminal = ['cancelled', 'completed', 'failed'].includes(unit.status);
    if (terminal !== (unit.completedAt !== null)) {
      context.addIssue({ code: 'custom', message: 'Image unit completion time is inconsistent.' });
    }
  });

export const scenePanelImageGenerationRunSchema = z
  .object({
    activeUnitId: stableId.nullable(),
    blocked: issueSchema.nullable(),
    completedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    currentTimingPlanVersionId: stableId,
    failure: issueSchema.nullable(),
    generationHandoffContentHash: hash,
    generationHandoffVersionId: stableId,
    progress: z
      .object({ completed: z.number().int().min(0), total: z.number().int().min(1).max(10_000) })
      .strict(),
    projectId: projectIdSchema,
    resumeCount: z.number().int().min(0).max(100),
    runId: stableId,
    scriptSceneId: stableId,
    status: scenePanelImageGenerationStatusSchema,
    units: z.array(scenePanelImageGenerationUnitRunSchema).min(1).max(10_000),
    updatedAt: z.iso.datetime(),
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((run, context) => {
    if (run.progress.total !== run.units.length) {
      context.addIssue({ code: 'custom', message: 'Image run total does not match its units.' });
    }
    if (run.progress.completed !== run.units.filter((unit) => unit.status === 'completed').length) {
      context.addIssue({ code: 'custom', message: 'Image run progress is inconsistent.' });
    }
    if ((run.status === 'blocked') !== (run.blocked !== null)) {
      context.addIssue({ code: 'custom', message: 'Blocked image run details are inconsistent.' });
    }
    if ((run.status === 'failed') !== (run.failure !== null)) {
      context.addIssue({ code: 'custom', message: 'Failed image run details are inconsistent.' });
    }
    const terminal = ['cancelled', 'completed', 'failed'].includes(run.status);
    if (terminal !== (run.completedAt !== null)) {
      context.addIssue({ code: 'custom', message: 'Image run completion time is inconsistent.' });
    }
    if (run.status === 'completed' && run.progress.completed !== run.progress.total) {
      context.addIssue({ code: 'custom', message: 'Completed image run has unfinished units.' });
    }
    const active = run.units.find((unit) => unit.unitId === run.activeUnitId);
    if (
      (run.status === 'queued' || run.status === 'running' || run.status === 'blocked') !==
      (active !== undefined)
    ) {
      context.addIssue({ code: 'custom', message: 'Active image unit is inconsistent.' });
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
        result: scenePanelImageGenerationRunSchema,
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

export const productionStartScenePanelImageGenerationRequestSchema = requestSchema(
  PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  {
    generationHandoffContentHash: hash,
    generationHandoffVersionId: stableId,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    scriptSceneId: stableId,
  },
);
export const productionGetScenePanelImageGenerationRequestSchema = requestSchema(
  PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  { projectId: projectIdSchema, runId: stableId.nullable(), scriptSceneId: stableId },
);
export const productionRetryScenePanelImageGenerationRequestSchema = requestSchema(
  PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  { idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema, runId: stableId },
);
export const productionCancelScenePanelImageGenerationRequestSchema = requestSchema(
  PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  { idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema, runId: stableId },
);

export const productionStartScenePanelImageGenerationResponseSchema = responseSchema(
  PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
);
export const productionGetScenePanelImageGenerationResponseSchema = responseSchema(
  PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
);
export const productionRetryScenePanelImageGenerationResponseSchema = responseSchema(
  PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
);
export const productionCancelScenePanelImageGenerationResponseSchema = responseSchema(
  PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
);

export type ScenePanelImageGenerationRun = z.infer<typeof scenePanelImageGenerationRunSchema>;
export type ScenePanelImageGenerationUnitRun = z.infer<
  typeof scenePanelImageGenerationUnitRunSchema
>;
export type ProductionStartScenePanelImageGenerationRequest = z.infer<
  typeof productionStartScenePanelImageGenerationRequestSchema
>;
export type ProductionGetScenePanelImageGenerationRequest = z.infer<
  typeof productionGetScenePanelImageGenerationRequestSchema
>;
export type ProductionRetryScenePanelImageGenerationRequest = z.infer<
  typeof productionRetryScenePanelImageGenerationRequestSchema
>;
export type ProductionCancelScenePanelImageGenerationRequest = z.infer<
  typeof productionCancelScenePanelImageGenerationRequestSchema
>;

export type ScenePanelImageGenerationResponse =
  | z.infer<typeof productionStartScenePanelImageGenerationResponseSchema>
  | z.infer<typeof productionGetScenePanelImageGenerationResponseSchema>
  | z.infer<typeof productionRetryScenePanelImageGenerationResponseSchema>
  | z.infer<typeof productionCancelScenePanelImageGenerationResponseSchema>;
export type ScenePanelImageGenerationOperation = ScenePanelImageGenerationResponse['operation'];

export function createProductionStartScenePanelImageGenerationRequest(
  requestId: string,
  payload: ProductionStartScenePanelImageGenerationRequest['payload'],
) {
  return productionStartScenePanelImageGenerationRequestSchema.parse({
    operation: PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionGetScenePanelImageGenerationRequest(
  requestId: string,
  payload: ProductionGetScenePanelImageGenerationRequest['payload'],
) {
  return productionGetScenePanelImageGenerationRequestSchema.parse({
    operation: PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionRetryScenePanelImageGenerationRequest(
  requestId: string,
  payload: ProductionRetryScenePanelImageGenerationRequest['payload'],
) {
  return productionRetryScenePanelImageGenerationRequestSchema.parse({
    operation: PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionCancelScenePanelImageGenerationRequest(
  requestId: string,
  payload: ProductionCancelScenePanelImageGenerationRequest['payload'],
) {
  return productionCancelScenePanelImageGenerationRequestSchema.parse({
    operation: PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createScenePanelImageGenerationErrorResponse(
  operation: ScenePanelImageGenerationOperation,
  requestId: string,
  error: ProtocolError,
): ScenePanelImageGenerationResponse {
  const schema =
    operation === PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_OPERATION
      ? productionStartScenePanelImageGenerationResponseSchema
      : operation === PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_OPERATION
        ? productionGetScenePanelImageGenerationResponseSchema
        : operation === PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_OPERATION
          ? productionRetryScenePanelImageGenerationResponseSchema
          : productionCancelScenePanelImageGenerationResponseSchema;
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as ScenePanelImageGenerationResponse;
}
