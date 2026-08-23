import { createHash } from 'node:crypto';

import {
  shotPlanDraftSchema,
  shotPlanVersionSchema,
  shotSequenceDraftSchema,
  shotSequenceVersionSchema,
  type ProductionCreateShotPlanRequest,
  type ProductionCreateShotSequenceRequest,
  type ProductionMergeShotsRequest,
  type ProductionReorderShotSequenceRequest,
  type ProductionSplitShotRequest,
  type ShotPlanDraft,
  type ShotPlanVersion,
  type ShotSequenceDraft,
  type ShotSequenceVersion,
} from '@narrativeos/contracts';

export type ProductionShotErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class ProductionShotError extends Error {
  public constructor(
    public readonly code: ProductionShotErrorCode,
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ProductionShotError';
  }
}

export type ShotOperation =
  'createShotPlan' | 'createShotSequence' | 'mergeShots' | 'reorderShotSequence' | 'splitShot';

export type ShotIntent =
  | ProductionCreateShotPlanRequest['payload']
  | ProductionCreateShotSequenceRequest['payload']
  | ProductionMergeShotsRequest['payload']
  | ProductionReorderShotSequenceRequest['payload']
  | ProductionSplitShotRequest['payload'];

export interface VersionBuildIds {
  readonly changeSetId: string;
  readonly impactAssessmentId: string;
  readonly versionId: string;
}

export interface SequenceBuildIds extends VersionBuildIds {
  readonly sequenceItemIds: readonly string[];
}

export function shotIntentFingerprint(operation: ShotOperation, payload: ShotIntent): string {
  return hash({ operation, payload: normalizeStrings(payload) });
}

export function buildShotPlanVersion(input: {
  readonly createdAt: string;
  readonly current: ShotPlanVersion | null;
  readonly draft: ShotPlanDraft;
  readonly ids: VersionBuildIds;
  readonly lineage: ShotPlanVersion['lineage'];
  readonly projectId: string;
  readonly reason: string;
}): ShotPlanVersion {
  const draft = shotPlanDraftSchema.parse(normalizeStrings(input.draft));
  assertExpected(input.current?.shotPlanVersionId ?? null, draft.expectedCurrentVersionId);
  if (input.current !== null && input.current.shotId !== draft.shotId) {
    conflict('Shot stable identity cannot be replaced.');
  }
  if (
    input.current !== null &&
    input.current.scriptSceneRef.scriptSceneId !== draft.scriptSceneRef.scriptSceneId
  ) {
    conflict('Shot cannot move to another Script Scene.');
  }
  const content = planContent(draft);
  const changedFieldIds = changes(planComparable(input.current), content);
  assertChanged(input.current, changedFieldIds, 'Shot Plan has no changes.');
  const reason = normalizedReason(input.reason);
  return shotPlanVersionSchema.parse({
    ...content,
    changeSet: {
      changedFieldIds,
      createdAt: input.createdAt,
      fromVersionId: input.current?.shotPlanVersionId ?? null,
      reason,
      shotChangeSetId: input.ids.changeSetId,
      targetId: draft.shotId,
      targetKind: 'shot_plan',
      toVersionId: input.ids.versionId,
    },
    contentHash: hash(content),
    createdAt: input.createdAt,
    createdBy: 'user',
    impactAssessment: impact({
      changeSetId: input.ids.changeSetId,
      createdAt: input.createdAt,
      impactAssessmentId: input.ids.impactAssessmentId,
      targetKind: 'shot_plan',
      update: input.current !== null,
    }),
    lineage: input.lineage,
    parentVersionId: input.current?.shotPlanVersionId ?? null,
    projectId: input.projectId,
    reason,
    shotId: draft.shotId,
    shotPlanVersionId: input.ids.versionId,
    validationReport: readyReport(input.createdAt),
    version: (input.current?.version ?? 0) + 1,
  });
}

export function buildShotSequenceVersion(input: {
  readonly createdAt: string;
  readonly current: ShotSequenceVersion | null;
  readonly draft: ShotSequenceDraft;
  readonly frameRate: ShotSequenceVersion['frameRate'];
  readonly ids: SequenceBuildIds;
  readonly projectId: string;
  readonly reason: string;
}): ShotSequenceVersion {
  const draft = shotSequenceDraftSchema.parse(normalizeStrings(input.draft));
  assertExpected(input.current?.shotSequenceVersionId ?? null, draft.expectedCurrentVersionId);
  if (
    input.current !== null &&
    (input.current.shotSequenceId !== draft.shotSequenceId ||
      input.current.scriptSceneRef.scriptSceneId !== draft.scriptSceneRef.scriptSceneId)
  ) {
    conflict('Shot Sequence stable identity or Script Scene cannot be replaced.');
  }
  if (input.ids.sequenceItemIds.length !== draft.items.length) {
    throw new ProductionShotError('INTERNAL_ERROR', 'Sequence Item IDs are incomplete.');
  }
  const items = draft.items.map((item, ordinal) => ({
    ordinal,
    productionCode: `SH${(ordinal + 1).toString().padStart(3, '0')}`,
    sequenceItemId: item.existingSequenceItemId ?? input.ids.sequenceItemIds[ordinal],
    shotPlanVersionId: item.shotPlanVersionId,
    targetDurationFrames: item.targetDurationFrames,
    transitionIn: item.transitionIn,
    transitionOut: item.transitionOut,
  }));
  const content = {
    frameRate: input.frameRate,
    items,
    scriptSceneRef: draft.scriptSceneRef,
    totalDurationFrames: items.reduce((sum, item) => sum + item.targetDurationFrames, 0),
  };
  const changedFieldIds = changes(sequenceComparable(input.current), content);
  assertChanged(input.current, changedFieldIds, 'Shot Sequence has no changes.');
  const reason = normalizedReason(input.reason);
  return shotSequenceVersionSchema.parse({
    ...content,
    changeSet: {
      changedFieldIds,
      createdAt: input.createdAt,
      fromVersionId: input.current?.shotSequenceVersionId ?? null,
      reason,
      shotChangeSetId: input.ids.changeSetId,
      targetId: draft.shotSequenceId,
      targetKind: 'shot_sequence',
      toVersionId: input.ids.versionId,
    },
    contentHash: hash(content),
    createdAt: input.createdAt,
    createdBy: 'user',
    impactAssessment: impact({
      changeSetId: input.ids.changeSetId,
      createdAt: input.createdAt,
      impactAssessmentId: input.ids.impactAssessmentId,
      targetKind: 'shot_sequence',
      update: input.current !== null,
    }),
    parentVersionId: input.current?.shotSequenceVersionId ?? null,
    projectId: input.projectId,
    reason,
    shotSequenceId: draft.shotSequenceId,
    shotSequenceVersionId: input.ids.versionId,
    validationReport: readyReport(input.createdAt),
    version: (input.current?.version ?? 0) + 1,
  });
}

export function draftFromPlan(
  plan: ShotPlanVersion,
  overrides: Partial<ShotPlanDraft> = {},
): ShotPlanDraft {
  const {
    changeSet,
    contentHash,
    createdAt,
    createdBy,
    impactAssessment,
    lineage,
    parentVersionId,
    projectId,
    reason,
    shotPlanVersionId,
    validationReport,
    version,
    ...content
  } = plan;
  void changeSet;
  void contentHash;
  void createdAt;
  void createdBy;
  void impactAssessment;
  void lineage;
  void parentVersionId;
  void projectId;
  void reason;
  void shotPlanVersionId;
  void validationReport;
  void version;
  return shotPlanDraftSchema.parse({
    ...content,
    expectedCurrentVersionId: plan.shotPlanVersionId,
    ...overrides,
  });
}

export function draftFromSequence(
  sequence: ShotSequenceVersion,
  items = sequence.items,
): ShotSequenceDraft {
  return shotSequenceDraftSchema.parse({
    expectedCurrentVersionId: sequence.shotSequenceVersionId,
    items: items.map((item) => ({
      existingSequenceItemId: item.sequenceItemId,
      shotPlanVersionId: item.shotPlanVersionId,
      targetDurationFrames: item.targetDurationFrames,
      transitionIn: item.transitionIn,
      transitionOut: item.transitionOut,
    })),
    scriptSceneRef: sequence.scriptSceneRef,
    shotSequenceId: sequence.shotSequenceId,
  });
}

export function readyReport(assessedAt: string): ShotPlanVersion['validationReport'] {
  return {
    assessedAt,
    issues: [],
    readiness: 'ready',
    ruleVersion: 'nos.shot-contract.validation:v1',
  };
}

export function freshnessReport(
  assessedAt: string,
  readiness: 'blocked' | 'ready' | 'stale' | 'unknown',
  message?: string,
): ShotPlanVersion['validationReport'] {
  return {
    assessedAt,
    issues:
      message === undefined
        ? []
        : [
            {
              code: readiness === 'stale' ? 'UPSTREAM_STALE' : 'CONTRACT_INCOMPLETE',
              fieldPath: 'upstream',
              message,
              severity: readiness === 'unknown' ? 'unknown' : 'error',
            },
          ],
    readiness,
    ruleVersion: 'nos.shot-contract.validation:v1',
  };
}

function planContent(draft: ShotPlanDraft): Record<string, unknown> {
  const { expectedCurrentVersionId, shotId, ...content } = draft;
  void expectedCurrentVersionId;
  void shotId;
  return content;
}

function planComparable(value: ShotPlanVersion | null): Record<string, unknown> | null {
  if (value === null) return null;
  const {
    changeSet,
    contentHash,
    createdAt,
    createdBy,
    impactAssessment,
    lineage,
    parentVersionId,
    projectId,
    reason,
    shotId,
    shotPlanVersionId,
    validationReport,
    version,
    ...content
  } = value;
  void changeSet;
  void contentHash;
  void createdAt;
  void createdBy;
  void impactAssessment;
  void lineage;
  void parentVersionId;
  void projectId;
  void reason;
  void shotId;
  void shotPlanVersionId;
  void validationReport;
  void version;
  return content;
}

function sequenceComparable(value: ShotSequenceVersion | null): Record<string, unknown> | null {
  if (value === null) return null;
  return {
    frameRate: value.frameRate,
    items: value.items,
    scriptSceneRef: value.scriptSceneRef,
    totalDurationFrames: value.totalDurationFrames,
  };
}

function impact(input: {
  readonly changeSetId: string;
  readonly createdAt: string;
  readonly impactAssessmentId: string;
  readonly targetKind: 'shot_plan' | 'shot_sequence';
  readonly update: boolean;
}): ShotPlanVersion['impactAssessment'] {
  const areas =
    input.targetKind === 'shot_plan'
      ? (['candidates', 'continuity', 'panels', 'prompts', 'sequence'] as const)
      : (['animatic', 'audio', 'continuity', 'timeline'] as const);
  const reason = `${input.targetKind} ${input.update ? '变化' : '建立'}后，下游必须按确切版本复核。`;
  return {
    createdAt: input.createdAt,
    impactAssessmentId: input.impactAssessmentId,
    items: areas.map((area) => ({
      area,
      reason,
      requiresReview: input.update,
      severity: input.update ? 'review' : 'advisory',
    })),
    ruleVersion: 'nos.shot-contract.impact:v1',
    shotChangeSetId: input.changeSetId,
  };
}

function changes(
  previous: Record<string, unknown> | null,
  next: Record<string, unknown>,
): readonly string[] {
  if (previous === null) return Object.keys(next).sort();
  return Object.keys(next)
    .filter((key) => canonicalJson(previous[key]) !== canonicalJson(next[key]))
    .sort();
}

function assertExpected(actual: string | null, expected: string | null): void {
  if (actual !== expected) conflict('Shot contract changed concurrently.');
}

function assertChanged(current: unknown, changedFields: readonly string[], message: string): void {
  if (current !== null && changedFields.length === 0) conflict(message);
}

function normalizedReason(value: string): string {
  const reason = value.trim();
  if (reason.length === 0 || reason.length > 500) {
    throw new ProductionShotError('VALIDATION_ERROR', 'Shot contract reason is invalid.');
  }
  return reason;
}

function conflict(message: string): never {
  throw new ProductionShotError('CONFLICT', message);
}

function hash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function normalizeStrings(value: unknown): unknown {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(normalizeStrings);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, normalizeStrings(entry)]),
  );
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalize(entry)]),
  );
}
