import { ArrowDown, ArrowUp, GitMerge, Scissors, Video } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  DeliveryBriefRelease,
  DirectingKnowledgeCatalog,
  DirectingWorkspace,
  ShotPlanDraft,
  ShotPlanVersion,
  ShotWorkspace,
  VisualBibleWorkspace,
} from '@narrativeos/contracts';

interface ShotWorkspacePanelProps {
  readonly projectId: string;
}

type Phase = 'error' | 'loading' | 'ready' | 'saving';

export function ShotWorkspacePanel({ projectId }: ShotWorkspacePanelProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [directing, setDirecting] = useState<DirectingWorkspace | null>(null);
  const [workspace, setWorkspace] = useState<ShotWorkspace | null>(null);
  const [catalog, setCatalog] = useState<DirectingKnowledgeCatalog | null>(null);
  const [delivery, setDelivery] = useState<DeliveryBriefRelease | null>(null);
  const [visual, setVisual] = useState<VisualBibleWorkspace | null>(null);
  const [selectedSceneId, setSelectedSceneId] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [purpose, setPurpose] = useState('保护本场主要动作、信息与表演转折。');
  const [message, setMessage] = useState('');

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    setMessage('');
    try {
      const [nextDirecting, nextCatalog, deliveries, nextVisual] = await Promise.all([
        window.narrativeOS.production.getDirectingWorkspace({
          projectId,
          scriptSceneId: null,
        }),
        window.narrativeOS.directingKnowledge.getCatalog(),
        window.narrativeOS.projects.getDeliveryBriefs({
          deliveryBriefReleaseId: null,
          projectId,
        }),
        window.narrativeOS.production.getVisualBible({
          projectId,
          visualBibleReleaseId: null,
          visualBibleVersionId: null,
        }),
      ]);
      const sceneId = nextDirecting.scenes[0]?.scene.scriptSceneId ?? '';
      const nextWorkspace = await window.narrativeOS.production.getShotWorkspace({
        projectId,
        scriptSceneId: sceneId === '' ? null : sceneId,
      });
      setDirecting(nextDirecting);
      setCatalog(nextCatalog);
      setDelivery(
        deliveries.items.find(
          (item) => item.deliveryBriefReleaseId === deliveries.currentReleaseId,
        ) ?? null,
      );
      setVisual(nextVisual);
      setSelectedSceneId(sceneId);
      setWorkspace(nextWorkspace);
      setSelectedItemId(nextWorkspace.currentSequence?.items[0]?.sequenceItemId ?? '');
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, [projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const sceneWorkspace = useMemo(
    () => directing?.scenes.find((item) => item.scene.scriptSceneId === selectedSceneId) ?? null,
    [directing, selectedSceneId],
  );
  const currentPlans = useMemo(() => currentShotPlans(workspace?.planVersions ?? []), [workspace]);

  async function selectScene(scriptSceneId: string): Promise<void> {
    setSelectedSceneId(scriptSceneId);
    setPhase('loading');
    try {
      const next = await window.narrativeOS.production.getShotWorkspace({
        projectId,
        scriptSceneId,
      });
      setWorkspace(next);
      setSelectedItemId(next.currentSequence?.items[0]?.sequenceItemId ?? '');
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }

  async function createPlan(): Promise<void> {
    if (
      workspace?.upstream === null ||
      workspace === null ||
      sceneWorkspace === null ||
      catalog === null ||
      delivery === null ||
      visual === null
    ) {
      setMessage('请先完成并发布导演、交付与视觉上游。');
      return;
    }
    const draft = defaultPlanDraft({
      catalog,
      delivery,
      purpose,
      sceneWorkspace,
      upstream: workspace.upstream,
      visual,
    });
    if (draft === null) {
      setMessage('当前场景缺少 Coverage、Staging participant 或已发布 Look。');
      return;
    }
    await perform('ShotPlan v1 已保存。', async () => {
      await window.narrativeOS.production.createShotPlan({
        draft,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '用户在镜头工作台建立镜头生产合同。',
      });
    });
  }

  async function saveSequence(): Promise<void> {
    if (sceneWorkspace === null || currentPlans.length === 0) return;
    const current = workspace?.currentSequence ?? null;
    await perform(
      current === null ? 'ShotSequence v1 已保存。' : 'Sequence 新版本已保存。',
      async () => {
        await window.narrativeOS.production.createShotSequence({
          draft: {
            expectedCurrentVersionId: current?.shotSequenceVersionId ?? null,
            items: currentPlans.map((plan) => ({
              existingSequenceItemId:
                current?.items.find((item) => item.shotPlanVersionId === plan.shotPlanVersionId)
                  ?.sequenceItemId ?? null,
              shotPlanVersionId: plan.shotPlanVersionId,
              targetDurationFrames: plan.timing.targetDurationFrames,
              transitionIn: plan.editorial.transitionIn,
              transitionOut: plan.editorial.transitionOut,
            })),
            scriptSceneRef: {
              scriptSceneId: sceneWorkspace.scene.scriptSceneId,
              version: sceneWorkspace.scene.version,
            },
            shotSequenceId: current?.shotSequenceId ?? crypto.randomUUID(),
          },
          idempotencyKey: crypto.randomUUID(),
          projectId,
          reason:
            current === null ? '建立场景镜头序列。' : '用 current ShotPlan 更新场景镜头序列。',
        });
      },
    );
  }

  async function move(itemId: string, offset: -1 | 1): Promise<void> {
    const sequence = workspace?.currentSequence;
    if (sequence === null || sequence === undefined) return;
    const ids = sequence.items.map((item) => item.sequenceItemId);
    const index = ids.indexOf(itemId);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    await perform('Sequence 顺序新版本已保存。', async () => {
      await window.narrativeOS.production.reorderShotSequence({
        expectedCurrentVersionId: sequence.shotSequenceVersionId,
        idempotencyKey: crypto.randomUUID(),
        orderedSequenceItemIds: ids,
        projectId,
        reason: '用户在镜头树调整 occurrence 顺序。',
        shotSequenceId: sequence.shotSequenceId,
      });
    });
  }

  async function split(): Promise<void> {
    const sequence = workspace?.currentSequence;
    if (sequence === null || sequence === undefined || selectedItemId === '') return;
    const item = sequence.items.find((entry) => entry.sequenceItemId === selectedItemId);
    const source = workspace?.planVersions.find(
      (plan) => plan.shotPlanVersionId === item?.shotPlanVersionId,
    );
    if (item === undefined || source === undefined) return;
    const base = copyPlanAsDraft(source, crypto.randomUUID(), sequence.shotSequenceVersionId);
    await perform('镜头已原子拆分并形成 Sequence 新版本。', async () => {
      await window.narrativeOS.production.splitShot({
        childDrafts: [
          { ...base, purpose: `${source.purpose}（前段）`, shotId: crypto.randomUUID() },
          { ...base, purpose: `${source.purpose}（后段）`, shotId: crypto.randomUUID() },
        ],
        expectedCurrentSequenceVersionId: sequence.shotSequenceVersionId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '用户拆分镜头结构。',
        sourceSequenceItemId: item.sequenceItemId,
      });
    });
  }

  async function merge(): Promise<void> {
    const sequence = workspace?.currentSequence;
    if (sequence === null || sequence === undefined || selectedItemId === '') return;
    const index = sequence.items.findIndex((item) => item.sequenceItemId === selectedItemId);
    const firstItem = sequence.items[index];
    const secondItem = sequence.items[index + 1];
    if (firstItem === undefined || secondItem === undefined) {
      setMessage('请选择一个后面仍有相邻镜头的 occurrence。');
      return;
    }
    const first = workspace?.planVersions.find(
      (plan) => plan.shotPlanVersionId === firstItem.shotPlanVersionId,
    );
    const second = workspace?.planVersions.find(
      (plan) => plan.shotPlanVersionId === secondItem.shotPlanVersionId,
    );
    if (first === undefined || second === undefined) return;
    const mergedDraft = mergePlanDrafts(first, second, sequence.shotSequenceVersionId);
    await perform('相邻镜头已原子合并并形成 Sequence 新版本。', async () => {
      await window.narrativeOS.production.mergeShots({
        expectedCurrentSequenceVersionId: sequence.shotSequenceVersionId,
        idempotencyKey: crypto.randomUUID(),
        mergedDraft,
        projectId,
        reason: '用户合并相邻镜头结构。',
        sourceSequenceItemIds: [firstItem.sequenceItemId, secondItem.sequenceItemId],
      });
    });
  }

  async function perform(success: string, action: () => Promise<void>): Promise<void> {
    setPhase('saving');
    setMessage('');
    try {
      await action();
      const next = await window.narrativeOS.production.getShotWorkspace({
        projectId,
        scriptSceneId: selectedSceneId,
      });
      setWorkspace(next);
      setSelectedItemId(next.currentSequence?.items[0]?.sequenceItemId ?? '');
      setMessage(success);
      setPhase('ready');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '镜头合同保存失败。');
      setPhase('ready');
    }
  }

  if (phase === 'loading')
    return <section className="shot-workspace-panel">正在读取镜头合同。</section>;
  if (phase === 'error' || directing === null || workspace === null) {
    return (
      <section className="shot-workspace-panel" role="alert">
        <p>镜头工作台暂时不可用。</p>
        <button className="secondary-button" onClick={() => void load()} type="button">
          重新加载
        </button>
      </section>
    );
  }

  const sequence = workspace.currentSequence;
  return (
    <section className="shot-workspace-panel" aria-labelledby="shot-workspace-title">
      <div className="section-heading">
        <div>
          <h3 id="shot-workspace-title">镜头合同与顺序</h3>
          <p>Shot、Plan、Sequence 和 occurrence 分离；所有时间使用整数帧。</p>
        </div>
        <span className={`directing-freshness directing-freshness--${workspace.state}`}>
          {shotStateLabel(workspace.state)}
        </span>
      </div>

      <div className="shot-toolbar">
        <label className="create-control">
          <span>场景</span>
          <select
            value={selectedSceneId}
            onChange={(event) => void selectScene(event.target.value)}
          >
            {directing.scenes.map((item) => (
              <option key={item.scene.scriptSceneId} value={item.scene.scriptSceneId}>
                {item.scene.order + 1}. {item.scene.heading}
              </option>
            ))}
          </select>
        </label>
        <label className="create-control shot-purpose-control">
          <span>新镜头戏剧目的</span>
          <input
            maxLength={2_000}
            value={purpose}
            onChange={(event) => setPurpose(event.target.value)}
          />
        </label>
        <button
          className="secondary-button"
          disabled={phase === 'saving'}
          onClick={() => void createPlan()}
          type="button"
        >
          <Video aria-hidden="true" size={15} /> 新增 ShotPlan
        </button>
        <button
          className="primary-button"
          disabled={phase === 'saving' || currentPlans.length === 0}
          onClick={() => void saveSequence()}
          type="button"
        >
          {sequence === null ? '建立 Sequence' : '同步 current Plans'}
        </button>
      </div>

      {workspace.upstream === null ? null : (
        <div className="directing-dependencies" aria-label="镜头确切依赖">
          {Object.entries(workspace.upstream).map(([key, value]) => (
            <span key={key} title={value}>
              {shotDependencyLabel(key)}
            </span>
          ))}
        </div>
      )}

      {sequence === null ? (
        <p className="narrative-empty">尚无 Sequence。先建立至少一个 ready ShotPlan。</p>
      ) : (
        <>
          <div className="shot-sequence-summary">
            <strong>Sequence v{sequence.version}</strong>
            <span>{sequence.items.length} occurrences</span>
            <span>{sequence.totalDurationFrames} 帧</span>
            <span>
              {sequence.frameRate.numerator}/{sequence.frameRate.denominator} fps
            </span>
          </div>
          <div className="shot-sequence-tree">
            {sequence.items.map((item, index) => {
              const plan = workspace.planVersions.find(
                (entry) => entry.shotPlanVersionId === item.shotPlanVersionId,
              );
              return (
                <article
                  data-selected={selectedItemId === item.sequenceItemId}
                  key={item.sequenceItemId}
                >
                  <button
                    className="shot-select"
                    onClick={() => setSelectedItemId(item.sequenceItemId)}
                    type="button"
                  >
                    <strong>{item.productionCode}</strong>
                    <span>{plan?.purpose ?? 'ShotPlan 不可用'}</span>
                    <small>
                      {item.targetDurationFrames} 帧 · Plan v{plan?.version ?? '?'}
                    </small>
                  </button>
                  <div className="shot-order-actions">
                    <button
                      aria-label="上移镜头"
                      disabled={index === 0 || phase === 'saving'}
                      onClick={() => void move(item.sequenceItemId, -1)}
                      type="button"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      aria-label="下移镜头"
                      disabled={index === sequence.items.length - 1 || phase === 'saving'}
                      onClick={() => void move(item.sequenceItemId, 1)}
                      type="button"
                    >
                      <ArrowDown size={14} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="shot-structure-actions">
            <button
              className="secondary-button"
              disabled={selectedItemId === '' || phase === 'saving'}
              onClick={() => void split()}
              type="button"
            >
              <Scissors size={14} />
              拆分选中镜头
            </button>
            <button
              className="secondary-button"
              disabled={selectedItemId === '' || phase === 'saving'}
              onClick={() => void merge()}
              type="button"
            >
              <GitMerge size={14} />
              与下一镜头合并
            </button>
          </div>
        </>
      )}

      {message === '' ? null : (
        <p className="directing-message" role="status">
          {message}
        </p>
      )}
      <div className="directing-history">
        <h4>不可变历史</h4>
        <span>ShotPlan {workspace.planVersions.length}</span>
        <span>Sequence {workspace.sequenceVersions.length}</span>
        <span>Validation {workspace.freshness.readiness}</span>
      </div>
    </section>
  );
}

function defaultPlanDraft(input: {
  readonly catalog: DirectingKnowledgeCatalog;
  readonly delivery: DeliveryBriefRelease;
  readonly purpose: string;
  readonly sceneWorkspace: DirectingWorkspace['scenes'][number];
  readonly upstream: NonNullable<ShotWorkspace['upstream']>;
  readonly visual: VisualBibleWorkspace;
}): ShotPlanDraft | null {
  const coverage = input.sceneWorkspace.coveragePlan;
  const staging = input.sceneWorkspace.stagingPlan;
  const concept = input.catalog.vocabularyRelease.concepts[0]?.conceptId;
  const subjectId = staging?.participants[0]?.storyEntityId;
  const visualVersion = input.visual.versions.find(
    (item) => item.visualBibleVersionId === input.visual.currentVersionId,
  );
  const look = visualVersion?.looks.find((item) => item.storyEntityId === subjectId);
  const binding = visualVersion?.lookBindings.find(
    (item) =>
      item.storyEntityId === subjectId &&
      item.sceneRef.scriptSceneId === input.sceneWorkspace.scene.scriptSceneId,
  );
  const spatial = staging?.spatialAnchors[0]?.spatialAnchorId;
  if (
    coverage === null ||
    staging === null ||
    concept === undefined ||
    subjectId === undefined ||
    look === undefined ||
    spatial === undefined
  )
    return null;
  const output = input.delivery.deliverySpecification;
  const targetFrames = Math.max(
    1,
    Math.round((output.frameRate.numerator / output.frameRate.denominator) * 3),
  );
  const requiredCoverageUnits = coverage.coverageUnits.filter((unit) => unit.required);
  const coverageUnits =
    requiredCoverageUnits.length === 0 ? coverage.coverageUnits : requiredCoverageUnits;
  return {
    alternativeCoverageBoundary: '允许调整景别和构图，但不得改变故事、表演动作或视觉身份。',
    anchors: {
      coverageUnitIds: coverageUnits.map((unit) => unit.coverageUnitId),
      scriptActionBlockIds: unique(coverageUnits.flatMap((unit) => unit.coveredActionBlockIds)),
      scriptBeatIds: unique(coverageUnits.flatMap((unit) => unit.coveredScriptBeatIds)),
      scriptDialogueLineIds: unique(coverageUnits.flatMap((unit) => unit.coveredDialogueLineIds)),
    },
    attentionTargets: [{ targetId: subjectId, targetKind: 'story_entity' }],
    baseSequenceVersionId: null,
    camera: {
      angleConceptId: null,
      axisStrategy: 'preserve',
      cameraHeight: 'eye_level',
      compositionConceptIds: [],
      depthOfFieldIntent: '保持主体与关键动作可读。',
      focusTarget: { targetId: subjectId, targetKind: 'story_entity' },
      lensIntent: '保持自然透视与空间关系。',
      movementConceptIds: [],
      scaleConceptId: concept,
      screenDirection: 'neutral',
    },
    capabilityRequirement: {
      cancellation: 'required',
      controlCapabilities: ['character_reference', 'layout'],
      heightPixels: output.heightPixels,
      maximumReferenceCount: 8,
      privacy:
        input.delivery.deliveryClassification.privacy === 'local-only'
          ? 'local_only'
          : 'cloud_allowed',
      targetMedia: 'video',
      widthPixels: output.widthPixels,
    },
    continuityIntents: [
      {
        dimension: 'action',
        entryState: '动作开始状态已确认。',
        exitState: '动作结束状态已确认。',
        note: '保护动作与剪辑连续性。',
        transition: 'maintain',
      },
    ],
    directorRationale: '镜头服务于 Coverage 中明确的叙事与表演义务。',
    emotionalTarget: '让观众读到场景的主要情绪转折。',
    editorial: {
      cutInMotivation: '叙事动作开始。',
      cutOutMotivation: '信息与反应完成。',
      rhythmRole: 'emphasis',
      transitionIn: 'cut',
      transitionOut: 'cut',
    },
    expectedCurrentVersionId: null,
    eyelines: [
      { fromStoryEntityId: subjectId, targetSpatialAnchorId: spatial, targetStoryEntityId: null },
    ],
    fallbackPolicy: {
      allowedDegradations: ['candidate_count', 'resolution'],
      neverChangeDimensions: ['story', 'blocking', 'look'],
      note: '不得降级故事、调度和视觉身份。',
    },
    lockSet: {
      lockedDimensions: ['story', 'blocking', 'look'],
      lockedReferenceIds: [
        look.visualLookVersionId,
        ...(binding === undefined ? [] : [binding.lookBindingVersionId]),
      ],
    },
    mustCommunicatePropositionIds: input.sceneWorkspace.scene.propositionIds,
    performanceActions: unique(coverageUnits.flatMap((unit) => unit.performanceActions)),
    purpose: input.purpose,
    reviewState: 'approved',
    scriptSceneRef: {
      scriptSceneId: input.sceneWorkspace.scene.scriptSceneId,
      version: input.sceneWorkspace.scene.version,
    },
    shotId: crypto.randomUUID(),
    sound: {
      ambienceIntent: '保持场景环境声和对白可读。',
      audiblePerspective: 'objective',
      dialogueLineIds: unique(coverageUnits.flatMap((unit) => unit.coveredDialogueLineIds)),
      postLapFrames: 0,
      preLapFrames: 0,
      silenceRequired: false,
      soundIntents: ['保护对白与关键动作声。'],
    },
    spatialAnchorIds: staging.spatialAnchors.map((item) => item.spatialAnchorId),
    subjectBindings: [
      {
        lookBindingVersionId: binding?.lookBindingVersionId ?? null,
        role: 'primary',
        storyEntityId: subjectId,
        visualLookVersionId: look.visualLookVersionId,
      },
    ],
    timing: {
      frameRate: output.frameRate,
      handleInFrames: 12,
      handleOutFrames: 12,
      maximumDurationFrames: targetFrames * 2,
      minimumDurationFrames: Math.max(1, Math.floor(targetFrames / 2)),
      targetDurationFrames: targetFrames,
    },
    upstream: input.upstream,
    variationPolicy: {
      allowedDimensions: ['camera', 'composition', 'lighting'],
      candidateCount: 4,
      explorationDirections: ['探索摄影表达，但保持合同锁定项。'],
      forbiddenDimensions: ['story', 'blocking', 'look'],
    },
  };
}

function copyPlanAsDraft(
  plan: ShotPlanVersion,
  shotId: string,
  baseSequenceVersionId: string,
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
  return { ...content, baseSequenceVersionId, expectedCurrentVersionId: null, shotId };
}

function mergePlanDrafts(
  first: ShotPlanVersion,
  second: ShotPlanVersion,
  baseSequenceVersionId: string,
): ShotPlanDraft {
  const draft = copyPlanAsDraft(first, crypto.randomUUID(), baseSequenceVersionId);
  const target = first.timing.targetDurationFrames + second.timing.targetDurationFrames;
  return {
    ...draft,
    anchors: {
      coverageUnitIds: unique([
        ...first.anchors.coverageUnitIds,
        ...second.anchors.coverageUnitIds,
      ]),
      scriptActionBlockIds: unique([
        ...first.anchors.scriptActionBlockIds,
        ...second.anchors.scriptActionBlockIds,
      ]),
      scriptBeatIds: unique([...first.anchors.scriptBeatIds, ...second.anchors.scriptBeatIds]),
      scriptDialogueLineIds: unique([
        ...first.anchors.scriptDialogueLineIds,
        ...second.anchors.scriptDialogueLineIds,
      ]),
    },
    mustCommunicatePropositionIds: unique([
      ...first.mustCommunicatePropositionIds,
      ...second.mustCommunicatePropositionIds,
    ]),
    performanceActions: unique([...first.performanceActions, ...second.performanceActions]),
    purpose: `${first.purpose}；${second.purpose}`,
    sound: {
      ...draft.sound,
      dialogueLineIds: unique([...first.sound.dialogueLineIds, ...second.sound.dialogueLineIds]),
    },
    spatialAnchorIds: unique([...first.spatialAnchorIds, ...second.spatialAnchorIds]),
    subjectBindings: uniqueBy(
      [...first.subjectBindings, ...second.subjectBindings],
      (item) => item.storyEntityId,
    ),
    timing: {
      ...draft.timing,
      maximumDurationFrames:
        first.timing.maximumDurationFrames + second.timing.maximumDurationFrames,
      minimumDurationFrames:
        first.timing.minimumDurationFrames + second.timing.minimumDurationFrames,
      targetDurationFrames: target,
    },
  };
}

function currentShotPlans(plans: readonly ShotPlanVersion[]): readonly ShotPlanVersion[] {
  const current = new Map<string, ShotPlanVersion>();
  for (const plan of plans) {
    const previous = current.get(plan.shotId);
    if (previous === undefined || plan.version > previous.version) current.set(plan.shotId, plan);
  }
  return [...current.values()].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}
function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [key(item), item])).values()];
}
function shotStateLabel(state: ShotWorkspace['state']): string {
  return { blocked: '上游阻断', empty: '待建立', ready: '合同就绪', stale: '需要复核' }[state];
}
function shotDependencyLabel(key: string): string {
  return (
    (
      {
        coveragePlanVersionId: 'Coverage',
        directingProfileVersionId: 'Profile',
        sceneDramaticAnalysisVersionId: 'Analysis',
        stagingPlanVersionId: 'Staging',
        deliveryBriefReleaseId: 'Delivery',
        scriptReleaseId: 'Script',
        visualBibleReleaseId: 'Visual Bible',
        cinematicVocabularyReleaseId: 'Cinematic Vocabulary',
        directingKnowledgeBindingVersionId: 'Knowledge Binding',
        directingRulePackReleaseId: 'RulePack',
      } as Record<string, string>
    )[key] ?? key
  );
}
