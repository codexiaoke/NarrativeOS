import { randomUUID } from 'node:crypto';

import {
  sceneShotAgentProposalSchema,
  type SceneShotAgentProposal,
  type ShotPlanDraft,
  type ShotPlanVersion,
  type ShotSequenceItem,
  type ShotUpstreamSnapshot,
} from '@narrativeos/contracts';
import { z } from 'zod';

import { draftFromPlan, ProductionShotError } from '../domain/shot-contracts';

const text = (maximum: number) => z.string().trim().min(1).max(maximum);
const index = z.number().int().min(0).max(9_999);
const uniqueIndices = (maximum: number) =>
  z
    .array(index)
    .max(maximum)
    .refine((values) => new Set(values).size === values.length, 'Indices must be unique.');

const attentionTargetSchema = z.discriminatedUnion('kind', [
  z.object({ index, kind: z.literal('proposition') }).strict(),
  z.object({ index, kind: z.literal('spatial_anchor') }).strict(),
  z.object({ index, kind: z.literal('subject') }).strict(),
]);

const eyelineSchema = z
  .object({
    fromSubjectIndex: index,
    target: z.discriminatedUnion('kind', [
      z.object({ index, kind: z.literal('spatial_anchor') }).strict(),
      z.object({ index, kind: z.literal('subject') }).strict(),
    ]),
  })
  .strict();

const continuitySchema = z
  .object({
    dimension: z.enum([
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
    ]),
    entryState: text(500),
    exitState: text(500),
    note: text(500),
    transition: z.enum(['maintain', 'must_change', 'unconstrained']),
  })
  .strict();

const boundaryContinuityChangeSchema = z.discriminatedUnion('transition', [
  z
    .object({
      dimension: continuitySchema.shape.dimension,
      state: text(240),
      transition: z.literal('maintain'),
    })
    .strict(),
  z
    .object({
      afterState: text(240),
      beforeState: text(240),
      dimension: continuitySchema.shape.dimension,
      transition: z.literal('must_change'),
    })
    .strict(),
]);

const boundaryRevisionSchema = z
  .object({
    afterShotIndex: index,
    dimensions: z
      .array(boundaryContinuityChangeSchema)
      .min(1)
      .max(10)
      .refine(
        (items) => new Set(items.map((item) => item.dimension)).size === items.length,
        'Continuity dimensions must be unique within one boundary change.',
      ),
  })
  .strict();

const sceneBoundaryStateSchema = z
  .object({
    dimension: continuitySchema.shape.dimension,
    state: text(240),
  })
  .strict();

const sceneBoundaryStatesSchema = z
  .array(sceneBoundaryStateSchema)
  .max(10)
  .refine(
    (items) => new Set(items.map((item) => item.dimension)).size === items.length,
    'Scene boundary continuity dimensions must be unique.',
  );

const shotRevisionSchema = z
  .object({
    shotIndex: index,
    targetDurationFrames: z.number().int().min(1).max(1_000_000),
  })
  .strict();

const shotSchema = z
  .object({
    alternativeCoverageBoundary: text(1_000),
    attentionTargets: z.array(attentionTargetSchema).min(1).max(20),
    camera: z
      .object({
        angleTechniqueIndex: index.nullable(),
        axisStrategy: z.enum(['cross_with_deviation', 'neutral', 'preserve']),
        cameraHeight: z.enum(['aerial', 'eye_level', 'high', 'low', 'overhead', 'unknown']),
        compositionTechniqueIndices: uniqueIndices(10),
        depthOfFieldIntent: text(500),
        focusTarget: attentionTargetSchema,
        lensIntent: text(500),
        movementTechniqueIndices: uniqueIndices(10),
        scaleIndex: index,
        screenDirection: z.enum(['left_to_right', 'neutral', 'right_to_left', 'unknown']),
      })
      .strict(),
    controlCapabilities: z
      .array(
        z.enum([
          'camera_path',
          'character_reference',
          'depth',
          'end_frame',
          'layout',
          'location_reference',
          'pose',
          'start_frame',
        ]),
      )
      .max(8)
      .refine((values) => new Set(values).size === values.length),
    coverageUnitIndices: uniqueIndices(100).min(1),
    directorRationale: text(1_000),
    editorial: z
      .object({
        cutInMotivation: text(500),
        cutOutMotivation: text(500),
        rhythmRole: z.enum(['acceleration', 'breath', 'emphasis', 'establish', 'transition']),
        transitionIn: z.enum(['cut', 'dissolve', 'fade', 'match_cut', 'none', 'wipe']),
        transitionOut: z.enum(['cut', 'dissolve', 'fade', 'match_cut', 'none', 'wipe']),
      })
      .strict(),
    emotionalTarget: text(1_000),
    eyelines: z.array(eyelineSchema).max(20),
    explorationDirections: z.array(text(500)).max(10),
    handleInFrames: z.number().int().min(0).max(10_000),
    handleOutFrames: z.number().int().min(0).max(10_000),
    maximumDurationFrames: z.number().int().min(1).max(1_000_000),
    minimumDurationFrames: z.number().int().min(1).max(1_000_000),
    performanceActions: z.array(text(500)).max(20),
    propositionIndices: uniqueIndices(100),
    purpose: text(1_000),
    sound: z
      .object({
        ambienceIntent: text(500),
        audiblePerspective: z.enum(['objective', 'subjective', 'transitioning']),
        postLapFrames: z.number().int().min(0).max(100_000),
        preLapFrames: z.number().int().min(0).max(100_000),
        silenceRequired: z.boolean(),
        soundIntents: z.array(text(500)).max(20),
      })
      .strict(),
    spatialAnchorIndices: uniqueIndices(100),
    subjectIndices: uniqueIndices(50).min(1),
    targetDurationFrames: z.number().int().min(1).max(1_000_000),
    targetMedia: z.enum(['storyboard_image', 'still_image', 'video']),
  })
  .strict()
  .refine(
    (value) =>
      value.minimumDurationFrames <= value.targetDurationFrames &&
      value.targetDurationFrames <= value.maximumDurationFrames,
    'Shot duration must satisfy min <= target <= max.',
  );

export const sceneShotModelOutputSchema = z
  .object({
    boundaries: z
      .array(boundaryRevisionSchema)
      .max(80)
      .refine(
        (items) => new Set(items.map((item) => item.afterShotIndex)).size === items.length,
        'Boundary change indices must be unique.',
      ),
    openQuestions: z.array(text(500)).max(10),
    proposalKind: z.enum(['full', 'revision']),
    sceneEndStates: sceneBoundaryStatesSchema,
    sceneStartStates: sceneBoundaryStatesSchema,
    shotChanges: z
      .array(shotRevisionSchema)
      .max(80)
      .refine(
        (items) => new Set(items.map((item) => item.shotIndex)).size === items.length,
        'Shot change indices must be unique.',
      ),
    shots: z.array(shotSchema).max(80),
    summary: text(500),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.proposalKind === 'full' &&
      (value.shots.length === 0 || value.shotChanges.length > 0)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'A full proposal requires Shots and cannot contain incremental timing changes.',
      });
    }
    if (
      value.proposalKind === 'revision' &&
      (value.shots.length > 0 ||
        (value.shotChanges.length === 0 &&
          value.boundaries.length === 0 &&
          value.sceneStartStates.length === 0 &&
          value.sceneEndStates.length === 0))
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'A revision proposal requires timing or boundary changes and cannot repeat full Shots.',
      });
    }
  });

export type SceneShotModelOutput = z.infer<typeof sceneShotModelOutputSchema>;

export interface SceneShotCoverageReference {
  readonly actionBlockIds: readonly string[];
  readonly coverageUnitId: string;
  readonly dialogueLineIds: readonly string[];
  readonly required: boolean;
  readonly scriptBeatIds: readonly string[];
}

export interface SceneShotSubjectReference {
  readonly lookBindingVersionId: string | null;
  readonly storyEntityId: string;
  readonly visualLookVersionId: string;
}

export interface SceneShotCurrentReference {
  readonly plan: ShotPlanVersion;
  readonly sequenceItem: ShotSequenceItem;
}

export interface SceneShotReferenceContext {
  readonly baseShotSequenceVersionId: string | null;
  readonly cinematicConceptIds: readonly string[];
  readonly coverageUnits: readonly SceneShotCoverageReference[];
  readonly currentShots: readonly SceneShotCurrentReference[] | null;
  readonly frameRate: ShotPlanDraft['timing']['frameRate'];
  readonly heightPixels: number;
  readonly privacy: 'cloud_allowed' | 'local_only';
  readonly propositionIds: readonly string[];
  readonly requiredContinuityDimensions: readonly ShotPlanDraft['continuityIntents'][number]['dimension'][];
  readonly requestedTotalDurationFrames: number | null;
  readonly scaleConceptIds: readonly string[];
  readonly sceneRef: ShotPlanDraft['scriptSceneRef'];
  readonly spatialAnchorIds: readonly string[];
  readonly subjects: readonly SceneShotSubjectReference[];
  readonly upstream: ShotUpstreamSnapshot;
  readonly widthPixels: number;
}

export function compileSceneShotModelOutput(
  output: SceneShotModelOutput,
  references: SceneShotReferenceContext,
): SceneShotAgentProposal {
  if (output.proposalKind === 'revision') {
    return compileRevision(output, references);
  }
  const repaired = repairFullSceneShotOutput(output, references);
  assertRequiredCoverage(repaired, references.coverageUnits);
  const continuityByShot = compileFullContinuity(repaired, references.requiredContinuityDimensions);
  const shots = repaired.shots.map((shot, shotIndex) =>
    compileShot(shot, references, at(continuityByShot, shotIndex, '镜头连续性')),
  );
  const proposal = sceneShotAgentProposalSchema.parse({
    openQuestions: repaired.openQuestions,
    sequence: shots.map((shot) => ({
      shotId: shot.shotId,
      targetDurationFrames: shot.timing.targetDurationFrames,
      transitionIn: shot.editorial.transitionIn,
      transitionOut: shot.editorial.transitionOut,
    })),
    shots,
    summary: repaired.summary,
  });
  assertRequestedTotalDuration(proposal.sequence, references.requestedTotalDurationFrames);
  assertRequestedContinuity(proposal.shots, references.requiredContinuityDimensions);
  assertContinuityChainReady(proposal.shots);
  return proposal;
}

function repairFullSceneShotOutput(
  output: SceneShotModelOutput,
  references: SceneShotReferenceContext,
): SceneShotModelOutput {
  const repaired = structuredClone(output);
  const shotCount = repaired.shots.length;
  for (const [shotIndex, shot] of repaired.shots.entries()) {
    const fallbackCoverageIndex =
      references.coverageUnits.length === 0
        ? null
        : Math.min(
            references.coverageUnits.length - 1,
            Math.floor((shotIndex * references.coverageUnits.length) / shotCount),
          );
    shot.coverageUnitIndices = repairReferenceIndices(
      shot.coverageUnitIndices,
      references.coverageUnits.length,
      fallbackCoverageIndex,
    );
    shot.camera.scaleIndex = repairRequiredReferenceIndex(
      shot.camera.scaleIndex,
      references.scaleConceptIds.length,
    );
  }
  repairFullBoundaryDimensions(repaired);
  repairFullShotDuration(repaired.shots, references.requestedTotalDurationFrames);
  return repaired;
}

function repairRequiredReferenceIndex(index: number, referenceCount: number): number {
  if (referenceCount === 0 || index < referenceCount) return index;
  return referenceCount - 1;
}

function repairReferenceIndices(
  indices: readonly number[],
  referenceCount: number,
  invalidFallback: number | null,
): number[] {
  const repaired: number[] = [];
  for (const index of indices) {
    const selected = index >= 0 && index < referenceCount ? index : invalidFallback;
    if (selected !== null && !repaired.includes(selected)) repaired.push(selected);
  }
  return repaired;
}

function repairFullBoundaryDimensions(output: SceneShotModelOutput): void {
  const start = new Map(output.sceneStartStates.map((item) => [item.dimension, item.state]));
  const endDimensions = new Set(output.sceneEndStates.map((item) => item.dimension));
  const dimensions = [...start.keys()].filter((dimension) => endDimensions.has(dimension));
  if (dimensions.length === 0 || output.shots.length < 2) return;
  const currentState = new Map(start);
  const boundaryByIndex = new Map(
    output.boundaries
      .filter((boundary) => boundary.afterShotIndex < output.shots.length - 1)
      .map((boundary) => [boundary.afterShotIndex, boundary]),
  );
  const canonicalBoundaries: SceneShotModelOutput['boundaries'] = [];
  for (let afterShotIndex = 0; afterShotIndex < output.shots.length - 1; afterShotIndex += 1) {
    const boundary = boundaryByIndex.get(afterShotIndex) ?? {
      afterShotIndex,
      dimensions: [],
    };
    const present = new Set(boundary.dimensions.map((item) => item.dimension));
    for (const dimension of dimensions) {
      if (!present.has(dimension)) {
        const state = currentState.get(dimension);
        if (state !== undefined) {
          boundary.dimensions.push({ dimension, state, transition: 'maintain' });
        }
      }
      const change = boundary.dimensions.find((item) => item.dimension === dimension);
      if (change !== undefined) {
        currentState.set(
          dimension,
          change.transition === 'maintain' ? change.state : change.afterState,
        );
      }
    }
    canonicalBoundaries.push(boundary);
  }
  output.boundaries = canonicalBoundaries;
}

function repairFullShotDuration(
  shots: SceneShotModelOutput['shots'],
  requestedTotalDurationFrames: number | null,
): void {
  if (
    requestedTotalDurationFrames === null ||
    shots.length === 0 ||
    requestedTotalDurationFrames < shots.length
  )
    return;
  const currentTotal = shots.reduce((sum, shot) => sum + shot.targetDurationFrames, 0);
  if (currentTotal === requestedTotalDurationFrames) return;
  let remainingFrames = requestedTotalDurationFrames;
  let remainingWeight = currentTotal;
  for (const [shotIndex, shot] of shots.entries()) {
    const remainingShots = shots.length - shotIndex - 1;
    const targetDurationFrames =
      remainingShots === 0
        ? remainingFrames
        : Math.max(
            1,
            Math.min(
              remainingFrames - remainingShots,
              Math.round((remainingFrames * shot.targetDurationFrames) / remainingWeight),
            ),
          );
    remainingFrames -= targetDurationFrames;
    remainingWeight -= shot.targetDurationFrames;
    shot.minimumDurationFrames = Math.min(shot.minimumDurationFrames, targetDurationFrames);
    shot.maximumDurationFrames = Math.max(shot.maximumDurationFrames, targetDurationFrames);
    shot.targetDurationFrames = targetDurationFrames;
  }
}

function compileFullContinuity(
  output: SceneShotModelOutput,
  requiredDimensions: SceneShotReferenceContext['requiredContinuityDimensions'],
): readonly ShotPlanDraft['continuityIntents'][] {
  const shotCount = output.shots.length;
  assertCanonicalBoundaries(output.boundaries, shotCount);
  const start = new Map(
    output.sceneStartStates.map((item) => [item.dimension, item.state] as const),
  );
  const end = new Map(output.sceneEndStates.map((item) => [item.dimension, item.state] as const));
  const boundaries = new Map(
    output.boundaries.map((boundary) => [boundary.afterShotIndex, boundary] as const),
  );
  const dimensions = [
    ...new Set([
      ...start.keys(),
      ...end.keys(),
      ...output.boundaries.flatMap((boundary) => boundary.dimensions.map((item) => item.dimension)),
    ]),
  ].sort();
  const missingRequested = requiredDimensions.filter(
    (dimension) => !dimensions.includes(dimension),
  );
  if (missingRequested.length > 0) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Full Shot proposal is missing creator-requested continuity dimensions: ${missingRequested.join(', ')}.`,
    );
  }
  if (dimensions.length === 0) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      'Full Shot proposal requires at least one continuity dimension.',
    );
  }
  for (const dimension of dimensions) {
    if (!start.has(dimension) || !end.has(dimension)) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        `Full Shot proposal must declare ${dimension} in both sceneStartStates and sceneEndStates.`,
      );
    }
    for (let afterShotIndex = 0; afterShotIndex < shotCount - 1; afterShotIndex += 1) {
      const boundary = boundaries.get(afterShotIndex);
      if (!boundary?.dimensions.some((item) => item.dimension === dimension)) {
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          `Full Shot boundary ${String(afterShotIndex)}→${String(afterShotIndex + 1)} is missing continuity dimension ${dimension}.`,
        );
      }
    }
  }
  return output.shots.map((_, shotIndex) =>
    dimensions.map((dimension) => {
      const previousBoundary = boundaries.get(shotIndex - 1);
      const nextBoundary = boundaries.get(shotIndex);
      const previousChange = previousBoundary?.dimensions.find(
        (item) => item.dimension === dimension,
      );
      const nextChange = nextBoundary?.dimensions.find((item) => item.dimension === dimension);
      const entryState =
        shotIndex === 0
          ? requiredMapValue(start, dimension, '场景起点连续性')
          : compileBoundaryStates(requiredValue(previousChange, '前一切点连续性'), shotIndex - 1)
              .afterState;
      const exitState =
        shotIndex === shotCount - 1
          ? requiredMapValue(end, dimension, '场景终点连续性')
          : compileBoundaryStates(requiredValue(nextChange, '后一切点连续性'), shotIndex)
              .beforeState;
      return {
        dimension,
        entryState,
        exitState,
        note: limitText(`AI 场景连续性 ${dimension}：${entryState} → ${exitState}`, 500),
        transition: nextChange?.transition ?? 'maintain',
      };
    }),
  );
}

function compileRevision(
  output: SceneShotModelOutput,
  references: SceneShotReferenceContext,
): SceneShotAgentProposal {
  if (references.currentShots === null || references.baseShotSequenceVersionId === null) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      'Scene Shot revision requires an existing current Shot sequence.',
    );
  }
  const currentShots = references.currentShots;
  const timingChanges = new Map(
    output.shotChanges.map((change) => [change.shotIndex, change.targetDurationFrames] as const),
  );
  for (const change of output.shotChanges) {
    at(currentShots, change.shotIndex, '现有镜头');
  }
  assertBoundaryIndices(output.boundaries, currentShots.length);
  const continuityByShot = currentShots.map(
    (current) =>
      new Map(
        current.plan.continuityIntents.map((intent) => [intent.dimension, { ...intent }] as const),
      ),
  );
  const changedShotIndices = new Set(
    output.shotChanges.flatMap((change) => {
      const current = at(currentShots, change.shotIndex, '现有镜头');
      return change.targetDurationFrames === current.sequenceItem.targetDurationFrames
        ? []
        : [change.shotIndex];
    }),
  );
  for (const boundary of output.boundaries) {
    const rightIndex = boundary.afterShotIndex + 1;
    at(currentShots, boundary.afterShotIndex, '切点前镜头');
    at(currentShots, rightIndex, '切点后镜头');
    const leftContinuity = at(continuityByShot, boundary.afterShotIndex, '切点前连续性');
    const rightContinuity = at(continuityByShot, rightIndex, '切点后连续性');
    for (const change of boundary.dimensions) {
      const states = compileBoundaryStates(change, boundary.afterShotIndex);
      const leftCurrent = leftContinuity.get(change.dimension);
      leftContinuity.set(change.dimension, {
        dimension: change.dimension,
        entryState: leftCurrent?.entryState ?? states.beforeState,
        exitState: states.beforeState,
        note: limitText(
          `AI 切点修改 ${String(boundary.afterShotIndex)}→${String(rightIndex)} ${change.dimension}：${states.beforeState} → ${states.afterState}`,
          500,
        ),
        transition: change.transition,
      });
      const rightCurrent = rightContinuity.get(change.dimension);
      rightContinuity.set(change.dimension, {
        dimension: change.dimension,
        entryState: states.afterState,
        exitState: rightCurrent?.exitState ?? states.afterState,
        note:
          rightCurrent?.note ??
          limitText(
            `AI 切点承接 ${String(boundary.afterShotIndex)}→${String(rightIndex)} ${change.dimension}：${states.afterState}`,
            500,
          ),
        transition:
          rightCurrent === undefined || rightCurrent.transition === 'unknown'
            ? 'maintain'
            : rightCurrent.transition,
      });
    }
  }
  if (output.sceneStartStates.length > 0) {
    applySceneBoundaryStates({
      boundary: 'entry',
      changes: output.sceneStartStates,
      continuity: at(continuityByShot, 0, '首镜连续性'),
    });
  }
  const lastShotIndex = currentShots.length - 1;
  if (output.sceneEndStates.length > 0) {
    applySceneBoundaryStates({
      boundary: 'exit',
      changes: output.sceneEndStates,
      continuity: at(continuityByShot, lastShotIndex, '末镜连续性'),
    });
  }
  for (const [shotIndex, current] of currentShots.entries()) {
    const revised = [...at(continuityByShot, shotIndex, '镜头连续性').values()];
    if (!sameContinuity(current.plan.continuityIntents, revised)) {
      changedShotIndices.add(shotIndex);
    }
  }
  if (changedShotIndices.size === 0) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      'Scene Shot revision does not contain any actual timing or continuity change.',
    );
  }
  const shots = [...changedShotIndices]
    .sort((left, right) => left - right)
    .map((shotIndex) => {
      const current = at(currentShots, shotIndex, '现有镜头');
      const targetDurationFrames =
        timingChanges.get(shotIndex) ?? current.sequenceItem.targetDurationFrames;
      return draftFromPlan(current.plan, {
        baseSequenceVersionId: references.baseShotSequenceVersionId,
        continuityIntents: [...at(continuityByShot, shotIndex, '镜头连续性').values()],
        timing: {
          ...current.plan.timing,
          maximumDurationFrames: Math.max(
            current.plan.timing.maximumDurationFrames,
            targetDurationFrames,
          ),
          minimumDurationFrames: Math.min(
            current.plan.timing.minimumDurationFrames,
            targetDurationFrames,
          ),
          targetDurationFrames,
        },
      });
    });
  const proposal = sceneShotAgentProposalSchema.parse({
    openQuestions: output.openQuestions,
    sequence: currentShots.map((current, shotIndex) => ({
      shotId: current.plan.shotId,
      targetDurationFrames:
        timingChanges.get(shotIndex) ?? current.sequenceItem.targetDurationFrames,
      transitionIn: current.sequenceItem.transitionIn,
      transitionOut: current.sequenceItem.transitionOut,
    })),
    shots,
    summary: output.summary,
  });
  assertRequestedTotalDuration(proposal.sequence, references.requestedTotalDurationFrames);
  const revisedByShotId = new Map(shots.map((shot) => [shot.shotId, shot] as const));
  const finalShots = currentShots.map(
    (current) => revisedByShotId.get(current.plan.shotId) ?? current.plan,
  );
  assertRequestedContinuity(finalShots, references.requiredContinuityDimensions);
  assertContinuityChainReady(finalShots);
  return proposal;
}

function applySceneBoundaryStates(input: {
  readonly boundary: 'entry' | 'exit';
  readonly changes: SceneShotModelOutput['sceneStartStates'];
  readonly continuity: Map<
    ShotPlanDraft['continuityIntents'][number]['dimension'],
    ShotPlanDraft['continuityIntents'][number]
  >;
}): void {
  for (const change of input.changes) {
    const current = input.continuity.get(change.dimension);
    input.continuity.set(change.dimension, {
      dimension: change.dimension,
      entryState: input.boundary === 'entry' ? change.state : (current?.entryState ?? change.state),
      exitState: input.boundary === 'exit' ? change.state : (current?.exitState ?? change.state),
      note: limitText(
        `AI 场景${input.boundary === 'entry' ? '起点' : '终点'}修改 ${change.dimension}：${change.state}`,
        500,
      ),
      transition:
        current === undefined || current.transition === 'unknown' ? 'maintain' : current.transition,
    });
  }
}

function compileBoundaryStates(
  change: z.infer<typeof boundaryContinuityChangeSchema>,
  afterShotIndex: number,
): { readonly afterState: string; readonly beforeState: string } {
  if (change.transition === 'maintain') {
    return { afterState: change.state, beforeState: change.state };
  }
  if (
    normalizeContinuityState(change.beforeState) === normalizeContinuityState(change.afterState)
  ) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Shot boundary ${String(afterShotIndex)}→${String(afterShotIndex + 1)} ${change.dimension} declares must_change but both states are equal.`,
    );
  }
  return { afterState: change.afterState, beforeState: change.beforeState };
}

export function createSceneShotOutputParameters(): Readonly<Record<string, unknown>> {
  return constrain(z.toJSONSchema(sceneShotModelOutputSchema)) as Readonly<Record<string, unknown>>;
}

function compileShot(
  output: SceneShotModelOutput['shots'][number],
  references: SceneShotReferenceContext,
  continuityIntents: ShotPlanDraft['continuityIntents'],
): ShotPlanDraft {
  const coverage = output.coverageUnitIndices.map((selected) =>
    at(references.coverageUnits, selected, '覆盖单元'),
  );
  const subjects = output.subjectIndices.map((selected) =>
    at(references.subjects, selected, '人物或主体'),
  );
  const lockedReferenceIds = unique(
    subjects.flatMap((subject) => [
      subject.visualLookVersionId,
      ...(subject.lookBindingVersionId === null ? [] : [subject.lookBindingVersionId]),
    ]),
  );
  const shotId = randomUUID();
  return {
    alternativeCoverageBoundary: output.alternativeCoverageBoundary,
    anchors: {
      coverageUnitIds: coverage.map((unit) => unit.coverageUnitId),
      scriptActionBlockIds: unique(coverage.flatMap((unit) => unit.actionBlockIds)),
      scriptBeatIds: unique(coverage.flatMap((unit) => unit.scriptBeatIds)),
      scriptDialogueLineIds: unique(coverage.flatMap((unit) => unit.dialogueLineIds)),
    },
    attentionTargets: output.attentionTargets.map((target) =>
      compileAttentionTarget(target, references),
    ),
    baseSequenceVersionId: references.baseShotSequenceVersionId,
    camera: {
      angleConceptId:
        output.camera.angleTechniqueIndex === null
          ? null
          : at(references.cinematicConceptIds, output.camera.angleTechniqueIndex, '机位技法'),
      axisStrategy: output.camera.axisStrategy,
      cameraHeight: output.camera.cameraHeight,
      compositionConceptIds: output.camera.compositionTechniqueIndices.map((selected) =>
        at(references.cinematicConceptIds, selected, '构图技法'),
      ),
      depthOfFieldIntent: output.camera.depthOfFieldIntent,
      focusTarget: compileAttentionTarget(output.camera.focusTarget, references),
      lensIntent: output.camera.lensIntent,
      movementConceptIds: output.camera.movementTechniqueIndices.map((selected) =>
        at(references.cinematicConceptIds, selected, '运动技法'),
      ),
      scaleConceptId: at(references.scaleConceptIds, output.camera.scaleIndex, '景别'),
      screenDirection: output.camera.screenDirection,
    },
    capabilityRequirement: {
      cancellation: 'preferred',
      controlCapabilities: output.controlCapabilities,
      heightPixels: references.heightPixels,
      maximumReferenceCount: Math.min(100, Math.max(4, lockedReferenceIds.length)),
      privacy: references.privacy,
      targetMedia: output.targetMedia,
      widthPixels: references.widthPixels,
    },
    continuityIntents,
    directorRationale: output.directorRationale,
    emotionalTarget: output.emotionalTarget,
    editorial: output.editorial,
    expectedCurrentVersionId: null,
    eyelines: output.eyelines.map((eyeline) => ({
      fromStoryEntityId: at(references.subjects, eyeline.fromSubjectIndex, '视线发出主体')
        .storyEntityId,
      targetSpatialAnchorId:
        eyeline.target.kind === 'spatial_anchor'
          ? at(references.spatialAnchorIds, eyeline.target.index, '视线空间目标')
          : null,
      targetStoryEntityId:
        eyeline.target.kind === 'subject'
          ? at(references.subjects, eyeline.target.index, '视线人物目标').storyEntityId
          : null,
    })),
    fallbackPolicy: {
      allowedDegradations: ['candidate_count', 'quality', 'resolution'],
      neverChangeDimensions: ['story', 'look', 'continuity'],
      note: '资源不足时只降低候选数量、画质或分辨率，不改变故事、装造与连续性。',
    },
    lockSet: {
      lockedDimensions: ['story', 'look', 'continuity'],
      lockedReferenceIds,
    },
    mustCommunicatePropositionIds: output.propositionIndices.map((selected) =>
      at(references.propositionIds, selected, '故事命题'),
    ),
    performanceActions: output.performanceActions,
    purpose: output.purpose,
    reviewState: 'approved',
    scriptSceneRef: references.sceneRef,
    shotId,
    sound: {
      ...output.sound,
      dialogueLineIds: unique(coverage.flatMap((unit) => unit.dialogueLineIds)),
    },
    spatialAnchorIds: output.spatialAnchorIndices.map((selected) =>
      at(references.spatialAnchorIds, selected, '空间位置'),
    ),
    subjectBindings: subjects.map((subject, position) => ({
      ...subject,
      role: position === 0 ? ('primary' as const) : ('secondary' as const),
    })),
    timing: {
      frameRate: references.frameRate,
      handleInFrames: output.handleInFrames,
      handleOutFrames: output.handleOutFrames,
      maximumDurationFrames: output.maximumDurationFrames,
      minimumDurationFrames: output.minimumDurationFrames,
      targetDurationFrames: output.targetDurationFrames,
    },
    upstream: references.upstream,
    variationPolicy: {
      allowedDimensions: ['camera', 'composition', 'lighting', 'sound', 'timing'],
      candidateCount: 1,
      explorationDirections: output.explorationDirections,
      forbiddenDimensions: ['story', 'look', 'continuity'],
    },
  };
}

function compileAttentionTarget(
  target: z.infer<typeof attentionTargetSchema>,
  references: SceneShotReferenceContext,
): ShotPlanDraft['attentionTargets'][number] {
  if (target.kind === 'subject') {
    return {
      targetId: at(references.subjects, target.index, '注意主体').storyEntityId,
      targetKind: 'story_entity',
    };
  }
  return {
    targetId:
      target.kind === 'spatial_anchor'
        ? at(references.spatialAnchorIds, target.index, '注意空间位置')
        : at(references.propositionIds, target.index, '注意故事命题'),
    targetKind: target.kind,
  };
}

function assertRequiredCoverage(
  output: SceneShotModelOutput,
  coverageUnits: readonly SceneShotCoverageReference[],
): void {
  const selected = new Set(output.shots.flatMap((shot) => shot.coverageUnitIndices));
  const missing = coverageUnits.findIndex(
    (unit, position) => unit.required && !selected.has(position),
  );
  if (missing >= 0) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Scene Shot output omitted required coverage-unit index ${String(missing)}.`,
    );
  }
}

function assertRequestedTotalDuration(
  sequence: SceneShotAgentProposal['sequence'],
  requestedTotalDurationFrames: number | null,
): void {
  if (requestedTotalDurationFrames === null) return;
  const actual = sequence.reduce((sum, item) => sum + item.targetDurationFrames, 0);
  if (actual !== requestedTotalDurationFrames) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Shot sequence totals ${String(actual)} frames, but the creator requested exactly ${String(requestedTotalDurationFrames)} frames. Revise targetDurationFrames so the sequence sum is ${String(requestedTotalDurationFrames)}.`,
    );
  }
}

function assertRequestedContinuity(
  shots: readonly { readonly continuityIntents: ShotPlanDraft['continuityIntents'] }[],
  requiredDimensions: SceneShotReferenceContext['requiredContinuityDimensions'],
): void {
  if (requiredDimensions.length === 0) return;
  for (const [shotIndex, shot] of shots.entries()) {
    const present = new Set(shot.continuityIntents.map((item) => item.dimension));
    const missing = requiredDimensions.filter((dimension) => !present.has(dimension));
    if (missing.length > 0) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        `Shot index ${String(shotIndex)} is missing creator-requested continuity dimensions: ${missing.join(', ')}. Add each missing dimension with explicit entryState and exitState.`,
      );
    }
  }
}

function assertBoundaryIndices(
  boundaries: SceneShotModelOutput['boundaries'],
  shotCount: number,
): void {
  for (const boundary of boundaries) {
    if (boundary.afterShotIndex >= shotCount - 1) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        `Scene Shot output references unknown boundary ${String(boundary.afterShotIndex)}→${String(boundary.afterShotIndex + 1)}; valid afterShotIndex values are 0 through ${String(shotCount - 2)}.`,
      );
    }
  }
}

function assertCanonicalBoundaries(
  boundaries: SceneShotModelOutput['boundaries'],
  shotCount: number,
): void {
  assertBoundaryIndices(boundaries, shotCount);
  const byIndex = new Map(
    boundaries.map((boundary) => [boundary.afterShotIndex, boundary] as const),
  );
  for (let afterShotIndex = 0; afterShotIndex < shotCount - 1; afterShotIndex += 1) {
    if (!byIndex.has(afterShotIndex)) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        `Full Shot proposal is missing canonical boundary ${String(afterShotIndex)}→${String(afterShotIndex + 1)}.`,
      );
    }
  }
}

function assertContinuityChainReady(
  shots: readonly { readonly continuityIntents: ShotPlanDraft['continuityIntents'] }[],
): void {
  const issues: string[] = [];
  for (let index = 0; index < shots.length - 1; index += 1) {
    const from = new Map(
      shots[index]!.continuityIntents.map((intent) => [intent.dimension, intent] as const),
    );
    const to = new Map(
      shots[index + 1]!.continuityIntents.map((intent) => [intent.dimension, intent] as const),
    );
    const dimensions = [...new Set([...from.keys(), ...to.keys()])].sort();
    for (const dimension of dimensions) {
      const fromIntent = from.get(dimension);
      const toIntent = to.get(dimension);
      const fromValue = fromIntent?.exitState ?? null;
      const toValue = toIntent?.entryState ?? null;
      const edge = `${String(index)}→${String(index + 1)} ${dimension}`;
      if (fromValue === null || toValue === null) {
        issues.push(`${edge} is missing an exit or entry state`);
        continue;
      }
      const equal = normalizeContinuityState(fromValue) === normalizeContinuityState(toValue);
      if (fromIntent?.transition === 'must_change') {
        if (equal) issues.push(`${edge} declares must_change but both states are equal`);
        continue;
      }
      if (fromIntent?.transition === 'unconstrained') {
        continue;
      }
      if (fromIntent?.transition === 'unknown') {
        issues.push(`${edge} has an unknown outgoing transition`);
        continue;
      }
      if (!equal) issues.push(`${edge} must use an exactly matching boundary state`);
    }
  }
  if (issues.length > 0) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Shot continuity chain is not ready (${String(issues.length)} issues): ${issues.slice(0, 8).join('; ')}. For stable continuity, copy the prior Shot exitState exactly into the next Shot entryState and use maintain; for a real change, use must_change with different states; never leave one side missing.`,
    );
  }
}

function normalizeContinuityState(value: string): string {
  return value.trim().replaceAll(/\s+/gu, ' ').toLocaleLowerCase();
}

function sameContinuity(
  left: ShotPlanDraft['continuityIntents'],
  right: ShotPlanDraft['continuityIntents'],
): boolean {
  if (left.length !== right.length) return false;
  const rightByDimension = new Map(right.map((intent) => [intent.dimension, intent] as const));
  return left.every((intent) => {
    const other = rightByDimension.get(intent.dimension);
    return (
      other !== undefined &&
      intent.transition === other.transition &&
      sameContinuityState(intent.entryState, other.entryState) &&
      sameContinuityState(intent.exitState, other.exitState)
    );
  });
}

function sameContinuityState(left: string | null, right: string | null): boolean {
  if (left === null || right === null) return left === right;
  return normalizeContinuityState(left) === normalizeContinuityState(right);
}

function limitText(value: string, maximum: number): string {
  return value.length <= maximum ? value : `${value.slice(0, maximum - 1)}…`;
}

function at<T>(values: readonly T[], selected: number, label: string): T {
  const value = values[selected];
  if (value === undefined) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Scene Shot output references unknown ${label} index ${String(selected)}; valid indices are 0 through ${String(values.length - 1)}.`,
    );
  }
  return value;
}

function requiredMapValue<K, V>(values: ReadonlyMap<K, V>, key: K, label: string): V {
  const value = values.get(key);
  if (value === undefined) {
    throw new ProductionShotError('VALIDATION_ERROR', `${label}缺少必需值。`);
  }
  return value;
}

function requiredValue<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new ProductionShotError('VALIDATION_ERROR', `${label}缺少必需值。`);
  }
  return value;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function constrain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(constrain);
  if (typeof value !== 'object' || value === null) return value;
  const source = value as Readonly<Record<string, unknown>>;
  const result = Object.fromEntries(
    Object.entries(source).map(([name, item]) => [name, constrain(item)]),
  );
  if (source.type === 'string' && source.const === undefined && source.enum === undefined) {
    result.maxLength = Math.min(typeof source.maxLength === 'number' ? source.maxLength : 500, 500);
  }
  if (source.type === 'array') {
    result.maxItems = Math.min(typeof source.maxItems === 'number' ? source.maxItems : 24, 24);
  }
  return result;
}
