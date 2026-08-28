import {
  ArrowLeft,
  CircleAlert,
  FilePenLine,
  ListVideo,
  Play,
  Plus,
  RefreshCcw,
  Search,
  Send,
  Sparkles,
  Square,
  Stethoscope,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import type {
  StoryFinalizationWorkspace,
  PlotPlanVersion,
  StoryPlotStageAgentWorkspace,
  ScreenplayAgentWorkspace,
  NarrativeOntologySnapshot,
  StoryEntityVersion,
  StructuredScriptDraft,
  StructuredScriptAnalysis,
  StructuredScriptCollection,
  StructuredScriptVersion,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import {
  resolveGlobalTextModel,
  storyAgentRunFailureMessage,
  storyCandidateAdoptionFailureMessage,
  useGlobalTextModel,
} from './global-text-model';
import {
  WorkbenchAssistantDock,
  WorkbenchPanelBackdrop,
  WorkbenchPanelToggle,
} from './workbench-layout';
import { isCompactOutlineViewport, useWorkbenchLayout } from './use-workbench-layout';

interface ScreenplayWorkspaceProps {
  readonly cloudAllowed?: boolean;
  readonly projectId: string;
}

type LoadPhase = 'error' | 'loading' | 'ready';

const performanceLabels = {
  breath: '呼吸',
  hesitation: '迟疑',
  nonverbal_vocalization: '非语言发声',
  pause: '停顿',
  reaction: '反应',
  silence: '静默',
} as const;

const interactionLabels = {
  chorus: '合说',
  interruption: '打断',
  neutral_overlap: '重叠',
} as const;

export function ScreenplayWorkspace({ cloudAllowed = false, projectId }: ScreenplayWorkspaceProps) {
  const { assistantOpen, outlineOpen, setAssistantOpen, setOutlineOpen } = useWorkbenchLayout({
    projectId,
    workbench: 'screenplay',
  });
  const [phase, setPhase] = useState<LoadPhase>('loading');
  const [collection, setCollection] = useState<StructuredScriptCollection | null>(null);
  const [selectedEpisodeContractId, setSelectedEpisodeContractId] = useState<string | null>(null);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [sceneSearch, setSceneSearch] = useState('');
  const [worldState, setWorldState] = useState<WorldStateSnapshot | null>(null);
  const [ontology, setOntology] = useState<NarrativeOntologySnapshot | null>(null);
  const [inspectedCharacterId, setInspectedCharacterId] = useState<string | null>(null);
  const [selectedDialogueLineId, setSelectedDialogueLineId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<StructuredScriptAnalysis | null>(null);
  const [analysisPhase, setAnalysisPhase] = useState<'error' | 'idle' | 'working'>('idle');
  const [finalization, setFinalization] = useState<StoryFinalizationWorkspace | null>(null);
  const [agentWorkspace, setAgentWorkspace] = useState<ScreenplayAgentWorkspace | null>(null);
  const [episodePlanWorkspace, setEpisodePlanWorkspace] =
    useState<StoryPlotStageAgentWorkspace | null>(null);
  const [scenePlanWorkspace, setScenePlanWorkspace] = useState<StoryPlotStageAgentWorkspace | null>(
    null,
  );
  const [episodePlannerOpen, setEpisodePlannerOpen] = useState(false);
  const [episodeTarget, setEpisodeTarget] = useState('');
  const [planningBusy, setPlanningBusy] = useState(false);
  const [planningError, setPlanningError] = useState<string | null>(null);
  const [agentInput, setAgentInput] = useState('');
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const { configuration, loadError: modelLoadError } = useGlobalTextModel();

  const loadEpisodeContent = useCallback(
    async (workspace: ScreenplayAgentWorkspace): Promise<void> => {
      const episode = workspace.episodes.find(
        (candidate) => candidate.episodeContractId === workspace.episodeContractId,
      );
      setSelectedEpisodeContractId(workspace.episodeContractId);
      setSelectedSceneId(null);
      setSelectedDialogueLineId(null);
      setInspectedCharacterId(null);
      setAnalysis(null);
      setWorldState(null);
      setOntology(null);
      if (episode?.narrativeRealizationId === null || episode === undefined) {
        setCollection({ items: [], projectId, state: 'empty' });
        return;
      }
      const nextCollection = await window.narrativeOS.narrative.getStructuredScript({
        narrativeRealizationId: episode.narrativeRealizationId,
        projectId,
        structuredScriptVersionId: null,
      });
      const nextScript = nextCollection.items[0] ?? null;
      setCollection(nextCollection);
      setSelectedSceneId(firstScene(nextScript)?.scriptSceneId ?? null);
      if (nextScript === null) return;
      const [nextWorldState, nextOntology] = await Promise.all([
        window.narrativeOS.narrative
          .getWorldState({
            branchId: nextScript.branchId,
            canonScopeId: nextScript.canonScopeId,
            entityIds: [],
            projectId,
            realityFrameId: nextScript.realityFrameId,
            reviewScope: 'accepted',
            storyBaselineId: nextScript.storyBaseline.storyBaselineId,
            worldOrdinal: 0,
          })
          .catch(() => null),
        window.narrativeOS.narrative.getOntology(projectId).catch(() => null),
      ]);
      setWorldState(nextWorldState);
      setOntology(nextOntology);
    },
    [projectId],
  );

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    setAnalysis(null);
    setAnalysisPhase('idle');
    setWorldState(null);
    setOntology(null);
    setInspectedCharacterId(null);
    setSelectedDialogueLineId(null);
    setFinalization(null);
    setAgentWorkspace(null);
    setEpisodePlanWorkspace(null);
    setScenePlanWorkspace(null);
    setSelectedEpisodeContractId(null);

    try {
      const overview = await window.narrativeOS.narrative.getOverview(projectId);
      if (overview === null) {
        setCollection({ items: [], projectId, state: 'empty' });
        setSelectedSceneId(null);
        setPhase('ready');
        return;
      }

      const [nextFinalization, nextAgentWorkspace, nextEpisodePlan, nextScenePlan] =
        await Promise.all([
          window.narrativeOS.narrative.getStoryFinalizationWorkspace(projectId),
          window.narrativeOS.narrative.getScreenplayAgentWorkspace(projectId),
          window.narrativeOS.narrative
            .getStoryPlotStageAgentWorkspace(projectId, 'plot_structure')
            .catch(() => null),
          window.narrativeOS.narrative
            .getStoryPlotStageAgentWorkspace(projectId, 'scene_planning')
            .catch(() => null),
        ]);
      setFinalization(nextFinalization);
      setAgentWorkspace(nextAgentWorkspace);
      setEpisodePlanWorkspace(nextEpisodePlan);
      setScenePlanWorkspace(nextScenePlan);
      await loadEpisodeContent(nextAgentWorkspace);

      setPhase('ready');
    } catch {
      setCollection(null);
      setSelectedSceneId(null);
      setPhase('error');
    }
  }, [loadEpisodeContent, projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  useEffect(() => {
    const run = agentWorkspace?.activeRun;
    const batch = agentWorkspace?.generationBatch;
    const runActive = run?.status === 'prepared' || run?.status === 'running';
    const batchActive = batch?.status === 'queued' || batch?.status === 'running';
    if (!runActive && !batchActive) return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getScreenplayAgentWorkspace(projectId, selectedEpisodeContractId)
        .then(setAgentWorkspace)
        .catch(() => setAgentError('无法刷新 AI 运行状态，请稍后重试。'));
    }, 800);
    return () => window.clearInterval(timer);
  }, [
    agentWorkspace?.activeRun,
    agentWorkspace?.generationBatch,
    projectId,
    selectedEpisodeContractId,
  ]);

  useEffect(() => {
    const run = episodePlanWorkspace?.activeRun;
    if (run?.status !== 'prepared' && run?.status !== 'running') return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getStoryPlotStageAgentWorkspace(projectId, 'plot_structure')
        .then(setEpisodePlanWorkspace)
        .catch(() => setPlanningError('无法刷新分集规划状态，请稍后重试。'));
    }, 800);
    return () => window.clearInterval(timer);
  }, [episodePlanWorkspace?.activeRun, projectId]);

  useEffect(() => {
    const run = scenePlanWorkspace?.activeRun;
    if (run?.status !== 'prepared' && run?.status !== 'running') return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getStoryPlotStageAgentWorkspace(projectId, 'scene_planning')
        .then(setScenePlanWorkspace)
        .catch(() => setPlanningError('无法刷新场景规划状态，请稍后重试。'));
    }, 800);
    return () => window.clearInterval(timer);
  }, [projectId, scenePlanWorkspace?.activeRun]);

  const script = collection?.items[0] ?? null;
  const scenes = useMemo(
    () =>
      script === null ? [] : [...script.scenes].sort((left, right) => left.order - right.order),
    [script],
  );
  const filteredScenes = useMemo(() => {
    const query = sceneSearch.trim().toLocaleLowerCase('zh-CN');
    if (query.length === 0) return scenes;
    return scenes.filter(
      (scene) =>
        scene.heading.toLocaleLowerCase('zh-CN').includes(query) ||
        scene.summary.toLocaleLowerCase('zh-CN').includes(query),
    );
  }, [sceneSearch, scenes]);
  const selectedScene =
    scenes.find((scene) => scene.scriptSceneId === selectedSceneId) ?? scenes[0] ?? null;
  const speakerNames = useMemo(
    () =>
      new Map(
        worldState?.entities.map((entity) => [entity.storyEntityId, entity.displayName]) ?? [],
      ),
    [worldState],
  );
  const inspectedCharacter =
    worldState?.entities.find((entity) => entity.storyEntityId === inspectedCharacterId) ?? null;
  const selectedDialogueLine =
    script?.dialogueLines.find((line) => line.dialogueLineId === selectedDialogueLineId) ?? null;
  const agentContext = buildAgentContext(
    selectedScene,
    inspectedCharacter,
    selectedDialogueLine,
    speakerNames,
  );
  const episodes = agentWorkspace?.episodes ?? [];
  const selectedEpisode = episodes.find(
    (episode) => episode.episodeContractId === selectedEpisodeContractId,
  );
  const remainingEpisodeCount = episodes.filter(
    (episode) => episode.state === 'planned' && episode.sceneContractIds.length > 0,
  ).length;
  const generationBatch = agentWorkspace?.generationBatch ?? null;
  const quickActions = screenplayQuickActions(inspectedCharacter, selectedDialogueLine);
  const episodeExpansionCandidate = episodeExpansionCandidateFrom(episodePlanWorkspace);
  const focusedSceneCandidate = focusedSceneCandidateFrom(
    scenePlanWorkspace,
    selectedEpisodeContractId,
  );
  const episodePlanningRunning = isPlotStageRunActive(episodePlanWorkspace);
  const scenePlanningRunning = isPlotStageRunActive(scenePlanWorkspace);

  async function selectEpisode(episodeContractId: string): Promise<void> {
    if (episodeContractId === selectedEpisodeContractId) return;
    setAgentError(null);
    try {
      const workspace = await window.narrativeOS.narrative.getScreenplayAgentWorkspace(
        projectId,
        episodeContractId,
      );
      setAgentWorkspace(workspace);
      await loadEpisodeContent(workspace);
      if (isCompactOutlineViewport()) setOutlineOpen(false);
    } catch {
      setAgentError('无法打开这一集，请稍后重试。');
    }
  }

  function openEpisodePlanner(): void {
    setPlanningError(null);
    setEpisodeTarget(String(Math.min(1_000, Math.max(episodes.length + 1, episodes.length + 4))));
    setEpisodePlannerOpen(true);
  }

  async function startEpisodeExpansion(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const targetEpisodeCount = Number(episodeTarget);
    if (
      !Number.isInteger(targetEpisodeCount) ||
      targetEpisodeCount <= episodes.length ||
      targetEpisodeCount > 1_000 ||
      planningBusy
    ) {
      setPlanningError(`目标集数必须是 ${episodes.length + 1} 到 1000 之间的整数。`);
      return;
    }
    const resolution = resolveGlobalTextModel(configuration, cloudAllowed);
    if (!resolution.ok) {
      setPlanningError(resolution.message);
      return;
    }
    setPlanningBusy(true);
    setPlanningError(null);
    try {
      setEpisodePlanWorkspace(
        await window.narrativeOS.narrative.startStoryPlotStageAgentRun({
          idempotencyKey: crypto.randomUUID(),
          instruction: `把作品从当前 ${episodes.length} 集扩展到 ${targetEpisodeCount} 集。保持既有分集不变，只规划下一小批连续分集；每集给出标题、梗概、开场吸引点和结尾推动力。`,
          intent: { kind: 'expand_episodes', targetEpisodeCount },
          projectId,
          provider: resolution.provider,
          stageId: 'plot_structure',
        }),
      );
    } catch (error) {
      setPlanningError(storyAgentRunFailureMessage(error, configuration?.settings));
    } finally {
      setPlanningBusy(false);
    }
  }

  async function reviewEpisodeExpansion(operation: 'adopt' | 'reject'): Promise<void> {
    const candidate = episodeExpansionCandidate;
    if (candidate === null || planningBusy) return;
    setPlanningBusy(true);
    setPlanningError(null);
    try {
      if (operation === 'reject') {
        setEpisodePlanWorkspace(
          await window.narrativeOS.narrative.rejectStoryPlotStageAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
            stageId: 'plot_structure',
          }),
        );
        return;
      }
      const result = await window.narrativeOS.narrative.adoptStoryPlotStageAgentCandidate({
        candidateId: candidate.candidateId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        stageId: 'plot_structure',
      });
      setEpisodePlanWorkspace(result.workspace);
      await refreshAfterPlotAdoption(result.plotPlan, false);
    } catch (error) {
      setPlanningError(storyCandidateAdoptionFailureMessage(error));
    } finally {
      setPlanningBusy(false);
    }
  }

  async function startFocusedScenePlanning(): Promise<void> {
    if (selectedEpisode === undefined || planningBusy) return;
    const resolution = resolveGlobalTextModel(configuration, cloudAllowed);
    if (!resolution.ok) {
      setPlanningError(resolution.message);
      return;
    }
    setPlanningBusy(true);
    setPlanningError(null);
    try {
      setScenePlanWorkspace(
        await window.narrativeOS.narrative.startStoryPlotStageAgentRun({
          idempotencyKey: crypto.randomUUID(),
          instruction: `为第 ${selectedEpisode.episodeNumber} 集「${selectedEpisode.title}」规划${selectedEpisode.sceneContractIds.length === 0 ? '第一场' : '下一场'}。承接本集开场与结尾钩子，只提交一场可评审的场景、节拍和场景化剧情。`,
          intent: {
            episodeContractId: selectedEpisode.episodeContractId,
            kind: 'plan_episode_scene',
          },
          projectId,
          provider: resolution.provider,
          stageId: 'scene_planning',
        }),
      );
    } catch (error) {
      setPlanningError(storyAgentRunFailureMessage(error, configuration?.settings));
    } finally {
      setPlanningBusy(false);
    }
  }

  async function reviewFocusedScenePlanning(operation: 'adopt' | 'reject'): Promise<void> {
    const candidate = focusedSceneCandidate;
    if (candidate === null || planningBusy) return;
    setPlanningBusy(true);
    setPlanningError(null);
    try {
      if (operation === 'reject') {
        setScenePlanWorkspace(
          await window.narrativeOS.narrative.rejectStoryPlotStageAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
            stageId: 'scene_planning',
          }),
        );
        return;
      }
      const result = await window.narrativeOS.narrative.adoptStoryPlotStageAgentCandidate({
        candidateId: candidate.candidateId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        stageId: 'scene_planning',
      });
      setScenePlanWorkspace(result.workspace);
      await refreshAfterPlotAdoption(result.plotPlan, true);
    } catch (error) {
      setPlanningError(storyAgentRunFailureMessage(error, configuration?.settings));
    } finally {
      setPlanningBusy(false);
    }
  }

  async function refreshAfterPlotAdoption(
    plotPlan: PlotPlanVersion,
    updateHandoff: boolean,
  ): Promise<void> {
    let warning: string | null = null;
    try {
      const nextAgentWorkspace = await window.narrativeOS.narrative.getScreenplayAgentWorkspace(
        projectId,
        selectedEpisodeContractId,
      );
      setAgentWorkspace(nextAgentWorkspace);
      await loadEpisodeContent(nextAgentWorkspace);
    } catch {
      warning = '规划已采用，但剧本工作台刷新失败。请重新打开剧本工作台。';
    }

    if (!updateHandoff) {
      setPlanningError(warning);
      return;
    }

    const previousFinalization = await window.narrativeOS.narrative
      .getStoryFinalizationWorkspace(projectId)
      .catch(() => finalization);
    try {
      const report = await window.narrativeOS.narrative.runStoryValidation({
        expectedCurrentValidationReportVersionId:
          previousFinalization?.currentReport?.validationReportVersionId ?? null,
        expectedPlotPlanVersionId: plotPlan.plotPlanVersionId,
        expectedStoryBaselineId: plotPlan.storyBaseline.storyBaselineId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '采用分集或场景规划后，更新剧本工作台的确定性验证。',
      });
      if (report.status === 'passing') {
        await window.narrativeOS.narrative.createScriptHandoff({
          expectedCurrentScriptHandoffVersionId:
            previousFinalization?.currentHandoff?.scriptHandoffVersionId ?? null,
          expectedPlotPlanVersionId: plotPlan.plotPlanVersionId,
          expectedStoryBaselineId: plotPlan.storyBaseline.storyBaselineId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          reason: '用户采用分集或场景规划后，更新剧本创作交接。',
          validationReportVersionId: report.validationReportVersionId,
        });
      } else {
        warning = '规划已采用，但故事检查发现阻塞问题。请到故事工作台处理后再生成剧本。';
      }
    } catch {
      warning ??= '规划已采用，但自动故事检查与剧本交接未更新。请到故事工作台完成检查。';
    }
    const nextFinalization = await window.narrativeOS.narrative
      .getStoryFinalizationWorkspace(projectId)
      .catch(() => null);
    if (nextFinalization !== null) setFinalization(nextFinalization);
    setPlanningError(warning);
  }

  function prepareAgentInstruction(instruction: string): void {
    setAgentInput(instruction);
    setAssistantOpen(true);
  }

  async function startBackgroundGeneration(): Promise<void> {
    if (agentBusy || remainingEpisodeCount === 0) return;
    const resolution = resolveGlobalTextModel(configuration, cloudAllowed);
    if (!resolution.ok) {
      setAgentError(resolution.message);
      return;
    }
    setAgentBusy(true);
    setAgentError(null);
    try {
      setAgentWorkspace(
        await window.narrativeOS.narrative.startScreenplayGenerationBatch({
          episodeContractIds: [],
          idempotencyKey: crypto.randomUUID(),
          instruction:
            '依照已经确认的故事、人物世界、剧情计划与每集场景契约，逐集完成正式剧本候选。保持人物声音一致、场景可拍、对白自然，并保留每集开场吸引力与结尾推动力。',
          projectId,
          provider: resolution.provider,
        }),
      );
    } catch (error) {
      setAgentError(storyAgentRunFailureMessage(error, configuration?.settings));
    } finally {
      setAgentBusy(false);
    }
  }

  async function cancelBackgroundGeneration(): Promise<void> {
    if (generationBatch === null || agentBusy) return;
    setAgentBusy(true);
    setAgentError(null);
    try {
      setAgentWorkspace(
        await window.narrativeOS.narrative.cancelScreenplayGenerationBatch({
          batchId: generationBatch.batchId,
          projectId,
        }),
      );
    } catch (error) {
      setAgentError(storyAgentRunFailureMessage(error, configuration?.settings));
    } finally {
      setAgentBusy(false);
    }
  }

  async function retryGenerationEntry(entryId: string): Promise<void> {
    if (agentBusy) return;
    setAgentBusy(true);
    setAgentError(null);
    try {
      setAgentWorkspace(
        await window.narrativeOS.narrative.retryScreenplayGenerationEntry({
          entryId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
        }),
      );
    } catch (error) {
      setAgentError(storyAgentRunFailureMessage(error, configuration?.settings));
    } finally {
      setAgentBusy(false);
    }
  }

  async function runDiagnostics(): Promise<void> {
    if (script === null) return;
    setAnalysisPhase('working');
    try {
      setAnalysis(
        await window.narrativeOS.narrative.analyzeStructuredScript({
          projectId,
          structuredScriptVersionId: script.structuredScriptVersionId,
        }),
      );
      setAnalysisPhase('idle');
    } catch {
      setAnalysisPhase('error');
    }
  }

  async function sendToAgent(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const userInstruction = agentInput.trim();
    if (userInstruction.length === 0 || agentBusy) return;
    const episodeContractId = agentWorkspace?.episodeContractId;
    if (episodeContractId === null || episodeContractId === undefined) {
      setAgentError('当前还没有可创作的分集，请先完成剧情分集规划。');
      return;
    }
    const resolution = resolveGlobalTextModel(configuration, cloudAllowed);
    if (!resolution.ok) {
      setAgentError(resolution.message);
      return;
    }
    setAgentBusy(true);
    setAgentError(null);
    try {
      setAgentWorkspace(
        await window.narrativeOS.narrative.startScreenplayAgentRun({
          episodeContractId,
          idempotencyKey: crypto.randomUUID(),
          instruction: compileScopedInstruction(userInstruction, agentContext),
          projectId,
          provider: resolution.provider,
        }),
      );
      setAgentInput('');
    } catch (error) {
      setAgentError(storyAgentRunFailureMessage(error, configuration?.settings));
    } finally {
      setAgentBusy(false);
    }
  }

  async function stopAgent(): Promise<void> {
    const run = agentWorkspace?.activeRun;
    if (run === null || run === undefined) return;
    setAgentWorkspace(
      await window.narrativeOS.narrative.cancelScreenplayAgentRun({ projectId, runId: run.runId }),
    );
  }

  async function reviewCandidate(operation: 'adopt' | 'reject'): Promise<void> {
    const candidate = agentWorkspace?.latestCandidate;
    if (candidate === null || candidate === undefined) return;
    setAgentBusy(true);
    setAgentError(null);
    try {
      if (operation === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptScreenplayAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
        });
        setAgentWorkspace(result.workspace);
        await loadEpisodeContent(result.workspace);
      } else {
        setAgentWorkspace(
          await window.narrativeOS.narrative.rejectScreenplayAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
          }),
        );
      }
    } catch (error) {
      setAgentError(storyAgentRunFailureMessage(error, configuration?.settings));
    } finally {
      setAgentBusy(false);
    }
  }

  if (phase === 'loading') {
    return (
      <section className="screenplay-workspace screenplay-workspace--state" aria-live="polite">
        <span className="project-state-panel__spinner" aria-hidden="true" />
        <strong>正在打开剧本工作台</strong>
        <p>读取当前剧本、场景结构和角色信息。</p>
      </section>
    );
  }

  return (
    <section className="screenplay-workspace" aria-labelledby="screenplay-workspace-title">
      <header className="screenplay-toolbar">
        <div className="screenplay-toolbar__title">
          <span>剧本</span>
          <strong id="screenplay-workspace-title">
            {phase === 'error'
              ? '读取失败'
              : (script?.title ?? selectedEpisode?.title ?? '尚未建立')}
          </strong>
          <small>
            {phase === 'error'
              ? '可以重新加载'
              : script === null
                ? finalization?.handoffIsCurrent
                  ? `交接 v${finalization.currentHandoff?.version ?? '—'} 已锁定 · 等待生成剧本`
                  : '等待故事工作台完成剧本交接'
                : `草稿 v${script.version} · 已保存`}
          </small>
        </div>
        <div className="screenplay-toolbar__actions">
          <WorkbenchPanelToggle
            controls="screenplay-content-directory"
            label="分集目录"
            onToggle={() => setOutlineOpen(!outlineOpen)}
            open={outlineOpen}
            panel="outline"
          />
          <button
            className="primary-button screenplay-expand-button"
            onClick={openEpisodePlanner}
            type="button"
          >
            <Plus aria-hidden="true" size={13} />
            扩展分集
          </button>
          {generationBatch?.status === 'queued' || generationBatch?.status === 'running' ? (
            <button
              className="secondary-button"
              onClick={() => void cancelBackgroundGeneration()}
              type="button"
            >
              <Square aria-hidden="true" size={13} />
              停止后台创作
            </button>
          ) : (
            <button
              className="secondary-button"
              disabled={remainingEpisodeCount === 0 || agentBusy}
              onClick={() => void startBackgroundGeneration()}
              type="button"
            >
              <Play aria-hidden="true" size={13} />
              后台创作剩余 {remainingEpisodeCount} 集
            </button>
          )}
          <button
            className="secondary-button"
            disabled={script === null || analysisPhase === 'working'}
            onClick={() => void runDiagnostics()}
            type="button"
          >
            <Stethoscope aria-hidden="true" size={14} />
            {analysisPhase === 'working'
              ? '检查中'
              : analysis === null
                ? '检查剧本'
                : `${analysis.diagnostics.length} 个问题`}
          </button>
          <WorkbenchPanelToggle
            attentionCount={agentWorkspace?.latestCandidate?.status === 'pending' ? 1 : 0}
            controls="screenplay-ai-partner"
            label="AI 创作伙伴"
            onToggle={() => setAssistantOpen(!assistantOpen)}
            open={assistantOpen}
            panel="assistant"
          />
        </div>
      </header>

      <div
        className={`screenplay-layout${outlineOpen ? ' is-outline-open' : ''}${assistantOpen ? ' is-assistant-open' : ''}`}
      >
        {outlineOpen ? (
          <aside
            className="screenplay-outline"
            aria-label="剧本结构"
            id="screenplay-content-directory"
          >
            {inspectedCharacter === null ? (
              <>
                <header>
                  <div>
                    <strong>分集与场景</strong>
                    <small>
                      {episodes.length} 集 · 当前 {scenes.length} 场
                    </small>
                  </div>
                  <button
                    aria-label="添加更多分集"
                    className="screenplay-outline__add"
                    onClick={openEpisodePlanner}
                    type="button"
                  >
                    <Plus aria-hidden="true" size={14} />
                  </button>
                </header>
                <div className="screenplay-episode-list" aria-label="分集列表">
                  {episodes.map((episode) => (
                    <button
                      aria-current={
                        episode.episodeContractId === selectedEpisodeContractId ? 'true' : undefined
                      }
                      className={
                        episode.episodeContractId === selectedEpisodeContractId
                          ? 'is-selected'
                          : undefined
                      }
                      key={episode.episodeContractId}
                      onClick={() => void selectEpisode(episode.episodeContractId)}
                      type="button"
                    >
                      <span>第 {episode.episodeNumber} 集</span>
                      <strong>{episode.title}</strong>
                      <small>
                        {episodeStateLabel(episode.state, episode.sceneContractIds.length)}
                      </small>
                    </button>
                  ))}
                </div>
                {generationBatch === null ? null : (
                  <GenerationBatchProgress
                    batch={generationBatch}
                    episodes={episodes}
                    onRetry={(entryId) => void retryGenerationEntry(entryId)}
                  />
                )}
                <label className="screenplay-search">
                  <Search aria-hidden="true" size={14} />
                  <span className="visually-hidden">搜索场景</span>
                  <input
                    onChange={(event) => setSceneSearch(event.target.value)}
                    placeholder="搜索场景"
                    type="search"
                    value={sceneSearch}
                  />
                </label>

                <div className="screenplay-scene-list">
                  {filteredScenes.length === 0 ? (
                    <p>
                      {phase === 'error'
                        ? '暂时无法读取场景'
                        : scenes.length === 0
                          ? '尚无场景'
                          : '没有匹配的场景'}
                    </p>
                  ) : (
                    filteredScenes.map((scene) => {
                      const sceneIndex = scenes.indexOf(scene);
                      const isSelected = scene.scriptSceneId === selectedScene?.scriptSceneId;
                      return (
                        <button
                          aria-current={isSelected ? 'true' : undefined}
                          className={isSelected ? 'is-selected' : undefined}
                          key={scene.scriptSceneId}
                          onClick={() => {
                            setSelectedSceneId(scene.scriptSceneId);
                            setSelectedDialogueLineId(null);
                            if (isCompactOutlineViewport()) setOutlineOpen(false);
                          }}
                          type="button"
                        >
                          <span>{String(sceneIndex + 1).padStart(2, '0')}</span>
                          <strong>{scene.heading}</strong>
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <CharacterInspector
                character={inspectedCharacter}
                ontology={ontology}
                onBack={() => setInspectedCharacterId(null)}
                scene={selectedScene}
                script={script}
                worldState={worldState}
              />
            )}
          </aside>
        ) : null}

        <main className="screenplay-canvas" aria-label="剧本编辑画布">
          {analysis !== null && analysis.diagnostics.length > 0 ? (
            <details className="screenplay-diagnostics">
              <summary>{analysis.diagnostics.length} 个剧本问题</summary>
              {analysis.diagnostics.map((finding) => (
                <p key={`${finding.code}:${finding.ownerId}`}>{finding.message}</p>
              ))}
            </details>
          ) : null}
          {phase === 'error' ? (
            <div className="screenplay-empty" role="alert">
              <CircleAlert aria-hidden="true" size={28} />
              <h2>剧本工作台暂时不可用</h2>
              <p>没有读取到项目剧本。工作台布局仍可浏览，重新加载不会修改项目内容。</p>
              <button className="secondary-button" onClick={() => void load()} type="button">
                <RefreshCcw aria-hidden="true" size={14} />
                重新加载
              </button>
            </div>
          ) : focusedSceneCandidate !== null ? (
            <FocusedSceneCandidatePreview
              actionable={scenePlanWorkspace?.reviewReadiness.state === 'actionable'}
              busy={planningBusy}
              candidate={focusedSceneCandidate}
              onAdopt={() => void reviewFocusedScenePlanning('adopt')}
              onReject={() => void reviewFocusedScenePlanning('reject')}
            />
          ) : agentWorkspace?.latestCandidate?.status === 'pending' ? (
            <ScreenplayCandidatePreview
              actionable={agentWorkspace.reviewReadiness.state === 'actionable'}
              busy={agentBusy}
              onAdopt={() => void reviewCandidate('adopt')}
              onInspectCharacter={setInspectedCharacterId}
              onReject={() => void reviewCandidate('reject')}
              speakerNames={speakerNames}
              worldState={worldState}
              workspace={agentWorkspace}
            />
          ) : selectedEpisode !== undefined && selectedEpisode.sceneContractIds.length === 0 ? (
            <div className="screenplay-empty">
              <ListVideo aria-hidden="true" size={28} />
              <h2>第 {selectedEpisode.episodeNumber} 集还没有场景计划</h2>
              <p>先让 AI 规划第一场。每次只处理一场，确认后再继续，长篇也不会越写越乱。</p>
              <button
                className="primary-button"
                disabled={planningBusy || scenePlanningRunning}
                onClick={() => void startFocusedScenePlanning()}
                type="button"
              >
                <Sparkles aria-hidden="true" size={14} />
                {scenePlanningRunning ? 'AI 正在规划第一场' : 'AI 规划第一场'}
              </button>
              {planningError === null ? null : <p role="alert">{planningError}</p>}
            </div>
          ) : script === null || selectedScene === null ? (
            <div className="screenplay-empty">
              <FilePenLine aria-hidden="true" size={28} />
              <h2>还没有结构化剧本</h2>
              <p>打开 AI 创作伙伴，告诉它从哪一场开始。生成的剧本草稿会先交给你确认。</p>
              <button
                className="primary-button"
                onClick={() => setAssistantOpen(true)}
                type="button"
              >
                <Sparkles aria-hidden="true" size={14} />
                打开 AI 创作伙伴
              </button>
            </div>
          ) : (
            <article className="screenplay-page" aria-labelledby="selected-scene-heading">
              <header className="screenplay-page__header">
                <small>
                  第 {selectedEpisode?.episodeNumber ?? '—'} 集 · 场景{' '}
                  {scenes.indexOf(selectedScene) + 1}
                </small>
                <h2 id="selected-scene-heading">{selectedScene.heading}</h2>
              </header>
              <div className="screenplay-context-actions" aria-label="AI 快捷修改">
                <div>
                  <Sparkles aria-hidden="true" size={14} />
                  <span>
                    <small>AI 已对焦</small>
                    <strong>{agentContext.labels.join(' · ')}</strong>
                  </span>
                </div>
                <div>
                  {quickActions.map((action) => (
                    <button
                      key={action.label}
                      onClick={() => prepareAgentInstruction(action.instruction)}
                      type="button"
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="screenplay-page__body">
                {selectedScene.entryText.length > 0 ? (
                  <p className="screenplay-transition">{selectedScene.entryText}</p>
                ) : null}
                {renderSceneBody({
                  inspectedCharacterId,
                  onInspectCharacter: setInspectedCharacterId,
                  onSelectDialogue: setSelectedDialogueLineId,
                  script,
                  selectedDialogueLineId,
                  sceneId: selectedScene.scriptSceneId,
                  speakerNames,
                  worldState,
                })}
                {selectedScene.exitText.length > 0 ? (
                  <p className="screenplay-transition screenplay-transition--exit">
                    {selectedScene.exitText}
                  </p>
                ) : null}
              </div>
            </article>
          )}
        </main>

        {assistantOpen ? (
          <WorkbenchPanelBackdrop onDismiss={() => setAssistantOpen(false)} panel="assistant" />
        ) : outlineOpen ? (
          <WorkbenchPanelBackdrop onDismiss={() => setOutlineOpen(false)} panel="outline" />
        ) : null}

        {assistantOpen ? (
          <WorkbenchAssistantDock
            ariaLabel="剧本 AI 对话"
            className="screenplay-assistant"
            contextLabel={
              selectedEpisode === undefined ? '当前剧本' : `第 ${selectedEpisode.episodeNumber} 集`
            }
            id="screenplay-ai-partner"
            onClose={() => setAssistantOpen(false)}
          >
            <ScreenplayConversation
              busy={agentBusy}
              error={agentError ?? modelLoadError}
              finalization={finalization}
              input={agentInput}
              context={agentContext}
              onInputChange={setAgentInput}
              onStop={() => void stopAgent()}
              onSubmit={(event) => void sendToAgent(event)}
              workspace={agentWorkspace}
            />
          </WorkbenchAssistantDock>
        ) : null}
      </div>

      {episodePlannerOpen ? (
        <EpisodeExpansionDialog
          busy={planningBusy}
          candidate={episodeExpansionCandidate}
          currentEpisodeCount={episodes.length}
          error={planningError}
          onAdopt={() => void reviewEpisodeExpansion('adopt')}
          onClose={() => setEpisodePlannerOpen(false)}
          onReject={() => void reviewEpisodeExpansion('reject')}
          onSubmit={(event) => void startEpisodeExpansion(event)}
          onTargetChange={setEpisodeTarget}
          running={episodePlanningRunning}
          target={episodeTarget}
        />
      ) : null}

      <footer className="screenplay-statusbar">
        <span>{scenes.length} 个场景</span>
        <span>{script?.dialogueLines.length ?? 0} 行对白</span>
        <span>{analysis?.diagnostics.length ?? 0} 个诊断</span>
        <span>{script === null ? '尚未建立正式剧本' : `剧本草稿第 ${script.version} 版`}</span>
      </footer>
    </section>
  );
}

type PlotStageCandidate = NonNullable<StoryPlotStageAgentWorkspace['latestCandidate']>;
type EpisodeExpansionContent = Extract<
  PlotStageCandidate['content'],
  { readonly proposalKind: 'episode_expansion' }
>;
type EpisodeExpansionCandidate = Omit<PlotStageCandidate, 'content'> & {
  readonly content: EpisodeExpansionContent;
};
type ScenePlanningContent = Extract<
  PlotStageCandidate['content'],
  { readonly stageId: 'scene_planning' }
>;
type ScenePlanningCandidate = Omit<PlotStageCandidate, 'content'> & {
  readonly content: ScenePlanningContent;
};

function episodeExpansionCandidateFrom(
  workspace: StoryPlotStageAgentWorkspace | null,
): EpisodeExpansionCandidate | null {
  const candidate = workspace?.latestCandidate;
  if (
    candidate?.status !== 'pending' ||
    !('proposalKind' in candidate.content) ||
    candidate.content.proposalKind !== 'episode_expansion'
  ) {
    return null;
  }
  return candidate as EpisodeExpansionCandidate;
}

function focusedSceneCandidateFrom(
  workspace: StoryPlotStageAgentWorkspace | null,
  episodeContractId: string | null,
): ScenePlanningCandidate | null {
  const candidate = workspace?.latestCandidate;
  if (
    candidate?.status !== 'pending' ||
    candidate.content.stageId !== 'scene_planning' ||
    episodeContractId === null ||
    !candidate.content.changeSet.sceneContractUpserts.some(
      (scene) => scene.episodeContractId === episodeContractId,
    )
  ) {
    return null;
  }
  return candidate as ScenePlanningCandidate;
}

function isPlotStageRunActive(workspace: StoryPlotStageAgentWorkspace | null): boolean {
  return workspace?.activeRun?.status === 'prepared' || workspace?.activeRun?.status === 'running';
}

function EpisodeExpansionDialog({
  busy,
  candidate,
  currentEpisodeCount,
  error,
  onAdopt,
  onClose,
  onReject,
  onSubmit,
  onTargetChange,
  running,
  target,
}: {
  readonly busy: boolean;
  readonly candidate: EpisodeExpansionCandidate | null;
  readonly currentEpisodeCount: number;
  readonly error: string | null;
  readonly onAdopt: () => void;
  readonly onClose: () => void;
  readonly onReject: () => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onTargetChange: (value: string) => void;
  readonly running: boolean;
  readonly target: string;
}) {
  return (
    <div className="dialog-backdrop">
      <section
        aria-labelledby="episode-expansion-title"
        aria-modal="true"
        className="episode-expansion-dialog"
        role="dialog"
      >
        <header>
          <div>
            <small>分集工作流</small>
            <h2 id="episode-expansion-title">扩展作品分集</h2>
            <p>AI 每次只规划最多 4 集；你确认后，Kernel 才会合并到正式剧情计划。</p>
          </div>
          <button aria-label="关闭扩展分集" onClick={onClose} type="button">
            关闭
          </button>
        </header>

        {candidate === null ? (
          <form onSubmit={onSubmit}>
            <label>
              <span>目标总集数</span>
              <input
                aria-label="目标总集数"
                autoFocus
                disabled={busy || running}
                max={1_000}
                min={currentEpisodeCount + 1}
                onChange={(event) => onTargetChange(event.target.value)}
                required
                type="number"
                value={target}
              />
              <small>
                当前 {currentEpisodeCount} 集。本轮从第 {currentEpisodeCount + 1} 集开始。
              </small>
            </label>
            {error === null ? null : <p role="alert">{error}</p>}
            <footer>
              <button className="secondary-button" onClick={onClose} type="button">
                取消
              </button>
              <button className="primary-button" disabled={busy || running} type="submit">
                <Sparkles aria-hidden="true" size={14} />
                {running ? 'AI 正在规划下一批' : '规划下一批'}
              </button>
            </footer>
          </form>
        ) : (
          <div
            aria-label="分集候选，可滚动"
            className="episode-expansion-review"
            role="region"
            tabIndex={0}
          >
            <div className="episode-expansion-review__summary">
              <strong>{candidate.content.summary}</strong>
              <p>{candidate.content.rationale}</p>
            </div>
            <div className="episode-expansion-review__list">
              {candidate.content.changeSet.episodeContractUpserts.map((episode) => (
                <article key={episode.episodeContractId}>
                  <span>第 {episode.episodeNumber} 集</span>
                  <h3>{episode.title}</h3>
                  <p>{episode.logline}</p>
                  <dl>
                    <div>
                      <dt>开场</dt>
                      <dd>{episode.openingHook}</dd>
                    </div>
                    <div>
                      <dt>结尾</dt>
                      <dd>{episode.endingHook}</dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
            <p className="episode-expansion-review__coverage">
              {candidate.content.coverage.status === 'complete'
                ? `采用后将达到 ${candidate.content.changeSet.targetEpisodeCount} 集。`
                : `本批到第 ${candidate.content.coverage.throughEpisodeNumber} 集；采用后可继续规划第 ${candidate.content.coverage.nextEpisodeNumber ?? '—'} 集。`}
            </p>
            {error === null ? null : <p role="alert">{error}</p>}
            <footer>
              <button className="secondary-button" disabled={busy} onClick={onReject} type="button">
                放弃本批
              </button>
              <button className="primary-button" disabled={busy} onClick={onAdopt} type="button">
                采用本批
              </button>
            </footer>
          </div>
        )}
      </section>
    </div>
  );
}

function FocusedSceneCandidatePreview({
  actionable,
  busy,
  candidate,
  onAdopt,
  onReject,
}: {
  readonly actionable: boolean;
  readonly busy: boolean;
  readonly candidate: ScenePlanningCandidate;
  readonly onAdopt: () => void;
  readonly onReject: () => void;
}) {
  const scene = candidate.content.changeSet.sceneContractUpserts[0];
  const treatment = candidate.content.changeSet.sceneTreatmentUpserts[0];
  return (
    <article className="focused-scene-candidate">
      <header>
        <small>待你确认的场景计划</small>
        <h2>{scene?.title ?? treatment?.heading ?? candidate.content.summary}</h2>
        <p>{candidate.content.rationale}</p>
      </header>
      {scene === undefined ? null : (
        <dl>
          <div>
            <dt>场景目标</dt>
            <dd>{scene.goal}</dd>
          </div>
          <div>
            <dt>阻碍</dt>
            <dd>{scene.obstacle}</dd>
          </div>
          <div>
            <dt>转折</dt>
            <dd>{scene.turn}</dd>
          </div>
          <div>
            <dt>离场钩子</dt>
            <dd>{treatment?.exitHook ?? scene.hook}</dd>
          </div>
        </dl>
      )}
      <footer>
        <button className="secondary-button" disabled={busy} onClick={onReject} type="button">
          放弃
        </button>
        <button
          className="primary-button"
          disabled={busy || !actionable}
          onClick={onAdopt}
          type="button"
        >
          采用场景并更新交接
        </button>
      </footer>
    </article>
  );
}

function ScreenplayConversation({
  busy,
  context,
  error,
  finalization,
  input,
  onInputChange,
  onStop,
  onSubmit,
  workspace,
}: {
  readonly busy: boolean;
  readonly context: AgentContext;
  readonly error: string | null;
  readonly finalization: StoryFinalizationWorkspace | null;
  readonly input: string;
  readonly onInputChange: (value: string) => void;
  readonly onStop: () => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly workspace: ScreenplayAgentWorkspace | null;
}) {
  const run = workspace?.activeRun;
  const running = run?.status === 'prepared' || run?.status === 'running';
  const batchRunning =
    workspace?.generationBatch?.status === 'queued' ||
    workspace?.generationBatch?.status === 'running';
  const handoffReady =
    finalization?.handoffIsCurrent === true && finalization.currentHandoff !== null;
  const persistedFailure =
    run?.status === 'failed' || run?.status === 'interrupted'
      ? screenplayRunFailureMessage(run.errorCode)
      : null;
  return (
    <div className="screenplay-conversation">
      <div className="screenplay-conversation__messages" aria-live="polite">
        {(workspace?.messages.length ?? 0) === 0 ? (
          <p className="screenplay-conversation__empty">
            {handoffReady
              ? '告诉我你希望第一批场景如何呈现。我会依据当前作品资料、人物关系和剧情计划先写成候选。'
              : '请先在故事工作台完成验证与剧本交接。'}
          </p>
        ) : (
          workspace?.messages.map((message) => (
            <article
              className={`screenplay-message screenplay-message--${message.role}`}
              key={message.messageId}
            >
              <span>{message.role === 'user' ? '你' : 'AI'}</span>
              <p>{message.content}</p>
            </article>
          ))
        )}
        {running ? (
          <p className="screenplay-conversation__working">AI 正在编写并检查候选…</p>
        ) : batchRunning ? (
          <p className="screenplay-conversation__working">AI 正在后台逐集创作，可在左侧查看进度…</p>
        ) : null}
        {error === null && persistedFailure === null ? null : (
          <p className="screenplay-conversation__error" role="alert">
            {error ?? persistedFailure}
          </p>
        )}
      </div>
      <form className="screenplay-composer" onSubmit={onSubmit}>
        {context.labels.length > 0 ? (
          <div className="screenplay-composer__context" aria-label="AI 当前上下文">
            {context.labels.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
        ) : null}
        <textarea
          aria-label="给剧本 AI 的消息"
          disabled={!handoffReady || running || batchRunning}
          maxLength={4_000}
          onChange={(event) => onInputChange(event.target.value)}
          placeholder={handoffReady ? '例如：先写第一场，动作克制，对白简短…' : '等待故事交接'}
          rows={3}
          value={input}
        />
        {running ? (
          <button aria-label="停止生成" onClick={onStop} type="button">
            <Square size={14} />
          </button>
        ) : (
          <button
            aria-label="发送消息"
            disabled={busy || batchRunning || input.trim().length === 0 || !handoffReady}
            type="submit"
          >
            <Send size={15} />
          </button>
        )}
      </form>
    </div>
  );
}

function GenerationBatchProgress({
  batch,
  episodes,
  onRetry,
}: {
  readonly batch: NonNullable<ScreenplayAgentWorkspace['generationBatch']>;
  readonly episodes: ScreenplayAgentWorkspace['episodes'];
  readonly onRetry: (entryId: string) => void;
}) {
  const completed = batch.entries.filter((entry) => entry.status === 'reviewable').length;
  return (
    <section className="screenplay-batch" aria-label="后台创作进度">
      <header>
        <span>
          <ListVideo aria-hidden="true" size={13} />
          后台创作
        </span>
        <small>
          {completed}/{batch.entries.length}
        </small>
      </header>
      <div className="screenplay-batch__track" aria-hidden="true">
        <span style={{ width: `${(completed / Math.max(batch.entries.length, 1)) * 100}%` }} />
      </div>
      {batch.entries.map((entry) => {
        const episode = episodes.find(
          (candidate) => candidate.episodeContractId === entry.episodeContractId,
        );
        const retryable = entry.status === 'failed' || entry.status === 'needs_attention';
        return (
          <div className="screenplay-batch__entry" key={entry.entryId}>
            <span>第 {episode?.episodeNumber ?? '—'} 集</span>
            {retryable ? (
              <button onClick={() => onRetry(entry.entryId)} type="button">
                重试
              </button>
            ) : (
              <small>{generationEntryStateLabel(entry.status)}</small>
            )}
          </div>
        );
      })}
    </section>
  );
}

function episodeStateLabel(
  state: ScreenplayAgentWorkspace['episodes'][number]['state'],
  sceneCount: number,
): string {
  if ((state === 'planned' || state === 'unplanned') && sceneCount === 0) {
    return '待规划场景';
  }
  const labels = {
    draft: '草稿',
    failed: '需重试',
    generating: '创作中',
    planned: '待创作',
    reviewable: '待确认',
    unplanned: '待规划',
  } as const;
  return labels[state];
}

function generationEntryStateLabel(
  state: NonNullable<ScreenplayAgentWorkspace['generationBatch']>['entries'][number]['status'],
): string {
  const labels = {
    cancelled: '已停止',
    failed: '失败',
    needs_attention: '需确认',
    queued: '排队中',
    reviewable: '待确认',
    running: '创作中',
  } as const;
  return labels[state];
}

function screenplayRunFailureMessage(code: string | null): string {
  if (code === 'MODEL_OUTPUT_SCHEMA_INVALID' || code === 'MODEL_OUTPUT_GROUNDING_INVALID') {
    return 'AI 已返回内容，但没有通过本地故事与剧本规则检查。请调整要求后重试。';
  }
  if (code === 'KERNEL_RESTARTED') return '上一次生成因应用重启而中断，请重新发送。';
  return '这次没有生成可用的剧本候选，请重新发送。';
}

function ScreenplayCandidatePreview({
  actionable,
  busy,
  onAdopt,
  onInspectCharacter,
  onReject,
  speakerNames,
  worldState,
  workspace,
}: {
  readonly actionable: boolean;
  readonly busy: boolean;
  readonly onAdopt: () => void;
  readonly onInspectCharacter: (characterId: string) => void;
  readonly onReject: () => void;
  readonly speakerNames: ReadonlyMap<string, string>;
  readonly worldState: WorldStateSnapshot | null;
  readonly workspace: ScreenplayAgentWorkspace;
}) {
  const candidate = workspace.latestCandidate;
  if (candidate === null) return null;
  return (
    <article className="screenplay-candidate">
      <header>
        <div>
          <small>待你确认的剧本候选</small>
          <h2>{candidate.content.script.title}</h2>
          <p>{candidate.content.summary}</p>
        </div>
        <span>{candidate.content.script.scenes.length} 个场景</span>
      </header>
      <div className="screenplay-candidate__scenes">
        {[...candidate.content.script.scenes]
          .sort((left, right) => left.order - right.order)
          .map((scene, index) => (
            <section key={scene.scriptSceneId}>
              <header>
                <small>场景 {index + 1}</small>
                <strong>{scene.heading}</strong>
              </header>
              {renderSceneBody({
                inspectedCharacterId: null,
                onInspectCharacter,
                onSelectDialogue: () => undefined,
                sceneId: scene.scriptSceneId,
                script: candidate.content.script,
                selectedDialogueLineId: null,
                speakerNames,
                worldState,
              })}
            </section>
          ))}
      </div>
      <details className="screenplay-candidate__rationale">
        <summary>查看本轮取舍</summary>
        <p>{candidate.content.rationale}</p>
      </details>
      {actionable ? (
        <footer>
          <button className="secondary-button" disabled={busy} onClick={onReject} type="button">
            放弃这版
          </button>
          <button className="primary-button" disabled={busy} onClick={onAdopt} type="button">
            采用为剧本草稿
          </button>
        </footer>
      ) : (
        <p className="screenplay-candidate__stale">上游故事或剧本已经变化，请在右侧重新生成。</p>
      )}
    </article>
  );
}

interface SceneBodyOptions {
  readonly inspectedCharacterId: string | null;
  readonly onInspectCharacter: (characterId: string) => void;
  readonly onSelectDialogue: (dialogueLineId: string) => void;
  readonly sceneId: string;
  readonly script: StructuredScriptDraft | StructuredScriptVersion;
  readonly selectedDialogueLineId: string | null;
  readonly speakerNames: ReadonlyMap<string, string>;
  readonly worldState: WorldStateSnapshot | null;
}

interface AgentContext {
  readonly description: string;
  readonly labels: readonly string[];
}

interface ScreenplayQuickAction {
  readonly instruction: string;
  readonly label: string;
}

function screenplayQuickActions(
  character: StoryEntityVersion | null,
  line: StructuredScriptVersion['dialogueLines'][number] | null,
): readonly ScreenplayQuickAction[] {
  if (line !== null) {
    return [
      { instruction: '润色这句台词，让表达更自然，但不要改变事实和人物意图。', label: '润色台词' },
      { instruction: '增强这句台词的潜台词，让人物有所保留，不要直说情绪。', label: '增强潜台词' },
      { instruction: '按人物既有的说话方式重写这句台词，并保留原本信息。', label: '保持人物语气' },
    ];
  }
  if (character !== null) {
    return [
      {
        instruction: '检查当前场景中这个人物的行动和台词是否符合既有人物设定。',
        label: '检查人物一致性',
      },
      { instruction: '强化这个人物在当前场景中的目标、阻力和策略变化。', label: '强化人物行动' },
      { instruction: '让这个人物的台词更有辨识度，同时保持剧情信息不变。', label: '强化人物声音' },
    ];
  }
  return [
    { instruction: '扩写当前场景的动作与反应，让空间和人物调度更清楚。', label: '扩写动作' },
    { instruction: '加强当前场景的冲突升级和转折，但不要新增未经确认的事实。', label: '加强冲突' },
    { instruction: '压缩当前场景的节奏，保留必要信息和人物变化。', label: '压缩节奏' },
  ];
}

function renderSceneBody({
  inspectedCharacterId,
  onInspectCharacter,
  onSelectDialogue,
  sceneId,
  script,
  selectedDialogueLineId,
  speakerNames,
  worldState,
}: SceneBodyOptions) {
  const beats = script.scriptBeats
    .filter((beat) => beat.scriptSceneId === sceneId)
    .sort((left, right) => left.order - right.order);

  if (beats.length === 0) {
    return <p className="screenplay-page__empty">这个场景还没有剧本元素。</p>;
  }

  return beats.map((beat) => {
    const elements = [
      ...script.actionBlocks
        .filter((action) => action.scriptBeatId === beat.scriptBeatId)
        .map((action) => ({
          id: action.scriptActionBlockId,
          kind: 'action' as const,
          value: action,
        })),
      ...script.dialogueLines
        .filter((line) => line.scriptBeatId === beat.scriptBeatId)
        .map((line) => ({ id: line.dialogueLineId, kind: 'dialogue' as const, value: line })),
      ...script.performanceBeats
        .filter((performance) => performance.scriptBeatId === beat.scriptBeatId)
        .map((performance) => ({
          id: performance.scriptPerformanceBeatId,
          kind: 'performance' as const,
          value: performance,
        })),
    ].sort((left, right) => left.value.order - right.value.order);

    return (
      <section className="screenplay-beat" key={beat.scriptBeatId}>
        {elements.map((element) => {
          if (element.kind === 'action') {
            return (
              <p className="screenplay-action" key={element.id}>
                {element.value.text}
              </p>
            );
          }

          if (element.kind === 'performance') {
            return (
              <p className="screenplay-performance" key={element.id}>
                <span>{performanceLabels[element.value.kind]}</span>
                {element.value.note}
              </p>
            );
          }

          const speaker = worldState?.entities.find(
            (entity) => entity.storyEntityId === element.value.speakerCharacterId,
          );
          const interactionLabelsForLine: string[] = script.dialogueInteractions
            .filter((interaction) => interaction.entrantDialogueLineId === element.id)
            .map((interaction) =>
              interaction.timingRelation === 'same_start'
                ? interaction.interactionIntent === 'chorus'
                  ? '同声'
                  : '同时开始'
                : interactionLabels[interaction.interactionIntent],
            );
          if (element.value.continuationOfDialogueLineId !== null) {
            interactionLabelsForLine.unshift('续');
          }
          const presentationLabel =
            element.value.speechPresentationIntent === 'voice_over'
              ? '旁白'
              : element.value.speechPresentationIntent === 'off_screen'
                ? '画外'
                : null;
          return (
            <div
              className={`screenplay-dialogue${selectedDialogueLineId === element.id ? ' is-selected' : ''}`}
              key={element.id}
            >
              <button
                className={`screenplay-dialogue__speaker screenplay-character-tone--${characterTone(element.value.speakerCharacterId)}${inspectedCharacterId === element.value.speakerCharacterId ? ' is-active' : ''}`}
                onClick={() => {
                  onSelectDialogue(element.id);
                  onInspectCharacter(element.value.speakerCharacterId);
                }}
                title={speaker?.description || '查看人物档案'}
                type="button"
              >
                <span aria-hidden="true" />
                {speakerNames.get(element.value.speakerCharacterId) ?? '角色'}
              </button>
              <button
                aria-label={`选择台词：${element.value.text}`}
                className="screenplay-dialogue__content"
                onClick={() => onSelectDialogue(element.id)}
                type="button"
              >
                <span className="screenplay-dialogue__meta">
                  {[presentationLabel, ...interactionLabelsForLine]
                    .filter((label): label is string => label !== null)
                    .map((label) => (
                      <small key={label}>{label}</small>
                    ))}
                  {element.value.emotionalIntent.length > 0 ? (
                    <em>{element.value.emotionalIntent}</em>
                  ) : null}
                </span>
                <span className="screenplay-dialogue__text">{element.value.text}</span>
              </button>
            </div>
          );
        })}
      </section>
    );
  });
}

function CharacterInspector({
  character,
  ontology,
  onBack,
  scene,
  script,
  worldState,
}: {
  readonly character: StoryEntityVersion;
  readonly ontology: NarrativeOntologySnapshot | null;
  readonly onBack: () => void;
  readonly scene: StructuredScriptVersion['scenes'][number] | null;
  readonly script: StructuredScriptVersion | null;
  readonly worldState: WorldStateSnapshot | null;
}) {
  const sceneBeatIds = new Set(
    script?.scriptBeats
      .filter((beat) => beat.scriptSceneId === scene?.scriptSceneId)
      .map((beat) => beat.scriptBeatId) ?? [],
  );
  const currentLines =
    script?.dialogueLines.filter(
      (line) =>
        line.speakerCharacterId === character.storyEntityId && sceneBeatIds.has(line.scriptBeatId),
    ) ?? [];
  const appearances =
    script?.scenes
      .map((appearanceScene) => {
        const beatIds = new Set(
          script.scriptBeats
            .filter((beat) => beat.scriptSceneId === appearanceScene.scriptSceneId)
            .map((beat) => beat.scriptBeatId),
        );
        const lineCount = script.dialogueLines.filter(
          (line) =>
            line.speakerCharacterId === character.storyEntityId && beatIds.has(line.scriptBeatId),
        ).length;
        return { lineCount, scene: appearanceScene };
      })
      .filter((appearance) => appearance.lineCount > 0) ?? [];
  const relations = characterRelations(character.storyEntityId, worldState, ontology);
  const profile =
    character.narrativeProfile?.profileKind === 'character' ? character.narrativeProfile : null;

  return (
    <div className="screenplay-character-inspector">
      <header>
        <button aria-label="返回场景" onClick={onBack} type="button">
          <ArrowLeft aria-hidden="true" size={14} />
        </button>
        <div>
          <strong>{character.displayName}</strong>
          <small>人物档案</small>
        </div>
      </header>
      <div className="screenplay-character-inspector__body">
        <p>{character.description}</p>
        {profile === null ? null : (
          <dl>
            <CharacterFact label="故事作用" value={profile.storyFunction} />
            <CharacterFact label="外在目标" value={profile.externalGoal} />
            <CharacterFact label="内在需要" value={profile.internalNeed} />
            <CharacterFact label="核心矛盾" value={profile.centralConflict} />
            <CharacterFact label="人物弧" value={profile.arcDirection} />
            <CharacterFact label="说话方式" value={profile.speechStyle} />
          </dl>
        )}
        <section>
          <strong>当前场景</strong>
          <p>{currentLines.length > 0 ? `${currentLines.length} 行对白` : '没有对白'}</p>
        </section>
        {relations.length > 0 ? (
          <section>
            <strong>人物关系</strong>
            <ul>
              {relations.map((relation) => (
                <li key={relation.key}>
                  <span>{relation.label}</span>
                  {relation.name}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {appearances.length > 0 ? (
          <section>
            <strong>剧本出场</strong>
            <ul>
              {appearances.map((appearance) => (
                <li key={appearance.scene.scriptSceneId}>
                  <span>{appearance.lineCount} 行</span>
                  {appearance.scene.heading}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function CharacterFact({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function characterRelations(
  characterId: string,
  worldState: WorldStateSnapshot | null,
  ontology: NarrativeOntologySnapshot | null,
) {
  if (worldState === null || ontology?.state !== 'ready') return [];
  const names = new Map(
    worldState.entities.map((entity) => [entity.storyEntityId, entity.displayName]),
  );
  const relationLabels = new Map(
    ontology.release.relations.map((relation) => [relation.relationId, relation.label]),
  );
  return worldState.assertions.flatMap((assertion) => {
    if (assertion.predicateKind !== 'relation') return [];
    const subjectId = assertion.subject.kind === 'entity' ? assertion.subject.storyEntityId : null;
    const objectId = assertion.object.kind === 'entity' ? assertion.object.storyEntityId : null;
    if (subjectId !== characterId && objectId !== characterId) return [];
    const otherId = subjectId === characterId ? objectId : subjectId;
    const label = relationLabels.get(assertion.predicateDefinitionId);
    const name = otherId === null ? null : names.get(otherId);
    if (label === undefined || name === undefined) return [];
    return [{ key: assertion.assertionId, label, name }];
  });
}

function buildAgentContext(
  scene: StructuredScriptVersion['scenes'][number] | null,
  character: StoryEntityVersion | null,
  line: StructuredScriptVersion['dialogueLines'][number] | null,
  speakerNames: ReadonlyMap<string, string>,
): AgentContext {
  const labels: string[] = [];
  const details: string[] = [];
  if (scene !== null) {
    labels.push(scene.heading);
    details.push(`场景「${scene.heading}」`);
  }
  if (character !== null) {
    labels.push(character.displayName);
    details.push(`人物「${character.displayName}」`);
  }
  if (line !== null) {
    const speakerName = speakerNames.get(line.speakerCharacterId) ?? '角色';
    const compactText = line.text.length > 28 ? `${line.text.slice(0, 28)}…` : line.text;
    const scopedText = line.text.length > 320 ? `${line.text.slice(0, 320)}…` : line.text;
    labels.push(`台词 · ${compactText}`);
    details.push(`${speakerName}的台词「${scopedText}」`);
  }
  return { description: details.join('、'), labels };
}

function compileScopedInstruction(instruction: string, context: AgentContext): string {
  if (context.description.length === 0) return instruction;
  const scopedInstruction = `我当前正在查看${context.description}。我的要求是：${instruction}`;
  return scopedInstruction.length <= 4_000 ? scopedInstruction : instruction;
}

function characterTone(characterId: string): number {
  let hash = 0;
  for (const character of characterId) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return hash % 6;
}

function firstScene(script: StructuredScriptVersion | null) {
  if (script === null) return null;
  return [...script.scenes].sort((left, right) => left.order - right.order)[0] ?? null;
}
