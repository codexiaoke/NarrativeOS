import { createHash } from 'node:crypto';

import {
  sceneMediaGenerationHandoffSchema,
  type ContinuityEvaluationReport,
  type DeliveryClassificationVersion,
  type SceneMediaGenerationHandoff,
  type SceneMediaGenerationUnit,
  type ShotPlanVersion,
  type ShotSequenceVersion,
  type StoryboardPanelVersion,
  type StoryboardTimingPlanVersion,
} from '@narrativeos/contracts';
import { compileProductionPrompt, type ProductionPromptSource } from './production-prompt-compiler';

export type ProductionMediaGenerationErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class ProductionMediaGenerationError extends Error {
  public constructor(
    public readonly code: ProductionMediaGenerationErrorCode,
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ProductionMediaGenerationError';
  }
}

type ShotPlanSource = Omit<
  Pick<
    ShotPlanVersion,
    | 'camera'
    | 'capabilityRequirement'
    | 'emotionalTarget'
    | 'lockSet'
    | 'performanceActions'
    | 'purpose'
    | 'shotPlanVersionId'
    | 'sound'
    | 'spatialAnchorIds'
    | 'subjectBindings'
    | 'validationReport'
  >,
  'validationReport'
> & { readonly validationReport: Pick<ShotPlanVersion['validationReport'], 'readiness'> } & Partial<
    Pick<ShotPlanVersion, 'anchors' | 'continuityIntents' | 'upstream'>
  >;
type ShotSequenceSource = Omit<
  Pick<
    ShotSequenceVersion,
    'items' | 'scriptSceneRef' | 'shotSequenceVersionId' | 'validationReport'
  >,
  'validationReport'
> & { readonly validationReport: Pick<ShotSequenceVersion['validationReport'], 'readiness'> };
type StoryboardPanelSource = Pick<
  StoryboardPanelVersion,
  'actionState' | 'caption' | 'framing' | 'panelVersionId' | 'relativeFrame' | 'shotPlanVersionId'
> &
  Partial<Pick<StoryboardPanelVersion, 'artifact'>>;
type StoryboardTimingSource = Pick<
  StoryboardTimingPlanVersion,
  'frameRate' | 'items' | 'scriptSceneRef' | 'shotSequenceVersionId' | 'timingPlanVersionId'
>;
type ContinuityReportSource = Pick<
  ContinuityEvaluationReport,
  'continuityReportVersionId' | 'overallResult' | 'shotSequenceVersionId' | 'timingPlanVersionId'
>;

export interface SceneMediaHandoffCompilerInput {
  readonly creativeContext?: ProductionPromptSource | undefined;
  readonly continuity: {
    readonly currentReport: ContinuityReportSource | null;
  };
  readonly createdAt: string;
  readonly deliveryClassification: Pick<
    DeliveryClassificationVersion,
    'deliveryClassificationVersionId' | 'privacy'
  >;
  readonly ids: {
    readonly generationHandoffId: string;
    readonly generationHandoffVersionId: string;
  };
  readonly parent: SceneMediaGenerationHandoff | null;
  readonly panels: {
    readonly currentTiming: StoryboardTimingSource | null;
    readonly panelVersions: readonly StoryboardPanelSource[];
    readonly state: 'blocked' | 'empty' | 'ready' | 'stale';
  };
  readonly projectId: string;
  readonly reason: string;
  readonly shots: {
    readonly currentSequence: ShotSequenceSource | null;
    readonly planVersions: readonly ShotPlanSource[];
    readonly state: 'blocked' | 'empty' | 'ready' | 'stale';
  };
}

export function compileSceneMediaGenerationHandoff(
  input: SceneMediaHandoffCompilerInput,
): SceneMediaGenerationHandoff {
  const sequence = input.shots.currentSequence;
  const timing = input.panels.currentTiming;
  const report = input.continuity.currentReport;
  const blockers: SceneMediaGenerationHandoff['blockers'][number][] = [];

  if (sequence === null) {
    blockers.push(blocker('MISSING_SHOT_SEQUENCE', '这场戏还没有正式镜头顺序。', 'scene'));
  } else if (sequence.validationReport.readiness !== 'ready') {
    blockers.push(blocker('SHOT_CONTRACT_NOT_READY', '正式镜头顺序还没有通过生成前检查。', 'shot'));
  }
  if (input.shots.state === 'stale' || input.panels.state === 'stale') {
    blockers.push(blocker('UPSTREAM_STALE', '镜头或分镜基于旧版创作内容。', 'scene'));
  }
  if (timing === null || input.panels.panelVersions.length === 0) {
    blockers.push(blocker('MISSING_STORYBOARD', '这场戏还没有采用正式分镜板。', 'storyboard'));
  }
  if (timing === null) {
    blockers.push(blocker('MISSING_TIMING_PLAN', '这场戏还没有正式时间规划。', 'storyboard'));
  }
  if (
    sequence !== null &&
    timing !== null &&
    timing.shotSequenceVersionId !== sequence.shotSequenceVersionId
  ) {
    blockers.push(blocker('UPSTREAM_STALE', '分镜时间规划没有锁定当前镜头顺序。', 'storyboard'));
  }
  if (report === null) {
    blockers.push(
      blocker('MISSING_CONTINUITY_REPORT', '这场戏还没有完成连续性检查。', 'continuity'),
    );
  } else {
    if (
      sequence !== null &&
      timing !== null &&
      (report.shotSequenceVersionId !== sequence.shotSequenceVersionId ||
        report.timingPlanVersionId !== timing.timingPlanVersionId)
    ) {
      blockers.push(blocker('UPSTREAM_STALE', '连续性检查已经落后于当前分镜。', 'continuity'));
    }
    if (report.overallResult === 'fail') {
      blockers.push(blocker('CONTINUITY_FAILED', '连续性检查还有必须修正的问题。', 'continuity'));
    }
    if (report.overallResult === 'unknown') {
      blockers.push(
        blocker('CONTINUITY_UNKNOWN', '连续性信息不完整，暂时不能安全生成。', 'continuity'),
      );
    }
  }

  const planById = new Map(input.shots.planVersions.map((plan) => [plan.shotPlanVersionId, plan]));
  const panelById = new Map(
    input.panels.panelVersions.map((panel) => [panel.panelVersionId, panel]),
  );
  const units: SceneMediaGenerationUnit[] = [];

  if (sequence !== null && timing !== null) {
    for (const [occurrenceIndex, timingItem] of timing.items.entries()) {
      const plan = planById.get(timingItem.shotPlanVersionId);
      const occurrencePanels = timingItem.panelVersionIds.flatMap((panelVersionId) => {
        const panel = panelById.get(panelVersionId);
        return panel === undefined ? [] : [panel];
      });
      if (plan === undefined || plan.validationReport.readiness !== 'ready') {
        blockers.push(
          blocker(
            'SHOT_CONTRACT_NOT_READY',
            `第 ${occurrenceIndex + 1} 个镜头的生成合同还不完整。`,
            'shot',
            timingItem.sequenceItemId,
          ),
        );
        continue;
      }
      if (
        input.deliveryClassification.privacy === 'local-only' &&
        plan.capabilityRequirement.privacy !== 'local_only'
      ) {
        blockers.push(
          blocker(
            'PRIVACY_CONFLICT',
            `第 ${occurrenceIndex + 1} 个镜头没有遵守项目的仅本地生成要求。`,
            'project',
            timingItem.sequenceItemId,
          ),
        );
      }
      if (occurrencePanels.length !== timingItem.panelVersionIds.length) {
        blockers.push(
          blocker(
            'MISSING_STORYBOARD',
            `第 ${occurrenceIndex + 1} 个镜头缺少正式关键画面。`,
            'storyboard',
            timingItem.sequenceItemId,
          ),
        );
        continue;
      }
      const references = generationReferences(plan, input.creativeContext);
      for (const panel of occurrencePanels.toSorted(
        (left, right) => left.relativeFrame - right.relativeFrame,
      )) {
        units.push({
          capabilityRequirement: imageCapability(
            plan.capabilityRequirement,
            input.deliveryClassification.privacy,
          ),
          durationFrames: null,
          frameRate: timing.frameRate,
          intent: semanticIntent(plan, panel),
          kind: 'panel_image',
          panelVersionIds: [panel.panelVersionId],
          referenceRequirement: references,
          sequenceItemId: timingItem.sequenceItemId,
          shotPlanVersionId: plan.shotPlanVersionId,
          unitId: stableUuid(
            `${input.projectId}:${timingItem.sequenceItemId}:panel:${panel.panelVersionId}`,
          ),
        });
      }
      units.push({
        capabilityRequirement: videoCapability(
          plan.capabilityRequirement,
          input.deliveryClassification.privacy,
        ),
        durationFrames: timingItem.durationFrames,
        frameRate: timing.frameRate,
        intent: semanticIntent(plan, occurrencePanels),
        kind: 'shot_video',
        panelVersionIds: occurrencePanels.map((panel) => panel.panelVersionId),
        referenceRequirement: references,
        sequenceItemId: timingItem.sequenceItemId,
        shotPlanVersionId: plan.shotPlanVersionId,
        unitId: stableUuid(`${input.projectId}:${timingItem.sequenceItemId}:video`),
      });
    }
  }

  if (input.creativeContext !== undefined) {
    for (const unit of units) {
      const plan = planById.get(unit.shotPlanVersionId)!;
      unit.textSpecification = compileProductionPrompt({
        scriptSceneId: sequence!.scriptSceneRef.scriptSceneId,
        source: input.creativeContext,
        unit,
        plan,
        panels: unit.panelVersionIds.map((id) => panelById.get(id)!),
      });
    }
  }
  const uniqueBlockers = deduplicateBlockers(blockers);
  const upstream = {
    continuityReportVersionId: report?.continuityReportVersionId ?? null,
    deliveryClassificationVersionId: input.deliveryClassification.deliveryClassificationVersionId,
    shotPlanVersionIds: unique(timing?.items.map((item) => item.shotPlanVersionId) ?? []),
    shotSequenceVersionId: sequence?.shotSequenceVersionId ?? null,
    storyboardPanelVersionIds: unique(timing?.items.flatMap((item) => item.panelVersionIds) ?? []),
    timingPlanVersionId: timing?.timingPlanVersionId ?? null,
  };
  const core = {
    blockers: uniqueBlockers,
    compilerVersion:
      input.creativeContext === undefined
        ? ('nos.scene-media-handoff.compiler:v1' as const)
        : ('nos.scene-media-handoff.compiler:v2' as const),
    projectId: input.projectId,
    readiness: uniqueBlockers.length === 0 ? ('ready' as const) : ('blocked' as const),
    scriptSceneRef:
      sequence?.scriptSceneRef ?? timing?.scriptSceneRef ?? input.parent?.scriptSceneRef,
    units,
    upstream,
  };
  if (core.scriptSceneRef === undefined) {
    throw new Error('A Scene Media Handoff requires a formal Script Scene reference.');
  }
  const contentHash = sha256(core);
  return sceneMediaGenerationHandoffSchema.parse({
    ...core,
    contentHash,
    createdAt: input.createdAt,
    createdBy: 'system',
    generationHandoffId: input.parent?.generationHandoffId ?? input.ids.generationHandoffId,
    generationHandoffVersionId: input.ids.generationHandoffVersionId,
    parentVersionId: input.parent?.generationHandoffVersionId ?? null,
    reason: input.reason,
    version: (input.parent?.version ?? 0) + 1,
  });
}

export function sceneMediaHandoffIntentFingerprint(input: {
  readonly expectedCurrentHandoffVersionId: string | null;
  readonly projectId: string;
  readonly reason: string;
  readonly scriptSceneId: string;
}): string {
  return sha256({
    expectedCurrentHandoffVersionId: input.expectedCurrentHandoffVersionId,
    projectId: input.projectId,
    reason: input.reason.trim(),
    scriptSceneId: input.scriptSceneId,
  });
}

function blocker(
  code: SceneMediaGenerationHandoff['blockers'][number]['code'],
  message: string,
  scope: SceneMediaGenerationHandoff['blockers'][number]['scope'],
  sequenceItemId: string | null = null,
): SceneMediaGenerationHandoff['blockers'][number] {
  return { code, message, scope, sequenceItemId };
}

function generationReferences(
  plan: ShotPlanSource,
  context: ProductionPromptSource | undefined,
): SceneMediaGenerationUnit['referenceRequirement'] {
  const lockedReferenceIds = unique([
    ...plan.lockSet.lockedReferenceIds,
    ...plan.subjectBindings.flatMap((subject) => [
      subject.visualLookVersionId,
      ...(subject.lookBindingVersionId === null ? [] : [subject.lookBindingVersionId]),
    ]),
  ]);
  const requiredKinds: SceneMediaGenerationUnit['referenceRequirement']['requiredKinds'] = [];
  const kinds = plan.subjectBindings.map(
    (subject) =>
      context?.visualBible.looks.find(
        (look) => look.visualLookVersionId === subject.visualLookVersionId,
      )?.kind,
  );
  if (kinds.includes('character') || (context === undefined && plan.subjectBindings.length > 0))
    requiredKinds.push('character_look');
  if (kinds.includes('location') || (context === undefined && plan.spatialAnchorIds.length > 0))
    requiredKinds.push('environment');
  if (kinds.includes('prop')) requiredKinds.push('object');
  return {
    lockedReferenceIds,
    maximumReferenceCount: plan.capabilityRequirement.maximumReferenceCount,
    requiredKinds,
  };
}

function semanticIntent(
  plan: ShotPlanSource,
  panelOrPanels: StoryboardPanelSource | readonly StoryboardPanelSource[],
): SceneMediaGenerationUnit['intent'] {
  const panels = Array.isArray(panelOrPanels) ? panelOrPanels : [panelOrPanels];
  return {
    actionState: panels.map((panel) => panel.actionState).join(' → '),
    cameraIntent: [
      panels.map((panel) => panel.framing.cameraState).join(' → '),
      plan.camera.lensIntent,
      plan.camera.depthOfFieldIntent,
      `机位高度：${plan.camera.cameraHeight}`,
      `画面方向：${plan.camera.screenDirection}`,
    ].join('；'),
    caption: panels.map((panel) => panel.caption).join(' / '),
    emotionalTarget: plan.emotionalTarget,
    performanceActions: plan.performanceActions,
    purpose: plan.purpose,
    soundIntents: plan.sound.silenceRequired
      ? ['保持设计性静默']
      : [plan.sound.ambienceIntent, ...plan.sound.soundIntents],
  };
}

function imageCapability(
  requirement: ShotPlanSource['capabilityRequirement'],
  projectPrivacy: DeliveryClassificationVersion['privacy'],
): SceneMediaGenerationUnit['capabilityRequirement'] {
  return {
    ...requirement,
    controlCapabilities: requirement.controlCapabilities.filter(
      (control) =>
        control !== 'camera_path' && control !== 'end_frame' && control !== 'start_frame',
    ),
    privacy: projectPrivacy === 'local-only' ? 'local_only' : requirement.privacy,
    targetMedia:
      requirement.targetMedia === 'storyboard_image' ? 'storyboard_image' : 'still_image',
  };
}

function videoCapability(
  requirement: ShotPlanSource['capabilityRequirement'],
  projectPrivacy: DeliveryClassificationVersion['privacy'],
): SceneMediaGenerationUnit['capabilityRequirement'] {
  return {
    ...requirement,
    controlCapabilities: requirement.controlCapabilities,
    privacy: projectPrivacy === 'local-only' ? 'local_only' : requirement.privacy,
    targetMedia: 'video',
  };
}

function deduplicateBlockers(
  blockers: readonly SceneMediaGenerationHandoff['blockers'][number][],
): SceneMediaGenerationHandoff['blockers'] {
  const seen = new Set<string>();
  return blockers.filter((item) => {
    const key = `${item.code}:${item.scope}:${item.sequenceItemId ?? ''}:${item.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function stableUuid(value: string): string {
  const digest = createHash('sha256').update(value).digest('hex').slice(0, 32).split('');
  digest[12] = '4';
  digest[16] = ['8', '9', 'a', 'b'][Number.parseInt(digest[16] ?? '0', 16) % 4] ?? '8';
  const compact = digest.join('');
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
}

function sha256(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
