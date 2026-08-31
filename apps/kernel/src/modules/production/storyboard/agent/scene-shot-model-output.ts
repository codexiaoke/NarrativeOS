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

const continuityRevisionSchema = z
  .object({
    dimension: continuitySchema.shape.dimension,
    entryState: text(240),
    exitState: text(240),
    transition: continuitySchema.shape.transition,
  })
  .strict();

const shotRevisionSchema = z
  .object({
    continuity: z
      .array(continuityRevisionSchema)
      .max(10)
      .refine(
        (items) => new Set(items.map((item) => item.dimension)).size === items.length,
        'Continuity dimensions must be unique within one Shot change.',
      ),
    shotIndex: index,
    targetDurationFrames: z.number().int().min(1).max(1_000_000).nullable(),
  })
  .strict()
  .refine(
    (value) => value.targetDurationFrames !== null || value.continuity.length > 0,
    'A Shot change must update timing or continuity.',
  );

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
    continuity: z.array(continuitySchema).min(1).max(20),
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
    openQuestions: z.array(text(500)).max(10),
    proposalKind: z.enum(['full', 'revision']),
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
        message: 'A full proposal requires Shots and cannot contain incremental changes.',
      });
    }
    if (
      value.proposalKind === 'revision' &&
      (value.shotChanges.length === 0 || value.shots.length > 0)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'A revision proposal requires Shot changes and cannot repeat full Shots.',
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
  assertRequiredCoverage(output, references.coverageUnits);
  const shots = output.shots.map((shot) => compileShot(shot, references));
  const proposal = sceneShotAgentProposalSchema.parse({
    openQuestions: output.openQuestions,
    sequence: shots.map((shot) => ({
      shotId: shot.shotId,
      targetDurationFrames: shot.timing.targetDurationFrames,
      transitionIn: shot.editorial.transitionIn,
      transitionOut: shot.editorial.transitionOut,
    })),
    shots,
    summary: output.summary,
  });
  assertRequestedTotalDuration(proposal.sequence, references.requestedTotalDurationFrames);
  assertRequestedContinuity(proposal.shots, references.requiredContinuityDimensions);
  assertContinuityChainReady(proposal.shots);
  return proposal;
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
  const changes = new Map(output.shotChanges.map((change) => [change.shotIndex, change] as const));
  const shots = output.shotChanges.map((change) => {
    const current = at(references.currentShots ?? [], change.shotIndex, '现有镜头');
    const revisedContinuity = new Map(
      change.continuity.map((item) => [item.dimension, compileContinuityRevision(item)] as const),
    );
    const continuityIntents = [
      ...current.plan.continuityIntents.map(
        (item) => revisedContinuity.get(item.dimension) ?? item,
      ),
      ...change.continuity
        .filter(
          (item) =>
            !current.plan.continuityIntents.some(
              (currentItem) => currentItem.dimension === item.dimension,
            ),
        )
        .map(compileContinuityRevision),
    ];
    const targetDurationFrames =
      change.targetDurationFrames ?? current.sequenceItem.targetDurationFrames;
    return draftFromPlan(current.plan, {
      baseSequenceVersionId: references.baseShotSequenceVersionId,
      continuityIntents,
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
    sequence: references.currentShots.map((current, shotIndex) => ({
      shotId: current.plan.shotId,
      targetDurationFrames:
        changes.get(shotIndex)?.targetDurationFrames ?? current.sequenceItem.targetDurationFrames,
      transitionIn: current.sequenceItem.transitionIn,
      transitionOut: current.sequenceItem.transitionOut,
    })),
    shots,
    summary: output.summary,
  });
  assertRequestedTotalDuration(proposal.sequence, references.requestedTotalDurationFrames);
  const revisedByShotId = new Map(shots.map((shot) => [shot.shotId, shot] as const));
  const finalShots = references.currentShots.map(
    (current) => revisedByShotId.get(current.plan.shotId) ?? current.plan,
  );
  assertRequestedContinuity(finalShots, references.requiredContinuityDimensions);
  assertContinuityChainReady(finalShots);
  return proposal;
}

function compileContinuityRevision(
  item: z.infer<typeof continuityRevisionSchema>,
): ShotPlanDraft['continuityIntents'][number] {
  return {
    ...item,
    note: limitText(
      `AI 增量修改 ${item.dimension} 连续性：${item.entryState} → ${item.exitState}`,
      500,
    ),
  };
}

export function createSceneShotOutputParameters(): Readonly<Record<string, unknown>> {
  return constrain(z.toJSONSchema(sceneShotModelOutputSchema)) as Readonly<Record<string, unknown>>;
}

function compileShot(
  output: SceneShotModelOutput['shots'][number],
  references: SceneShotReferenceContext,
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
    continuityIntents: output.continuity,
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
      if (fromIntent?.transition === 'must_change' || toIntent?.transition === 'must_change') {
        if (equal) issues.push(`${edge} declares must_change but both states are equal`);
        continue;
      }
      if (fromIntent?.transition === 'unconstrained' && toIntent?.transition === 'unconstrained') {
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
