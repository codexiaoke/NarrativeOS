import { z } from 'zod';

import { artifactMediaTypeSchema, artifactSha256Schema } from './artifact';
import { directingScriptSceneRefSchema } from './directing-plans';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';
import { rationalFrameRateSchema } from './release';
import { productionPromptSpecificationSchema } from './production-prompt';
import {
  shotCapabilityRequirementSchema,
  shotControlCapabilitySchema,
  shotTargetMediaSchema,
} from './shot-contracts';

export const PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION =
  'production.prepareSceneMediaGenerationHandoff' as const;
export const PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION =
  'production.getSceneMediaGenerationHandoff' as const;

export const PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_CHANNEL =
  'narrativeos:production:prepare-scene-media-generation-handoff' as const;
export const PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL =
  'narrativeos:production:get-scene-media-generation-handoff' as const;

const stableId = z.uuid();
const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const boundedTextList = (maximumItems: number, maximumLength: number) =>
  z.array(boundedText(maximumLength)).max(maximumItems);
const uniqueIds = (maximum: number) =>
  z
    .array(stableId)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Stable IDs must be unique.');

export const sceneMediaHandoffBlockerCodeSchema = z.enum([
  'CONTINUITY_FAILED',
  'CONTINUITY_UNKNOWN',
  'MISSING_CONTINUITY_REPORT',
  'MISSING_SHOT_SEQUENCE',
  'MISSING_STORYBOARD',
  'MISSING_TIMING_PLAN',
  'PRIVACY_CONFLICT',
  'SHOT_CONTRACT_NOT_READY',
  'UPSTREAM_STALE',
]);

export const sceneMediaHandoffBlockerSchema = z
  .object({
    code: sceneMediaHandoffBlockerCodeSchema,
    message: boundedText(500),
    scope: z.enum(['continuity', 'project', 'scene', 'shot', 'storyboard']),
    sequenceItemId: stableId.nullable(),
  })
  .strict();

export const sceneMediaHandoffUpstreamSchema = z
  .object({
    continuityReportVersionId: stableId.nullable(),
    deliveryClassificationVersionId: stableId,
    shotPlanVersionIds: uniqueIds(2_000),
    shotSequenceVersionId: stableId.nullable(),
    storyboardPanelVersionIds: uniqueIds(10_000),
    timingPlanVersionId: stableId.nullable(),
  })
  .strict();

export const mediaGenerationSemanticIntentSchema = z
  .object({
    actionState: boundedText(2_000),
    cameraIntent: boundedText(2_000),
    caption: boundedText(1_000),
    emotionalTarget: boundedText(1_000),
    performanceActions: boundedTextList(30, 500),
    purpose: boundedText(2_000),
    soundIntents: boundedTextList(30, 500),
  })
  .strict();

export const mediaGenerationReferenceRequirementSchema = z
  .object({
    lockedReferenceIds: uniqueIds(200),
    maximumReferenceCount: z.number().int().min(0).max(100),
    requiredKinds: z
      .array(z.enum(['character_look', 'environment', 'object', 'previous_frame']))
      .max(4)
      .refine((items) => new Set(items).size === items.length, 'Reference kinds must be unique.'),
  })
  .strict();

export const sceneMediaGenerationUnitSchema = z
  .object({
    capabilityRequirement: shotCapabilityRequirementSchema,
    durationFrames: z.number().int().min(1).max(1_000_000).nullable(),
    frameRate: rationalFrameRateSchema,
    intent: mediaGenerationSemanticIntentSchema,
    textSpecification: productionPromptSpecificationSchema.optional(),
    kind: z.enum(['panel_image', 'shot_video']),
    panelVersionIds: uniqueIds(500).min(1),
    referenceRequirement: mediaGenerationReferenceRequirementSchema,
    sequenceItemId: stableId,
    shotPlanVersionId: stableId,
    unitId: stableId,
  })
  .strict()
  .superRefine((unit, context) => {
    const isVideo = unit.kind === 'shot_video';
    if (isVideo !== (unit.capabilityRequirement.targetMedia === 'video')) {
      context.addIssue({
        code: 'custom',
        message: 'Video units and target media must agree.',
      });
    }
    if (isVideo !== (unit.durationFrames !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'Only video units require a duration.',
      });
    }
    if (!isVideo && unit.panelVersionIds.length !== 1) {
      context.addIssue({
        code: 'custom',
        message: 'An image unit must lock exactly one Panel Version.',
      });
    }
  });

export const sceneMediaGenerationHandoffSchema = z
  .object({
    blockers: z.array(sceneMediaHandoffBlockerSchema).max(500),
    compilerVersion: z.enum([
      'nos.scene-media-handoff.compiler:v1',
      'nos.scene-media-handoff.compiler:v2',
    ]),
    contentHash: hash,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('system'),
    generationHandoffId: stableId,
    generationHandoffVersionId: stableId,
    parentVersionId: stableId.nullable(),
    projectId: projectIdSchema,
    readiness: z.enum(['blocked', 'ready']),
    reason: boundedText(500),
    scriptSceneRef: directingScriptSceneRefSchema,
    units: z.array(sceneMediaGenerationUnitSchema).max(20_000),
    upstream: sceneMediaHandoffUpstreamSchema,
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((handoff, context) => {
    if (
      handoff.compilerVersion === 'nos.scene-media-handoff.compiler:v2' &&
      handoff.units.some((unit) => unit.textSpecification === undefined)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'V2 handoffs require a source-backed text specification for every unit.',
      });
    }
    if ((handoff.readiness === 'ready') !== (handoff.blockers.length === 0)) {
      context.addIssue({ code: 'custom', message: 'Handoff readiness and blockers disagree.' });
    }
    if (handoff.readiness === 'ready' && handoff.units.length === 0) {
      context.addIssue({ code: 'custom', message: 'A ready handoff requires generation units.' });
    }
    const unitIds = handoff.units.map((unit) => unit.unitId);
    if (new Set(unitIds).size !== unitIds.length) {
      context.addIssue({ code: 'custom', message: 'Generation unit IDs must be unique.' });
    }
    const upstreamPanels = new Set(handoff.upstream.storyboardPanelVersionIds);
    const upstreamPlans = new Set(handoff.upstream.shotPlanVersionIds);
    if (
      handoff.units.some(
        (unit) =>
          !upstreamPlans.has(unit.shotPlanVersionId) ||
          unit.panelVersionIds.some((panelVersionId) => !upstreamPanels.has(panelVersionId)),
      )
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Generation units must lock declared upstreams.',
      });
    }
  });

export const sceneMediaGenerationWorkspaceSchema = z
  .object({
    currentHandoff: sceneMediaGenerationHandoffSchema.nullable(),
    history: z.array(sceneMediaGenerationHandoffSchema).max(200),
    issues: boundedTextList(200, 500),
    projectId: projectIdSchema,
    scriptSceneRef: directingScriptSceneRefSchema.nullable(),
    state: z.enum(['blocked', 'empty', 'ready', 'stale']),
  })
  .strict();

export const mediaGenerationAdapterSnapshotSchema = z
  .object({
    adapterId: boundedText(120),
    adapterVersion: boundedText(80),
    executionMode: z.enum(['cloud', 'local']),
    maximumHeightPixels: z.number().int().min(64).max(16_384),
    maximumReferenceCount: z.number().int().min(0).max(100),
    maximumWidthPixels: z.number().int().min(64).max(16_384),
    supportedControls: z
      .array(shotControlCapabilitySchema)
      .max(8)
      .refine((items) => new Set(items).size === items.length, 'Controls must be unique.'),
    supportedTargetMedia: z
      .array(shotTargetMediaSchema)
      .min(1)
      .max(3)
      .refine((items) => new Set(items).size === items.length, 'Media targets must be unique.'),
  })
  .strict();

export const mediaGenerationExecutionInputSchema = z
  .object({
    adapter: mediaGenerationAdapterSnapshotSchema,
    executionRequestId: stableId,
    generationHandoffContentHash: hash,
    generationHandoffVersionId: stableId,
    projectId: projectIdSchema,
    unit: sceneMediaGenerationUnitSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const requirement = input.unit.capabilityRequirement;
    const textSpecification = input.unit.textSpecification;
    if (textSpecification?.referenceReadiness === 'needs_artifacts') {
      context.addIssue({
        code: 'custom',
        message: 'Required references have text specifications but no actual artifacts.',
      });
    }
    if (
      textSpecification &&
      new Set(
        textSpecification.referenceSlots.flatMap((slot) =>
          slot.artifact === null ? [] : [slot.artifact.artifactId],
        ),
      ).size > input.adapter.maximumReferenceCount
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Resolved reference artifacts exceed the adapter capacity.',
      });
    }
    if (!input.adapter.supportedTargetMedia.includes(requirement.targetMedia)) {
      context.addIssue({ code: 'custom', message: 'Adapter does not support the target media.' });
    }
    if (
      requirement.widthPixels > input.adapter.maximumWidthPixels ||
      requirement.heightPixels > input.adapter.maximumHeightPixels
    ) {
      context.addIssue({ code: 'custom', message: 'Adapter resolution is insufficient.' });
    }
    if (requirement.maximumReferenceCount > input.adapter.maximumReferenceCount) {
      context.addIssue({ code: 'custom', message: 'Adapter reference capacity is insufficient.' });
    }
    if (
      requirement.controlCapabilities.some(
        (control) => !input.adapter.supportedControls.includes(control),
      )
    ) {
      context.addIssue({ code: 'custom', message: 'Adapter controls are insufficient.' });
    }
    if (requirement.privacy === 'local_only' && input.adapter.executionMode !== 'local') {
      context.addIssue({ code: 'custom', message: 'Local-only media cannot use a cloud adapter.' });
    }
  });

export const mediaGenerationExecutionOutputSchema = z
  .object({
    durationFrames: z.number().int().min(1).max(1_000_000).nullable(),
    executionRequestId: stableId,
    externalExecutionRef: boundedText(500).nullable(),
    heightPixels: z.number().int().min(64).max(16_384),
    mediaType: artifactMediaTypeSchema,
    sha256: artifactSha256Schema,
    targetMedia: shotTargetMediaSchema,
    unitId: stableId,
    widthPixels: z.number().int().min(64).max(16_384),
  })
  .strict()
  .superRefine((output, context) => {
    const isVideo = output.targetMedia === 'video';
    if (isVideo !== output.mediaType.startsWith('video/')) {
      context.addIssue({ code: 'custom', message: 'Output media type does not match its target.' });
    }
    if (!isVideo && !output.mediaType.startsWith('image/')) {
      context.addIssue({ code: 'custom', message: 'Image target requires image output.' });
    }
    if (isVideo !== (output.durationFrames !== null)) {
      context.addIssue({ code: 'custom', message: 'Only video output requires a duration.' });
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

export const productionPrepareSceneMediaHandoffRequestSchema = requestSchema(
  PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION,
  {
    expectedCurrentHandoffVersionId: stableId.nullable(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptSceneId: stableId,
  },
);
export const productionGetSceneMediaHandoffRequestSchema = requestSchema(
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
  { projectId: projectIdSchema, scriptSceneId: stableId.nullable() },
);

export const productionPrepareSceneMediaHandoffResponseSchema = responseSchema(
  PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION,
  sceneMediaGenerationHandoffSchema,
);
export const productionGetSceneMediaHandoffResponseSchema = responseSchema(
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
  sceneMediaGenerationWorkspaceSchema,
);

export type SceneMediaHandoffBlocker = z.infer<typeof sceneMediaHandoffBlockerSchema>;
export type SceneMediaGenerationUnit = z.infer<typeof sceneMediaGenerationUnitSchema>;
export type SceneMediaGenerationHandoff = z.infer<typeof sceneMediaGenerationHandoffSchema>;
export type SceneMediaGenerationWorkspace = z.infer<typeof sceneMediaGenerationWorkspaceSchema>;
export type MediaGenerationAdapterSnapshot = z.infer<typeof mediaGenerationAdapterSnapshotSchema>;
export type MediaGenerationExecutionInput = z.infer<typeof mediaGenerationExecutionInputSchema>;
export type MediaGenerationExecutionOutput = z.infer<typeof mediaGenerationExecutionOutputSchema>;
export type ProductionPrepareSceneMediaHandoffRequest = z.infer<
  typeof productionPrepareSceneMediaHandoffRequestSchema
>;
export type ProductionGetSceneMediaHandoffRequest = z.infer<
  typeof productionGetSceneMediaHandoffRequestSchema
>;

export type SceneMediaHandoffResponse =
  | z.infer<typeof productionPrepareSceneMediaHandoffResponseSchema>
  | z.infer<typeof productionGetSceneMediaHandoffResponseSchema>;
export type SceneMediaHandoffOperation = SceneMediaHandoffResponse['operation'];

export function createProductionPrepareSceneMediaHandoffRequest(
  requestId: string,
  payload: ProductionPrepareSceneMediaHandoffRequest['payload'],
): ProductionPrepareSceneMediaHandoffRequest {
  return productionPrepareSceneMediaHandoffRequestSchema.parse({
    operation: PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionGetSceneMediaHandoffRequest(
  requestId: string,
  payload: ProductionGetSceneMediaHandoffRequest['payload'],
): ProductionGetSceneMediaHandoffRequest {
  return productionGetSceneMediaHandoffRequestSchema.parse({
    operation: PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createSceneMediaHandoffErrorResponse(
  operation: SceneMediaHandoffOperation,
  requestId: string,
  error: ProtocolError,
): SceneMediaHandoffResponse {
  const schema =
    operation === PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION
      ? productionPrepareSceneMediaHandoffResponseSchema
      : productionGetSceneMediaHandoffResponseSchema;
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as SceneMediaHandoffResponse;
}
