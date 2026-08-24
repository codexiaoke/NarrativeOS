import { z } from 'zod';

import { artifactIdSchema, artifactMediaTypeSchema, artifactSha256Schema } from './artifact';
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
import { shotContinuityDimensionSchema, shotUpstreamSnapshotSchema } from './shot-contracts';

export const PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION =
  'production.evaluateStoryboardContinuity' as const;
export const PRODUCTION_RECORD_CONTINUITY_DEVIATION_OPERATION =
  'production.recordContinuityDeviation' as const;
export const PRODUCTION_CREATE_ANIMATIC_TIMELINE_OPERATION =
  'production.createAnimaticTimeline' as const;
export const PRODUCTION_PUBLISH_STORYBOARD_RELEASE_OPERATION =
  'production.publishStoryboardRelease' as const;
export const PRODUCTION_REVOKE_STORYBOARD_RELEASE_OPERATION =
  'production.revokeStoryboardRelease' as const;
export const PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION =
  'production.getStoryboardReleaseWorkspace' as const;

export const PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_CHANNEL =
  'narrativeos:production:evaluate-storyboard-continuity' as const;
export const PRODUCTION_RECORD_CONTINUITY_DEVIATION_CHANNEL =
  'narrativeos:production:record-continuity-deviation' as const;
export const PRODUCTION_CREATE_ANIMATIC_TIMELINE_CHANNEL =
  'narrativeos:production:create-animatic-timeline' as const;
export const PRODUCTION_PUBLISH_STORYBOARD_RELEASE_CHANNEL =
  'narrativeos:production:publish-storyboard-release' as const;
export const PRODUCTION_REVOKE_STORYBOARD_RELEASE_CHANNEL =
  'narrativeos:production:revoke-storyboard-release' as const;
export const PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL =
  'narrativeos:production:get-storyboard-release-workspace' as const;

const stableId = z.uuid();
const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const uniqueIds = (maximum: number) =>
  z
    .array(stableId)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Stable IDs must be unique.');

export const continuityBoundarySchema = z.enum(['entry', 'exit']);
export const continuityConstraintSchema = z.enum([
  'must_be_compatible',
  'must_change',
  'must_equal',
  'unconstrained',
]);
export const continuityEvaluationOutcomeSchema = z.enum([
  'fail',
  'intentional_deviation',
  'pass',
  'unknown',
  'warning',
]);
export const continuityOverallResultSchema = z.enum(['fail', 'pass', 'unknown', 'warning']);

export const storyboardReleaseChangeSetSchema = z
  .object({
    changeSetId: stableId,
    changedFieldIds: z.array(z.string().trim().min(1).max(120)).max(100),
    createdAt: z.iso.datetime(),
    fromVersionId: stableId.nullable(),
    reason: boundedText(500),
    targetId: stableId,
    targetKind: z.enum(['animatic', 'continuity_report', 'deviation']),
    toVersionId: stableId,
  })
  .strict();
export const storyboardReleaseImpactAssessmentSchema = z
  .object({
    changeSetId: stableId,
    createdAt: z.iso.datetime(),
    impactAssessmentId: stableId,
    items: z
      .array(
        z
          .object({
            area: z.enum(['audio', 'candidates', 'prompts', 'release', 'timeline', 'workflows']),
            reason: boundedText(500),
            requiresReview: z.boolean(),
            severity: z.enum(['advisory', 'review']),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    ruleVersion: z.literal('nos.storyboard.release-impact:v1'),
  })
  .strict();

export const continuityStateSnapshotSchema = z
  .object({
    boundary: continuityBoundarySchema,
    confidence: z.enum(['declared', 'unknown']),
    continuityStateSnapshotId: stableId,
    dimension: shotContinuityDimensionSchema,
    evaluationRunId: stableId,
    sequenceItemId: stableId,
    shotPlanVersionId: stableId,
    sourceKind: z.enum(['shot_plan_intent', 'shot_plan_missing_intent']),
    sourceVersionId: stableId,
    value: boundedText(500).nullable(),
  })
  .strict()
  .superRefine((state, context) => {
    if (state.sourceVersionId !== state.shotPlanVersionId) {
      context.addIssue({
        code: 'custom',
        message: 'Continuity State source must be its ShotPlan.',
      });
    }
  });

export const continuityEdgeSchema = z
  .object({
    continuityEdgeId: stableId,
    cutFrame: z.number().int().min(1).max(2_000_000_000),
    evaluationRunId: stableId,
    fromExitStateSnapshotIds: uniqueIds(100),
    fromPanelVersionId: stableId,
    fromSequenceItemId: stableId,
    toEntryStateSnapshotIds: uniqueIds(100),
    toPanelVersionId: stableId,
    toSequenceItemId: stableId,
  })
  .strict()
  .refine(
    (edge) => edge.fromSequenceItemId !== edge.toSequenceItemId,
    'A Continuity Edge must connect distinct occurrences.',
  );

export const continuityObligationVersionSchema = z
  .object({
    allowIntentionalDeviation: z.boolean(),
    constraint: continuityConstraintSchema,
    continuityEdgeId: stableId,
    continuityObligationId: stableId,
    continuityObligationVersionId: stableId,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('system'),
    dimension: shotContinuityDimensionSchema,
    evaluationRunId: stableId,
    parentVersionId: stableId.nullable(),
    reason: boundedText(500),
    sourceShotPlanVersionIds: uniqueIds(2).length(2),
    version: z.number().int().min(1),
  })
  .strict();

export const continuityEvaluationItemSchema = z
  .object({
    continuityEdgeId: stableId,
    continuityObligationVersionId: stableId,
    deviationVersionId: stableId.nullable(),
    dimension: shotContinuityDimensionSchema,
    fromValue: boundedText(500).nullable(),
    message: boundedText(1_000),
    outcome: continuityEvaluationOutcomeSchema,
    suggestion: boundedText(1_000).nullable(),
    toValue: boundedText(500).nullable(),
  })
  .strict()
  .superRefine((item, context) => {
    if ((item.outcome === 'intentional_deviation') !== (item.deviationVersionId !== null)) {
      context.addIssue({ code: 'custom', message: 'Deviation outcome must lock its Version.' });
    }
    if ((item.fromValue === null || item.toValue === null) && item.outcome !== 'unknown') {
      context.addIssue({ code: 'custom', message: 'Missing State values must remain unknown.' });
    }
  });

export const continuityEvaluationReportSchema = z
  .object({
    changeSet: storyboardReleaseChangeSetSchema,
    contentHash: hash,
    continuityEdges: z.array(continuityEdgeSchema).max(2_000),
    continuityObligations: z.array(continuityObligationVersionSchema).max(20_000),
    continuityReportId: stableId,
    continuityReportVersionId: stableId,
    continuityStates: z.array(continuityStateSnapshotSchema).max(40_000),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('system'),
    evaluationRunId: stableId,
    intentionalDeviationVersionIds: uniqueIds(20_000),
    impactAssessment: storyboardReleaseImpactAssessmentSchema,
    items: z.array(continuityEvaluationItemSchema).max(20_000),
    overallResult: continuityOverallResultSchema,
    parentVersionId: stableId.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    ruleVersion: z.literal('nos.storyboard.continuity.pre-generation:v1'),
    scriptSceneRef: directingScriptSceneRefSchema,
    shotSequenceVersionId: stableId,
    timingPlanVersionId: stableId,
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((report, context) => {
    const runIds = [
      ...report.continuityStates.map((item) => item.evaluationRunId),
      ...report.continuityEdges.map((item) => item.evaluationRunId),
      ...report.continuityObligations.map((item) => item.evaluationRunId),
    ];
    if (runIds.some((id) => id !== report.evaluationRunId)) {
      context.addIssue({ code: 'custom', message: 'Continuity projection mixes Evaluation Runs.' });
    }
    if (
      report.changeSet.targetKind !== 'continuity_report' ||
      report.changeSet.targetId !== report.continuityReportId ||
      report.changeSet.toVersionId !== report.continuityReportVersionId ||
      report.impactAssessment.changeSetId !== report.changeSet.changeSetId
    ) {
      context.addIssue({ code: 'custom', message: 'Continuity change metadata is inconsistent.' });
    }
    const obligationIds = new Set(
      report.continuityObligations.map((item) => item.continuityObligationVersionId),
    );
    if (
      report.items.length !== report.continuityObligations.length ||
      report.items.some((item) => !obligationIds.has(item.continuityObligationVersionId))
    ) {
      context.addIssue({ code: 'custom', message: 'Every Obligation requires one report item.' });
    }
    const expectedOverall = report.items.some((item) => item.outcome === 'fail')
      ? 'fail'
      : report.items.some((item) => item.outcome === 'unknown')
        ? 'unknown'
        : report.items.some((item) => item.outcome === 'warning')
          ? 'warning'
          : 'pass';
    if (report.overallResult !== expectedOverall) {
      context.addIssue({ code: 'custom', message: 'Continuity overall result is inconsistent.' });
    }
  });

export const intentionalContinuityDeviationVersionSchema = z
  .object({
    changeSet: storyboardReleaseChangeSetSchema,
    continuityEdgeId: stableId,
    continuityObligationVersionId: stableId,
    continuityReportVersionId: stableId,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    creativeIntent: boundedText(1_000),
    dimension: shotContinuityDimensionSchema,
    evidencePanelVersionIds: uniqueIds(20).min(1),
    intentionalDeviationId: stableId,
    intentionalDeviationVersionId: stableId,
    impactAssessment: storyboardReleaseImpactAssessmentSchema,
    parentVersionId: stableId.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((deviation, context) => {
    if (
      deviation.changeSet.targetKind !== 'deviation' ||
      deviation.changeSet.targetId !== deviation.intentionalDeviationId ||
      deviation.changeSet.toVersionId !== deviation.intentionalDeviationVersionId ||
      deviation.impactAssessment.changeSetId !== deviation.changeSet.changeSetId
    ) {
      context.addIssue({ code: 'custom', message: 'Deviation change metadata is inconsistent.' });
    }
  });

export const animaticPreviewArtifactDraftSchema = z
  .object({ artifactId: artifactIdSchema, expectedSha256: artifactSha256Schema })
  .strict();
export const animaticPreviewMediaTypeSchema = artifactMediaTypeSchema.extract([
  'audio/mpeg',
  'audio/wav',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
]);
export const animaticPreviewArtifactBindingSchema = z
  .object({
    artifactId: artifactIdSchema,
    mediaType: animaticPreviewMediaTypeSchema,
    sha256: artifactSha256Schema,
  })
  .strict();

export const animaticScratchCueSchema = z
  .object({
    cueId: stableId,
    kind: z.enum(['ambience', 'dialogue', 'sound']),
    label: boundedText(500),
    recordEndFrameExclusive: z.number().int().min(1).max(2_000_000_000),
    recordStartFrame: z.number().int().min(0).max(1_999_999_999),
    scriptDialogueLineId: stableId.nullable(),
    sequenceItemId: stableId,
    soundIntentOrdinal: z.number().int().min(0).max(99).nullable(),
  })
  .strict()
  .superRefine((cue, context) => {
    if (cue.recordEndFrameExclusive <= cue.recordStartFrame) {
      context.addIssue({ code: 'custom', message: 'Scratch Cue range must be positive.' });
    }
    if ((cue.kind === 'dialogue') !== (cue.scriptDialogueLineId !== null)) {
      context.addIssue({ code: 'custom', message: 'Dialogue Cue must lock a DialogueLine.' });
    }
    if ((cue.kind === 'sound') !== (cue.soundIntentOrdinal !== null)) {
      context.addIssue({ code: 'custom', message: 'Sound Cue must lock a sound intent ordinal.' });
    }
  });

export const animaticPanelClipSchema = z
  .object({
    panelVersionId: stableId,
    recordEndFrameExclusive: z.number().int().min(1).max(2_000_000_000),
    recordStartFrame: z.number().int().min(0).max(1_999_999_999),
    sequenceItemId: stableId,
    shotPlanVersionId: stableId,
    sourceEndFrameExclusive: z.number().int().min(1).max(1_000_000),
    sourceStartFrame: z.number().int().min(0).max(999_999),
  })
  .strict()
  .superRefine((clip, context) => {
    if (
      clip.recordEndFrameExclusive <= clip.recordStartFrame ||
      clip.sourceEndFrameExclusive <= clip.sourceStartFrame ||
      clip.recordEndFrameExclusive - clip.recordStartFrame !==
        clip.sourceEndFrameExclusive - clip.sourceStartFrame
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Animatic clip ranges must be positive and equal.',
      });
    }
  });

export const animaticOccurrenceTransitionSchema = z
  .object({
    recordEndFrameExclusive: z.number().int().min(1).max(2_000_000_000),
    recordStartFrame: z.number().int().min(0).max(1_999_999_999),
    sequenceItemId: stableId,
    sourceKind: z.literal('storyboard_timing_plan'),
    transitionInFrames: z.number().int().min(0).max(1_000_000),
    transitionOutFrames: z.number().int().min(0).max(1_000_000),
  })
  .strict()
  .superRefine((transition, context) => {
    const duration = transition.recordEndFrameExclusive - transition.recordStartFrame;
    if (
      duration <= 0 ||
      transition.transitionInFrames > duration ||
      transition.transitionOutFrames > duration
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Animatic occurrence transition exceeds its record range.',
      });
    }
  });

export const animaticTimelineDraftSchema = z
  .object({
    expectedCurrentVersionId: stableId.nullable(),
    previewArtifact: animaticPreviewArtifactDraftSchema.nullable(),
    scratchCues: z.array(animaticScratchCueSchema).max(5_000),
    timingPlanVersionId: stableId,
  })
  .strict();

export const animaticTimelineVersionSchema = z
  .object({
    animaticTimelineId: stableId,
    animaticTimelineVersionId: stableId,
    changeSet: storyboardReleaseChangeSetSchema,
    contentHash: hash,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    frameRate: rationalFrameRateSchema,
    impactAssessment: storyboardReleaseImpactAssessmentSchema,
    occurrenceTransitions: z.array(animaticOccurrenceTransitionSchema).min(1).max(2_000),
    panelClips: z.array(animaticPanelClipSchema).min(1).max(20_000),
    parentVersionId: stableId.nullable(),
    previewArtifact: animaticPreviewArtifactBindingSchema.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    scratchCues: z.array(animaticScratchCueSchema).max(5_000),
    scriptSceneRef: directingScriptSceneRefSchema,
    shotSequenceVersionId: stableId,
    timingPlanVersionId: stableId,
    totalDurationFrames: z.number().int().min(1).max(2_000_000_000),
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((timeline, context) => {
    const transitions = new Map(
      timeline.occurrenceTransitions.map((item) => [item.sequenceItemId, item]),
    );
    if (transitions.size !== timeline.occurrenceTransitions.length) {
      context.addIssue({
        code: 'custom',
        message: 'Animatic occurrence transitions must be unique.',
      });
    }
    let nextFrame = 0;
    for (const clip of timeline.panelClips) {
      if (clip.recordStartFrame !== nextFrame) {
        context.addIssue({ code: 'custom', message: 'Animatic record clips must be contiguous.' });
        return;
      }
      nextFrame = clip.recordEndFrameExclusive;
    }
    if (nextFrame !== timeline.totalDurationFrames) {
      context.addIssue({ code: 'custom', message: 'Animatic total does not match record clips.' });
    }
    if (
      timeline.panelClips.some((clip) => {
        const transition = transitions.get(clip.sequenceItemId);
        return (
          transition === undefined ||
          clip.recordStartFrame < transition.recordStartFrame ||
          clip.recordEndFrameExclusive > transition.recordEndFrameExclusive
        );
      }) ||
      [...transitions.values()].some(
        (transition) =>
          !timeline.panelClips.some(
            (clip) =>
              clip.sequenceItemId === transition.sequenceItemId &&
              clip.recordStartFrame === transition.recordStartFrame,
          ) ||
          !timeline.panelClips.some(
            (clip) =>
              clip.sequenceItemId === transition.sequenceItemId &&
              clip.recordEndFrameExclusive === transition.recordEndFrameExclusive,
          ),
      )
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Animatic transitions must exactly bound their occurrence clips.',
      });
    }
    if (
      timeline.scratchCues.some((cue) => cue.recordEndFrameExclusive > timeline.totalDurationFrames)
    ) {
      context.addIssue({ code: 'custom', message: 'Scratch Cue exceeds Animatic duration.' });
    }
    if (
      timeline.changeSet.targetKind !== 'animatic' ||
      timeline.changeSet.targetId !== timeline.animaticTimelineId ||
      timeline.changeSet.toVersionId !== timeline.animaticTimelineVersionId ||
      timeline.impactAssessment.changeSetId !== timeline.changeSet.changeSetId
    ) {
      context.addIssue({ code: 'custom', message: 'Animatic change metadata is inconsistent.' });
    }
  });

export const storyboardReleaseSchema = z
  .object({
    animaticTimelineVersionId: stableId,
    approvedAt: z.iso.datetime(),
    approvedBy: z.literal('user'),
    changeSummary: boundedText(1_000),
    compatibilityDeclaration: boundedText(1_000),
    continuityObligationVersionIds: uniqueIds(20_000),
    continuityReportVersionId: stableId,
    continuityStateSnapshotIds: uniqueIds(40_000),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    intentionalDeviationVersionIds: uniqueIds(20_000),
    lifecycle: z.enum(['released', 'revoked', 'superseded']),
    manifestHash: hash,
    ownerModule: z.literal('production-storyboard'),
    panelVersionIds: uniqueIds(20_000).min(1),
    previewArtifact: animaticPreviewArtifactBindingSchema.nullable(),
    projectId: projectIdSchema,
    provenance: z.literal('user-approved'),
    releaseSequence: z.number().int().min(1),
    releasedAt: z.iso.datetime(),
    releasedBy: z.literal('user'),
    revokedAt: z.iso.datetime().nullable(),
    revokedBy: z.literal('user').nullable(),
    revocationReason: boundedText(500).nullable(),
    schemaVersion: z.literal(1),
    scriptSceneRef: directingScriptSceneRefSchema,
    sequenceItemIds: uniqueIds(2_000).min(1),
    shotPlanVersionIds: uniqueIds(2_000).min(1),
    shotSequenceVersionId: stableId,
    storyboardReleaseId: stableId,
    supersededAt: z.iso.datetime().nullable(),
    supersededByReleaseId: stableId.nullable(),
    timingPlanVersionId: stableId,
    upstream: shotUpstreamSnapshotSchema,
  })
  .strict()
  .superRefine((release, context) => {
    const revoked = release.lifecycle === 'revoked';
    if (
      revoked !==
      (release.revokedAt !== null &&
        release.revokedBy !== null &&
        release.revocationReason !== null)
    ) {
      context.addIssue({ code: 'custom', message: 'Storyboard revocation metadata is invalid.' });
    }
    const superseded = release.lifecycle === 'superseded';
    if (superseded !== (release.supersededAt !== null && release.supersededByReleaseId !== null)) {
      context.addIssue({ code: 'custom', message: 'Storyboard supersession metadata is invalid.' });
    }
  });

export const storyboardReleaseWorkspaceSchema = z
  .object({
    animaticTimelineVersions: z.array(animaticTimelineVersionSchema).max(2_000),
    continuityReports: z.array(continuityEvaluationReportSchema).max(2_000),
    currentAnimaticTimelineVersionId: stableId.nullable(),
    currentContinuityReportVersionId: stableId.nullable(),
    currentReleaseId: stableId.nullable(),
    intentionalDeviations: z.array(intentionalContinuityDeviationVersionSchema).max(20_000),
    issues: z.array(boundedText(500)).max(200),
    projectId: projectIdSchema,
    releases: z.array(storyboardReleaseSchema).max(1_000),
    scriptSceneRef: directingScriptSceneRefSchema.nullable(),
    state: z.enum(['blocked', 'empty', 'ready', 'released', 'stale']),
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

export const productionEvaluateStoryboardContinuityRequestSchema = requestSchema(
  PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION,
  {
    expectedCurrentReportVersionId: stableId.nullable(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptSceneId: stableId,
  },
);
export const productionRecordContinuityDeviationRequestSchema = requestSchema(
  PRODUCTION_RECORD_CONTINUITY_DEVIATION_OPERATION,
  {
    continuityObligationVersionId: stableId,
    continuityReportVersionId: stableId,
    creativeIntent: boundedText(1_000),
    evidencePanelVersionIds: uniqueIds(20).min(1),
    expectedCurrentDeviationVersionId: stableId.nullable(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const productionCreateAnimaticTimelineRequestSchema = requestSchema(
  PRODUCTION_CREATE_ANIMATIC_TIMELINE_OPERATION,
  {
    draft: animaticTimelineDraftSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptSceneId: stableId,
  },
);
export const productionPublishStoryboardReleaseRequestSchema = requestSchema(
  PRODUCTION_PUBLISH_STORYBOARD_RELEASE_OPERATION,
  {
    animaticTimelineVersionId: stableId,
    changeSummary: boundedText(1_000),
    compatibilityDeclaration: boundedText(1_000),
    continuityReportVersionId: stableId,
    expectedCurrentReleaseId: stableId.nullable(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
  },
);
export const productionRevokeStoryboardReleaseRequestSchema = requestSchema(
  PRODUCTION_REVOKE_STORYBOARD_RELEASE_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    storyboardReleaseId: stableId,
  },
);
export const productionGetStoryboardReleaseWorkspaceRequestSchema = requestSchema(
  PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
  {
    projectId: projectIdSchema,
    scriptSceneId: stableId.nullable(),
    storyboardReleaseId: stableId.nullable(),
  },
);

export const productionEvaluateStoryboardContinuityResponseSchema = responseSchema(
  PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION,
  continuityEvaluationReportSchema,
);
export const productionRecordContinuityDeviationResponseSchema = responseSchema(
  PRODUCTION_RECORD_CONTINUITY_DEVIATION_OPERATION,
  intentionalContinuityDeviationVersionSchema,
);
export const productionCreateAnimaticTimelineResponseSchema = responseSchema(
  PRODUCTION_CREATE_ANIMATIC_TIMELINE_OPERATION,
  animaticTimelineVersionSchema,
);
export const productionPublishStoryboardReleaseResponseSchema = responseSchema(
  PRODUCTION_PUBLISH_STORYBOARD_RELEASE_OPERATION,
  storyboardReleaseSchema,
);
export const productionRevokeStoryboardReleaseResponseSchema = responseSchema(
  PRODUCTION_REVOKE_STORYBOARD_RELEASE_OPERATION,
  storyboardReleaseSchema,
);
export const productionGetStoryboardReleaseWorkspaceResponseSchema = responseSchema(
  PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
  storyboardReleaseWorkspaceSchema,
);

export type ContinuityStateSnapshot = z.infer<typeof continuityStateSnapshotSchema>;
export type ContinuityEdge = z.infer<typeof continuityEdgeSchema>;
export type ContinuityObligationVersion = z.infer<typeof continuityObligationVersionSchema>;
export type ContinuityEvaluationReport = z.infer<typeof continuityEvaluationReportSchema>;
export type IntentionalContinuityDeviationVersion = z.infer<
  typeof intentionalContinuityDeviationVersionSchema
>;
export type AnimaticTimelineDraft = z.infer<typeof animaticTimelineDraftSchema>;
export type AnimaticTimelineVersion = z.infer<typeof animaticTimelineVersionSchema>;
export type StoryboardRelease = z.infer<typeof storyboardReleaseSchema>;
export type StoryboardReleaseWorkspace = z.infer<typeof storyboardReleaseWorkspaceSchema>;
export type ProductionEvaluateStoryboardContinuityRequest = z.infer<
  typeof productionEvaluateStoryboardContinuityRequestSchema
>;
export type ProductionRecordContinuityDeviationRequest = z.infer<
  typeof productionRecordContinuityDeviationRequestSchema
>;
export type ProductionCreateAnimaticTimelineRequest = z.infer<
  typeof productionCreateAnimaticTimelineRequestSchema
>;
export type ProductionPublishStoryboardReleaseRequest = z.infer<
  typeof productionPublishStoryboardReleaseRequestSchema
>;
export type ProductionRevokeStoryboardReleaseRequest = z.infer<
  typeof productionRevokeStoryboardReleaseRequestSchema
>;
export type ProductionGetStoryboardReleaseWorkspaceRequest = z.infer<
  typeof productionGetStoryboardReleaseWorkspaceRequestSchema
>;

export type StoryboardReleaseResponse =
  | z.infer<typeof productionEvaluateStoryboardContinuityResponseSchema>
  | z.infer<typeof productionRecordContinuityDeviationResponseSchema>
  | z.infer<typeof productionCreateAnimaticTimelineResponseSchema>
  | z.infer<typeof productionPublishStoryboardReleaseResponseSchema>
  | z.infer<typeof productionRevokeStoryboardReleaseResponseSchema>
  | z.infer<typeof productionGetStoryboardReleaseWorkspaceResponseSchema>;
export type StoryboardReleaseOperation = StoryboardReleaseResponse['operation'];

function createRequest<T extends { readonly operation: string }>(
  schema: { parse(value: unknown): T },
  operation: T['operation'],
  requestId: string,
  payload: unknown,
): T {
  return schema.parse({ operation, payload, protocolVersion: PROTOCOL_VERSION, requestId });
}

export function createProductionEvaluateStoryboardContinuityRequest(
  requestId: string,
  payload: ProductionEvaluateStoryboardContinuityRequest['payload'],
): ProductionEvaluateStoryboardContinuityRequest {
  return createRequest(
    productionEvaluateStoryboardContinuityRequestSchema,
    PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION,
    requestId,
    payload,
  );
}
export function createProductionRecordContinuityDeviationRequest(
  requestId: string,
  payload: ProductionRecordContinuityDeviationRequest['payload'],
): ProductionRecordContinuityDeviationRequest {
  return createRequest(
    productionRecordContinuityDeviationRequestSchema,
    PRODUCTION_RECORD_CONTINUITY_DEVIATION_OPERATION,
    requestId,
    payload,
  );
}
export function createProductionCreateAnimaticTimelineRequest(
  requestId: string,
  payload: ProductionCreateAnimaticTimelineRequest['payload'],
): ProductionCreateAnimaticTimelineRequest {
  return createRequest(
    productionCreateAnimaticTimelineRequestSchema,
    PRODUCTION_CREATE_ANIMATIC_TIMELINE_OPERATION,
    requestId,
    payload,
  );
}
export function createProductionPublishStoryboardReleaseRequest(
  requestId: string,
  payload: ProductionPublishStoryboardReleaseRequest['payload'],
): ProductionPublishStoryboardReleaseRequest {
  return createRequest(
    productionPublishStoryboardReleaseRequestSchema,
    PRODUCTION_PUBLISH_STORYBOARD_RELEASE_OPERATION,
    requestId,
    payload,
  );
}
export function createProductionRevokeStoryboardReleaseRequest(
  requestId: string,
  payload: ProductionRevokeStoryboardReleaseRequest['payload'],
): ProductionRevokeStoryboardReleaseRequest {
  return createRequest(
    productionRevokeStoryboardReleaseRequestSchema,
    PRODUCTION_REVOKE_STORYBOARD_RELEASE_OPERATION,
    requestId,
    payload,
  );
}
export function createProductionGetStoryboardReleaseWorkspaceRequest(
  requestId: string,
  payload: ProductionGetStoryboardReleaseWorkspaceRequest['payload'],
): ProductionGetStoryboardReleaseWorkspaceRequest {
  return createRequest(
    productionGetStoryboardReleaseWorkspaceRequestSchema,
    PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
    requestId,
    payload,
  );
}

export function createStoryboardReleaseErrorResponse(
  operation: StoryboardReleaseOperation,
  requestId: string,
  error: ProtocolError,
): StoryboardReleaseResponse {
  const schema = {
    [PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION]:
      productionEvaluateStoryboardContinuityResponseSchema,
    [PRODUCTION_RECORD_CONTINUITY_DEVIATION_OPERATION]:
      productionRecordContinuityDeviationResponseSchema,
    [PRODUCTION_CREATE_ANIMATIC_TIMELINE_OPERATION]: productionCreateAnimaticTimelineResponseSchema,
    [PRODUCTION_PUBLISH_STORYBOARD_RELEASE_OPERATION]:
      productionPublishStoryboardReleaseResponseSchema,
    [PRODUCTION_REVOKE_STORYBOARD_RELEASE_OPERATION]:
      productionRevokeStoryboardReleaseResponseSchema,
    [PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION]:
      productionGetStoryboardReleaseWorkspaceResponseSchema,
  }[operation];
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as StoryboardReleaseResponse;
}
