import { z } from 'zod';

import { cinematicConceptIdSchema } from './directing-knowledge';
import { directingScriptSceneRefSchema, directingUpstreamSnapshotSchema } from './directing-plans';
import { projectIdSchema } from './project';
import { rationalFrameRateSchema } from './release';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const PRODUCTION_CREATE_SHOT_PLAN_OPERATION = 'production.createShotPlanVersion' as const;
export const PRODUCTION_CREATE_SHOT_SEQUENCE_OPERATION =
  'production.createShotSequenceVersion' as const;
export const PRODUCTION_REORDER_SHOT_SEQUENCE_OPERATION =
  'production.reorderShotSequenceVersion' as const;
export const PRODUCTION_SPLIT_SHOT_OPERATION = 'production.splitShot' as const;
export const PRODUCTION_MERGE_SHOTS_OPERATION = 'production.mergeShots' as const;
export const PRODUCTION_GET_SHOT_WORKSPACE_OPERATION = 'production.getShotWorkspace' as const;

export const PRODUCTION_CREATE_SHOT_PLAN_CHANNEL =
  'narrativeos:production:create-shot-plan' as const;
export const PRODUCTION_CREATE_SHOT_SEQUENCE_CHANNEL =
  'narrativeos:production:create-shot-sequence' as const;
export const PRODUCTION_REORDER_SHOT_SEQUENCE_CHANNEL =
  'narrativeos:production:reorder-shot-sequence' as const;
export const PRODUCTION_SPLIT_SHOT_CHANNEL = 'narrativeos:production:split-shot' as const;
export const PRODUCTION_MERGE_SHOTS_CHANNEL = 'narrativeos:production:merge-shots' as const;
export const PRODUCTION_GET_SHOT_WORKSPACE_CHANNEL =
  'narrativeos:production:get-shot-workspace' as const;

const stableIdSchema = z.uuid();
const hashSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const boundedTextList = (maximumItems: number, maximumLength: number) =>
  z.array(boundedText(maximumLength)).max(maximumItems);
const uniqueIds = (maximum: number) =>
  z
    .array(stableIdSchema)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Stable IDs must be unique.');
const uniqueConceptIds = (maximum: number) =>
  z
    .array(cinematicConceptIdSchema)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Concept IDs must be unique.');

export const shotReviewStateSchema = z.enum(['approved', 'draft', 'in_review']);
export const shotReadinessSchema = z.enum(['blocked', 'ready', 'stale', 'unknown']);
export const shotLineageKindSchema = z.enum(['merge', 'original', 'split']);
export const shotDimensionSchema = z.enum([
  'blocking',
  'camera',
  'composition',
  'continuity',
  'dialogue',
  'lighting',
  'look',
  'sound',
  'story',
  'timing',
]);
export const shotContinuityDimensionSchema = z.enum([
  'action',
  'camera',
  'eyeline',
  'lighting',
  'look',
  'prop',
  'screen_direction',
  'sound',
  'spatial',
  'story_state',
]);
export const shotContinuityTransitionSchema = z.enum([
  'maintain',
  'must_change',
  'unconstrained',
  'unknown',
]);
export const shotTargetMediaSchema = z.enum(['storyboard_image', 'still_image', 'video']);
export const shotControlCapabilitySchema = z.enum([
  'camera_path',
  'character_reference',
  'depth',
  'end_frame',
  'layout',
  'location_reference',
  'pose',
  'start_frame',
]);
export const shotFallbackDimensionSchema = z.enum([
  'candidate_count',
  'optional_control',
  'quality',
  'resolution',
]);
export const shotTransitionSchema = z.enum([
  'cut',
  'dissolve',
  'fade',
  'match_cut',
  'none',
  'wipe',
]);

export const shotUpstreamSnapshotSchema = directingUpstreamSnapshotSchema
  .safeExtend({
    coveragePlanVersionId: stableIdSchema,
    directingProfileVersionId: stableIdSchema,
    sceneDramaticAnalysisVersionId: stableIdSchema,
    stagingPlanVersionId: stableIdSchema,
  })
  .strict();

export const shotAnchorSetSchema = z
  .object({
    coverageUnitIds: uniqueIds(500),
    scriptActionBlockIds: uniqueIds(500),
    scriptBeatIds: uniqueIds(500),
    scriptDialogueLineIds: uniqueIds(1_000),
  })
  .strict()
  .refine(
    (value) =>
      value.coverageUnitIds.length > 0 &&
      (value.scriptBeatIds.length > 0 ||
        value.scriptActionBlockIds.length > 0 ||
        value.scriptDialogueLineIds.length > 0),
    'A Shot must protect a Coverage Unit and at least one Script anchor.',
  );

export const shotAttentionTargetSchema = z
  .object({
    targetId: stableIdSchema,
    targetKind: z.enum(['proposition', 'spatial_anchor', 'story_entity']),
  })
  .strict();

export const shotSubjectBindingSchema = z
  .object({
    lookBindingVersionId: stableIdSchema.nullable(),
    role: z.enum(['background', 'primary', 'secondary']),
    storyEntityId: stableIdSchema,
    visualLookVersionId: stableIdSchema,
  })
  .strict();

export const shotEyelineSchema = z
  .object({
    fromStoryEntityId: stableIdSchema,
    targetStoryEntityId: stableIdSchema.nullable(),
    targetSpatialAnchorId: stableIdSchema.nullable(),
  })
  .strict()
  .refine(
    (value) =>
      Number(value.targetStoryEntityId !== null) + Number(value.targetSpatialAnchorId !== null) ===
      1,
    'Eyeline requires exactly one target.',
  );

export const shotCameraContractSchema = z
  .object({
    angleConceptId: cinematicConceptIdSchema.nullable(),
    axisStrategy: z.enum(['cross_with_deviation', 'neutral', 'preserve']),
    cameraHeight: z.enum(['aerial', 'eye_level', 'high', 'low', 'overhead', 'unknown']),
    compositionConceptIds: uniqueConceptIds(20),
    depthOfFieldIntent: boundedText(500),
    focusTarget: shotAttentionTargetSchema,
    lensIntent: boundedText(500),
    movementConceptIds: uniqueConceptIds(20),
    scaleConceptId: cinematicConceptIdSchema,
    screenDirection: z.enum(['left_to_right', 'neutral', 'right_to_left', 'unknown']),
  })
  .strict();

export const shotTimingContractSchema = z
  .object({
    frameRate: rationalFrameRateSchema,
    handleInFrames: z.number().int().min(0).max(10_000),
    handleOutFrames: z.number().int().min(0).max(10_000),
    maximumDurationFrames: z.number().int().min(1).max(1_000_000),
    minimumDurationFrames: z.number().int().min(1).max(1_000_000),
    targetDurationFrames: z.number().int().min(1).max(1_000_000),
  })
  .strict()
  .refine(
    (value) =>
      value.minimumDurationFrames <= value.targetDurationFrames &&
      value.targetDurationFrames <= value.maximumDurationFrames,
    'Shot duration must satisfy min <= target <= max.',
  );

export const shotEditorialContractSchema = z
  .object({
    cutInMotivation: boundedText(500),
    cutOutMotivation: boundedText(500),
    rhythmRole: z.enum(['acceleration', 'breath', 'emphasis', 'establish', 'transition']),
    transitionIn: shotTransitionSchema,
    transitionOut: shotTransitionSchema,
  })
  .strict();

export const shotSoundContractSchema = z
  .object({
    ambienceIntent: boundedText(500),
    audiblePerspective: z.enum(['objective', 'subjective', 'transitioning']),
    dialogueLineIds: uniqueIds(1_000),
    postLapFrames: z.number().int().min(0).max(100_000),
    preLapFrames: z.number().int().min(0).max(100_000),
    silenceRequired: z.boolean(),
    soundIntents: boundedTextList(20, 500),
  })
  .strict();

export const shotContinuityIntentSchema = z
  .object({
    dimension: shotContinuityDimensionSchema,
    entryState: boundedText(500).nullable(),
    exitState: boundedText(500).nullable(),
    note: boundedText(500),
    transition: shotContinuityTransitionSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.transition !== 'unknown' && (value.entryState === null || value.exitState === null)) {
      context.addIssue({
        code: 'custom',
        message: 'Known continuity requires entry and exit states.',
      });
    }
  });

export const shotCapabilityRequirementSchema = z
  .object({
    cancellation: z.enum(['preferred', 'required']),
    controlCapabilities: z
      .array(shotControlCapabilitySchema)
      .max(8)
      .refine((items) => new Set(items).size === items.length, 'Controls must be unique.'),
    heightPixels: z.number().int().min(64).max(16_384),
    maximumReferenceCount: z.number().int().min(0).max(100),
    privacy: z.enum(['cloud_allowed', 'local_only']),
    targetMedia: shotTargetMediaSchema,
    widthPixels: z.number().int().min(64).max(16_384),
  })
  .strict();

export const shotVariationPolicySchema = z
  .object({
    allowedDimensions: z.array(shotDimensionSchema).max(10),
    candidateCount: z.number().int().min(1).max(100),
    explorationDirections: boundedTextList(20, 500),
    forbiddenDimensions: z.array(shotDimensionSchema).max(10),
  })
  .strict()
  .superRefine((value, context) => {
    const allowed = new Set(value.allowedDimensions);
    if (new Set(value.allowedDimensions).size !== value.allowedDimensions.length) {
      context.addIssue({ code: 'custom', message: 'Allowed variation dimensions must be unique.' });
    }
    if (new Set(value.forbiddenDimensions).size !== value.forbiddenDimensions.length) {
      context.addIssue({
        code: 'custom',
        message: 'Forbidden variation dimensions must be unique.',
      });
    }
    if (value.forbiddenDimensions.some((dimension) => allowed.has(dimension))) {
      context.addIssue({
        code: 'custom',
        message: 'Allowed and forbidden variation must be disjoint.',
      });
    }
  });

export const shotLockSetSchema = z
  .object({
    lockedDimensions: z
      .array(shotDimensionSchema)
      .min(1)
      .max(10)
      .refine((items) => new Set(items).size === items.length, 'Locks must be unique.'),
    lockedReferenceIds: uniqueIds(200),
  })
  .strict();

export const shotFallbackPolicySchema = z
  .object({
    allowedDegradations: z
      .array(shotFallbackDimensionSchema)
      .max(4)
      .refine((items) => new Set(items).size === items.length, 'Fallbacks must be unique.'),
    neverChangeDimensions: z
      .array(shotDimensionSchema)
      .min(1)
      .max(10)
      .refine((items) => new Set(items).size === items.length, 'Fallback locks must be unique.'),
    note: boundedText(500),
  })
  .strict();

const shotPlanContentShape = {
  alternativeCoverageBoundary: boundedText(1_000),
  anchors: shotAnchorSetSchema,
  attentionTargets: z.array(shotAttentionTargetSchema).min(1).max(100),
  camera: shotCameraContractSchema,
  capabilityRequirement: shotCapabilityRequirementSchema,
  continuityIntents: z.array(shotContinuityIntentSchema).max(50),
  directorRationale: boundedText(2_000),
  emotionalTarget: boundedText(1_000),
  editorial: shotEditorialContractSchema,
  eyelines: z.array(shotEyelineSchema).max(100),
  fallbackPolicy: shotFallbackPolicySchema,
  lockSet: shotLockSetSchema,
  mustCommunicatePropositionIds: uniqueIds(200),
  performanceActions: boundedTextList(30, 500),
  purpose: boundedText(2_000),
  reviewState: shotReviewStateSchema,
  scriptSceneRef: directingScriptSceneRefSchema,
  sound: shotSoundContractSchema,
  spatialAnchorIds: uniqueIds(200),
  subjectBindings: z.array(shotSubjectBindingSchema).min(1).max(100),
  timing: shotTimingContractSchema,
  upstream: shotUpstreamSnapshotSchema,
  variationPolicy: shotVariationPolicySchema,
};

export const shotPlanDraftSchema = z
  .object({
    ...shotPlanContentShape,
    baseSequenceVersionId: stableIdSchema.nullable(),
    expectedCurrentVersionId: stableIdSchema.nullable(),
    shotId: stableIdSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const subjectIds = value.subjectBindings.map((subject) => subject.storyEntityId);
    if (new Set(subjectIds).size !== subjectIds.length) {
      context.addIssue({ code: 'custom', message: 'Shot subjects must be unique.' });
    }
    if (
      value.sound.dialogueLineIds.some((id) => !value.anchors.scriptDialogueLineIds.includes(id))
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Sound dialogue must be protected by Shot anchors.',
      });
    }
  });

export const shotContractIssueSchema = z
  .object({
    code: z.enum([
      'ANCHOR_MISSING',
      'CAPABILITY_UNKNOWN',
      'CONTRACT_INCOMPLETE',
      'POLICY_BLOCKED',
      'UPSTREAM_STALE',
    ]),
    fieldPath: z.string().trim().min(1).max(200),
    message: boundedText(500),
    severity: z.enum(['error', 'unknown', 'warning']),
  })
  .strict();
export const shotContractValidationReportSchema = z
  .object({
    assessedAt: z.iso.datetime(),
    issues: z.array(shotContractIssueSchema).max(200),
    readiness: shotReadinessSchema,
    ruleVersion: z.literal('nos.shot-contract.validation:v1'),
  })
  .strict();

export const shotChangeSetSchema = z
  .object({
    changedFieldIds: z.array(z.string().trim().min(1).max(120)).max(100),
    createdAt: z.iso.datetime(),
    fromVersionId: stableIdSchema.nullable(),
    reason: boundedText(500),
    shotChangeSetId: stableIdSchema,
    targetId: stableIdSchema,
    targetKind: z.enum(['shot_plan', 'shot_sequence']),
    toVersionId: stableIdSchema,
  })
  .strict();
export const shotImpactAssessmentSchema = z
  .object({
    createdAt: z.iso.datetime(),
    impactAssessmentId: stableIdSchema,
    items: z
      .array(
        z
          .object({
            area: z.enum([
              'animatic',
              'audio',
              'candidates',
              'continuity',
              'panels',
              'prompts',
              'sequence',
              'timeline',
            ]),
            reason: boundedText(500),
            requiresReview: z.boolean(),
            severity: z.enum(['advisory', 'review']),
          })
          .strict(),
      )
      .min(1)
      .max(30),
    ruleVersion: z.literal('nos.shot-contract.impact:v1'),
    shotChangeSetId: stableIdSchema,
  })
  .strict();

export const shotLineageSchema = z
  .object({ kind: shotLineageKindSchema, sourceShotIds: uniqueIds(20) })
  .strict()
  .superRefine((value, context) => {
    const required = value.kind === 'original' ? 0 : value.kind === 'split' ? 1 : 2;
    if (value.sourceShotIds.length < required) {
      context.addIssue({ code: 'custom', message: 'Shot lineage is incomplete.' });
    }
  });

export const shotPlanVersionSchema = z
  .object({
    ...shotPlanContentShape,
    baseSequenceVersionId: stableIdSchema.nullable(),
    changeSet: shotChangeSetSchema,
    contentHash: hashSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    impactAssessment: shotImpactAssessmentSchema,
    lineage: shotLineageSchema,
    parentVersionId: stableIdSchema.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    shotId: stableIdSchema,
    shotPlanVersionId: stableIdSchema,
    validationReport: shotContractValidationReportSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const shotSequenceItemDraftSchema = z
  .object({
    existingSequenceItemId: stableIdSchema.nullable(),
    shotPlanVersionId: stableIdSchema,
    targetDurationFrames: z.number().int().min(1).max(1_000_000),
    transitionIn: shotTransitionSchema,
    transitionOut: shotTransitionSchema,
  })
  .strict();
export const shotSequenceItemSchema = z
  .object({
    ordinal: z.number().int().min(0),
    productionCode: z.string().regex(/^SH\d{3,6}[A-Z]?$/u),
    sequenceItemId: stableIdSchema,
    shotPlanVersionId: stableIdSchema,
    targetDurationFrames: z.number().int().min(1).max(1_000_000),
    transitionIn: shotTransitionSchema,
    transitionOut: shotTransitionSchema,
  })
  .strict();
export const shotSequenceDraftSchema = z
  .object({
    expectedCurrentVersionId: stableIdSchema.nullable(),
    items: z.array(shotSequenceItemDraftSchema).min(1).max(2_000),
    scriptSceneRef: directingScriptSceneRefSchema,
    shotSequenceId: stableIdSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const existing = value.items.flatMap((item) =>
      item.existingSequenceItemId === null ? [] : [item.existingSequenceItemId],
    );
    if (new Set(existing).size !== existing.length) {
      context.addIssue({ code: 'custom', message: 'Existing Sequence Items must be unique.' });
    }
  });

export const shotSequenceVersionSchema = z
  .object({
    changeSet: shotChangeSetSchema,
    contentHash: hashSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    frameRate: rationalFrameRateSchema,
    impactAssessment: shotImpactAssessmentSchema,
    items: z.array(shotSequenceItemSchema).min(1).max(2_000),
    parentVersionId: stableIdSchema.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptSceneRef: directingScriptSceneRefSchema,
    shotSequenceId: stableIdSchema,
    shotSequenceVersionId: stableIdSchema,
    totalDurationFrames: z.number().int().min(1).max(2_000_000_000),
    validationReport: shotContractValidationReportSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const shotStructureMutationResultSchema = z
  .object({
    createdPlans: z.array(shotPlanVersionSchema).min(1).max(2),
    sequence: shotSequenceVersionSchema,
  })
  .strict();

export const shotWorkspaceSchema = z
  .object({
    currentSequence: shotSequenceVersionSchema.nullable(),
    currentSequences: z.array(shotSequenceVersionSchema).max(2_000).optional(),
    freshness: shotContractValidationReportSchema,
    planVersions: z.array(shotPlanVersionSchema).max(10_000),
    projectId: projectIdSchema,
    sceneRef: directingScriptSceneRefSchema.nullable(),
    sequenceVersions: z.array(shotSequenceVersionSchema).max(2_000),
    state: z.enum(['blocked', 'empty', 'ready', 'stale']),
    upstream: shotUpstreamSnapshotSchema.nullable(),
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

export const productionCreateShotPlanRequestSchema = requestSchema(
  PRODUCTION_CREATE_SHOT_PLAN_OPERATION,
  {
    draft: shotPlanDraftSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const productionCreateShotSequenceRequestSchema = requestSchema(
  PRODUCTION_CREATE_SHOT_SEQUENCE_OPERATION,
  {
    draft: shotSequenceDraftSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const productionReorderShotSequenceRequestSchema = requestSchema(
  PRODUCTION_REORDER_SHOT_SEQUENCE_OPERATION,
  {
    expectedCurrentVersionId: stableIdSchema,
    idempotencyKey: idempotencyKeySchema,
    orderedSequenceItemIds: uniqueIds(2_000),
    projectId: projectIdSchema,
    reason: boundedText(500),
    shotSequenceId: stableIdSchema,
  },
);
export const productionSplitShotRequestSchema = requestSchema(PRODUCTION_SPLIT_SHOT_OPERATION, {
  childDrafts: z.tuple([shotPlanDraftSchema, shotPlanDraftSchema]),
  expectedCurrentSequenceVersionId: stableIdSchema,
  idempotencyKey: idempotencyKeySchema,
  projectId: projectIdSchema,
  reason: boundedText(500),
  sourceSequenceItemId: stableIdSchema,
});
export const productionMergeShotsRequestSchema = requestSchema(PRODUCTION_MERGE_SHOTS_OPERATION, {
  expectedCurrentSequenceVersionId: stableIdSchema,
  idempotencyKey: idempotencyKeySchema,
  mergedDraft: shotPlanDraftSchema,
  projectId: projectIdSchema,
  reason: boundedText(500),
  sourceSequenceItemIds: z.tuple([stableIdSchema, stableIdSchema]),
});
export const productionGetShotWorkspaceRequestSchema = requestSchema(
  PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
  { projectId: projectIdSchema, scriptSceneId: stableIdSchema.nullable() },
);

export const productionCreateShotPlanResponseSchema = responseSchema(
  PRODUCTION_CREATE_SHOT_PLAN_OPERATION,
  shotPlanVersionSchema,
);
export const productionCreateShotSequenceResponseSchema = responseSchema(
  PRODUCTION_CREATE_SHOT_SEQUENCE_OPERATION,
  shotSequenceVersionSchema,
);
export const productionReorderShotSequenceResponseSchema = responseSchema(
  PRODUCTION_REORDER_SHOT_SEQUENCE_OPERATION,
  shotSequenceVersionSchema,
);
export const productionSplitShotResponseSchema = responseSchema(
  PRODUCTION_SPLIT_SHOT_OPERATION,
  shotStructureMutationResultSchema,
);
export const productionMergeShotsResponseSchema = responseSchema(
  PRODUCTION_MERGE_SHOTS_OPERATION,
  shotStructureMutationResultSchema,
);
export const productionGetShotWorkspaceResponseSchema = responseSchema(
  PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
  shotWorkspaceSchema,
);

export type ShotPlanDraft = z.infer<typeof shotPlanDraftSchema>;
export type ShotCapabilityRequirement = z.infer<typeof shotCapabilityRequirementSchema>;
export type ShotPlanVersion = z.infer<typeof shotPlanVersionSchema>;
export type ShotUpstreamSnapshot = z.infer<typeof shotUpstreamSnapshotSchema>;
export type ShotSequenceDraft = z.infer<typeof shotSequenceDraftSchema>;
export type ShotSequenceItem = z.infer<typeof shotSequenceItemSchema>;
export type ShotSequenceVersion = z.infer<typeof shotSequenceVersionSchema>;
export type ShotStructureMutationResult = z.infer<typeof shotStructureMutationResultSchema>;
export type ShotWorkspace = z.infer<typeof shotWorkspaceSchema>;
export type ProductionCreateShotPlanRequest = z.infer<typeof productionCreateShotPlanRequestSchema>;
export type ProductionCreateShotSequenceRequest = z.infer<
  typeof productionCreateShotSequenceRequestSchema
>;
export type ProductionReorderShotSequenceRequest = z.infer<
  typeof productionReorderShotSequenceRequestSchema
>;
export type ProductionSplitShotRequest = z.infer<typeof productionSplitShotRequestSchema>;
export type ProductionMergeShotsRequest = z.infer<typeof productionMergeShotsRequestSchema>;
export type ProductionGetShotWorkspaceRequest = z.infer<
  typeof productionGetShotWorkspaceRequestSchema
>;

export type ShotContractsResponse =
  | z.infer<typeof productionCreateShotPlanResponseSchema>
  | z.infer<typeof productionCreateShotSequenceResponseSchema>
  | z.infer<typeof productionReorderShotSequenceResponseSchema>
  | z.infer<typeof productionSplitShotResponseSchema>
  | z.infer<typeof productionMergeShotsResponseSchema>
  | z.infer<typeof productionGetShotWorkspaceResponseSchema>;
export type ShotContractsOperation = ShotContractsResponse['operation'];

export function createProductionCreateShotPlanRequest(
  requestId: string,
  payload: ProductionCreateShotPlanRequest['payload'],
): ProductionCreateShotPlanRequest {
  return productionCreateShotPlanRequestSchema.parse({
    operation: PRODUCTION_CREATE_SHOT_PLAN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProductionCreateShotSequenceRequest(
  requestId: string,
  payload: ProductionCreateShotSequenceRequest['payload'],
): ProductionCreateShotSequenceRequest {
  return productionCreateShotSequenceRequestSchema.parse({
    operation: PRODUCTION_CREATE_SHOT_SEQUENCE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProductionReorderShotSequenceRequest(
  requestId: string,
  payload: ProductionReorderShotSequenceRequest['payload'],
): ProductionReorderShotSequenceRequest {
  return productionReorderShotSequenceRequestSchema.parse({
    operation: PRODUCTION_REORDER_SHOT_SEQUENCE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProductionSplitShotRequest(
  requestId: string,
  payload: ProductionSplitShotRequest['payload'],
): ProductionSplitShotRequest {
  return productionSplitShotRequestSchema.parse({
    operation: PRODUCTION_SPLIT_SHOT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProductionMergeShotsRequest(
  requestId: string,
  payload: ProductionMergeShotsRequest['payload'],
): ProductionMergeShotsRequest {
  return productionMergeShotsRequestSchema.parse({
    operation: PRODUCTION_MERGE_SHOTS_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProductionGetShotWorkspaceRequest(
  requestId: string,
  payload: ProductionGetShotWorkspaceRequest['payload'],
): ProductionGetShotWorkspaceRequest {
  return productionGetShotWorkspaceRequestSchema.parse({
    operation: PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createShotContractsErrorResponse(
  operation: ShotContractsOperation,
  requestId: string,
  error: ProtocolError,
): ShotContractsResponse {
  const schema = {
    [PRODUCTION_CREATE_SHOT_PLAN_OPERATION]: productionCreateShotPlanResponseSchema,
    [PRODUCTION_CREATE_SHOT_SEQUENCE_OPERATION]: productionCreateShotSequenceResponseSchema,
    [PRODUCTION_REORDER_SHOT_SEQUENCE_OPERATION]: productionReorderShotSequenceResponseSchema,
    [PRODUCTION_SPLIT_SHOT_OPERATION]: productionSplitShotResponseSchema,
    [PRODUCTION_MERGE_SHOTS_OPERATION]: productionMergeShotsResponseSchema,
    [PRODUCTION_GET_SHOT_WORKSPACE_OPERATION]: productionGetShotWorkspaceResponseSchema,
  }[operation];
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as ShotContractsResponse;
}
