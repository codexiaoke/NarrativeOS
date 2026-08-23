import { Clapperboard, RotateCcw, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import type {
  DirectingKnowledgeCatalog,
  DirectingSceneOption,
  DirectingWorkspace,
} from '@narrativeos/contracts';

interface DirectingWorkspacePanelProps {
  readonly projectId: string;
}

type Phase = 'error' | 'loading' | 'ready' | 'saving';
const DEFAULT_VISUAL_PRINCIPLE = '让构图和景别服务于人物关系变化。';
const DEFAULT_SOUND_PRINCIPLE = '保留环境声作为空间与情绪线索。';
const DEFAULT_PERFORMANCE_PRINCIPLE = '表演动作必须对应明确目标、阻力与转折。';

export function DirectingWorkspacePanel({ projectId }: DirectingWorkspacePanelProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [workspace, setWorkspace] = useState<DirectingWorkspace | null>(null);
  const [catalog, setCatalog] = useState<DirectingKnowledgeCatalog | null>(null);
  const [selectedSceneId, setSelectedSceneId] = useState('');
  const [selectedConceptIds, setSelectedConceptIds] = useState<readonly string[]>([]);
  const [rhythmStrategy, setRhythmStrategy] = useState('以场景转折组织节奏，保留表演停顿。');
  const [visualPrinciple, setVisualPrinciple] = useState(DEFAULT_VISUAL_PRINCIPLE);
  const [soundPrinciple, setSoundPrinciple] = useState(DEFAULT_SOUND_PRINCIPLE);
  const [performancePrinciple, setPerformancePrinciple] = useState(DEFAULT_PERFORMANCE_PRINCIPLE);
  const [analysisObjective, setAnalysisObjective] = useState('明确本场人物要达成的结果。');
  const [analysisConflict, setAnalysisConflict] = useState('人物目标受到对手或环境阻碍。');
  const [spatialAxis, setSpatialAxis] = useState('以主要人物关系线建立空间轴并保持可读性。');
  const [message, setMessage] = useState('');

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    setMessage('');
    try {
      const [nextWorkspace, nextCatalog] = await Promise.all([
        window.narrativeOS.production.getDirectingWorkspace({
          projectId,
          scriptSceneId: null,
        }),
        window.narrativeOS.directingKnowledge.getCatalog(),
      ]);
      setWorkspace(nextWorkspace);
      setCatalog(nextCatalog);
      setSelectedSceneId((current) =>
        nextWorkspace.scenes.some((item) => item.scene.scriptSceneId === current)
          ? current
          : (nextWorkspace.scenes[0]?.scene.scriptSceneId ?? ''),
      );
      const currentProfile = nextWorkspace.currentProfile;
      setSelectedConceptIds(
        currentProfile?.allowedTechniqueConceptIds ??
          nextCatalog.vocabularyRelease.concepts.slice(0, 1).map((item) => item.conceptId),
      );
      if (currentProfile !== null) {
        setRhythmStrategy(currentProfile.rhythmStrategy);
        setVisualPrinciple(currentProfile.visualPrinciples[0] ?? DEFAULT_VISUAL_PRINCIPLE);
        setSoundPrinciple(currentProfile.soundPrinciples[0] ?? DEFAULT_SOUND_PRINCIPLE);
        setPerformancePrinciple(
          currentProfile.performancePrinciples[0] ?? DEFAULT_PERFORMANCE_PRINCIPLE,
        );
      }
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, [projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const sceneWorkspace = useMemo(
    () => workspace?.scenes.find((item) => item.scene.scriptSceneId === selectedSceneId) ?? null,
    [selectedSceneId, workspace],
  );

  async function saveProfile(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (workspace?.upstream === null || workspace === null) return;
    const upstream = workspace.upstream;
    if (upstream === null) return;
    const characterId = workspace.scenes.flatMap((item) => item.scene.storyEntityIds)[0] ?? null;
    await performSave('导演档案版本已保存。', async () => {
      await window.narrativeOS.production.createDirectingProfile({
        draft: {
          allowedTechniqueConceptIds: [...selectedConceptIds],
          audienceRelationship: 'observational',
          continuityStrategy: 'classical',
          directingProfileId: workspace.currentProfile?.directingProfileId ?? crypto.randomUUID(),
          expectedCurrentVersionId: workspace.currentProfile?.directingProfileVersionId ?? null,
          forbiddenTechniqueConceptIds: [],
          narrativePov: characterId === null ? 'objective' : 'single_character',
          performancePrinciples: [performancePrinciple],
          pointOfViewCharacterIds: characterId === null ? [] : [characterId],
          rhythmStrategy,
          soundPrinciples: [soundPrinciple],
          visualPrinciples: [visualPrinciple],
        },
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: workspace.currentProfile === null ? '建立导演档案。' : '更新导演档案。',
        upstream,
      });
    });
  }

  async function saveAnalysis(): Promise<void> {
    if (workspace?.currentProfile === null || workspace === null || sceneWorkspace === null) return;
    const currentProfile = workspace.currentProfile;
    if (currentProfile === null) return;
    const scene = sceneWorkspace.scene;
    await performSave('逐场戏剧分析版本已保存。', async () => {
      await window.narrativeOS.production.createSceneDramaticAnalysis({
        draft: {
          audienceInformation: scene.propositionIds.map((propositionId) => ({
            intent: 'understand',
            note: '观众在本场结束前理解该信息。',
            propositionId,
          })),
          beatAnalyses: scene.scriptBeatIds.map((scriptBeatId) => ({
            audienceIntent: 'anticipate',
            conflict: analysisConflict,
            objective: analysisObjective,
            performanceActions: ['观察', '判断', '行动'],
            scriptBeatId,
            strategy: '根据阻力调整行动策略。',
            subtext: '人物真实意图通过行动和停顿表达。',
            turningPoint: '当前 Beat 的力量关系发生变化。',
          })),
          conflict: analysisConflict,
          directingProfileVersionId: currentProfile.directingProfileVersionId,
          exitState: '场景结束时人物状态和下一步行动均发生变化。',
          expectedCurrentVersionId:
            sceneWorkspace.dramaticAnalysis?.sceneDramaticAnalysisVersionId ?? null,
          mustPreserve: ['保留全部已分析 Beat 与必需对白。'],
          objective: analysisObjective,
          pointOfViewCharacterIds: [...currentProfile.pointOfViewCharacterIds],
          prohibitedEarlyDisclosurePropositionIds: [],
          requiredDialogueLineIds: scene.dialogueLineIds,
          sceneDramaticAnalysisId:
            sceneWorkspace.dramaticAnalysis?.sceneDramaticAnalysisId ?? crypto.randomUUID(),
          sceneRef: { scriptSceneId: scene.scriptSceneId, version: scene.version },
          valueShift: { from: '进入场景时的状态', to: '离开场景时的新状态' },
        },
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason:
          sceneWorkspace.dramaticAnalysis === null ? '建立逐场戏剧分析。' : '更新逐场戏剧分析。',
      });
    });
  }

  async function saveStaging(): Promise<void> {
    if (
      workspace?.upstream === null ||
      workspace === null ||
      sceneWorkspace?.dramaticAnalysis == null
    )
      return;
    const upstream = workspace.upstream;
    const analysis = sceneWorkspace.dramaticAnalysis;
    if (upstream === null || analysis === null) return;
    const scene = sceneWorkspace.scene;
    const participantId = scene.storyEntityIds[0];
    if (participantId === undefined) return;
    const entryAnchorId = crypto.randomUUID();
    const actionAnchorId = crypto.randomUUID();
    const firstBeatId = scene.scriptBeatIds[0];
    if (firstBeatId === undefined) return;
    await performSave('场面调度版本已保存。', async () => {
      await window.narrativeOS.production.createStagingPlan({
        draft: {
          expectedCurrentVersionId: sceneWorkspace.stagingPlan?.stagingPlanVersionId ?? null,
          movements: scene.actionBlockIds.map((scriptActionBlockId, order) => ({
            description: '人物从入场区移动至主要行动区。',
            fromAnchorId: entryAnchorId,
            interactionEntityId: null,
            movementId: crypto.randomUUID(),
            order,
            scriptActionBlockId,
            scriptBeatId: scene.scriptBeatIds[order] ?? firstBeatId,
            storyEntityId: participantId,
            toAnchorId: actionAnchorId,
          })),
          participants: [
            {
              entryAnchorId,
              exitAnchorId: actionAnchorId,
              finalFacing: 'camera_left',
              initialEyelineTargetEntityId: null,
              initialFacing: 'scene_front',
              storyEntityId: participantId,
            },
          ],
          sceneDramaticAnalysisVersionId: analysis.sceneDramaticAnalysisVersionId,
          spatialAnchors: [
            {
              anchorKind: 'entry',
              label: '入场区',
              spatialAnchorId: entryAnchorId,
              storyEntityId: null,
            },
            {
              anchorKind: 'zone',
              label: '主要行动区',
              spatialAnchorId: actionAnchorId,
              storyEntityId: null,
            },
          ],
          spatialAxis,
          stagingPlanId: sceneWorkspace.stagingPlan?.stagingPlanId ?? crypto.randomUUID(),
        },
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: sceneWorkspace.stagingPlan === null ? '建立场面调度。' : '更新场面调度。',
        visualBibleReleaseId: upstream.visualBibleReleaseId,
      });
    });
  }

  async function saveCoverage(): Promise<void> {
    if (sceneWorkspace?.dramaticAnalysis == null || sceneWorkspace.stagingPlan == null) return;
    const analysis = sceneWorkspace.dramaticAnalysis;
    const staging = sceneWorkspace.stagingPlan;
    const scene = sceneWorkspace.scene;
    await performSave('覆盖计划版本已保存。', async () => {
      await window.narrativeOS.production.createCoveragePlan({
        draft: {
          coveragePlanId: sceneWorkspace.coveragePlan?.coveragePlanId ?? crypto.randomUUID(),
          coverageUnits: [
            {
              alternativeStrategy: '若无法完成 Master，拆分为同轴 Single 并保护全部锚点。',
              continuityProtections: ['action', 'axis', 'eyeline', 'screen_direction'],
              coverageType: 'master',
              coverageUnitId: crypto.randomUUID(),
              coveredActionBlockIds: scene.actionBlockIds,
              coveredDialogueLineIds: scene.dialogueLineIds,
              coveredScriptBeatIds: scene.scriptBeatIds,
              performanceActions: ['保护转折动作和反应时刻'],
              purpose: '保证本场 Beat、动作与对白均有可剪辑覆盖。',
              required: true,
            },
          ],
          editorialRiskNotes: ['删减必需覆盖会破坏信息顺序或动作连续性。'],
          expectedCurrentVersionId: sceneWorkspace.coveragePlan?.coveragePlanVersionId ?? null,
          sceneDramaticAnalysisVersionId: analysis.sceneDramaticAnalysisVersionId,
          stagingPlanVersionId: staging.stagingPlanVersionId,
        },
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: sceneWorkspace.coveragePlan === null ? '建立覆盖计划。' : '更新覆盖计划。',
      });
    });
  }

  async function performSave(successMessage: string, action: () => Promise<void>): Promise<void> {
    setPhase('saving');
    setMessage('');
    try {
      await action();
      await load();
      setMessage(successMessage);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存失败。');
      setPhase('ready');
    }
  }

  if (phase === 'loading') return <p className="narrative-empty">正在读取导演计划版本链。</p>;
  if (phase === 'error' || workspace === null || catalog === null) {
    return (
      <section className="directing-workspace-panel" role="alert">
        <p>导演计划工作台暂时不可用。</p>
        <button className="secondary-button" onClick={() => void load()} type="button">
          <RotateCcw aria-hidden="true" size={14} /> 重新加载
        </button>
      </section>
    );
  }

  return (
    <section className="directing-workspace-panel" aria-labelledby="directing-workspace-title">
      <div className="section-heading">
        <div>
          <h3 id="directing-workspace-title">导演方案与覆盖</h3>
          <p>按确切 Release 建立 Profile → 戏剧分析 → Staging → Coverage。</p>
        </div>
        <span className={`directing-freshness directing-freshness--${workspace.state}`}>
          {workspaceStateLabel(workspace.state)}
        </span>
      </div>

      {workspace.upstream === null ? (
        <div className="narrative-boundary" role="note">
          <ShieldCheck aria-hidden="true" size={18} />
          <div>
            <strong>上游 Release 尚未锁定</strong>
            <p>请先发布匹配的 Delivery、Script 与 Visual Bible，并绑定导演知识版本。</p>
          </div>
        </div>
      ) : (
        <>
          <div className="directing-dependencies" aria-label="导演档案确切依赖">
            {Object.entries(workspace.upstream).map(([label, value]) => (
              <span key={label} title={value}>
                {dependencyLabel(label)} · {value.slice(0, 8)}
              </span>
            ))}
          </div>

          <form
            className="narrative-form directing-profile-form"
            onSubmit={(event) => void saveProfile(event)}
          >
            <div className="section-heading narrative-form__heading">
              <h4>项目导演档案</h4>
              <span>
                {workspace.currentProfile === null
                  ? '尚未建立'
                  : `v${workspace.currentProfile.version}`}
              </span>
            </div>
            <label className="create-control narrative-control--wide">
              <span>节奏策略</span>
              <textarea
                value={rhythmStrategy}
                onChange={(event) => setRhythmStrategy(event.target.value)}
              />
            </label>
            <label className="create-control">
              <span>表演原则</span>
              <textarea
                value={performancePrinciple}
                onChange={(event) => setPerformancePrinciple(event.target.value)}
              />
            </label>
            <label className="create-control">
              <span>视觉原则</span>
              <textarea
                value={visualPrinciple}
                onChange={(event) => setVisualPrinciple(event.target.value)}
              />
            </label>
            <label className="create-control">
              <span>声音原则</span>
              <textarea
                value={soundPrinciple}
                onChange={(event) => setSoundPrinciple(event.target.value)}
              />
            </label>
            <fieldset className="directing-concepts">
              <legend>允许使用的电影语言概念</legend>
              {catalog.vocabularyRelease.concepts.slice(0, 8).map((concept) => (
                <label key={concept.conceptId}>
                  <input
                    checked={selectedConceptIds.includes(concept.conceptId)}
                    onChange={() =>
                      setSelectedConceptIds(toggle(selectedConceptIds, concept.conceptId))
                    }
                    type="checkbox"
                  />
                  {concept.prefLabels.find((label) => label.locale === 'zh-CN')?.value ??
                    concept.prefLabels[0]?.value ??
                    concept.conceptId}
                </label>
              ))}
            </fieldset>
            <div className="narrative-form__actions">
              <button className="primary-button" disabled={phase === 'saving'} type="submit">
                保存 Profile 版本
              </button>
            </div>
          </form>

          {workspace.currentProfile === null ? null : (
            <ScenePlanEditor
              analysisConflict={analysisConflict}
              analysisObjective={analysisObjective}
              disabled={phase === 'saving'}
              onAnalysisConflict={setAnalysisConflict}
              onAnalysisObjective={setAnalysisObjective}
              onSaveAnalysis={() => void saveAnalysis()}
              onSaveCoverage={() => void saveCoverage()}
              onSaveStaging={() => void saveStaging()}
              onSelectScene={setSelectedSceneId}
              onSpatialAxis={setSpatialAxis}
              scene={sceneWorkspace?.scene ?? null}
              sceneWorkspace={sceneWorkspace}
              selectedSceneId={selectedSceneId}
              spatialAxis={spatialAxis}
              workspace={workspace}
            />
          )}
        </>
      )}

      {message === '' ? null : (
        <p className="directing-message" role="status">
          {message}
        </p>
      )}

      <div className="directing-history">
        <h4>不可变版本历史</h4>
        <span>Profile {workspace.profileVersions.length}</span>
        <span>Analysis {workspace.dramaticAnalysisVersions.length}</span>
        <span>Staging {workspace.stagingPlanVersions.length}</span>
        <span>Coverage {workspace.coveragePlanVersions.length}</span>
      </div>
    </section>
  );
}

function ScenePlanEditor(props: {
  readonly analysisConflict: string;
  readonly analysisObjective: string;
  readonly disabled: boolean;
  readonly onAnalysisConflict: (value: string) => void;
  readonly onAnalysisObjective: (value: string) => void;
  readonly onSaveAnalysis: () => void;
  readonly onSaveCoverage: () => void;
  readonly onSaveStaging: () => void;
  readonly onSelectScene: (value: string) => void;
  readonly onSpatialAxis: (value: string) => void;
  readonly scene: DirectingSceneOption | null;
  readonly sceneWorkspace: DirectingWorkspace['scenes'][number] | null;
  readonly selectedSceneId: string;
  readonly spatialAxis: string;
  readonly workspace: DirectingWorkspace;
}) {
  const { scene, sceneWorkspace } = props;
  return (
    <div className="directing-scene-editor">
      <label className="create-control">
        <span>当前场景</span>
        <select
          value={props.selectedSceneId}
          onChange={(event) => props.onSelectScene(event.target.value)}
        >
          {props.workspace.scenes.map((item) => (
            <option key={item.scene.scriptSceneId} value={item.scene.scriptSceneId}>
              {item.scene.order + 1}. {item.scene.heading}
            </option>
          ))}
        </select>
      </label>
      {scene === null || sceneWorkspace === null ? (
        <p className="narrative-empty">当前 Release 没有可编辑场景。</p>
      ) : (
        <>
          <div className="directing-anchor-summary">
            <span>{scene.scriptBeatIds.length} Beats</span>
            <span>{scene.actionBlockIds.length} Actions</span>
            <span>{scene.dialogueLineIds.length} Dialogues</span>
            <span>{scene.storyEntityIds.length} Entities</span>
            <span>Scene v{scene.version}</span>
          </div>
          <div className="directing-layer-grid">
            <article>
              <Clapperboard aria-hidden="true" size={18} />
              <h4>1. 戏剧分析</h4>
              <small>{versionLabel(sceneWorkspace.dramaticAnalysis?.version)}</small>
              <label className="create-control">
                <span>场景目标</span>
                <textarea
                  value={props.analysisObjective}
                  onChange={(event) => props.onAnalysisObjective(event.target.value)}
                />
              </label>
              <label className="create-control">
                <span>核心冲突</span>
                <textarea
                  value={props.analysisConflict}
                  onChange={(event) => props.onAnalysisConflict(event.target.value)}
                />
              </label>
              <button
                className="secondary-button"
                disabled={props.disabled}
                onClick={props.onSaveAnalysis}
                type="button"
              >
                保存 Analysis 版本
              </button>
            </article>
            <article>
              <Clapperboard aria-hidden="true" size={18} />
              <h4>2. 场面调度</h4>
              <small>{versionLabel(sceneWorkspace.stagingPlan?.version)}</small>
              <label className="create-control">
                <span>空间轴与调度原则</span>
                <textarea
                  value={props.spatialAxis}
                  onChange={(event) => props.onSpatialAxis(event.target.value)}
                />
              </label>
              {scene.storyEntityIds.length === 0 ? <p>场景没有可调度的 Story Entity。</p> : null}
              <button
                className="secondary-button"
                disabled={
                  props.disabled ||
                  sceneWorkspace.dramaticAnalysis === null ||
                  scene.storyEntityIds.length === 0
                }
                onClick={props.onSaveStaging}
                type="button"
              >
                保存 Staging 版本
              </button>
            </article>
            <article>
              <Clapperboard aria-hidden="true" size={18} />
              <h4>3. 覆盖计划</h4>
              <small>{versionLabel(sceneWorkspace.coveragePlan?.version)}</small>
              <p>显式保护当前 Scene 的全部 Beat、Action 和 Dialogue 锚点，不产生镜头。</p>
              <button
                className="secondary-button"
                disabled={
                  props.disabled ||
                  sceneWorkspace.dramaticAnalysis === null ||
                  sceneWorkspace.stagingPlan === null
                }
                onClick={props.onSaveCoverage}
                type="button"
              >
                保存 Coverage 版本
              </button>
            </article>
          </div>
        </>
      )}
    </div>
  );
}

function toggle(values: readonly string[], value: string): readonly string[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

function versionLabel(version: number | undefined): string {
  return version === undefined ? '尚未建立' : `当前 v${version}`;
}

function workspaceStateLabel(state: DirectingWorkspace['state']): string {
  return { blocked: '上游未就绪', empty: '待建立', ready: '新鲜', stale: '需复核' }[state];
}

function dependencyLabel(value: string): string {
  return (
    {
      cinematicVocabularyReleaseId: '电影词汇',
      deliveryBriefReleaseId: '交付',
      directingKnowledgeBindingVersionId: '知识绑定',
      directingRulePackReleaseId: '规则包',
      scriptReleaseId: '剧本',
      visualBibleReleaseId: '视觉圣经',
    }[value] ?? value
  );
}
