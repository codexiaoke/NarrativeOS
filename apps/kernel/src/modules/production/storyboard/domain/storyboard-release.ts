import { sameProductionUpstream } from '@narrativeos/contracts';
import { createHash } from 'node:crypto';

import {
  animaticTimelineVersionSchema,
  continuityEvaluationReportSchema,
  intentionalContinuityDeviationVersionSchema,
  storyboardReleaseSchema,
  type AnimaticTimelineDraft,
  type AnimaticTimelineVersion,
  type ArtifactRecord,
  type ContinuityEvaluationReport,
  type IntentionalContinuityDeviationVersion,
  type ProductionCreateAnimaticTimelineRequest,
  type ProductionEvaluateStoryboardContinuityRequest,
  type ProductionPublishStoryboardReleaseRequest,
  type ProductionRecordContinuityDeviationRequest,
  type ProductionRevokeStoryboardReleaseRequest,
  type ShotPlanVersion,
  type StoryboardPanelVersion,
  type StoryboardRelease,
  type StoryboardTimingPlanVersion,
} from '@narrativeos/contracts';

import { ProductionStoryboardError } from './storyboard-panels';

export type StoryboardReleaseOperation =
  'animatic' | 'deviation' | 'evaluate' | 'publish' | 'revoke';
export type StoryboardReleaseIntent =
  | ProductionCreateAnimaticTimelineRequest['payload']
  | ProductionEvaluateStoryboardContinuityRequest['payload']
  | ProductionPublishStoryboardReleaseRequest['payload']
  | ProductionRecordContinuityDeviationRequest['payload']
  | ProductionRevokeStoryboardReleaseRequest['payload'];

export function storyboardReleaseIntentFingerprint(
  operation: StoryboardReleaseOperation,
  payload: StoryboardReleaseIntent,
): string {
  return hash({ operation, payload: normalizeStrings(payload) });
}

export function buildContinuityReport(input: {
  readonly createdAt: string;
  readonly current: ContinuityEvaluationReport | null;
  readonly deviations: readonly IntentionalContinuityDeviationVersion[];
  readonly id: () => string;
  readonly plans: readonly ShotPlanVersion[];
  readonly projectId: string;
  readonly reason: string;
  readonly timing: StoryboardTimingPlanVersion;
}): ContinuityEvaluationReport {
  const evaluationRunId = input.id();
  const plans = new Map(input.plans.map((plan) => [plan.shotPlanVersionId, plan]));
  const currentKeys = currentObligationKeys(input.current);
  const currentObligationsByVersion = new Map(
    (input.current?.continuityObligations ?? []).map((obligation) => [
      obligation.continuityObligationVersionId,
      obligation,
    ]),
  );
  const currentDeviations = new Map(
    input.deviations.flatMap((deviation) => {
      const acceptedItem = input.current?.items.find(
        (item) => item.deviationVersionId === deviation.intentionalDeviationVersionId,
      );
      const obligation = currentObligationsByVersion.get(
        acceptedItem?.continuityObligationVersionId ?? deviation.continuityObligationVersionId,
      );
      return obligation === undefined
        ? []
        : [[obligation.continuityObligationId, deviation] as const];
    }),
  );
  const dimensions = [
    ...new Set(input.plans.flatMap((plan) => plan.continuityIntents.map((item) => item.dimension))),
  ].sort();
  const states = input.timing.items.flatMap((timingItem) => {
    const plan = requiredPlan(plans, timingItem.shotPlanVersionId);
    const intents = new Map(plan.continuityIntents.map((intent) => [intent.dimension, intent]));
    return dimensions.flatMap((dimension) => {
      const intent = intents.get(dimension);
      return (['entry', 'exit'] as const).map((boundary) => ({
        boundary,
        confidence: intent === undefined ? ('unknown' as const) : ('declared' as const),
        continuityStateSnapshotId: input.id(),
        dimension,
        evaluationRunId,
        sequenceItemId: timingItem.sequenceItemId,
        shotPlanVersionId: plan.shotPlanVersionId,
        sourceKind:
          intent === undefined
            ? ('shot_plan_missing_intent' as const)
            : ('shot_plan_intent' as const),
        sourceVersionId: plan.shotPlanVersionId,
        value:
          intent === undefined ? null : boundary === 'entry' ? intent.entryState : intent.exitState,
      }));
    });
  });
  const edges = [];
  const obligations = [];
  const items = [];
  const usedDeviationVersionIds = new Set<string>();
  for (let index = 0; index < input.timing.items.length - 1; index += 1) {
    const from = input.timing.items[index]!;
    const to = input.timing.items[index + 1]!;
    const fromPlan = requiredPlan(plans, from.shotPlanVersionId);
    const toPlan = requiredPlan(plans, to.shotPlanVersionId);
    const edge = {
      continuityEdgeId: input.id(),
      cutFrame: from.recordEndFrameExclusive,
      evaluationRunId,
      fromExitStateSnapshotIds: states
        .filter(
          (state) => state.sequenceItemId === from.sequenceItemId && state.boundary === 'exit',
        )
        .map((state) => state.continuityStateSnapshotId),
      fromPanelVersionId: from.panelVersionIds.at(-1)!,
      fromSequenceItemId: from.sequenceItemId,
      toEntryStateSnapshotIds: states
        .filter((state) => state.sequenceItemId === to.sequenceItemId && state.boundary === 'entry')
        .map((state) => state.continuityStateSnapshotId),
      toPanelVersionId: to.panelVersionIds[0]!,
      toSequenceItemId: to.sequenceItemId,
    };
    edges.push(edge);
    const fromIntents = new Map(
      fromPlan.continuityIntents.map((intent) => [intent.dimension, intent]),
    );
    const toIntents = new Map(toPlan.continuityIntents.map((intent) => [intent.dimension, intent]));
    const dimensions = [...new Set([...fromIntents.keys(), ...toIntents.keys()])].sort();
    for (const dimension of dimensions) {
      const fromIntent = fromIntents.get(dimension);
      const toIntent = toIntents.get(dimension);
      const key = obligationKey(from.sequenceItemId, to.sequenceItemId, dimension);
      const previous = currentKeys.get(key);
      const constraint = resolveContinuityConstraint(fromIntent?.transition);
      const allowIntentionalDeviation =
        constraint === 'must_equal' || constraint === 'must_be_compatible';
      const obligation = {
        allowIntentionalDeviation,
        constraint,
        continuityEdgeId: edge.continuityEdgeId,
        continuityObligationId: previous?.continuityObligationId ?? input.id(),
        continuityObligationVersionId: input.id(),
        createdAt: input.createdAt,
        createdBy: 'system' as const,
        dimension,
        evaluationRunId,
        parentVersionId: previous?.continuityObligationVersionId ?? null,
        reason: continuityReason(constraint, fromIntent?.note, toIntent?.note),
        sourceShotPlanVersionIds: [fromPlan.shotPlanVersionId, toPlan.shotPlanVersionId] as [
          string,
          string,
        ],
        version: (previous?.version ?? 0) + 1,
      };
      obligations.push(obligation);
      const fromValue = fromIntent?.exitState ?? null;
      const toValue = toIntent?.entryState ?? null;
      const baseOutcome = evaluateConstraint(constraint, fromValue, toValue);
      const deviation = currentDeviations.get(obligation.continuityObligationId);
      const outcome =
        deviation !== undefined &&
        previous !== undefined &&
        previous.constraint === constraint &&
        previous.sourceShotPlanVersionIds[0] === fromPlan.shotPlanVersionId &&
        previous.sourceShotPlanVersionIds[1] === toPlan.shotPlanVersionId &&
        deviation.evidencePanelVersionIds.every(
          (panelId) => panelId === edge.fromPanelVersionId || panelId === edge.toPanelVersionId,
        ) &&
        allowIntentionalDeviation &&
        baseOutcome === 'warning'
          ? 'intentional_deviation'
          : baseOutcome;
      if (outcome === 'intentional_deviation') {
        usedDeviationVersionIds.add(deviation!.intentionalDeviationVersionId);
      }
      items.push({
        continuityEdgeId: edge.continuityEdgeId,
        continuityObligationVersionId: obligation.continuityObligationVersionId,
        deviationVersionId:
          outcome === 'intentional_deviation' ? deviation!.intentionalDeviationVersionId : null,
        dimension,
        fromValue,
        message: evaluationMessage(outcome, dimension),
        outcome,
        suggestion:
          outcome === 'pass' || outcome === 'intentional_deviation'
            ? null
            : '修订相邻 ShotPlan 状态，或对允许偏离的软连续性冲突记录创作解释。',
        toValue,
      });
    }
  }
  const overallResult = items.some((item) => item.outcome === 'fail')
    ? 'fail'
    : items.some((item) => item.outcome === 'unknown')
      ? 'unknown'
      : items.some((item) => item.outcome === 'warning')
        ? 'warning'
        : 'pass';
  const continuityReportId = input.current?.continuityReportId ?? input.id();
  const continuityReportVersionId = input.id();
  const reason = normalizedReason(input.reason);
  const changeSetId = input.id();
  const content = {
    continuityEdges: edges,
    continuityObligations: obligations,
    continuityStates: states,
    intentionalDeviationVersionIds: [...usedDeviationVersionIds],
    items,
    overallResult,
    ruleVersion: 'nos.storyboard.continuity.pre-generation:v1' as const,
    shotSequenceVersionId: input.timing.shotSequenceVersionId,
    timingPlanVersionId: input.timing.timingPlanVersionId,
  };
  const result = continuityEvaluationReportSchema.parse({
    ...content,
    changeSet: {
      changeSetId,
      changedFieldIds: ['continuity-projection', 'evaluation-result'],
      createdAt: input.createdAt,
      fromVersionId: input.current?.continuityReportVersionId ?? null,
      reason,
      targetId: continuityReportId,
      targetKind: 'continuity_report',
      toVersionId: continuityReportVersionId,
    },
    contentHash: hash(content),
    continuityReportId,
    continuityReportVersionId,
    createdAt: input.createdAt,
    createdBy: 'system',
    evaluationRunId,
    impactAssessment: {
      changeSetId,
      createdAt: input.createdAt,
      impactAssessmentId: input.id(),
      items: [
        {
          area: 'prompts',
          reason: '连续性结论会约束后续生成提示词。',
          requiresReview: overallResult !== 'pass',
          severity: overallResult === 'pass' ? 'advisory' : 'review',
        },
        {
          area: 'release',
          reason: 'StoryboardRelease 必须锁定 current passing report。',
          requiresReview: true,
          severity: 'review',
        },
      ],
      ruleVersion: 'nos.storyboard.release-impact:v1',
    },
    parentVersionId: input.current?.continuityReportVersionId ?? null,
    projectId: input.projectId,
    reason,
    scriptSceneRef: input.timing.scriptSceneRef,
    version: (input.current?.version ?? 0) + 1,
  });
  // Rechecking the same evidence is an observation, not a creative revision.
  // Compare the evaluated graph, including sources, rules and decisions, while
  // excluding only identities and timestamps allocated by this evaluation.
  return input.current !== null &&
    continuityEvidenceFingerprint(input.current) === continuityEvidenceFingerprint(result)
    ? input.current
    : result;
}

function continuityEvidenceFingerprint(report: ContinuityEvaluationReport): string {
  const stateKeys = new Map(
    report.continuityStates.map((state, index) => [state.continuityStateSnapshotId, index]),
  );
  const edgeKeys = new Map(
    report.continuityEdges.map((edge, index) => [edge.continuityEdgeId, index]),
  );
  const obligationKeys = new Map(
    report.continuityObligations.map((item, index) => [item.continuityObligationVersionId, index]),
  );
  return hash({
    projectId: report.projectId,
    scriptSceneRef: report.scriptSceneRef,
    timingPlanVersionId: report.timingPlanVersionId,
    shotSequenceVersionId: report.shotSequenceVersionId,
    ruleVersion: report.ruleVersion,
    overallResult: report.overallResult,
    intentionalDeviationVersionIds: report.intentionalDeviationVersionIds,
    states: report.continuityStates.map((state) => ({
      boundary: state.boundary,
      confidence: state.confidence,
      dimension: state.dimension,
      sequenceItemId: state.sequenceItemId,
      shotPlanVersionId: state.shotPlanVersionId,
      sourceKind: state.sourceKind,
      sourceVersionId: state.sourceVersionId,
      value: state.value,
    })),
    edges: report.continuityEdges.map((edge) => ({
      cutFrame: edge.cutFrame,
      fromExitStates: edge.fromExitStateSnapshotIds.map((id) => stateKeys.get(id)),
      fromPanelVersionId: edge.fromPanelVersionId,
      fromSequenceItemId: edge.fromSequenceItemId,
      toEntryStates: edge.toEntryStateSnapshotIds.map((id) => stateKeys.get(id)),
      toPanelVersionId: edge.toPanelVersionId,
      toSequenceItemId: edge.toSequenceItemId,
    })),
    obligations: report.continuityObligations.map((item) => ({
      allowIntentionalDeviation: item.allowIntentionalDeviation,
      constraint: item.constraint,
      edge: edgeKeys.get(item.continuityEdgeId),
      dimension: item.dimension,
      reason: item.reason,
      sourceShotPlanVersionIds: item.sourceShotPlanVersionIds,
    })),
    items: report.items.map((item) => ({
      ...item,
      continuityEdgeId: edgeKeys.get(item.continuityEdgeId),
      continuityObligationVersionId: obligationKeys.get(item.continuityObligationVersionId),
    })),
  });
}

export function buildIntentionalDeviation(input: {
  readonly createdAt: string;
  readonly current: IntentionalContinuityDeviationVersion | null;
  readonly id: () => string;
  readonly payload: ProductionRecordContinuityDeviationRequest['payload'];
  readonly report: ContinuityEvaluationReport;
}): IntentionalContinuityDeviationVersion {
  const obligation = input.report.continuityObligations.find(
    (item) => item.continuityObligationVersionId === input.payload.continuityObligationVersionId,
  );
  const reportItem = input.report.items.find(
    (item) => item.continuityObligationVersionId === input.payload.continuityObligationVersionId,
  );
  if (obligation === undefined || reportItem === undefined) {
    throw new ProductionStoryboardError('NOT_FOUND', 'Continuity Obligation was not found.');
  }
  if (
    !obligation.allowIntentionalDeviation ||
    reportItem.outcome !== 'warning' ||
    input.report.continuityReportVersionId !== input.payload.continuityReportVersionId
  ) {
    throw new ProductionStoryboardError(
      'VALIDATION_ERROR',
      'This continuity result cannot be intentionally deviated.',
    );
  }
  const edge = input.report.continuityEdges.find(
    (item) => item.continuityEdgeId === obligation.continuityEdgeId,
  );
  if (
    edge === undefined ||
    input.payload.evidencePanelVersionIds.some(
      (panelId) => panelId !== edge.fromPanelVersionId && panelId !== edge.toPanelVersionId,
    )
  ) {
    throw new ProductionStoryboardError(
      'VALIDATION_ERROR',
      'Deviation evidence must come from the exact Continuity Edge.',
    );
  }
  if (
    (input.current?.intentionalDeviationVersionId ?? null) !==
    input.payload.expectedCurrentDeviationVersionId
  ) {
    throw new ProductionStoryboardError('CONFLICT', 'Continuity Deviation current has changed.');
  }
  const intentionalDeviationId = input.current?.intentionalDeviationId ?? input.id();
  const intentionalDeviationVersionId = input.id();
  const reason = normalizedReason(input.payload.reason);
  const changeSetId = input.id();
  return intentionalContinuityDeviationVersionSchema.parse({
    changeSet: {
      changeSetId,
      changedFieldIds: ['creative-intent', 'evidence-panels'],
      createdAt: input.createdAt,
      fromVersionId: input.current?.intentionalDeviationVersionId ?? null,
      reason,
      targetId: intentionalDeviationId,
      targetKind: 'deviation',
      toVersionId: intentionalDeviationVersionId,
    },
    continuityEdgeId: edge.continuityEdgeId,
    continuityObligationVersionId: obligation.continuityObligationVersionId,
    continuityReportVersionId: input.report.continuityReportVersionId,
    createdAt: input.createdAt,
    createdBy: 'user',
    creativeIntent: input.payload.creativeIntent.trim(),
    dimension: obligation.dimension,
    evidencePanelVersionIds: input.payload.evidencePanelVersionIds,
    intentionalDeviationId,
    intentionalDeviationVersionId,
    impactAssessment: {
      changeSetId,
      createdAt: input.createdAt,
      impactAssessmentId: input.id(),
      items: [
        {
          area: 'prompts',
          reason: '有意偏离必须作为后续生成约束保留。',
          requiresReview: true,
          severity: 'review',
        },
        {
          area: 'release',
          reason: '记录偏离后必须重新评估才能发布。',
          requiresReview: true,
          severity: 'review',
        },
      ],
      ruleVersion: 'nos.storyboard.release-impact:v1',
    },
    parentVersionId: input.current?.intentionalDeviationVersionId ?? null,
    projectId: input.payload.projectId,
    reason,
    version: (input.current?.version ?? 0) + 1,
  });
}

export function buildAnimaticTimeline(input: {
  readonly artifact: ArtifactRecord | null;
  readonly createdAt: string;
  readonly current: AnimaticTimelineVersion | null;
  readonly draft: AnimaticTimelineDraft;
  readonly id: () => string;
  readonly panels: readonly StoryboardPanelVersion[];
  readonly plans: readonly ShotPlanVersion[];
  readonly projectId: string;
  readonly reason: string;
  readonly timing: StoryboardTimingPlanVersion;
}): AnimaticTimelineVersion {
  if (input.draft.expectedCurrentVersionId !== (input.current?.animaticTimelineVersionId ?? null)) {
    throw new ProductionStoryboardError('CONFLICT', 'Animatic Timeline current has changed.');
  }
  const panels = new Map(input.panels.map((panel) => [panel.panelVersionId, panel]));
  const clips = input.timing.items.flatMap((timing) => {
    const occurrencePanels = timing.panelVersionIds.map((panelVersionId) => {
      const panel = panels.get(panelVersionId);
      if (panel === undefined) {
        throw new ProductionStoryboardError('DEPENDENCY_ERROR', 'Animatic Panel is unavailable.');
      }
      return panel;
    });
    return occurrencePanels.map((panel, index) => {
      if (index === 0 && panel.relativeFrame !== 0) {
        throw new ProductionStoryboardError(
          'VALIDATION_ERROR',
          'Each Animatic occurrence must begin with a Panel at frame zero.',
        );
      }
      const start = panel.relativeFrame;
      const end = occurrencePanels[index + 1]?.relativeFrame ?? timing.durationFrames;
      if (end <= start) {
        throw new ProductionStoryboardError('VALIDATION_ERROR', 'Animatic Panel range is invalid.');
      }
      return {
        panelVersionId: panel.panelVersionId,
        recordEndFrameExclusive: timing.recordStartFrame + end,
        recordStartFrame: timing.recordStartFrame + start,
        sequenceItemId: timing.sequenceItemId,
        shotPlanVersionId: timing.shotPlanVersionId,
        sourceEndFrameExclusive: end,
        sourceStartFrame: start,
      };
    });
  });
  validateScratchCues(input.draft, input.timing, input.plans);
  const content = {
    frameRate: input.timing.frameRate,
    occurrenceTransitions: input.timing.items.map((item) => ({
      recordEndFrameExclusive: item.recordEndFrameExclusive,
      recordStartFrame: item.recordStartFrame,
      sequenceItemId: item.sequenceItemId,
      sourceKind: 'storyboard_timing_plan' as const,
      transitionInFrames: item.transitionInFrames,
      transitionOutFrames: item.transitionOutFrames,
    })),
    panelClips: clips,
    previewArtifact:
      input.artifact === null
        ? null
        : {
            artifactId: input.artifact.artifactId,
            mediaType: input.artifact.mediaType,
            sha256: input.artifact.sha256,
          },
    scratchCues: input.draft.scratchCues,
    shotSequenceVersionId: input.timing.shotSequenceVersionId,
    timingPlanVersionId: input.timing.timingPlanVersionId,
    totalDurationFrames: input.timing.totalDurationFrames,
  };
  const animaticTimelineId = input.current?.animaticTimelineId ?? input.id();
  const animaticTimelineVersionId = input.id();
  const reason = normalizedReason(input.reason);
  const changeSetId = input.id();
  return animaticTimelineVersionSchema.parse({
    ...content,
    animaticTimelineId,
    animaticTimelineVersionId,
    changeSet: {
      changeSetId,
      changedFieldIds: [
        'occurrence-transitions',
        'panel-clips',
        'scratch-cues',
        'preview-artifact',
      ],
      createdAt: input.createdAt,
      fromVersionId: input.current?.animaticTimelineVersionId ?? null,
      reason,
      targetId: animaticTimelineId,
      targetKind: 'animatic',
      toVersionId: animaticTimelineVersionId,
    },
    contentHash: hash(content),
    createdAt: input.createdAt,
    createdBy: 'user',
    impactAssessment: {
      changeSetId,
      createdAt: input.createdAt,
      impactAssessmentId: input.id(),
      items: [
        {
          area: 'audio',
          reason: 'Scratch Cue 与帧范围会影响后续正式音频规划。',
          requiresReview: true,
          severity: 'review',
        },
        {
          area: 'timeline',
          reason: 'Animatic 版本会作为 Post Timeline 的上游节奏参考。',
          requiresReview: true,
          severity: 'review',
        },
      ],
      ruleVersion: 'nos.storyboard.release-impact:v1',
    },
    parentVersionId: input.current?.animaticTimelineVersionId ?? null,
    projectId: input.projectId,
    reason,
    scriptSceneRef: input.timing.scriptSceneRef,
    version: (input.current?.version ?? 0) + 1,
  });
}

export function buildStoryboardRelease(input: {
  readonly animatic: AnimaticTimelineVersion;
  readonly changeSummary: string;
  readonly compatibilityDeclaration: string;
  readonly createdAt: string;
  readonly current: StoryboardRelease | null;
  readonly deviations: readonly IntentionalContinuityDeviationVersion[];
  readonly id: () => string;
  readonly panels: readonly StoryboardPanelVersion[];
  readonly plans: readonly ShotPlanVersion[];
  readonly projectId: string;
  readonly report: ContinuityEvaluationReport;
  readonly sequenceItemIds: readonly string[];
  readonly timing: StoryboardTimingPlanVersion;
}): StoryboardRelease {
  if (input.plans.length === 0) {
    throw new ProductionStoryboardError('DEPENDENCY_ERROR', 'Storyboard Shot Plans are missing.');
  }
  const upstream = input.plans[0]!.upstream;
  if (
    input.plans.some(
      (plan) => !sameProductionUpstream(plan.upstream, upstream, plan.scriptSceneRef.scriptSceneId),
    )
  ) {
    throw new ProductionStoryboardError('DEPENDENCY_ERROR', 'Storyboard upstream is inconsistent.');
  }
  const deviationVersionIds = new Set(
    input.deviations.map((deviation) => deviation.intentionalDeviationVersionId),
  );
  if (
    deviationVersionIds.size !== input.report.intentionalDeviationVersionIds.length ||
    input.report.intentionalDeviationVersionIds.some((id) => !deviationVersionIds.has(id))
  ) {
    throw new ProductionStoryboardError(
      'DEPENDENCY_ERROR',
      'Storyboard Release cannot resolve its exact intentional deviations.',
    );
  }
  const content = {
    animaticTimelineVersionId: input.animatic.animaticTimelineVersionId,
    continuityObligationVersionIds: input.report.continuityObligations.map(
      (item) => item.continuityObligationVersionId,
    ),
    continuityReportVersionId: input.report.continuityReportVersionId,
    continuityStateSnapshotIds: input.report.continuityStates.map(
      (item) => item.continuityStateSnapshotId,
    ),
    intentionalDeviationVersionIds: input.report.intentionalDeviationVersionIds,
    panelVersionIds: input.panels.map((panel) => panel.panelVersionId),
    previewArtifact: input.animatic.previewArtifact,
    scriptSceneRef: input.timing.scriptSceneRef,
    sequenceItemIds: input.sequenceItemIds,
    shotPlanVersionIds: [...new Set(input.plans.map((plan) => plan.shotPlanVersionId))],
    shotSequenceVersionId: input.timing.shotSequenceVersionId,
    timingPlanVersionId: input.timing.timingPlanVersionId,
    upstream,
  };
  const releaseId = input.id();
  return storyboardReleaseSchema.parse({
    ...content,
    approvedAt: input.createdAt,
    approvedBy: 'user',
    changeSummary: input.changeSummary.trim(),
    compatibilityDeclaration: input.compatibilityDeclaration.trim(),
    createdAt: input.createdAt,
    createdBy: 'user',
    lifecycle: 'released',
    manifestHash: hash(content),
    ownerModule: 'production-storyboard',
    projectId: input.projectId,
    provenance: 'user-approved',
    releaseSequence: (input.current?.releaseSequence ?? 0) + 1,
    releasedAt: input.createdAt,
    releasedBy: 'user',
    revokedAt: null,
    revokedBy: null,
    revocationReason: null,
    schemaVersion: 1,
    storyboardReleaseId: releaseId,
    supersededAt: null,
    supersededByReleaseId: null,
  });
}

export function revokeStoryboardRelease(
  release: StoryboardRelease,
  reason: string,
  revokedAt: string,
): StoryboardRelease {
  if (release.lifecycle !== 'released') {
    throw new ProductionStoryboardError('CONFLICT', 'Storyboard Release is not active.');
  }
  return storyboardReleaseSchema.parse({
    ...release,
    lifecycle: 'revoked',
    revokedAt,
    revokedBy: 'user',
    revocationReason: normalizedReason(reason),
  });
}

function validateScratchCues(
  draft: AnimaticTimelineDraft,
  timing: StoryboardTimingPlanVersion,
  plans: readonly ShotPlanVersion[],
): void {
  const timingByItem = new Map(timing.items.map((item) => [item.sequenceItemId, item]));
  const plansById = new Map(plans.map((plan) => [plan.shotPlanVersionId, plan]));
  for (const cue of draft.scratchCues) {
    const item = timingByItem.get(cue.sequenceItemId);
    if (
      item === undefined ||
      cue.recordStartFrame < item.recordStartFrame ||
      cue.recordEndFrameExclusive > item.recordEndFrameExclusive
    ) {
      throw new ProductionStoryboardError(
        'VALIDATION_ERROR',
        'Scratch Cue must stay within its exact occurrence.',
      );
    }
    const plan = plansById.get(item.shotPlanVersionId);
    if (plan === undefined) {
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        'Scratch Cue ShotPlan is unavailable.',
      );
    }
    if (
      (cue.kind === 'dialogue' &&
        !plan.sound.dialogueLineIds.includes(cue.scriptDialogueLineId!)) ||
      (cue.kind === 'sound' && cue.soundIntentOrdinal! >= plan.sound.soundIntents.length)
    ) {
      throw new ProductionStoryboardError(
        'VALIDATION_ERROR',
        'Scratch Cue does not belong to its exact ShotPlan sound contract.',
      );
    }
  }
}

function currentObligationKeys(current: ContinuityEvaluationReport | null) {
  const result = new Map<string, ContinuityEvaluationReport['continuityObligations'][number]>();
  if (current === null) return result;
  const edges = new Map(current.continuityEdges.map((edge) => [edge.continuityEdgeId, edge]));
  for (const obligation of current.continuityObligations) {
    const edge = edges.get(obligation.continuityEdgeId);
    if (edge !== undefined) {
      result.set(
        obligationKey(edge.fromSequenceItemId, edge.toSequenceItemId, obligation.dimension),
        obligation,
      );
    }
  }
  return result;
}

function obligationKey(from: string, to: string, dimension: string): string {
  return `${from}:${to}:${dimension}`;
}

export function resolveContinuityConstraint(
  from: ShotPlanVersion['continuityIntents'][number]['transition'] | undefined,
) {
  if (from === 'must_change') return 'must_change' as const;
  if (from === 'unknown' || from === undefined) {
    return 'must_be_compatible' as const;
  }
  if (from === 'unconstrained') return 'unconstrained' as const;
  return 'must_equal' as const;
}

function evaluateConstraint(
  constraint: ReturnType<typeof resolveContinuityConstraint>,
  from: string | null,
  to: string | null,
) {
  if (from === null || to === null) return 'unknown' as const;
  if (constraint === 'unconstrained') return 'pass' as const;
  const equal = normalizeState(from) === normalizeState(to);
  if (constraint === 'must_change') return equal ? ('fail' as const) : ('pass' as const);
  return equal ? ('pass' as const) : ('warning' as const);
}

function continuityReason(
  constraint: ReturnType<typeof resolveContinuityConstraint>,
  fromNote: string | undefined,
  toNote: string | undefined,
): string {
  return `${constraint}: ${fromNote ?? 'A exit 未声明说明'} / ${toNote ?? 'B entry 未声明说明'}`.slice(
    0,
    500,
  );
}

function evaluationMessage(outcome: string, dimension: string): string {
  return {
    fail: `${dimension} 未满足必须变化的硬连续性义务。`,
    intentional_deviation: `${dimension} 差异已由用户记录的有意偏离解释。`,
    pass: `${dimension} 连续性义务已满足。`,
    unknown: `${dimension} 缺少可判定的 entry/exit 状态。`,
    warning: `${dimension} 相邻状态存在需要解释或修订的差异。`,
  }[outcome]!;
}

function requiredPlan(
  plans: ReadonlyMap<string, ShotPlanVersion>,
  shotPlanVersionId: string,
): ShotPlanVersion {
  const plan = plans.get(shotPlanVersionId);
  if (plan === undefined) {
    throw new ProductionStoryboardError('DEPENDENCY_ERROR', 'Continuity ShotPlan is unavailable.');
  }
  return plan;
}

function normalizeState(value: string): string {
  return value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

function normalizedReason(reason: string): string {
  const normalized = reason.trim();
  if (normalized.length === 0 || normalized.length > 500) {
    throw new ProductionStoryboardError('VALIDATION_ERROR', 'Storyboard reason is invalid.');
  }
  return normalized;
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function normalizeStrings(value: unknown): unknown {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(normalizeStrings);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, normalizeStrings(item)]),
    );
  }
  return value;
}
