import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import {
  storyboardDraftContentSchema,
  storyboardDraftSessionSchema,
  storyboardPanelVersionSchema,
  storyboardSubmitResultSchema,
  storyboardTimingPlanVersionSchema,
  type ProductionCreateStoryboardDraftRequest,
  type ProductionSaveStoryboardDraftRequest,
  type ProductionSubmitStoryboardDraftRequest,
  type ShotPlanVersion,
  type ShotSequenceVersion,
  type StoryboardDraftContent,
  type StoryboardDraftSession,
  type StoryboardPanelDraft,
  type StoryboardPanelVersion,
  type StoryboardSubmitResult,
  type StoryboardTimingPlanVersion,
} from '@narrativeos/contracts';

export type ProductionStoryboardErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class ProductionStoryboardError extends Error {
  public constructor(
    public readonly code: ProductionStoryboardErrorCode,
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ProductionStoryboardError';
  }
}

export type StoryboardOperation = 'createDraft' | 'saveDraft' | 'submitDraft';
export type StoryboardIntent =
  | ProductionCreateStoryboardDraftRequest['payload']
  | ProductionSaveStoryboardDraftRequest['payload']
  | ProductionSubmitStoryboardDraftRequest['payload'];

export interface StoryboardVersionIds {
  readonly changeSetId: string;
  readonly impactAssessmentId: string;
  readonly versionId: string;
}

export interface StoryboardDraftIds {
  readonly checkpointId: string;
  readonly draftSessionId: string;
  readonly panelIds: ReadonlyMap<string, string>;
}

export interface StoryboardPanelAdoptionVersions {
  readonly panelVersions: readonly StoryboardPanelVersion[];
  readonly timingPlanVersion: StoryboardTimingPlanVersion;
}

export function storyboardIntentFingerprint(
  operation: StoryboardOperation,
  payload: StoryboardIntent,
): string {
  return hash({ operation, payload: normalizeStrings(payload) });
}

export function buildInitialStoryboardDraft(input: {
  readonly createdAt: string;
  readonly currentPanels?: readonly StoryboardPanelVersion[];
  readonly currentTiming?: StoryboardTimingPlanVersion | null;
  readonly ids: StoryboardDraftIds;
  readonly plans: readonly ShotPlanVersion[];
  readonly projectId: string;
  readonly reason: string;
  readonly sequence: ShotSequenceVersion;
}): StoryboardDraftSession {
  const plans = new Map(input.plans.map((plan) => [plan.shotPlanVersionId, plan]));
  const currentPanels = (input.currentPanels ?? []).filter((panel) =>
    plans.has(panel.shotPlanVersionId),
  );
  const currentByPlan = new Map<string, StoryboardPanelVersion[]>();
  for (const panel of currentPanels) {
    const items = currentByPlan.get(panel.shotPlanVersionId) ?? [];
    items.push(panel);
    currentByPlan.set(panel.shotPlanVersionId, items);
  }
  const panels = [...new Set(input.sequence.items.map((item) => item.shotPlanVersionId))].flatMap(
    (shotPlanVersionId): readonly StoryboardPanelDraft[] => {
      const plan = required(
        plans.get(shotPlanVersionId),
        'Shot Plan is missing from the Sequence.',
      );
      const formal = currentByPlan.get(shotPlanVersionId);
      if (formal !== undefined && formal.length > 0) {
        return formal
          .sort((left, right) => left.relativeFrame - right.relativeFrame)
          .map((panel) => ({
            actionState: panel.actionState,
            anchors: panel.anchors,
            artifact:
              panel.artifact === null
                ? null
                : {
                    artifactId: panel.artifact.artifactId,
                    expectedSha256: panel.artifact.sha256,
                    source: panel.artifact.source,
                  },
            caption: panel.caption,
            expectedCurrentVersionId: panel.panelVersionId,
            framing: panel.framing,
            kind: panel.kind,
            panelId: panel.panelId,
            relativeFrame: panel.relativeFrame,
            shotId: panel.shotId,
            shotPlanVersionId: panel.shotPlanVersionId,
          }));
      }
      const panelId = required(
        input.ids.panelIds.get(shotPlanVersionId),
        'Initial Panel identity is missing.',
      );
      return [
        {
          actionState: plan.performanceActions[0] ?? plan.purpose,
          anchors: {
            scriptActionBlockIds: plan.anchors.scriptActionBlockIds.slice(0, 1),
            scriptBeatIds: plan.anchors.scriptBeatIds.slice(0, 1),
            scriptDialogueLineIds: plan.anchors.scriptDialogueLineIds.slice(0, 1),
            soundIntentOrdinals: plan.sound.soundIntents.length === 0 ? [] : [0],
          },
          artifact: null,
          caption: plan.purpose,
          expectedCurrentVersionId: null,
          framing: {
            angleConceptId: plan.camera.angleConceptId,
            cameraState: plan.camera.lensIntent,
            compositionConceptIds: plan.camera.compositionConceptIds,
            scaleConceptId: plan.camera.scaleConceptId,
          },
          kind: 'start' as const,
          panelId,
          relativeFrame: 0,
          shotId: plan.shotId,
          shotPlanVersionId,
        },
      ];
    },
  );
  const panelByPlan = new Map(panels.map((panel) => [panel.shotPlanVersionId, panel.panelId]));
  const panelsByVersionId = new Map(currentPanels.map((panel) => [panel.panelVersionId, panel]));
  const inheritedTiming: ReadonlyMap<string, StoryboardTimingPlanVersion['items'][number]> =
    input.currentTiming?.shotSequenceVersionId === input.sequence.shotSequenceVersionId
      ? new Map(input.currentTiming.items.map((item) => [item.sequenceItemId, item]))
      : new Map();
  const content = storyboardDraftContentSchema.parse({
    panels,
    timingItems: input.sequence.items.map((item) => {
      const inherited = inheritedTiming.get(item.sequenceItemId);
      return {
        durationFrames: inherited?.durationFrames ?? item.targetDurationFrames,
        panelIds: inherited?.panelVersionIds.map(
          (panelVersionId) =>
            required(
              panelsByVersionId.get(panelVersionId),
              'Inherited Timing references an unknown Panel.',
            ).panelId,
        ) ?? [required(panelByPlan.get(item.shotPlanVersionId), 'Initial Panel is missing.')],
        sequenceItemId: item.sequenceItemId,
        shotPlanVersionId: item.shotPlanVersionId,
        transitionInFrames: inherited?.transitionInFrames ?? 0,
        transitionOutFrames: inherited?.transitionOutFrames ?? 0,
      };
    }),
  });
  const checkpoint = checkpointOf(
    input.ids.checkpointId,
    input.ids.draftSessionId,
    0,
    content,
    input.createdAt,
  );
  return storyboardDraftSessionSchema.parse({
    baseShotSequenceVersionId: input.sequence.shotSequenceVersionId,
    createdAt: input.createdAt,
    currentCheckpoint: checkpoint,
    draftRevision: 0,
    draftSessionId: input.ids.draftSessionId,
    frameRate: input.sequence.frameRate,
    projectId: input.projectId,
    reason: normalizedReason(input.reason),
    scriptSceneRef: input.sequence.scriptSceneRef,
    state: 'open',
    submittedAt: null,
    updatedAt: input.createdAt,
  });
}

export function advanceStoryboardDraft(input: {
  readonly checkpointId: string;
  readonly content: StoryboardDraftContent;
  readonly current: StoryboardDraftSession;
  readonly expectedRevision: number;
  readonly updatedAt: string;
}): StoryboardDraftSession {
  if (input.current.state !== 'open') conflict('Storyboard Draft is already submitted.');
  if (input.current.draftRevision !== input.expectedRevision) {
    conflict('Storyboard Draft changed concurrently.');
  }
  const content = storyboardDraftContentSchema.parse(normalizeStrings(input.content));
  if (hash(content) === input.current.currentCheckpoint.contentHash) {
    conflict('Storyboard Draft has no changes.');
  }
  const revision = input.current.draftRevision + 1;
  return storyboardDraftSessionSchema.parse({
    ...input.current,
    currentCheckpoint: checkpointOf(
      input.checkpointId,
      input.current.draftSessionId,
      revision,
      content,
      input.updatedAt,
    ),
    draftRevision: revision,
    updatedAt: input.updatedAt,
  });
}

export function buildStoryboardSubmission(input: {
  readonly artifacts: ReadonlyMap<
    string,
    {
      readonly mediaType: 'image/gif' | 'image/jpeg' | 'image/png' | 'image/webp';
      readonly sha256: string;
    }
  >;
  readonly createdAt: string;
  readonly currentPanels: ReadonlyMap<string, StoryboardPanelVersion>;
  readonly currentTiming: StoryboardTimingPlanVersion | null;
  readonly draft: StoryboardDraftSession;
  readonly expectedRevision: number;
  readonly panelIds: ReadonlyMap<string, StoryboardVersionIds>;
  readonly projectId: string;
  readonly reason: string;
  readonly sequence: ShotSequenceVersion;
  readonly timingIds: StoryboardVersionIds & { readonly timingPlanId: string };
}): StoryboardSubmitResult {
  if (input.draft.state !== 'open') conflict('Storyboard Draft is already submitted.');
  if (input.draft.draftRevision !== input.expectedRevision) {
    conflict('Storyboard Draft changed concurrently.');
  }
  const versions = buildStoryboardPanelAdoption({
    artifacts: input.artifacts,
    content: input.draft.currentCheckpoint.content,
    createdAt: input.createdAt,
    currentPanels: input.currentPanels,
    currentTiming: input.currentTiming,
    panelIds: input.panelIds,
    projectId: input.projectId,
    reason: input.reason,
    sequence: input.sequence,
    timingIds: input.timingIds,
  });
  const submittedDraft = storyboardDraftSessionSchema.parse({
    ...input.draft,
    state: 'submitted',
    submittedAt: input.createdAt,
    updatedAt: input.createdAt,
  });
  return storyboardSubmitResultSchema.parse({
    draft: submittedDraft,
    ...versions,
  });
}

export function buildStoryboardPanelAdoption(input: {
  readonly artifacts: ReadonlyMap<
    string,
    {
      readonly mediaType: 'image/gif' | 'image/jpeg' | 'image/png' | 'image/webp';
      readonly sha256: string;
    }
  >;
  readonly content: StoryboardDraftContent;
  readonly createdAt: string;
  readonly currentPanels: ReadonlyMap<string, StoryboardPanelVersion>;
  readonly currentTiming: StoryboardTimingPlanVersion | null;
  readonly panelIds: ReadonlyMap<string, StoryboardVersionIds>;
  readonly projectId: string;
  readonly reason: string;
  readonly sequence: ShotSequenceVersion;
  readonly timingIds: StoryboardVersionIds & { readonly timingPlanId: string };
}): StoryboardPanelAdoptionVersions {
  const reason = normalizedReason(input.reason);
  const panelVersions = input.content.panels.map((panel) => {
    const current = input.currentPanels.get(panel.panelId) ?? null;
    if ((current?.panelVersionId ?? null) !== panel.expectedCurrentVersionId) {
      conflict('Storyboard Panel changed concurrently.');
    }
    if (
      current !== null &&
      (current.shotId !== panel.shotId || current.panelId !== panel.panelId)
    ) {
      conflict('Storyboard Panel stable identity cannot be replaced.');
    }
    const ids = required(input.panelIds.get(panel.panelId), 'Panel version IDs are incomplete.');
    const content = {
      actionState: panel.actionState,
      anchors: panel.anchors,
      artifact:
        panel.artifact === null
          ? null
          : (() => {
              const artifact = required(
                input.artifacts.get(panel.artifact.artifactId),
                'Panel Artifact resolution is incomplete.',
              );
              return {
                artifactId: panel.artifact.artifactId,
                mediaType: artifact.mediaType,
                sha256: artifact.sha256,
                source: panel.artifact.source,
              };
            })(),
      caption: panel.caption,
      framing: panel.framing,
      kind: panel.kind,
      panelId: panel.panelId,
      relativeFrame: panel.relativeFrame,
      shotId: panel.shotId,
      shotPlanVersionId: panel.shotPlanVersionId,
    };
    const comparable = current === null ? null : panelComparable(current);
    const changedFieldIds = changes(comparable, content);
    if (current !== null && changedFieldIds.length === 0) return current;
    return storyboardPanelVersionSchema.parse({
      ...content,
      changeSet: changeSet({
        changedFieldIds,
        createdAt: input.createdAt,
        fromVersionId: current?.panelVersionId ?? null,
        ids,
        reason,
        targetId: panel.panelId,
        targetKind: 'panel',
      }),
      contentHash: hash(content),
      createdAt: input.createdAt,
      createdBy: 'user',
      impactAssessment: impact(ids, input.createdAt, 'panel'),
      panelVersionId: ids.versionId,
      parentVersionId: current?.panelVersionId ?? null,
      projectId: input.projectId,
      reason,
      version: (current?.version ?? 0) + 1,
    });
  });
  const panelVersionsById = new Map(panelVersions.map((panel) => [panel.panelId, panel]));
  let recordStartFrame = 0;
  const timingItems = input.content.timingItems.map((item) => {
    const durationFrames = item.durationFrames;
    const result = {
      durationFrames,
      panelVersionIds: item.panelIds.map(
        (panelId) =>
          required(panelVersionsById.get(panelId), 'Timing Panel is missing.').panelVersionId,
      ),
      recordEndFrameExclusive: recordStartFrame + durationFrames,
      recordStartFrame,
      sequenceItemId: item.sequenceItemId,
      shotPlanVersionId: item.shotPlanVersionId,
      transitionInFrames: item.transitionInFrames,
      transitionOutFrames: item.transitionOutFrames,
    };
    recordStartFrame += durationFrames;
    return result;
  });
  const timingContent = {
    frameRate: input.sequence.frameRate,
    items: timingItems,
    scriptSceneRef: input.sequence.scriptSceneRef,
    shotSequenceVersionId: input.sequence.shotSequenceVersionId,
    totalDurationFrames: recordStartFrame,
  };
  const timingChangedFields = changes(
    input.currentTiming === null ? null : timingComparable(input.currentTiming),
    timingContent,
  );
  if (input.currentTiming !== null && timingChangedFields.length === 0) {
    conflict('Storyboard submission has no formal Panel or Timing changes.');
  }
  const timingPlanVersion = storyboardTimingPlanVersionSchema.parse({
    ...timingContent,
    changeSet: changeSet({
      changedFieldIds: timingChangedFields,
      createdAt: input.createdAt,
      fromVersionId: input.currentTiming?.timingPlanVersionId ?? null,
      ids: input.timingIds,
      reason,
      targetId: input.timingIds.timingPlanId,
      targetKind: 'timing_plan',
    }),
    contentHash: hash(timingContent),
    createdAt: input.createdAt,
    createdBy: 'user',
    impactAssessment: impact(input.timingIds, input.createdAt, 'timing_plan'),
    parentVersionId: input.currentTiming?.timingPlanVersionId ?? null,
    projectId: input.projectId,
    reason,
    timingPlanId: input.timingIds.timingPlanId,
    timingPlanVersionId: input.timingIds.versionId,
    version: (input.currentTiming?.version ?? 0) + 1,
  });
  return {
    panelVersions,
    timingPlanVersion,
  };
}

function checkpointOf(
  checkpointId: string,
  draftSessionId: string,
  draftRevision: number,
  content: StoryboardDraftContent,
  createdAt: string,
) {
  return {
    checkpointId,
    content,
    contentHash: hash(content),
    createdAt,
    draftRevision,
    draftSessionId,
  };
}

function changeSet(input: {
  readonly changedFieldIds: readonly string[];
  readonly createdAt: string;
  readonly fromVersionId: string | null;
  readonly ids: StoryboardVersionIds;
  readonly reason: string;
  readonly targetId: string;
  readonly targetKind: 'panel' | 'timing_plan';
}) {
  return {
    changeSetId: input.ids.changeSetId,
    changedFieldIds: input.changedFieldIds,
    createdAt: input.createdAt,
    fromVersionId: input.fromVersionId,
    reason: input.reason,
    targetId: input.targetId,
    targetKind: input.targetKind,
    toVersionId: input.ids.versionId,
  };
}

function impact(ids: StoryboardVersionIds, createdAt: string, targetKind: 'panel' | 'timing_plan') {
  const items =
    targetKind === 'panel'
      ? [
          ['animatic', 'Panel 画面与时刻变化需要重新检查预演。'],
          ['continuity', 'Panel 状态变化需要重新评估连续性。'],
          ['prompts', 'Panel 语义变化会影响后续生成上下文。'],
        ]
      : [
          ['animatic', 'Timing 变化需要重新生成节奏预演。'],
          ['audio', 'Timing 变化需要复核对白和声音占位。'],
          ['timeline', 'Timing 变化会影响后续剪辑时间域。'],
        ];
  return {
    changeSetId: ids.changeSetId,
    createdAt,
    impactAssessmentId: ids.impactAssessmentId,
    items: items.map(([area, reason]) => ({
      area,
      reason,
      requiresReview: true,
      severity: 'review' as const,
    })),
    ruleVersion: 'nos.storyboard.impact:v1' as const,
  };
}

function panelComparable(panel: StoryboardPanelVersion) {
  return {
    actionState: panel.actionState,
    anchors: panel.anchors,
    artifact: panel.artifact,
    caption: panel.caption,
    framing: panel.framing,
    kind: panel.kind,
    panelId: panel.panelId,
    relativeFrame: panel.relativeFrame,
    shotId: panel.shotId,
    shotPlanVersionId: panel.shotPlanVersionId,
  };
}

function timingComparable(timing: StoryboardTimingPlanVersion) {
  return {
    frameRate: timing.frameRate,
    items: timing.items,
    scriptSceneRef: timing.scriptSceneRef,
    shotSequenceVersionId: timing.shotSequenceVersionId,
    totalDurationFrames: timing.totalDurationFrames,
  };
}

function changes(
  previous: Readonly<Record<string, unknown>> | null,
  next: Readonly<Record<string, unknown>>,
): readonly string[] {
  if (previous === null) return Object.keys(next).sort();
  return Object.keys(next)
    .filter((key) => !isDeepStrictEqual(previous[key], next[key]))
    .sort();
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

function normalizedReason(reason: string): string {
  const normalized = reason.trim();
  if (normalized.length === 0 || normalized.length > 500) {
    throw new ProductionStoryboardError('VALIDATION_ERROR', 'Storyboard reason is invalid.');
  }
  return normalized;
}

function conflict(message: string): never {
  throw new ProductionStoryboardError('CONFLICT', message);
}

function required<T>(value: T | undefined, message: string): T {
  if (value === undefined) throw new ProductionStoryboardError('INTERNAL_ERROR', message);
  return value;
}
