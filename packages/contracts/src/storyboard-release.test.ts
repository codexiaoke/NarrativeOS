import { describe, expect, it } from 'vitest';

import { PROTOCOL_VERSION } from './protocol';

import {
  animaticTimelineVersionSchema,
  continuityEvaluationReportSchema,
  createProductionEvaluateStoryboardContinuityRequest,
  productionRecordContinuityDeviationRequestSchema,
  storyboardReleaseSchema,
} from './storyboard-release';

let sequence = 0;
const id = (): string => `42000000-0000-4000-8000-${(++sequence).toString().padStart(12, '0')}`;
const now = '2026-08-24T00:00:00.000Z';

describe('Storyboard Continuity, Animatic and Release contracts', () => {
  it('creates a strict continuity evaluation request', () => {
    const request = createProductionEvaluateStoryboardContinuityRequest(id(), {
      expectedCurrentReportVersionId: null,
      idempotencyKey: id(),
      projectId: id(),
      reason: '评估正式分镜的预生成连续性。',
      scriptSceneId: id(),
    });
    expect(request.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(() =>
      productionRecordContinuityDeviationRequestSchema.parse({
        operation: 'production.recordContinuityDeviation',
        payload: {
          continuityObligationVersionId: id(),
          continuityReportVersionId: id(),
          creativeIntent: '有意跳轴。',
          evidencePanelVersionIds: [id()],
          expectedCurrentDeviationVersionId: null,
          idempotencyKey: id(),
          projectId: id(),
          reason: '服务戏剧转折。',
          script: 'process.exit(1)',
        },
        protocolVersion: 17,
        requestId: id(),
      }),
    ).toThrow();
  });

  it('keeps unknown distinct from pass and requires exact deviation evidence', () => {
    const report = reportFixture('unknown', null, null);
    expect(continuityEvaluationReportSchema.parse(report).overallResult).toBe('unknown');
    expect(() =>
      continuityEvaluationReportSchema.parse({ ...report, overallResult: 'pass' }),
    ).toThrow(/overall result/u);
    expect(() =>
      continuityEvaluationReportSchema.parse({
        ...report,
        items: [
          {
            ...report.items[0],
            deviationVersionId: null,
            fromValue: 'left',
            outcome: 'intentional_deviation',
            toValue: 'right',
          },
        ],
        overallResult: 'pass',
      }),
    ).toThrow(/lock its Version/u);
  });

  it('requires contiguous integer-frame Animatic clips and bounded scratch cues', () => {
    const timeline = animaticFixture();
    expect(animaticTimelineVersionSchema.parse(timeline).totalDurationFrames).toBe(72);
    expect(() =>
      animaticTimelineVersionSchema.parse({
        ...timeline,
        panelClips: [timeline.panelClips[0], { ...timeline.panelClips[1], recordStartFrame: 35 }],
      }),
    ).toThrow(/contiguous/u);
    expect(() =>
      animaticTimelineVersionSchema.parse({
        ...timeline,
        scratchCues: [{ ...timeline.scratchCues[0], recordEndFrameExclusive: 100 }],
      }),
    ).toThrow(/exceeds/u);
  });

  it('keeps Storyboard Release lifecycle and revocation metadata consistent', () => {
    const release = releaseFixture();
    expect(storyboardReleaseSchema.parse(release).lifecycle).toBe('released');
    expect(() =>
      storyboardReleaseSchema.parse({
        ...release,
        lifecycle: 'revoked',
        revokedAt: null,
        revokedBy: null,
        revocationReason: null,
      }),
    ).toThrow(/revocation metadata/u);
  });
});

function reportFixture(
  outcome: 'fail' | 'intentional_deviation' | 'pass' | 'unknown' | 'warning',
  fromValue: string | null,
  toValue: string | null,
) {
  const evaluationRunId = id();
  const fromPlan = id();
  const toPlan = id();
  const fromItem = id();
  const toItem = id();
  const exitStateId = id();
  const entryStateId = id();
  const edgeId = id();
  const obligationVersionId = id();
  const continuityReportId = id();
  const continuityReportVersionId = id();
  const changeSetId = id();
  return {
    changeSet: {
      changeSetId,
      changedFieldIds: ['continuity-projection', 'evaluation-result'],
      createdAt: now,
      fromVersionId: null,
      reason: '评估正式分镜。',
      targetId: continuityReportId,
      targetKind: 'continuity_report',
      toVersionId: continuityReportVersionId,
    },
    contentHash: 'a'.repeat(64),
    continuityEdges: [
      {
        continuityEdgeId: edgeId,
        cutFrame: 36,
        evaluationRunId,
        fromExitStateSnapshotIds: [exitStateId],
        fromPanelVersionId: id(),
        fromSequenceItemId: fromItem,
        toEntryStateSnapshotIds: [entryStateId],
        toPanelVersionId: id(),
        toSequenceItemId: toItem,
      },
    ],
    continuityObligations: [
      {
        allowIntentionalDeviation: true,
        constraint: 'must_equal',
        continuityEdgeId: edgeId,
        continuityObligationId: id(),
        continuityObligationVersionId: obligationVersionId,
        createdAt: now,
        createdBy: 'system',
        dimension: 'screen_direction',
        evaluationRunId,
        parentVersionId: null,
        reason: '保持相邻镜头屏幕方向。',
        sourceShotPlanVersionIds: [fromPlan, toPlan],
        version: 1,
      },
    ],
    continuityReportId,
    continuityReportVersionId,
    continuityStates: [
      {
        boundary: 'exit',
        confidence: 'declared',
        continuityStateSnapshotId: exitStateId,
        dimension: 'screen_direction',
        evaluationRunId,
        sequenceItemId: fromItem,
        shotPlanVersionId: fromPlan,
        sourceKind: 'shot_plan_intent',
        sourceVersionId: fromPlan,
        value: fromValue,
      },
      {
        boundary: 'entry',
        confidence: 'declared',
        continuityStateSnapshotId: entryStateId,
        dimension: 'screen_direction',
        evaluationRunId,
        sequenceItemId: toItem,
        shotPlanVersionId: toPlan,
        sourceKind: 'shot_plan_intent',
        sourceVersionId: toPlan,
        value: toValue,
      },
    ],
    createdAt: now,
    createdBy: 'system',
    evaluationRunId,
    intentionalDeviationVersionIds: [],
    impactAssessment: {
      changeSetId,
      createdAt: now,
      impactAssessmentId: id(),
      items: [
        {
          area: 'release',
          reason: '连续性结果决定分镜是否可发布。',
          requiresReview: true,
          severity: 'review',
        },
      ],
      ruleVersion: 'nos.storyboard.release-impact:v1',
    },
    items: [
      {
        continuityEdgeId: edgeId,
        continuityObligationVersionId: obligationVersionId,
        deviationVersionId: null,
        dimension: 'screen_direction',
        fromValue,
        message: '相邻状态缺失，不能判定通过。',
        outcome,
        suggestion: '补齐 ShotPlan 连续性状态。',
        toValue,
      },
    ],
    overallResult: outcome === 'intentional_deviation' ? 'pass' : outcome,
    parentVersionId: null,
    projectId: id(),
    reason: '评估正式分镜。',
    ruleVersion: 'nos.storyboard.continuity.pre-generation:v1',
    scriptSceneRef: { scriptSceneId: id(), version: 1 },
    shotSequenceVersionId: id(),
    timingPlanVersionId: id(),
    version: 1,
  } as const;
}

function animaticFixture() {
  const sequenceItemId = id();
  const shotPlanVersionId = id();
  const animaticTimelineId = id();
  const animaticTimelineVersionId = id();
  const changeSetId = id();
  return {
    animaticTimelineId,
    animaticTimelineVersionId,
    changeSet: {
      changeSetId,
      changedFieldIds: ['panel-clips', 'scratch-cues'],
      createdAt: now,
      fromVersionId: null,
      reason: '建立分镜节奏预演。',
      targetId: animaticTimelineId,
      targetKind: 'animatic',
      toVersionId: animaticTimelineVersionId,
    },
    contentHash: 'b'.repeat(64),
    createdAt: now,
    createdBy: 'user',
    frameRate: { denominator: 1_001, numerator: 24_000 },
    impactAssessment: {
      changeSetId,
      createdAt: now,
      impactAssessmentId: id(),
      items: [
        {
          area: 'timeline',
          reason: 'Animatic 时间变化需要时间线复核。',
          requiresReview: true,
          severity: 'review',
        },
      ],
      ruleVersion: 'nos.storyboard.release-impact:v1',
    },
    occurrenceTransitions: [
      {
        recordEndFrameExclusive: 72,
        recordStartFrame: 0,
        sequenceItemId,
        sourceKind: 'storyboard_timing_plan',
        transitionInFrames: 8,
        transitionOutFrames: 12,
      },
    ],
    panelClips: [
      {
        panelVersionId: id(),
        recordEndFrameExclusive: 36,
        recordStartFrame: 0,
        sequenceItemId,
        shotPlanVersionId,
        sourceEndFrameExclusive: 36,
        sourceStartFrame: 0,
      },
      {
        panelVersionId: id(),
        recordEndFrameExclusive: 72,
        recordStartFrame: 36,
        sequenceItemId,
        shotPlanVersionId,
        sourceEndFrameExclusive: 72,
        sourceStartFrame: 36,
      },
    ],
    parentVersionId: null,
    previewArtifact: null,
    projectId: id(),
    reason: '建立分镜节奏预演。',
    scratchCues: [
      {
        cueId: id(),
        kind: 'dialogue',
        label: 'Scratch dialogue',
        recordEndFrameExclusive: 24,
        recordStartFrame: 8,
        scriptDialogueLineId: id(),
        sequenceItemId,
        soundIntentOrdinal: null,
      },
    ],
    scriptSceneRef: { scriptSceneId: id(), version: 1 },
    shotSequenceVersionId: id(),
    timingPlanVersionId: id(),
    totalDurationFrames: 72,
    version: 1,
  } as const;
}

function releaseFixture() {
  return {
    animaticTimelineVersionId: id(),
    approvedAt: now,
    approvedBy: 'user',
    changeSummary: '发布手工分镜。',
    compatibilityDeclaration: '锁定当前正式上游。',
    continuityObligationVersionIds: [id()],
    continuityReportVersionId: id(),
    continuityStateSnapshotIds: [id()],
    createdAt: now,
    createdBy: 'user',
    intentionalDeviationVersionIds: [],
    lifecycle: 'released',
    manifestHash: 'c'.repeat(64),
    ownerModule: 'production-storyboard',
    panelVersionIds: [id()],
    previewArtifact: null,
    projectId: id(),
    provenance: 'user-approved',
    releaseSequence: 1,
    releasedAt: now,
    releasedBy: 'user',
    revokedAt: null,
    revokedBy: null,
    revocationReason: null,
    schemaVersion: 1,
    scriptSceneRef: { scriptSceneId: id(), version: 1 },
    sequenceItemIds: [id()],
    shotPlanVersionIds: [id()],
    shotSequenceVersionId: id(),
    storyboardReleaseId: id(),
    supersededAt: null,
    supersededByReleaseId: null,
    timingPlanVersionId: id(),
    upstream: {
      cinematicVocabularyReleaseId: 'nos.cinematic.core:v1',
      coveragePlanVersionId: id(),
      deliveryBriefReleaseId: id(),
      directingKnowledgeBindingVersionId: id(),
      directingProfileVersionId: id(),
      directingRulePackReleaseId: 'nos.library.directing-rule-pack.foundation:v1',
      sceneDramaticAnalysisVersionId: id(),
      scriptReleaseId: id(),
      stagingPlanVersionId: id(),
      visualBibleReleaseId: id(),
    },
  } as const;
}
