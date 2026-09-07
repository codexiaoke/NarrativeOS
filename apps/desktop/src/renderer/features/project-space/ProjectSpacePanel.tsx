import { ProjectSettingsCard } from '../projects/ProjectSettingsCard';
import { ProjectCreativeBriefCard } from '../projects/ProjectCreativeBriefCard';
import { ScreenplayTextEditor } from './ScreenplayTextEditor';
import { ScreenplayVersions } from './ScreenplayVersions';
import { ScreenplayQualityWorkspace } from './ScreenplayQualityWorkspace';
import { ScreenplayExportControls } from './ScreenplayExportControls';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { comfyUiWorkflowInputIssue } from '@narrativeos/contracts';

import type {
  ArtifactRecord,
  AutonomousProjectCreationRun,
  AutonomousSceneCreationRun,
  AutonomousStoryCreationRun,
  CreativeBriefAgentWorkspace,
  CreativeBriefCandidateContent,
  CreativeDecisionProposal,
  CompleteStoryDocument,
  CharacterVisualCreativeDocument,
  ComfyUiWorkflowAnalysis,
  EpisodeScreenplayDocumentContent,
  MainAgentCharacterDesignSnapshot,
  MediaGenerationWorkspace,
  PlotPlanDraft,
  PlotPlanSnapshot,
  ProjectSummary,
  SceneDirectingAgentProjectWorkspace,
  SceneDirectingAgentWorkspace,
  SceneShotAgentProjectWorkspace,
  SceneShotAgentWorkspace,
  SceneMediaGenerationWorkspace,
  SceneMediaGenerationHandoff,
  ScenePanelImageGenerationRun,
  ScreenplayAgentWorkspace,
  ScreenplayQualityReport,
  SeriesCreativeDocumentContext,
  ShotWorkspace,
  StoryAgentWorkspace,
  StoryCoreDocument,
  StoryCoreCandidateContent,
  StoryDevelopmentWorkflow,
  StoryKnowledgeFactValue,
  StoryKnowledgeSnapshot,
  StoryPlotStageAgentWorkspace,
  StoryboardReleaseWorkspace,
  StoryboardPanelAgentProjectWorkspace,
  StoryboardPanelAgentWorkspace,
  StoryboardWorkspace,
  StructuredScriptCollection,
  StructuredScriptVersion,
  VisualBibleWorkspace,
  WorldStateSnapshot,
  WorkflowCatalog,
} from '@narrativeos/contracts';

import {
  characterImagePromptGenerationRole,
  characterImagePromptLabel,
  getDefaultProjectSpaceTab,
  getProjectSpaceModule,
  loadProjectSpaceView,
  PROJECT_SPACE_MODULES,
  resolveProjectSpaceStoryAgentProvider,
  type ProjectSpaceBridge,
  type ProjectSpaceMediaTargetOption,
  type ProjectSpaceModuleId,
  type ProjectSpaceTabId,
  type ProjectSpaceViewData,
} from './project-space-model';
import type { ProjectSpaceFocusRequest } from './project-space-focus';
import css from './ProjectSpacePanel.module.css';
import { WORKBENCH_VIEWS, activeWorkbenchView } from './workbench-navigation';

export interface ProjectSpacePanelProps {
  readonly bridge: ProjectSpaceBridge;
  readonly contentRevision?: number;
  readonly expanded?: boolean;
  readonly focusRequest?: ProjectSpaceFocusRequest | null;
  readonly modelSelection?: {
    readonly modelId: string;
    readonly providerId: string;
  };
  readonly onClose: () => void;
  readonly onExpandedChange?: (expanded: boolean) => void;
  readonly onProjectUpdated?: ((project: ProjectSummary) => void) | undefined;
  readonly onOpenModelSettings?: () => void;
  readonly project: ProjectSummary;
  readonly topInset?: number;
}

type InteractionMode = 'follow' | 'manual' | 'pinned';
type CandidateKind =
  | 'creative-brief'
  | 'plot-structure'
  | 'scene-planning'
  | 'scene-directing'
  | 'scene-shots'
  | 'storyboard-panels'
  | 'screenplay'
  | 'story-core';
type CandidateAction = 'adopt' | 'reject';
type CandidateReview = {
  readonly candidateId: string;
  readonly projectId: string;
};
type CandidateReviewError = {
  readonly message: string;
  readonly projectId: string;
};
type AutonomousSceneAction = {
  readonly kind: 'cancel' | 'start';
  readonly viewKey: string;
};
type AutonomousSceneError = {
  readonly message: string;
  readonly viewKey: string;
};
type AutonomousProjectAction = {
  readonly kind: 'cancel' | 'resume' | 'start';
  readonly viewKey: string;
};
type AutonomousProjectError = {
  readonly message: string;
  readonly viewKey: string;
};
type SceneImageGenerationAction = {
  readonly kind: 'cancel' | 'retry' | 'start';
  readonly viewKey: string;
};
type SceneImageGenerationError = {
  readonly message: string;
  readonly viewKey: string;
};

const AUTONOMOUS_SCENE_CREATION_INSTRUCTION =
  '保持正式故事、人物和剧本事实，自动完成当前场的场面导演、完整镜头序列与完整分镜板；每一步通过硬门后直接采用。';
const AUTONOMOUS_PROJECT_CREATION_INSTRUCTION =
  '从当前项目设定出发，自动完成正式故事、人物关系和全部逐集正式剧本；维护人物关系、事件因果与知识状态，每一步通过质量门后自动采用。暂不制作导演、镜头和分镜。';
const IMAGE_PREVIEW_PAGE_SIZE = 4;

type ViewState =
  | { readonly status: 'loading'; readonly viewKey: string }
  | { readonly data: ProjectSpaceViewData; readonly status: 'ready'; readonly viewKey: string }
  | { readonly message: string; readonly status: 'error'; readonly viewKey: string };

export function ProjectSpacePanel({
  bridge,
  contentRevision = 0,
  expanded: controlledExpanded,
  focusRequest = null,
  modelSelection,
  onClose,
  onExpandedChange,
  onProjectUpdated,
  onOpenModelSettings,
  project,
  topInset = 0,
}: ProjectSpacePanelProps) {
  const [moduleId, setModuleId] = useState<ProjectSpaceModuleId>('story');
  const [tabId, setTabId] = useState<ProjectSpaceTabId>('overview');
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('follow');
  const [localExpanded, setLocalExpanded] = useState(false);
  const [moduleMenuOpen, setModuleMenuOpen] = useState(false);
  const [storyboardSceneId, setStoryboardSceneId] = useState<string | null>(null);
  const [activeFocus, setActiveFocus] = useState<ProjectSpaceFocusRequest | null>(null);
  const [pendingFocus, setPendingFocus] = useState<ProjectSpaceFocusRequest | null>(null);
  const [reloadRevision, setReloadRevision] = useState(0);
  const [candidateReview, setCandidateReview] = useState<CandidateReview | null>(null);
  const [reviewError, setReviewError] = useState<CandidateReviewError | null>(null);
  const [autonomousProjectAction, setAutonomousProjectAction] =
    useState<AutonomousProjectAction | null>(null);
  const [autonomousProjectError, setAutonomousProjectError] =
    useState<AutonomousProjectError | null>(null);
  const [autonomousSceneAction, setAutonomousSceneAction] = useState<AutonomousSceneAction | null>(
    null,
  );
  const [autonomousSceneError, setAutonomousSceneError] = useState<AutonomousSceneError | null>(
    null,
  );
  const [sceneImageGenerationAction, setSceneImageGenerationAction] =
    useState<SceneImageGenerationAction | null>(null);
  const [sceneImageGenerationError, setSceneImageGenerationError] =
    useState<SceneImageGenerationError | null>(null);
  const [viewState, setViewState] = useState<ViewState>({
    status: 'loading',
    viewKey: '',
  });
  const loadSequence = useRef(0);
  const cache = useRef(new Map<string, ProjectSpaceViewData>());
  const reviewingCandidateRef = useRef<string | null>(null);
  const autonomousProjectActionsRef = useRef(new Set<string>());
  const autonomousSceneActionsRef = useRef(new Set<string>());
  const sceneImageGenerationActionsRef = useRef(new Set<string>());
  const activeViewKey = useRef('');
  const activeProjectId = useRef(project.projectId);
  const lastFollowRevision = useRef(contentRevision);
  const lastSeenFocusRequestByProject = useRef(new Map<string, string>());
  const previousProjectId = useRef(project.projectId);
  const moduleMenu = useRef<HTMLDetailsElement | null>(null);
  const content = useRef<HTMLElement | null>(null);
  const module = getProjectSpaceModule(moduleId);
  const currentTab = module.tabs.find((tab) => tab.id === tabId) ?? module.tabs[0];
  const viewKey = `${project.projectId}:${moduleId}:${tabId}:${
    moduleId === 'storyboard' || moduleId === 'generation'
      ? (storyboardSceneId ?? 'auto')
      : 'project'
  }`;
  const expanded = controlledExpanded ?? localExpanded;
  const setExpanded = useCallback(
    (nextExpanded: boolean): void => {
      if (controlledExpanded === undefined) setLocalExpanded(nextExpanded);
      onExpandedChange?.(nextExpanded);
    },
    [controlledExpanded, onExpandedChange],
  );

  useEffect(() => {
    activeViewKey.current = viewKey;
  }, [viewKey]);

  const applyFocus = useCallback(
    (request: ProjectSpaceFocusRequest): void => {
      const nextViewKey = `${project.projectId}:${request.moduleId}:${request.tabId}:${
        request.moduleId === 'storyboard' || request.moduleId === 'generation'
          ? (storyboardSceneId ?? 'auto')
          : 'project'
      }`;
      cache.current.delete(nextViewKey);
      setModuleId(request.moduleId);
      setTabId(request.tabId);
      setActiveFocus(request);
      setPendingFocus(null);
      setReloadRevision((current) => current + 1);
    },
    [project.projectId, storyboardSceneId],
  );

  useEffect(() => {
    activeProjectId.current = project.projectId;
    if (previousProjectId.current === project.projectId) return;
    previousProjectId.current = project.projectId;
    cache.current.clear();
    setReviewError(null);
    setAutonomousProjectAction(null);
    setAutonomousProjectError(null);
    setAutonomousSceneAction(null);
    setAutonomousSceneError(null);
    setSceneImageGenerationAction(null);
    setSceneImageGenerationError(null);
    setExpanded(false);
    setModuleId('story');
    setTabId('overview');
    setInteractionMode('follow');
    setStoryboardSceneId(null);
    setActiveFocus(null);
    setPendingFocus(null);
    setReloadRevision((current) => current + 1);
  }, [project.projectId, setExpanded]);

  useEffect(() => {
    if (!expanded) return;
    const closeExpandedView = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', closeExpandedView);
    return () => window.removeEventListener('keydown', closeExpandedView);
  }, [expanded, setExpanded]);

  useEffect(() => {
    if (
      focusRequest === null ||
      focusRequest.projectId !== project.projectId ||
      focusRequest.requestId === lastSeenFocusRequestByProject.current.get(project.projectId)
    ) {
      return;
    }
    lastSeenFocusRequestByProject.current.set(project.projectId, focusRequest.requestId);
    // This prop mirrors an external, schema-validated DSH event. Applying it is the
    // subscription boundary; the request id guard prevents render loops and replays.
    const forceAutonomousProgress =
      interactionMode === 'manual' && isAutonomousProjectFocus(focusRequest.toolName);
    if (interactionMode === 'follow' || forceAutonomousProgress) {
      if (forceAutonomousProgress) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setInteractionMode('follow');
      }
      applyFocus(focusRequest);
    } else {
      setPendingFocus(focusRequest);
    }
  }, [applyFocus, focusRequest, interactionMode, project.projectId]);

  useEffect(() => {
    const targetKey = activeFocus?.target?.key;
    if (targetKey === undefined || viewState.status !== 'ready') return;
    const target = [
      ...(content.current?.querySelectorAll<HTMLElement>('[data-project-focus-key]') ?? []),
    ].find((element) => element.dataset.projectFocusKey === targetKey);
    target?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, [activeFocus, viewState]);

  useEffect(() => {
    const contentChanged = contentRevision !== lastFollowRevision.current;
    lastFollowRevision.current = contentRevision;
    // Pinning controls navigation, not whether committed content remains current.
    if (contentChanged) cache.current.clear();
    const sequence = ++loadSequence.current;
    const cached = cache.current.get(viewKey);
    if (cached !== undefined) {
      setViewState({ data: cached, status: 'ready', viewKey });
      return;
    }

    setViewState((current) =>
      current.viewKey === viewKey && current.status === 'ready'
        ? current
        : { status: 'loading', viewKey },
    );
    void loadProjectSpaceView({ bridge, moduleId, project, storyboardSceneId, tabId })
      .then((data) => {
        if (sequence !== loadSequence.current) return;
        cache.current.set(viewKey, data);
        setViewState({ data, status: 'ready', viewKey });
      })
      .catch((error: unknown) => {
        if (sequence !== loadSequence.current) return;
        setViewState({ message: errorMessage(error), status: 'error', viewKey });
      });

    return () => {
      loadSequence.current += 1;
    };
  }, [
    bridge,
    contentRevision,
    interactionMode,
    moduleId,
    project,
    reloadRevision,
    storyboardSceneId,
    tabId,
    viewKey,
  ]);

  useEffect(() => {
    if (
      moduleId !== 'production' ||
      tabId !== 'pending' ||
      viewState.status !== 'ready' ||
      viewState.data.kind !== 'pending' ||
      !hasActiveCandidateRun(viewState.data)
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      cache.current.delete(viewKey);
      setReloadRevision((current) => current + 1);
    }, 1_500);
    return () => window.clearInterval(timer);
  }, [moduleId, tabId, viewKey, viewState]);

  useEffect(() => {
    if (
      moduleId !== 'storyboard' ||
      tabId !== 'board' ||
      viewState.status !== 'ready' ||
      viewState.data.kind !== 'storyboard' ||
      (viewState.data.autonomousRun?.status !== 'queued' &&
        viewState.data.autonomousRun?.status !== 'running')
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      cache.current.delete(viewKey);
      setReloadRevision((current) => current + 1);
    }, 1_500);
    return () => window.clearInterval(timer);
  }, [moduleId, tabId, viewKey, viewState]);

  useEffect(() => {
    if (
      moduleId !== 'generation' ||
      viewState.status !== 'ready' ||
      viewState.data.kind !== 'generation' ||
      ![viewState.data.imageRun?.status, viewState.data.outdatedImageRun?.status].some(
        (status) => status === 'queued' || status === 'running',
      )
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      cache.current.delete(viewKey);
      setReloadRevision((current) => current + 1);
    }, 1_500);
    return () => window.clearInterval(timer);
  }, [moduleId, viewKey, viewState]);

  useEffect(() => {
    if (
      moduleId !== 'production' ||
      tabId !== 'progress' ||
      viewState.status !== 'ready' ||
      viewState.data.kind !== 'workflow' ||
      ![viewState.data.projectRun?.status, viewState.data.autonomousRun?.status].some(
        (status) => status === 'queued' || status === 'running',
      )
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      cache.current.delete(viewKey);
      setReloadRevision((current) => current + 1);
    }, 1_500);
    return () => window.clearInterval(timer);
  }, [moduleId, tabId, viewKey, viewState]);

  useEffect(() => {
    if (
      viewState.status !== 'ready' ||
      viewState.data.kind !== 'workflow' ||
      viewState.data.projectRun === null ||
      !['cancelled', 'completed', 'failed'].includes(viewState.data.projectRun.status)
    ) {
      return;
    }
    for (const key of cache.current.keys()) {
      if (key !== viewKey && key.startsWith(`${project.projectId}:`)) cache.current.delete(key);
    }
  }, [project.projectId, viewKey, viewState]);

  const selectModule = (nextModuleId: ProjectSpaceModuleId): void => {
    setModuleId(nextModuleId);
    setTabId(getDefaultProjectSpaceTab(nextModuleId));
    setActiveFocus(null);
    setInteractionMode((current) => (current === 'pinned' ? current : 'manual'));
    if (moduleMenu.current !== null) moduleMenu.current.open = false;
  };

  const selectTab = (nextTabId: ProjectSpaceTabId): void => {
    if (moduleId === 'production' && nextTabId === 'pending') {
      cache.current.delete(
        projectSpaceViewKey(project.projectId, moduleId, nextTabId, storyboardSceneId),
      );
    }
    if (moduleId === 'generation') {
      cache.current.delete(
        projectSpaceViewKey(project.projectId, moduleId, nextTabId, storyboardSceneId),
      );
    }
    setTabId(nextTabId);
    setActiveFocus(null);
    setInteractionMode((current) => (current === 'pinned' ? current : 'manual'));
  };

  const refresh = (): void => {
    cache.current.delete(viewKey);
    setReloadRevision((current) => current + 1);
  };

  const followLatestFocus = (): void => {
    if (interactionMode === 'pinned') return;
    setInteractionMode('follow');
    if (pendingFocus !== null) {
      applyFocus(pendingFocus);
      return;
    }
    cache.current.delete(viewKey);
    setReloadRevision((current) => current + 1);
  };

  const executeAutonomousProjectAction = async (
    kind: AutonomousProjectAction['kind'],
    command: () => Promise<unknown>,
  ): Promise<void> => {
    const actionViewKey = viewKey;
    if (autonomousProjectActionsRef.current.has(actionViewKey)) return;
    autonomousProjectActionsRef.current.add(actionViewKey);
    setAutonomousProjectAction({ kind, viewKey: actionViewKey });
    setAutonomousProjectError(null);
    try {
      await command();
      for (const key of cache.current.keys()) {
        if (key.startsWith(`${project.projectId}:`)) cache.current.delete(key);
      }
      if (activeViewKey.current === actionViewKey) {
        setReloadRevision((current) => current + 1);
      }
    } catch (error) {
      if (activeViewKey.current === actionViewKey) {
        setAutonomousProjectError({
          message: autonomousProjectCommandErrorMessage(error),
          viewKey: actionViewKey,
        });
      }
    } finally {
      autonomousProjectActionsRef.current.delete(actionViewKey);
      if (activeViewKey.current === actionViewKey) {
        setAutonomousProjectAction((current) =>
          current?.viewKey === actionViewKey ? null : current,
        );
      }
    }
  };

  const startAutonomousProjectCreation = async (): Promise<void> => {
    await executeAutonomousProjectAction('start', async () => {
      const settings = await bridge.aiProviders.getTextModelSettings();
      const provider = resolveProjectSpaceStoryAgentProvider(settings, modelSelection);
      await bridge.projects.startAutonomousCreation({
        idempotencyKey: crypto.randomUUID(),
        instruction: AUTONOMOUS_PROJECT_CREATION_INSTRUCTION,
        projectId: project.projectId,
        provider,
        target: 'formal_screenplays',
      });
    });
  };

  const resumeAutonomousProjectCreation = async (runId: string): Promise<void> => {
    await executeAutonomousProjectAction('resume', async () => {
      const settings = await bridge.aiProviders.getTextModelSettings();
      const provider = resolveProjectSpaceStoryAgentProvider(settings, modelSelection);
      await bridge.projects.resumeAutonomousCreation({
        idempotencyKey: crypto.randomUUID(),
        projectId: project.projectId,
        provider,
        runId,
      });
    });
  };

  const cancelAutonomousProjectCreation = async (runId: string): Promise<void> => {
    await executeAutonomousProjectAction('cancel', () =>
      bridge.projects.cancelAutonomousCreation({
        idempotencyKey: crypto.randomUUID(),
        projectId: project.projectId,
        runId,
      }),
    );
  };

  const startAutonomousSceneProduction = async (scriptSceneId: string): Promise<void> => {
    const actionViewKey = viewKey;
    if (autonomousSceneActionsRef.current.has(actionViewKey)) return;
    autonomousSceneActionsRef.current.add(actionViewKey);
    setAutonomousSceneAction({ kind: 'start', viewKey: actionViewKey });
    setAutonomousSceneError(null);
    try {
      const settings = await bridge.aiProviders.getTextModelSettings();
      const provider = resolveProjectSpaceStoryAgentProvider(settings);
      await bridge.production.startAutonomousSceneCreation({
        idempotencyKey: crypto.randomUUID(),
        instruction: AUTONOMOUS_SCENE_CREATION_INSTRUCTION,
        projectId: project.projectId,
        provider,
        restartFromStageId: 'directing',
        scriptSceneId,
        target: 'storyboard_formal',
      });
      cache.current.delete(actionViewKey);
      if (activeViewKey.current === actionViewKey) {
        setReloadRevision((current) => current + 1);
      }
    } catch (error) {
      if (activeViewKey.current === actionViewKey) {
        setAutonomousSceneError({
          message: autonomousSceneCommandErrorMessage(error),
          viewKey: actionViewKey,
        });
      }
    } finally {
      autonomousSceneActionsRef.current.delete(actionViewKey);
      if (activeViewKey.current === actionViewKey) {
        setAutonomousSceneAction((current) =>
          current?.viewKey === actionViewKey ? null : current,
        );
      }
    }
  };

  const cancelAutonomousSceneProduction = async (runId: string): Promise<void> => {
    const actionViewKey = viewKey;
    if (autonomousSceneActionsRef.current.has(actionViewKey)) return;
    autonomousSceneActionsRef.current.add(actionViewKey);
    setAutonomousSceneAction({ kind: 'cancel', viewKey: actionViewKey });
    setAutonomousSceneError(null);
    try {
      await bridge.production.cancelAutonomousSceneCreation({
        idempotencyKey: crypto.randomUUID(),
        projectId: project.projectId,
        runId,
      });
      cache.current.delete(actionViewKey);
      if (activeViewKey.current === actionViewKey) {
        setReloadRevision((current) => current + 1);
      }
    } catch (error) {
      if (activeViewKey.current === actionViewKey) {
        setAutonomousSceneError({
          message: autonomousSceneCommandErrorMessage(error),
          viewKey: actionViewKey,
        });
      }
    } finally {
      autonomousSceneActionsRef.current.delete(actionViewKey);
      if (activeViewKey.current === actionViewKey) {
        setAutonomousSceneAction((current) =>
          current?.viewKey === actionViewKey ? null : current,
        );
      }
    }
  };

  const executeSceneImageGenerationAction = async (
    kind: SceneImageGenerationAction['kind'],
    command: () => Promise<unknown>,
  ): Promise<void> => {
    const actionViewKey = viewKey;
    if (sceneImageGenerationActionsRef.current.has(actionViewKey)) return;
    sceneImageGenerationActionsRef.current.add(actionViewKey);
    setSceneImageGenerationAction({ kind, viewKey: actionViewKey });
    setSceneImageGenerationError(null);
    try {
      await command();
      cache.current.delete(actionViewKey);
      if (activeViewKey.current === actionViewKey) {
        setReloadRevision((current) => current + 1);
      }
    } catch (error) {
      if (activeViewKey.current === actionViewKey) {
        setSceneImageGenerationError({
          message: sceneImageGenerationCommandErrorMessage(error),
          viewKey: actionViewKey,
        });
      }
    } finally {
      sceneImageGenerationActionsRef.current.delete(actionViewKey);
      if (activeViewKey.current === actionViewKey) {
        setSceneImageGenerationAction((current) =>
          current?.viewKey === actionViewKey ? null : current,
        );
      }
    }
  };

  const startSceneImageGeneration = async (
    handoff: SceneMediaGenerationHandoff,
    scriptSceneId: string,
  ): Promise<void> => {
    const start = bridge.production.startScenePanelImageGeneration;
    if (start === undefined) {
      setSceneImageGenerationError({ message: '当前桌面版本不支持生成分镜图片。', viewKey });
      return;
    }
    await executeSceneImageGenerationAction('start', () =>
      start({
        generationHandoffContentHash: handoff.contentHash,
        generationHandoffVersionId: handoff.generationHandoffVersionId,
        idempotencyKey: crypto.randomUUID(),
        projectId: project.projectId,
        scriptSceneId,
      }),
    );
  };

  const retrySceneImageGeneration = async (runId: string): Promise<void> => {
    const retry = bridge.production.retryScenePanelImageGeneration;
    if (retry === undefined) {
      setSceneImageGenerationError({ message: '当前桌面版本不支持重试分镜图片。', viewKey });
      return;
    }
    await executeSceneImageGenerationAction('retry', () =>
      retry({ idempotencyKey: crypto.randomUUID(), projectId: project.projectId, runId }),
    );
  };

  const cancelSceneImageGeneration = async (runId: string): Promise<void> => {
    const cancel = bridge.production.cancelScenePanelImageGeneration;
    if (cancel === undefined) {
      setSceneImageGenerationError({ message: '当前桌面版本不支持停止分镜图片生成。', viewKey });
      return;
    }
    await executeSceneImageGenerationAction('cancel', () =>
      cancel({ idempotencyKey: crypto.randomUUID(), projectId: project.projectId, runId }),
    );
  };

  const reviewCandidate = async (
    kind: CandidateKind,
    action: CandidateAction,
    candidateId: string,
  ): Promise<void> => {
    if (reviewingCandidateRef.current !== null) return;
    const actionProjectId = project.projectId;
    const reviewKey = `${actionProjectId}:${candidateId}`;
    reviewingCandidateRef.current = reviewKey;
    setCandidateReview({ candidateId, projectId: actionProjectId });
    setReviewError(null);
    try {
      const input = {
        candidateId,
        idempotencyKey: crypto.randomUUID(),
        projectId: actionProjectId,
      };
      if (kind === 'creative-brief') {
        if (action === 'adopt') {
          const adopt = bridge.narrative.adoptCreativeBriefAgentCandidate;
          if (adopt === undefined) throw new Error('当前桌面版本不支持采纳创作设定。');
          await adopt(input);
        } else {
          const reject = bridge.narrative.rejectCreativeBriefAgentCandidate;
          if (reject === undefined) throw new Error('当前桌面版本不支持放弃创作设定。');
          await reject(input);
        }
      } else if (kind === 'story-core') {
        if (action === 'adopt') {
          const adopt = bridge.narrative.adoptStoryAgentCandidate;
          if (adopt === undefined) throw new Error('当前桌面版本不支持采纳故事核心。');
          await adopt(input);
        } else {
          const reject = bridge.narrative.rejectStoryAgentCandidate;
          if (reject === undefined) throw new Error('当前桌面版本不支持放弃故事核心。');
          await reject(input);
        }
      } else if (kind === 'plot-structure' || kind === 'scene-planning') {
        const stageId = kind === 'plot-structure' ? 'plot_structure' : 'scene_planning';
        if (action === 'adopt') {
          const adopt = bridge.narrative.adoptStoryPlotStageAgentCandidate;
          if (adopt === undefined) throw new Error('当前桌面版本不支持采纳剧情规划。');
          await adopt({ ...input, stageId });
        } else {
          const reject = bridge.narrative.rejectStoryPlotStageAgentCandidate;
          if (reject === undefined) throw new Error('当前桌面版本不支持放弃剧情规划。');
          await reject({ ...input, stageId });
        }
      } else if (kind === 'scene-directing') {
        if (action === 'adopt') {
          const adopt = bridge.production.adoptSceneDirectingAgentCandidate;
          if (adopt === undefined) throw new Error('当前桌面版本不支持采纳场面导演方案。');
          await adopt(input);
        } else {
          const reject = bridge.production.rejectSceneDirectingAgentCandidate;
          if (reject === undefined) throw new Error('当前桌面版本不支持放弃场面导演方案。');
          await reject(input);
        }
      } else if (kind === 'scene-shots') {
        if (action === 'adopt') {
          const adopt = bridge.production.adoptSceneShotAgentCandidate;
          if (adopt === undefined) throw new Error('当前桌面版本不支持采纳镜头方案。');
          await adopt(input);
        } else {
          const reject = bridge.production.rejectSceneShotAgentCandidate;
          if (reject === undefined) throw new Error('当前桌面版本不支持放弃镜头方案。');
          await reject(input);
        }
      } else if (kind === 'storyboard-panels') {
        if (action === 'adopt') {
          const adopt = bridge.production.adoptStoryboardPanelAgentCandidate;
          if (adopt === undefined) throw new Error('当前桌面版本不支持采纳分镜板方案。');
          await adopt(input);
        } else {
          const reject = bridge.production.rejectStoryboardPanelAgentCandidate;
          if (reject === undefined) throw new Error('当前桌面版本不支持放弃分镜板方案。');
          await reject(input);
        }
      } else if (action === 'adopt') {
        const adopt = bridge.narrative.adoptScreenplayAgentCandidate;
        if (adopt === undefined) throw new Error('当前桌面版本不支持采纳分集剧本。');
        await adopt(input);
      } else {
        const reject = bridge.narrative.rejectScreenplayAgentCandidate;
        if (reject === undefined) throw new Error('当前桌面版本不支持放弃分集剧本。');
        await reject(input);
      }
      for (const key of cache.current.keys()) {
        if (key.startsWith(`${actionProjectId}:`)) cache.current.delete(key);
      }
      if (activeProjectId.current === actionProjectId) {
        setReloadRevision((current) => current + 1);
      }
    } catch (error) {
      setReviewError({ message: errorMessage(error), projectId: actionProjectId });
    } finally {
      if (reviewingCandidateRef.current === reviewKey) {
        reviewingCandidateRef.current = null;
        setCandidateReview(null);
      }
    }
  };

  return (
    <aside
      aria-label={`项目空间：${project.name}`}
      className={css.root}
      data-expanded={expanded || undefined}
    >
      <nav aria-label="作品导航" className={css.workspaceTabs} style={{ paddingTop: topInset }}>
        {WORKBENCH_VIEWS.map((view) => (
          <button
            key={view.id}
            type="button"
            className={css.workspaceTab}
            aria-label={`查看${view.label}`}
            aria-current={activeWorkbenchView(moduleId, tabId) === view.id ? 'page' : undefined}
            onClick={() => {
              selectModule(view.moduleId);
              setTabId(view.tabId);
            }}
          >
            {view.label}
          </button>
        ))}
      </nav>
      <header className={css.header}>
        <div className={css.projectIdentity}>
          <button
            type="button"
            className={css.projectName}
            onClick={() => selectModule('story')}
            title="项目概览"
          >
            {project.name}
          </button>
          <span className={css.projectKicker}>
            / {module.label} · {currentTab?.label}
          </span>
        </div>
        <div className={css.headerActions}>
          <IconButton
            active={interactionMode === 'follow'}
            disabled={interactionMode === 'pinned'}
            label="跟随 AI"
            onClick={followLatestFocus}
          >
            <FollowIcon />
          </IconButton>
          <IconButton
            active={interactionMode === 'pinned'}
            label={interactionMode === 'pinned' ? '取消固定' : '固定当前视图'}
            onClick={() =>
              setInteractionMode((current) => (current === 'pinned' ? 'manual' : 'pinned'))
            }
          >
            <PinIcon />
          </IconButton>
          <IconButton label="刷新当前内容" onClick={refresh}>
            <RefreshIcon />
          </IconButton>
          <IconButton
            active={expanded}
            label={expanded ? '退出专注模式' : '打开专注模式'}
            onClick={() => setExpanded(!expanded)}
          >
            <ExpandIcon />
          </IconButton>
          <IconButton label="关闭项目空间" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
      </header>

      <div className={css.navigation}>
        <details
          className={css.modulePicker}
          onToggle={(event) => setModuleMenuOpen(event.currentTarget.open)}
          ref={moduleMenu}
        >
          <summary
            aria-expanded={moduleMenuOpen}
            aria-label="切换项目空间模块"
            className={css.moduleSummary}
          >
            <span>全部视图</span>
            <ChevronIcon />
          </summary>
          <div aria-label="项目空间模块" className={css.moduleMenu} role="group">
            {PROJECT_SPACE_MODULES.map((candidate) => (
              <button
                aria-current={candidate.id === moduleId ? 'page' : undefined}
                className={css.moduleMenuItem}
                key={candidate.id}
                onClick={() => selectModule(candidate.id)}
                type="button"
              >
                <span aria-hidden="true" className={css.moduleGlyph}>
                  {candidate.glyph}
                </span>
                <span className={css.moduleMenuText}>
                  <strong>{candidate.label}</strong>
                  <span>{candidate.description}</span>
                </span>
                {candidate.id === moduleId && <CheckIcon />}
              </button>
            ))}
          </div>
        </details>

        <nav aria-label={`${module.label}内容`} className={css.tabs}>
          {module.tabs.map((tab) => (
            <button
              aria-current={tab.id === tabId ? 'page' : undefined}
              className={css.tab}
              key={tab.id}
              onClick={() => selectTab(tab.id)}
              type="button"
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      <section aria-live="polite" className={css.content} ref={content}>
        <div className={css.viewHeading}>
          <div>
            <span className={css.viewKicker}>{module.label}</span>
            <h2>{currentTab?.label ?? module.label}</h2>
          </div>
          <span className={css.modeBadge} data-mode={interactionMode}>
            {interactionModeLabel(interactionMode)}
          </span>
        </div>

        {moduleId === 'story' &&
          tabId === 'overview' &&
          bridge.projects.getSettings &&
          bridge.projects.updateSettings && (
            <ProjectSettingsCard
              key={`${project.projectId}:settings`}
              bridge={{
                getSettings: bridge.projects.getSettings,
                updateSettings: bridge.projects.updateSettings,
              }}
              projectId={project.projectId}
              contentRevision={contentRevision + reloadRevision}
              onSaved={(updatedProject) => {
                refresh();
                onProjectUpdated?.(updatedProject);
              }}
            />
          )}
        {moduleId === 'story' && tabId === 'overview' && (
          <ProjectCreativeBriefCard
            key={project.projectId}
            bridge={bridge.projects}
            projectId={project.projectId}
            onSaved={refresh}
            contentRevision={contentRevision}
          />
        )}

        {pendingFocus !== null && (
          <div className={css.focusNotice} data-state="pending" role="status">
            <span aria-hidden="true" className={css.focusPulse} />
            <div>
              <strong>AI 已定位到 {focusLabel(pendingFocus)}</strong>
              <span>
                {interactionMode === 'pinned'
                  ? '当前视图已固定，取消固定后可以跟随。'
                  : '当前处于手动浏览，项目空间不会自动跳转。'}
              </span>
            </div>
            {interactionMode !== 'pinned' && (
              <button onClick={followLatestFocus} type="button">
                查看
              </button>
            )}
          </div>
        )}

        {pendingFocus === null && activeFocus !== null && (
          <div className={css.focusNotice} data-state="applied" role="status">
            <span aria-hidden="true" className={css.focusPulse} />
            <div>
              <strong>AI 正在查看 {focusLabel(activeFocus)}</strong>
              <span>已同步到右侧项目内容，不会额外调用模型。</span>
            </div>
          </div>
        )}

        {reviewError?.projectId === project.projectId && (
          <div className={css.inlineError} role="alert">
            {reviewError.message}
          </div>
        )}

        {viewState.viewKey !== viewKey || viewState.status === 'loading' ? (
          <LoadingState />
        ) : viewState.status === 'error' ? (
          <ErrorState message={viewState.message} onRetry={refresh} />
        ) : (
          <>
            {isStoryboardView(viewState.data) && (
              <StoryboardScenePicker data={viewState.data} onSelect={setStoryboardSceneId} />
            )}
            {viewState.data.kind === 'storyboard' && viewState.data.selectedSceneId !== null && (
              <AutonomousSceneProductionControl
                action={
                  autonomousSceneAction?.viewKey === viewKey ? autonomousSceneAction.kind : null
                }
                error={
                  autonomousSceneError?.viewKey === viewKey ? autonomousSceneError.message : null
                }
                onCancel={cancelAutonomousSceneProduction}
                onOpenModelSettings={onOpenModelSettings}
                onStart={startAutonomousSceneProduction}
                run={viewState.data.autonomousRun}
                scriptSceneId={viewState.data.selectedSceneId}
              />
            )}
            {viewState.data.kind === 'workflow' &&
              (viewState.data.autonomousRun?.target === 'story_core' ? (
                <AutonomousStoryCreationStatus
                  onOpenModelSettings={onOpenModelSettings}
                  run={viewState.data.autonomousRun}
                />
              ) : (
                <AutonomousProjectCreationControl
                  action={
                    autonomousProjectAction?.viewKey === viewKey
                      ? autonomousProjectAction.kind
                      : null
                  }
                  error={
                    autonomousProjectError?.viewKey === viewKey
                      ? autonomousProjectError.message
                      : null
                  }
                  onCancel={cancelAutonomousProjectCreation}
                  onOpenModelSettings={onOpenModelSettings}
                  onResume={resumeAutonomousProjectCreation}
                  onStart={startAutonomousProjectCreation}
                  run={viewState.data.projectRun}
                />
              ))}
            <ProjectSpaceContent
              bridge={bridge}
              onSaved={refresh}
              data={viewState.data}
              focusTargetKey={activeFocus?.target?.key}
              onOpenModelSettings={onOpenModelSettings}
              onCancelSceneImageGeneration={cancelSceneImageGeneration}
              onRetrySceneImageGeneration={retrySceneImageGeneration}
              onStartSceneImageGeneration={startSceneImageGeneration}
              onReviewCandidate={reviewCandidate}
              projectId={project.projectId}
              reviewInProgress={candidateReview !== null}
              reviewingCandidateId={
                candidateReview?.projectId === project.projectId
                  ? candidateReview.candidateId
                  : null
              }
              sceneImageGenerationAction={
                sceneImageGenerationAction?.viewKey === viewKey
                  ? sceneImageGenerationAction.kind
                  : null
              }
              sceneImageGenerationError={
                sceneImageGenerationError?.viewKey === viewKey
                  ? sceneImageGenerationError.message
                  : null
              }
              tabId={tabId}
            />
          </>
        )}
      </section>
    </aside>
  );
}

function isStoryboardView(
  data: ProjectSpaceViewData,
): data is Extract<
  ProjectSpaceViewData,
  { readonly kind: 'generation' | 'shots' | 'storyboard' | 'storyboardRelease' }
> {
  return (
    data.kind === 'generation' ||
    data.kind === 'shots' ||
    data.kind === 'storyboard' ||
    data.kind === 'storyboardRelease'
  );
}

function StoryboardScenePicker({
  data,
  onSelect,
}: {
  readonly data: Extract<
    ProjectSpaceViewData,
    { readonly kind: 'generation' | 'shots' | 'storyboard' | 'storyboardRelease' }
  >;
  readonly onSelect: (scriptSceneId: string) => void;
}) {
  if (data.selectedSceneId === null) return null;
  const selected = data.scenes.find((scene) => scene.scriptSceneId === data.selectedSceneId);
  return (
    <label className={css.storyboardScenePicker}>
      <span>当前场景</span>
      <select
        aria-label="选择分镜场景"
        onChange={(event) => onSelect(event.currentTarget.value)}
        value={data.selectedSceneId}
      >
        {data.scenes.map((scene) => (
          <option key={scene.scriptSceneId} value={scene.scriptSceneId}>
            {scene.label}
          </option>
        ))}
      </select>
      {selected !== undefined && <small>{selected.heading}</small>}
    </label>
  );
}

function AutonomousProjectCreationControl({
  action,
  error,
  onCancel,
  onOpenModelSettings,
  onResume,
  onStart,
  run,
}: {
  readonly action: AutonomousProjectAction['kind'] | null;
  readonly error: string | null;
  readonly onCancel: (runId: string) => Promise<void>;
  readonly onOpenModelSettings?: (() => void) | undefined;
  readonly onResume: (runId: string) => Promise<void>;
  readonly onStart: () => Promise<void>;
  readonly run: AutonomousProjectCreationRun | null;
}) {
  const active = run?.status === 'queued' || run?.status === 'running';
  const blocked = run?.status === 'blocked';
  const completed = run?.progress.stages.completed ?? 0;
  const total = run?.progress.stages.total ?? 2;
  const stages = autonomousProjectStages(run);
  const status = run?.status ?? 'idle';
  const showModelSettings =
    onOpenModelSettings !== undefined && autonomousProjectNeedsModelSettings(run, error);

  return (
    <article aria-live="polite" className={css.autonomousSceneControl} data-status={status}>
      <div className={css.autonomousSceneHeader}>
        <div>
          <span>AI 故事与剧本</span>
          <h3>{autonomousProjectRunTitle(run)}</h3>
        </div>
        <strong>
          {completed}/{total}
        </strong>
      </div>
      <p>{autonomousProjectRunMessage(run)}</p>
      {run !== null && run.target === 'formal_screenplays' && (
        <p>正式剧本 {progressCounterLabel(run.progress.episodes)}</p>
      )}
      {run !== null && run.target === 'formal_storyboards' && (
        <p>
          正式剧本 {progressCounterLabel(run.progress.episodes)} · 正式分镜场景{' '}
          {progressCounterLabel(run.progress.scenes)}
        </p>
      )}
      <div
        aria-label={`故事与剧本进度 ${String(completed)}/${String(total)}`}
        className={css.progressTrack}
      >
        <span style={{ width: `${String((completed / total) * 100)}%` }} />
      </div>
      <div className={css.autonomousSceneStages}>
        {stages.map((stageId, index) => (
          <span data-state={autonomousProjectStageState(run, stageId, index)} key={stageId}>
            {autonomousProjectStageLabel(stageId)}
          </span>
        ))}
      </div>
      {error !== null && (
        <div className={css.autonomousSceneError} role="alert">
          {error}
        </div>
      )}
      <div className={css.autonomousSceneActions}>
        {showModelSettings && (
          <button onClick={onOpenModelSettings} type="button">
            切换模型
          </button>
        )}
        {active && run !== null ? (
          <button disabled={action !== null} onClick={() => void onCancel(run.runId)} type="button">
            {action === 'cancel' ? '正在停止…' : '停止一条龙创作'}
          </button>
        ) : blocked && run !== null ? (
          <>
            <button
              disabled={action !== null}
              onClick={() => void onCancel(run.runId)}
              type="button"
            >
              {action === 'cancel' ? '正在停止…' : '停止任务'}
            </button>
            <button
              data-primary
              disabled={action !== null}
              onClick={() => void onResume(run.runId)}
              type="button"
            >
              {action === 'resume' ? '正在继续…' : '让 AI 继续处理'}
            </button>
          </>
        ) : (
          <button
            data-primary
            disabled={action !== null}
            onClick={() => void onStart()}
            type="button"
          >
            {action === 'start'
              ? '正在启动…'
              : run === null || run.target === 'formal_screenplays'
                ? 'AI 一键完成故事、人物与剧本'
                : '开始新的故事与剧本任务'}
          </button>
        )}
      </div>
    </article>
  );
}

function AutonomousStoryCreationStatus({
  onOpenModelSettings,
  run,
}: {
  readonly onOpenModelSettings?: (() => void) | undefined;
  readonly run: AutonomousStoryCreationRun;
}) {
  const active = run.status === 'queued' || run.status === 'running';
  const timedOut =
    run.status === 'blocked' &&
    run.blocked !== null &&
    isModelTimeout(run.blocked.code, run.blocked.message);
  const title =
    run.status === 'completed'
      ? '故事核心已完成'
      : run.status === 'cancelled'
        ? '本次故事创作已停止'
        : run.status === 'blocked'
          ? timedOut
            ? '当前模型生成超时'
            : 'AI 需要处理一个故事问题'
          : run.status === 'failed'
            ? '故事创作没有完成'
            : run.activeStageId === 'story_core'
              ? '正在完成：故事核心'
              : '正在完成：创作设定';
  const message =
    run.status === 'completed'
      ? '创作设定和故事核心均已通过质量门并自动采用，后续人物、事件与剧本尚未启动。'
      : run.status === 'cancelled'
        ? '已经采用的故事内容仍然保留，后续内容没有启动。'
        : run.status === 'blocked'
          ? autonomousBlockerDescription(run)
          : run.status === 'failed'
            ? '这次没有生成可采用的故事核心，可以让 AI 基于失败原因重新处理。'
            : 'AI 会自动完成并采用这两步；通过故事核心后立即停止。';
  const stages = ['creative_brief', 'story_core'] as const;

  return (
    <article aria-live="polite" className={css.autonomousSceneControl} data-status={run.status}>
      <div className={css.autonomousSceneHeader}>
        <div>
          <span>AI 故事创作</span>
          <h3>{title}</h3>
        </div>
        <strong>
          {run.progress.completed}/{run.progress.total}
        </strong>
      </div>
      <p>{message}</p>
      {active && run.stageAttempt > 1 && (
        <p role="status">当前阶段正在进行第 {run.stageAttempt} 次尝试。</p>
      )}
      <div
        aria-label={`故事创作进度 ${String(run.progress.completed)}/${String(run.progress.total)}`}
        className={css.progressTrack}
      >
        <span
          style={{
            width: `${String((run.progress.completed / run.progress.total) * 100)}%`,
          }}
        />
      </div>
      <div className={css.autonomousSceneStages}>
        {stages.map((stageId, index) => {
          const state = run.completedStageIds.includes(stageId)
            ? 'complete'
            : active && run.activeStageId === stageId
              ? 'current'
              : index < run.progress.completed
                ? 'complete'
                : 'pending';
          return (
            <span data-state={state} key={stageId}>
              {stageId === 'creative_brief' ? '创作设定' : '故事核心'}
            </span>
          );
        })}
      </div>
      {timedOut && onOpenModelSettings !== undefined && (
        <div className={css.autonomousSceneActions}>
          <button data-primary onClick={onOpenModelSettings} type="button">
            切换模型
          </button>
        </div>
      )}
    </article>
  );
}

function AutonomousSceneProductionControl({
  action,
  error,
  onCancel,
  onOpenModelSettings,
  onStart,
  run,
  scriptSceneId,
}: {
  readonly action: 'cancel' | 'start' | null;
  readonly error: string | null;
  readonly onCancel: (runId: string) => Promise<void>;
  readonly onOpenModelSettings?: (() => void) | undefined;
  readonly onStart: (scriptSceneId: string) => Promise<void>;
  readonly run: AutonomousSceneCreationRun | null;
  readonly scriptSceneId: string;
}) {
  const active = run?.status === 'queued' || run?.status === 'running';
  const completed = run?.progress.completed ?? 0;
  const status = run?.status ?? 'idle';
  const stageLabel = autonomousSceneStageLabel(run?.activeStageId ?? null);
  const title = autonomousSceneRunTitle(run);
  const message = autonomousSceneRunMessage(run);
  const showModelSettings =
    onOpenModelSettings !== undefined && autonomousSceneNeedsModelSettings(run, error);

  return (
    <article aria-live="polite" className={css.autonomousSceneControl} data-status={status}>
      <div className={css.autonomousSceneHeader}>
        <div>
          <span>AI 一键制作本场</span>
          <h3>{title}</h3>
        </div>
        <strong>{completed}/3</strong>
      </div>
      <p>{message}</p>
      <div aria-label={`制作进度 ${String(completed)}/3`} className={css.progressTrack}>
        <span style={{ width: `${String((completed / 3) * 100)}%` }} />
      </div>
      <div className={css.autonomousSceneStages}>
        {(['directing', 'shots', 'storyboard_panels'] as const).map((stageId, index) => (
          <span data-state={autonomousSceneStageState(run, stageId, index)} key={stageId}>
            {autonomousSceneStageLabel(stageId)}
          </span>
        ))}
      </div>
      {error !== null && (
        <div className={css.autonomousSceneError} role="alert">
          {error}
        </div>
      )}
      <div className={css.autonomousSceneActions}>
        {showModelSettings && (
          <button onClick={onOpenModelSettings} type="button">
            切换模型
          </button>
        )}
        {active && run !== null ? (
          <button disabled={action !== null} onClick={() => void onCancel(run.runId)} type="button">
            {action === 'cancel' ? '正在停止…' : `停止${stageLabel}`}
          </button>
        ) : (
          <button
            data-primary
            disabled={action !== null}
            onClick={() => void onStart(scriptSceneId)}
            type="button"
          >
            {action === 'start'
              ? '正在启动…'
              : run === null
                ? 'AI 一键完成本场分镜'
                : 'AI 重新制作本场'}
          </button>
        )}
      </div>
    </article>
  );
}

function ProjectSpaceContent({
  bridge,
  onSaved,
  data,
  focusTargetKey,
  onOpenModelSettings,
  onCancelSceneImageGeneration,
  onRetrySceneImageGeneration,
  onStartSceneImageGeneration,
  onReviewCandidate,
  projectId,
  reviewInProgress,
  reviewingCandidateId,
  sceneImageGenerationAction,
  sceneImageGenerationError,
  tabId,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly onSaved: () => void;
  readonly data: ProjectSpaceViewData;
  readonly focusTargetKey?: string | undefined;
  readonly onOpenModelSettings?: (() => void) | undefined;
  readonly onCancelSceneImageGeneration: (runId: string) => Promise<void>;
  readonly onRetrySceneImageGeneration: (runId: string) => Promise<void>;
  readonly onStartSceneImageGeneration: (
    handoff: SceneMediaGenerationHandoff,
    scriptSceneId: string,
  ) => Promise<void>;
  readonly onReviewCandidate: (
    kind: CandidateKind,
    action: CandidateAction,
    candidateId: string,
  ) => Promise<void>;
  readonly projectId: string;
  readonly reviewInProgress: boolean;
  readonly reviewingCandidateId: string | null;
  readonly sceneImageGenerationAction: SceneImageGenerationAction['kind'] | null;
  readonly sceneImageGenerationError: string | null;
  readonly tabId: ProjectSpaceTabId;
}) {
  if (data.kind === 'overview') {
    const design =
      data.storyDocument === null || data.storyDocument === undefined
        ? data.overview?.currentStoryDesign
        : {
            ...data.storyDocument.current.content,
            version: data.storyDocument.current.versionNumber,
          };
    if (design === undefined) {
      return <EmptyState description="在对话中描述你的故事，AI 建立的正式内容会出现在这里。" />;
    }
    return (
      <div className={css.stack}>
        <MetricGrid
          items={[
            { label: '故事版本', value: `v${design.version}` },
            {
              label: '故事范围',
              value:
                design.completeStory === null
                  ? '故事核心'
                  : design.completeStory.seasons === undefined
                    ? `${String(design.completeStory.episodes.length)} 集完整故事`
                    : `${String(design.completeStory.seasons.length)} 季 · ${String(design.completeStory.episodes.length)} 集完整故事`,
            },
            { label: '完成度', value: design.completeStory === null ? '故事核' : '全剧设计' },
          ]}
        />
        <ContentCard eyebrow="故事梗概 · AI 可修改" title={design.title}>
          <p>{design.logline}</p>
        </ContentCard>
        {design.storyCore !== null && (
          <>
            <div className={css.storyOverviewNotice}>
              <strong>{design.completeStory === null ? '故事核心' : '全剧故事设计'}</strong>
              <span>
                以下内容均已正式采用；直接在对话中说想改哪一项，AI 会联动检查其余故事逻辑。
              </span>
            </div>
            <ContentCard eyebrow="核心前提 · AI 可修改" title="这个故事为何成立">
              <p>{design.storyCore.premise}</p>
            </ContentCard>
            {design.completeStory !== null && (
              <AdoptedCompleteStoryCards completeStory={design.completeStory} />
            )}
            <AdoptedStoryCoreCards
              storyCore={design.storyCore}
              themeDirection={design.themeDirection}
            />
          </>
        )}
      </div>
    );
  }

  if (data.kind === 'world') {
    if (data.snapshot === null) {
      return <EmptyState description="故事尚未建立人物与世界内容。" />;
    }
    if (tabId === 'storyline') {
      return <StorylineContent focusTargetKey={focusTargetKey} snapshot={data.snapshot} />;
    }
    return <WorldContent focusTargetKey={focusTargetKey} snapshot={data.snapshot} tabId={tabId} />;
  }

  if (data.kind === 'characters') {
    return (
      <CharactersContent
        focusTargetKey={focusTargetKey}
        snapshot={data.snapshot}
        visualBible={data.visualBible}
      />
    );
  }

  if (data.kind === 'characterDocuments') {
    return (
      <div className={css.stack}>
        <FormalCharacterDesignContent
          bridge={bridge}
          design={data.design}
          focusTargetKey={focusTargetKey}
          mediaWorkspace={data.mediaWorkspace}
          projectId={projectId}
          relationshipVersion={data.relationshipVersion}
          visualDocument={data.visualDocument}
        />
      </div>
    );
  }

  if (data.kind === 'storyWorldDocument') {
    return <FormalStoryWorldContent document={data.document} />;
  }

  if (data.kind === 'storylineDocuments') {
    return <FormalStorylineDocumentsContent documents={data.documents} />;
  }

  if (data.kind === 'storyKnowledge') {
    return (
      <StoryKnowledgeContent
        focusTargetKey={focusTargetKey}
        snapshot={data.snapshot}
        tabId={tabId}
      />
    );
  }

  if (data.kind === 'plot') {
    return <PlotContent focusTargetKey={focusTargetKey} snapshot={data.snapshot} tabId={tabId} />;
  }
  if (data.kind === 'scriptDocuments') {
    return (
      <ScriptDocumentWorkspace
        bridge={bridge}
        onSaved={onSaved}
        context={data.context}
        focusTargetKey={focusTargetKey}
        view={data.view}
      />
    );
  }
  if (data.kind === 'scriptEpisodes') {
    return (
      <ScriptEpisodesContent
        focusTargetKey={focusTargetKey}
        plot={data.plot}
        workspace={data.workspace}
      />
    );
  }
  if (data.kind === 'scriptScenes') {
    return (
      <ScriptScenesContent
        collection={data.collection}
        focusTargetKey={focusTargetKey}
        snapshot={data.snapshot}
        workspace={data.workspace}
      />
    );
  }
  if (data.kind === 'scripts') return <ScriptVersions collection={data.collection} />;

  if (data.kind === 'storyboard') {
    return (
      <StoryboardBoardContent bridge={bridge} projectId={projectId} workspace={data.workspace} />
    );
  }

  if (data.kind === 'shots') {
    return <StoryboardShotsContent workspace={data.workspace} />;
  }

  if (data.kind === 'storyboardRelease') {
    return <StoryboardContinuityContent workspace={data.workspace} />;
  }

  if (data.kind === 'productionIssues') {
    const workspace = data.workspace;
    return (
      <div className={css.stack}>
        <MetricGrid
          items={[
            { label: '发布', value: String(workspace.releases.length) },
            { label: '连续性报告', value: String(workspace.continuityReports.length) },
            { label: '预演时间线', value: String(workspace.animaticTimelineVersions.length) },
          ]}
        />
        <WorkspaceState state={workspace.state} />
        <IssueList issues={workspace.issues} />
      </div>
    );
  }

  if (data.kind === 'generation') {
    return (
      <MediaGenerationContent
        action={sceneImageGenerationAction}
        bridge={bridge}
        error={sceneImageGenerationError}
        imageRun={data.imageRun}
        mediaWorkspace={data.mediaWorkspace}
        outdatedImageRun={data.outdatedImageRun}
        onCancel={onCancelSceneImageGeneration}
        onOpenModelSettings={onOpenModelSettings}
        onRetry={onRetrySceneImageGeneration}
        onStart={onStartSceneImageGeneration}
        projectId={projectId}
        selectedSceneId={data.selectedSceneId}
        tabId={tabId}
        targets={data.targets}
        workspace={data.workspace}
      />
    );
  }

  if (data.kind === 'pending') {
    return (
      <PendingCandidatesContent
        creativeBrief={data.creativeBrief}
        directing={data.directing}
        focusTargetKey={focusTargetKey}
        onOpenModelSettings={onOpenModelSettings}
        onReviewCandidate={onReviewCandidate}
        plot={data.plot}
        plotStructure={data.plotStructure}
        reviewInProgress={reviewInProgress}
        reviewingCandidateId={reviewingCandidateId}
        scenePlanning={data.scenePlanning}
        screenplays={data.screenplays}
        scripts={data.scripts}
        shotDesign={data.shotDesign}
        storyboardPanels={data.storyboardPanels}
        storyCore={data.storyCore}
        worldSnapshot={data.worldSnapshot}
      />
    );
  }

  if (data.kind === 'artifacts') return <ArtifactContent items={data.items} tabId={tabId} />;
  if (data.kind === 'workflow') {
    return (
      <WorkflowContent
        autonomousRun={data.autonomousRun}
        projectRun={data.projectRun}
        workflow={data.workflow}
      />
    );
  }

  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          {
            label: '故事',
            value:
              data.overview === null ? '未建立' : `v${data.overview.currentStoryDesign.version}`,
          },
          {
            label: '剧情',
            value:
              data.plot.currentVersion === null ? '未建立' : `v${data.plot.currentVersion.version}`,
          },
          { label: '剧本版本', value: String(data.scripts.items.length) },
        ]}
      />
      <ContentCard eyebrow="版本关系" title="正式内容版本">
        <p>这里汇总项目当前故事、剧情和剧本版本，切换视图不会创建新版本。</p>
      </ContentCard>
    </div>
  );
}

function AdoptedCompleteStoryCards({
  completeStory,
}: {
  readonly completeStory: CompleteStoryDocument;
}) {
  const episodeItems = completeStory.episodes.map((episode) => {
    const season = completeStory.seasons?.find(
      (candidate) =>
        episode.episodeNumber >= candidate.startEpisodeNumber &&
        episode.episodeNumber <= candidate.endEpisodeNumber,
    );
    return {
      groupKey: season === undefined ? undefined : `season:${String(season.seasonNumber)}`,
      groupLabel: season === undefined ? undefined : `第 ${String(season.seasonNumber)} 季`,
      key: `episode:${String(episode.episodeNumber)}`,
      label: episode.title,
      meta: `${season === undefined ? '' : `第 ${String(season.seasonNumber)} 季 · `}第 ${String(episode.episodeNumber)} 集`,
      searchText: [episode.openingHook, episode.revelation, episode.closingHook].join('\n'),
      summary: episode.episodeGoal,
      value: episode,
    } satisfies CollectionExplorerItem<(typeof completeStory.episodes)[number]>;
  });
  return (
    <>
      <ContentCard eyebrow="完整故事 · AI 可修改" title="从开端到结局">
        <p>{completeStory.synopsis}</p>
      </ContentCard>
      <ContentCard eyebrow="真相与因果 · AI 可修改" title="故事实际发生了什么">
        <p>{completeStory.causalSpine.storyTruth}</p>
        <StoryOverviewFields
          items={completeStory.causalSpine.causalChain.map((link, index) => ({
            label: `因果 ${String(index + 1)}`,
            value: `${link.cause} → ${link.effect}`,
          }))}
        />
      </ContentCard>
      <ContentCard eyebrow="结局锁定 · AI 可修改" title="核心问题已经得到回答">
        <StoryOverviewFields
          items={[
            { label: '最终答案', value: completeStory.ending.centralQuestionAnswer },
            { label: '主角选择', value: completeStory.ending.protagonistChoice },
            { label: '付出代价', value: completeStory.ending.cost },
            { label: '关系结果', value: completeStory.ending.relationshipOutcome },
            { label: '最终状态', value: completeStory.ending.finalState },
          ]}
        />
      </ContentCard>
      {completeStory.seasons !== undefined && (
        <>
          <div className={css.storyOverviewNotice}>
            <strong>分季蓝图</strong>
            <span>每季有独立目标和季终状态，共同推进全剧因果链。</span>
          </div>
          {completeStory.seasons.map((season) => (
            <ContentCard
              eyebrow={`第 ${String(season.seasonNumber)} 季 · 第 ${String(season.startEpisodeNumber)}–${String(season.endEpisodeNumber)} 集 · AI 可修改`}
              key={season.seasonNumber}
              title={season.title}
            >
              <StoryOverviewFields
                items={[
                  { label: '季度目标', value: season.seasonGoal },
                  { label: '核心冲突', value: season.centralConflict },
                  { label: '季终高潮', value: season.climax },
                  { label: '季终状态', value: season.endingState },
                  {
                    label: season.nextSeasonHook === null ? '全剧收束' : '跨季钩子',
                    value: season.nextSeasonHook ?? '本季完成全剧最终回收。',
                  },
                ]}
              />
            </ContentCard>
          ))}
        </>
      )}
      <div className={css.storyOverviewNotice}>
        <strong>逐集故事大纲</strong>
        <span>每一集都必须产生新的决定、关系、资源或信息状态。</span>
      </div>
      <CollectionExplorer
        emptyDescription="当前筛选条件下没有分集故事。"
        items={episodeItems}
        renderDetail={({ value: episode }) => (
          <ContentCard
            eyebrow={`${episodeSeasonLabel(completeStory, episode.episodeNumber)}第 ${String(episode.episodeNumber)} 集 · AI 可修改`}
            title={episode.title}
          >
            <p>{episode.synopsis}</p>
            <StoryOverviewFields
              items={[
                { label: '开场钩子', value: episode.openingHook },
                { label: '本集目标', value: episode.episodeGoal },
                { label: '现实阻力', value: episode.complication },
                { label: '新揭示', value: episode.revelation },
                { label: '人物决定', value: episode.decision },
                { label: '状态变化', value: episode.stateChange },
                { label: '结尾钩子', value: episode.closingHook },
              ]}
            />
          </ContentCard>
        )}
        searchLabel="搜索集数、标题或剧情"
      />
      <ContentCard eyebrow="伏笔与回收 · AI 可修改" title="重要信息何时出现、何时兑现">
        <StoryOverviewFields
          items={completeStory.causalSpine.setupPayoffs.map((item, index) => ({
            label: `伏笔 ${String(index + 1)} · 第 ${String(item.introducedInEpisode)}→${String(item.payoffEpisode)} 集`,
            value: `${item.setup} → ${item.payoff}`,
          }))}
        />
      </ContentCard>
    </>
  );
}

function episodeSeasonLabel(story: CompleteStoryDocument, episodeNumber: number): string {
  const season = story.seasons?.find(
    (candidate) =>
      episodeNumber >= candidate.startEpisodeNumber && episodeNumber <= candidate.endEpisodeNumber,
  );
  return season === undefined ? '' : `第 ${String(season.seasonNumber)} 季 · `;
}

function AdoptedStoryCoreCards({
  storyCore,
  themeDirection,
}: {
  readonly storyCore: StoryCoreDocument;
  readonly themeDirection: string | null;
}) {
  return (
    <>
      <ContentCard eyebrow="主角与目标 · AI 可修改" title={storyCore.protagonistDrive.role}>
        <StoryOverviewFields
          items={[
            { label: '外在目标', value: storyCore.protagonistDrive.externalGoal },
            { label: '内在需要', value: storyCore.protagonistDrive.innerNeed },
          ]}
        />
      </ContentCard>
      <ContentCard eyebrow="冲突与选择 · AI 可修改" title={storyCore.dramaticQuestion}>
        <StoryOverviewFields
          items={[
            { label: '两难选择', value: storyCore.centralConflict.dilemma },
            { label: '主要阻力', value: storyCore.centralConflict.opposition },
          ]}
        />
      </ContentCard>
      <ContentCard eyebrow="失败代价 · AI 可修改" title="如果主角失败，会真正失去什么">
        <StoryOverviewFields
          items={[
            { label: '个人代价', value: storyCore.stakes.personal },
            { label: '关系代价', value: storyCore.stakes.relational },
            { label: '更广影响', value: storyCore.stakes.wider },
          ]}
        />
      </ContentCard>
      <ContentCard eyebrow="故事推进 · AI 可修改" title="故事如何持续制造变化">
        <StoryOverviewFields
          items={[
            { label: '反复机制', value: storyCore.storyEngine.recurringMechanism },
            { label: '升级方式', value: storyCore.storyEngine.escalationPattern },
          ]}
        />
      </ContentCard>
      <ContentCard eyebrow="情感与结局 · AI 可修改" title="观众最终获得什么体验">
        <StoryOverviewFields
          items={[
            { label: '观众体验', value: storyCore.emotionalPromise.audienceExperience },
            { label: '结局方向', value: storyCore.emotionalPromise.endingDirection },
          ]}
        />
      </ContentCard>
      <ContentCard eyebrow="主题论证 · AI 可修改" title="故事最终要证明什么">
        <StoryOverviewFields
          items={[
            ...(themeDirection === null ? [] : [{ label: '主题方向', value: themeDirection }]),
            { label: '作品立场', value: storyCore.thematicArgument.position },
            { label: '反方立场', value: storyCore.thematicArgument.counterPosition },
            { label: '人物转变', value: storyCore.thematicArgument.transformation },
          ]}
        />
      </ContentCard>
    </>
  );
}

function FormalStoryWorldContent({
  document,
}: {
  readonly document: Extract<
    ProjectSpaceViewData,
    { readonly kind: 'storyWorldDocument' }
  >['document'];
}) {
  const content = document.current.content;
  const world = content.world;
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '故事版本', value: `v${String(document.current.versionNumber)}` },
          { label: '内容来源', value: '正式故事设计' },
          { label: '世界规则', value: String(world?.governingRules.length ?? 0) },
        ]}
      />
      <div className={css.storyOverviewNotice}>
        <strong>世界属于故事设计</strong>
        <span>这里是正式故事的独立展示，不会再启动单独的“人物与世界”候选流程。</span>
      </div>
      {world === null ? (
        <>
          <ContentCard eyebrow="正式故事 · 兼容视图" title="世界前提">
            <p>{content.storyCore.premise}</p>
          </ContentCard>
          <ContentCard eyebrow="尚待结构化" title="世界规则">
            <p>
              这个旧版本尚未保存结构化世界字段；下次修改故事时，AI
              会把时间地点、世界前提和约束规则补入同一份正式故事。
            </p>
          </ContentCard>
        </>
      ) : (
        <>
          <ContentCard eyebrow="时间与地点 · AI 可修改" title="故事发生在哪里">
            <p>{world.timeAndPlace}</p>
          </ContentCard>
          <ContentCard eyebrow="世界前提 · AI 可修改" title="这个世界为何不同">
            <p>{world.worldPremise}</p>
          </ContentCard>
          <ContentCard eyebrow="世界规则 · AI 可修改" title="事件必须遵守的约束">
            <StoryOverviewFields
              items={world.governingRules.map((rule, index) => ({
                label: `规则 ${String(index + 1)}`,
                value: rule,
              }))}
            />
          </ContentCard>
        </>
      )}
    </div>
  );
}

function FormalStorylineDocumentsContent({
  documents,
}: {
  readonly documents: Extract<
    ProjectSpaceViewData,
    { readonly kind: 'storylineDocuments' }
  >['documents'];
}) {
  if (documents.length === 0) {
    return <EmptyState description="正式故事和人物已经就绪；请在对话中继续创作分集故事线。" />;
  }
  const ordered = documents.toSorted(
    (left, right) => left.current.content.episodeNumber - right.current.content.episodeNumber,
  );
  const eventCount = ordered.reduce(
    (count, document) => count + document.current.content.events.length,
    0,
  );
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '正式分集', value: String(ordered.length) },
          { label: '故事事件', value: String(eventCount) },
          {
            label: '最新版本',
            value: `v${String(Math.max(...ordered.map((document) => document.current.versionNumber)))}`,
          },
        ]}
      />
      <div className={css.storyOverviewNotice}>
        <strong>故事线独立成稿</strong>
        <span>每一集单独保存版本，并绑定当前故事、人物和关系版本。</span>
      </div>
      <ContentCard eyebrow="全剧故事线" title="事件与因果总览">
        <p>{ordered[0]?.current.content.summary}</p>
      </ContentCard>
      {ordered.map((document) => (
        <div className={css.stack} key={document.documentId}>
          <div className={css.storyOverviewNotice}>
            <strong>第 {String(document.current.content.episodeNumber)} 集</strong>
            <span>版本 v{String(document.current.versionNumber)}</span>
          </div>
          {document.current.content.events
            .toSorted((left, right) => left.sequenceInEpisode - right.sequenceInEpisode)
            .map((event) => (
              <ContentCard
                eyebrow={`事件 ${String(event.sequenceInEpisode)} · ${storylineEventTypeLabel(event.eventType)}`}
                key={event.eventKey}
                title={event.title}
              >
                <StoryOverviewFields
                  items={[
                    { label: '触发', value: event.trigger },
                    { label: '目标', value: event.objective },
                    { label: '行动', value: event.action },
                    { label: '转折', value: event.turn },
                    { label: '结果', value: event.outcome },
                    { label: '风险', value: event.stakes },
                    ...(event.predecessorEventKeys.length === 0
                      ? []
                      : [{ label: '直接前因', value: event.predecessorEventKeys.join('、') }]),
                    ...(event.episodeEndHook === null
                      ? []
                      : [{ label: '集尾钩子', value: event.episodeEndHook }]),
                  ]}
                />
              </ContentCard>
            ))}
        </div>
      ))}
    </div>
  );
}

function storylineEventTypeLabel(eventType: string): string {
  return (
    {
      action: '行动',
      decision: '决定',
      deception: '欺骗',
      discovery: '发现',
      movement: '移动',
      relationship_change: '关系变化',
      revelation: '揭示',
      rule_effect: '规则生效',
      transfer: '转移',
    }[eventType] ?? eventType
  );
}

function StoryOverviewFields({
  items,
}: {
  readonly items: readonly { readonly label: string; readonly value: string }[];
}) {
  return (
    <dl className={css.storyOverviewFields}>
      {items.map((item) => (
        <div className={css.storyOverviewField} key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function StoryboardBoardContent({
  bridge,
  projectId,
  workspace,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly projectId: string;
  readonly workspace: StoryboardWorkspace;
}) {
  const timing = workspace.currentTimingPlan;
  const panelsByVersion = new Map(
    workspace.panelVersions.map((panel) => [panel.panelVersionId, panel]),
  );

  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '画板', value: String(timing?.items.length ?? 0) },
          { label: '分镜帧', value: String(workspace.panelVersions.length) },
          {
            label: '总时长',
            value:
              timing === null
                ? '—'
                : formatFrameDuration(timing.totalDurationFrames, timing.frameRate),
          },
        ]}
      />
      {workspace.state !== 'ready' && <WorkspaceState state={workspace.state} />}
      {timing === null ? (
        <StoryboardNextStep state={workspace.state} />
      ) : (
        <StoryboardPanelPage
          bridge={bridge}
          key={timing.timingPlanVersionId}
          panelsByVersion={panelsByVersion}
          projectId={projectId}
          timing={timing}
        />
      )}
      <IssueList issues={workspace.issues} />
    </div>
  );
}

function StoryboardPanelPage({
  bridge,
  panelsByVersion,
  projectId,
  timing,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly panelsByVersion: ReadonlyMap<string, StoryboardWorkspace['panelVersions'][number]>;
  readonly projectId: string;
  readonly timing: NonNullable<StoryboardWorkspace['currentTimingPlan']>;
}) {
  const [page, setPage] = useState(0);
  const entries = timing.items.flatMap((item, itemIndex) =>
    item.panelVersionIds.flatMap((panelVersionId) => {
      const panel = panelsByVersion.get(panelVersionId);
      return panel === undefined ? [] : [{ item, itemIndex, panel }];
    }),
  );
  const pageCount = Math.max(1, Math.ceil(entries.length / IMAGE_PREVIEW_PAGE_SIZE));
  const visiblePage = Math.min(page, pageCount - 1);
  const start = visiblePage * IMAGE_PREVIEW_PAGE_SIZE;
  const visibleEntries = entries.slice(start, start + IMAGE_PREVIEW_PAGE_SIZE);
  const groups: Array<{
    item: (typeof timing.items)[number];
    itemIndex: number;
    panels: StoryboardWorkspace['panelVersions'][number][];
  }> = [];
  for (const entry of visibleEntries) {
    const previous = groups.at(-1);
    if (previous?.item.sequenceItemId === entry.item.sequenceItemId) {
      previous.panels.push(entry.panel);
    } else {
      groups.push({ item: entry.item, itemIndex: entry.itemIndex, panels: [entry.panel] });
    }
  }

  if (entries.length === 0) {
    return <EmptyState description="当前节奏计划还没有可显示的正式分镜画面。" />;
  }
  return (
    <div className={css.storyboardSequence}>
      {groups.map(({ item, itemIndex, panels }) => (
        <section
          className={css.storyboardBeat}
          key={`${item.sequenceItemId}:${panels[0]?.panelVersionId ?? 'empty'}`}
        >
          <div className={css.storyboardBeatHeader}>
            <div>
              <span>镜头 {itemIndex + 1}</span>
              <strong>
                {formatFrameDuration(item.durationFrames, timing.frameRate)} ·{' '}
                {item.panelVersionIds.length} 张画板
              </strong>
            </div>
            <small>{transitionLabel(item.transitionInFrames, item.transitionOutFrames)}</small>
          </div>
          <div className={css.storyboardPanelGrid}>
            {panels.map((panel) => (
              <article className={css.storyboardPanel} key={panel.panelVersionId}>
                <StoryboardPanelPreview
                  bridge={bridge}
                  panel={panel}
                  projectId={projectId}
                  timecode={formatFrameDuration(panel.relativeFrame, timing.frameRate)}
                />
                <div className={css.panelCopy}>
                  <strong>{panel.caption}</strong>
                  <p>{panel.actionState}</p>
                  <small>{panel.framing.cameraState}</small>
                  <div className={css.inlineStats}>
                    <span>{cinematicConceptLabel(panel.framing.scaleConceptId)}</span>
                    {panel.framing.angleConceptId !== null && (
                      <span>{cinematicConceptLabel(panel.framing.angleConceptId)}</span>
                    )}
                    <span>{panel.artifact === null ? '待绘制' : '已有画面'}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      <PreviewPagination
        ariaLabel="分镜板分页"
        onPageChange={setPage}
        page={visiblePage}
        pageCount={pageCount}
      />
    </div>
  );
}

function StoryboardPanelPreview({
  bridge,
  panel,
  projectId,
  timecode,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly panel: StoryboardWorkspace['panelVersions'][number];
  readonly projectId: string;
  readonly timecode: string;
}) {
  const preview = useVerifiedArtifactPreview({
    artifactId: panel.artifact?.artifactId ?? null,
    bridge,
    expectedSha256: panel.artifact?.sha256 ?? null,
    projectId,
  });
  return (
    <div className={css.panelPreview} data-kind={panel.kind} data-preview-state={preview.status}>
      {preview.url !== null && (
        <img
          alt={`分镜画面：${panel.caption}`}
          className={css.panelPreviewImage}
          src={preview.url}
        />
      )}
      <span>{panelKindLabel(panel.kind)}</span>
      <strong>{timecode}</strong>
    </div>
  );
}

type VerifiedArtifactPreviewState = {
  readonly key: string;
  readonly status: 'error' | 'ready';
  readonly url: string | null;
};

function useVerifiedArtifactPreview(input: {
  readonly artifactId: string | null;
  readonly bridge: ProjectSpaceBridge;
  readonly expectedSha256: string | null;
  readonly projectId: string;
}): { readonly status: 'error' | 'idle' | 'loading' | 'ready'; readonly url: string | null } {
  const [loaded, setLoaded] = useState<VerifiedArtifactPreviewState | null>(null);
  const readImagePreview = input.bridge.artifacts.readImagePreview;
  const key = `${input.projectId}:${input.artifactId ?? 'none'}:${input.expectedSha256 ?? 'any'}`;

  useEffect(() => {
    if (input.artifactId === null || readImagePreview === undefined) return;
    let disposed = false;
    let objectUrl: string | null = null;
    void readImagePreview(input.projectId, input.artifactId)
      .then((result) => {
        if (input.expectedSha256 !== null && result.sha256 !== input.expectedSha256) {
          throw new Error('Image preview digest does not match the storyboard binding.');
        }
        const bytes = Uint8Array.from(result.bytes);
        objectUrl = URL.createObjectURL(new Blob([bytes.buffer], { type: result.mediaType }));
        if (disposed) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setLoaded({ key, status: 'ready', url: objectUrl });
      })
      .catch(() => {
        if (!disposed) setLoaded({ key, status: 'error', url: null });
      });
    return () => {
      disposed = true;
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    };
  }, [input.artifactId, input.expectedSha256, input.projectId, key, readImagePreview]);

  if (input.artifactId === null || readImagePreview === undefined) {
    return { status: 'idle', url: null };
  }
  if (loaded?.key !== key) return { status: 'loading', url: null };
  return { status: loaded.status, url: loaded.url };
}

function StoryboardShotsContent({ workspace }: { readonly workspace: ShotWorkspace }) {
  const sequence = workspace.currentSequence;
  const plansByVersion = new Map(
    workspace.planVersions.map((plan) => [plan.shotPlanVersionId, plan]),
  );

  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '镜头', value: String(sequence?.items.length ?? 0) },
          {
            label: '总时长',
            value:
              sequence === null
                ? '—'
                : formatFrameDuration(sequence.totalDurationFrames, sequence.frameRate),
          },
          { label: '生成准备', value: readinessLabel(workspace.freshness.readiness) },
        ]}
      />
      {workspace.state !== 'ready' && <WorkspaceState state={workspace.state} />}
      {sequence === null ? (
        <StoryboardNextStep state={workspace.state} />
      ) : (
        <div className={css.storyboardSequence}>
          {sequence.items.slice(0, 80).map((item) => {
            const plan = plansByVersion.get(item.shotPlanVersionId);
            if (plan === undefined) return null;
            return (
              <article className={css.shotCard} key={item.sequenceItemId}>
                <div className={css.shotHeader}>
                  <div>
                    <span>{item.productionCode}</span>
                    <h3>{plan.purpose}</h3>
                  </div>
                  <span data-state={plan.reviewState}>{shotReviewLabel(plan.reviewState)}</span>
                </div>
                <p className={css.shotEmotionalTarget}>{plan.emotionalTarget}</p>
                <div className={css.inlineStats}>
                  <span>{cinematicConceptLabel(plan.camera.scaleConceptId)}</span>
                  <span>{cameraHeightLabel(plan.camera.cameraHeight)}</span>
                  <span>{cameraMovementLabel(plan.camera.movementConceptIds)}</span>
                  <span>{formatFrameDuration(item.targetDurationFrames, sequence.frameRate)}</span>
                  <span>{mediaTargetLabel(plan.capabilityRequirement.targetMedia)}</span>
                </div>
                <div className={css.shotSections}>
                  <ShotDetail title="表演与动作" values={plan.performanceActions} />
                  <ShotDetail
                    title="摄影设计"
                    values={[
                      plan.camera.lensIntent,
                      plan.camera.depthOfFieldIntent,
                      screenDirectionLabel(plan.camera.screenDirection),
                    ]}
                  />
                  <ShotDetail
                    title="声音与剪辑"
                    values={[
                      plan.sound.ambienceIntent,
                      ...plan.sound.soundIntents,
                      `${rhythmRoleLabel(plan.editorial.rhythmRole)} · ${shotTransitionLabel(plan.editorial.transitionOut)}`,
                    ]}
                  />
                  <ShotDetail
                    title="生成规格"
                    values={[
                      `${plan.capabilityRequirement.widthPixels} × ${plan.capabilityRequirement.heightPixels}`,
                      controlCapabilitiesLabel(plan.capabilityRequirement.controlCapabilities),
                      privacyLabel(plan.capabilityRequirement.privacy),
                    ]}
                  />
                </div>
                {plan.continuityIntents.length > 0 && (
                  <div className={css.continuitySummary}>
                    <strong>连续性约束</strong>
                    {plan.continuityIntents.slice(0, 6).map((intent) => (
                      <p key={`${intent.dimension}:${intent.note}`}>
                        {continuityDimensionLabel(intent.dimension)}：{intent.note}
                      </p>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {sequence !== null && sequence.items.length > 80 && (
        <p className={css.truncationNotice}>这里只显示前 80 个镜头，缩小场景范围可查看其余内容。</p>
      )}
      <IssueList issues={workspace.freshness.issues.map((issue) => issue.message)} />
    </div>
  );
}

function ShotDetail({
  title,
  values,
}: {
  readonly title: string;
  readonly values: readonly string[];
}) {
  const visible = values.filter((value) => value.trim().length > 0);
  if (visible.length === 0) return null;
  return (
    <section className={css.shotDetail}>
      <strong>{title}</strong>
      {visible.slice(0, 6).map((value) => (
        <p key={value}>{value}</p>
      ))}
    </section>
  );
}

function StoryboardContinuityContent({
  workspace,
}: {
  readonly workspace: StoryboardReleaseWorkspace;
}) {
  const report =
    workspace.currentContinuityReportVersionId === null
      ? null
      : (workspace.continuityReports.find(
          (candidate) =>
            candidate.continuityReportVersionId === workspace.currentContinuityReportVersionId,
        ) ?? null);
  const animatic =
    workspace.currentAnimaticTimelineVersionId === null
      ? null
      : (workspace.animaticTimelineVersions.find(
          (candidate) =>
            candidate.animaticTimelineVersionId === workspace.currentAnimaticTimelineVersionId,
        ) ?? null);
  const release =
    workspace.currentReleaseId === null
      ? null
      : (workspace.releases.find(
          (candidate) => candidate.storyboardReleaseId === workspace.currentReleaseId,
        ) ?? null);

  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          {
            label: '连续性',
            value: report === null ? '未检查' : continuityResultLabel(report.overallResult),
          },
          {
            label: '预演',
            value:
              animatic === null
                ? '未建立'
                : formatFrameDuration(animatic.totalDurationFrames, animatic.frameRate),
          },
          {
            label: '发布',
            value: release === null ? '未发布' : releaseLifecycleLabel(release.lifecycle),
          },
        ]}
      />
      {workspace.state !== 'ready' && workspace.state !== 'released' && (
        <WorkspaceState state={workspace.state} />
      )}
      {report === null ? (
        <StoryboardNextStep state={workspace.state} />
      ) : report.items.length === 0 ? (
        <ContentCard eyebrow="连续性检查" title="没有发现跨镜头连续性问题">
          <p>当前镜头的动作、视线、空间、服化道与声音状态可以继续进入预演。</p>
        </ContentCard>
      ) : (
        <div className={css.continuityList}>
          {report.items.slice(0, 80).map((item, index) => (
            <article
              className={css.continuityItem}
              data-outcome={item.outcome}
              key={`${item.continuityEdgeId}:${item.dimension}`}
            >
              <div>
                <span>{continuityResultLabel(item.outcome)}</span>
                <strong>{continuityDimensionLabel(item.dimension)}</strong>
              </div>
              <p>{item.message}</p>
              {(item.fromValue !== null || item.toValue !== null) && (
                <small>
                  镜头 {index + 1}：{item.fromValue ?? '未声明'} → {item.toValue ?? '未声明'}
                </small>
              )}
              {item.suggestion !== null && <em>{item.suggestion}</em>}
            </article>
          ))}
        </div>
      )}
      {animatic !== null && (
        <ContentCard
          eyebrow="动态预演"
          title={`v${animatic.version} · ${animatic.panelClips.length} 段画板`}
        >
          <p>{animatic.scratchCues.length} 条对白、环境和声音提示已进入时间线。</p>
        </ContentCard>
      )}
      {release !== null && (
        <ContentCard eyebrow="分镜发布" title={`第 ${release.releaseSequence} 次发布`}>
          <p>{release.changeSummary}</p>
          <p className={css.secondaryText}>{release.compatibilityDeclaration}</p>
        </ContentCard>
      )}
      <IssueList issues={workspace.issues} />
    </div>
  );
}

function StoryboardNextStep({ state }: { readonly state: string }) {
  const description =
    state === 'blocked'
      ? '先在对话中完成正式剧本和场景，再让 AI 为具体场景设计镜头。'
      : state === 'stale'
        ? '剧本或镜头已经变化，请在对话中让 AI 重新检查并更新这部分分镜。'
        : '在对话中说“把第一场拆成镜头”，AI 的方案确认后会完整出现在这里。';
  return <EmptyState description={description} />;
}

function StoryKnowledgeContent({
  focusTargetKey,
  snapshot,
  tabId,
}: {
  readonly focusTargetKey?: string | undefined;
  readonly snapshot: StoryKnowledgeSnapshot;
  readonly tabId: ProjectSpaceTabId;
}) {
  const nodeNames = new Map(snapshot.nodes.map((node) => [node.nodeId, node.displayName]));
  const subjectNames = new Map([
    ...nodeNames,
    ...snapshot.relationships.map(
      (relationship) => [relationship.relationshipId, relationship.displayName] as const,
    ),
  ]);
  const characters = snapshot.nodes.filter((node) => node.nodeTypeKey === 'nos.core.character');
  const worldNodes = snapshot.nodes.filter((node) => node.nodeTypeKey !== 'nos.core.character');

  if (tabId === 'characters') {
    if (characters.length === 0) {
      return (
        <EmptyState description="当前项目还没有正式人物。让 AI 创建或修改人物后会立即出现在这里。" />
      );
    }
    return (
      <div className={css.stack}>
        {snapshot.characterDesign !== null && snapshot.characterDesign !== undefined && (
          <FormalCharacterDesignContent design={snapshot.characterDesign} />
        )}
        <StoryKnowledgeMetrics snapshot={snapshot} />
        {characters.map((character) => {
          const relationships = snapshot.relationships.filter((relationship) =>
            relationship.participants.some(
              (participant) => participant.nodeId === character.nodeId,
            ),
          );
          const facts = snapshot.facts.filter((fact) => fact.subjectNodeId === character.nodeId);
          return (
            <ContentCard
              eyebrow="人物知识节点 · AI 可修改"
              focusKey={`entity:${character.nodeId}`}
              focused={focusTargetKey === `entity:${character.nodeId}`}
              key={character.nodeId}
              title={character.displayName}
            >
              {character.description !== '' && <p>{character.description}</p>}
              <StorylineReferenceList
                emptyLabel="尚未建立人物关系"
                label="人物关系"
                values={relationships.map((relationship) =>
                  relationshipParticipantLabel(relationship, character.nodeId, nodeNames),
                )}
              />
              <StorylineReferenceList
                emptyLabel="尚未建立时间事实"
                label="当前事实"
                values={facts.map((fact) => knowledgeFactLabel(fact.predicateKey, fact.value))}
              />
            </ContentCard>
          );
        })}
      </div>
    );
  }

  if (tabId === 'storyline') {
    const events = snapshot.events.toSorted(
      (left, right) =>
        left.worldRange.startOrdinal - right.worldRange.startOrdinal ||
        left.title.localeCompare(right.title, 'zh-CN'),
    );
    const eventNames = new Map(events.map((event) => [event.eventId, event.title]));
    if (events.length === 0) {
      return (
        <EmptyState description="当前项目还没有正式故事事件。让 AI 继续发展故事线即可建立因果链。" />
      );
    }
    return (
      <div className={css.stack}>
        <StoryKnowledgeMetrics snapshot={snapshot} />
        {events.map((event, index) => (
          <ContentCard
            eyebrow={`事件 ${String(index + 1)} · ${ontologyLabel(event.eventTypeKey)}`}
            focusKey={`event:${event.eventId}`}
            focused={focusTargetKey === `event:${event.eventId}`}
            key={event.eventId}
            title={event.title}
          >
            {event.summary !== '' && <p>{event.summary}</p>}
            <p>
              <strong>故事时间</strong>
              {knowledgeTimeRangeLabel(event.worldRange)}
            </p>
            <p>
              <strong>地点</strong>
              {event.locationNodeId === null
                ? '未指定固定地点'
                : (nodeNames.get(event.locationNodeId) ?? '未识别的地点')}
            </p>
            <StorylineReferenceList
              emptyLabel="故事起点（无前置事件）"
              label="因果前置"
              values={event.causalPredecessorIds.map(
                (eventId) => eventNames.get(eventId) ?? '未识别的正式事件',
              )}
            />
            <StorylineReferenceList
              emptyLabel="无明确参与者"
              label="参与者"
              values={event.participants.map(
                (participant) =>
                  `${nodeNames.get(participant.nodeId) ?? '未识别节点'}（${ontologyLabel(participant.roleKey)}）`,
              )}
            />
            <StorylineReferenceList
              emptyLabel="没有单独的设定依据"
              label="证据"
              values={event.evidence.map((evidence) =>
                evidence.kind === 'author_decision'
                  ? evidence.note
                  : `来源：${evidence.locatorLabel}`,
              )}
            />
          </ContentCard>
        ))}
      </div>
    );
  }

  if (
    worldNodes.length === 0 &&
    snapshot.relationships.length === 0 &&
    snapshot.facts.length === 0
  ) {
    return (
      <EmptyState description="当前项目还没有正式世界内容。让 AI 补充地点、道具、组织或世界规则。" />
    );
  }
  return (
    <div className={css.stack}>
      <StoryKnowledgeMetrics snapshot={snapshot} />
      {worldNodes.map((node) => (
        <ContentCard
          eyebrow={`${ontologyLabel(node.nodeTypeKey)} · AI 可修改`}
          focusKey={`entity:${node.nodeId}`}
          focused={focusTargetKey === `entity:${node.nodeId}`}
          key={node.nodeId}
          title={node.displayName}
        >
          {node.description !== '' && <p>{node.description}</p>}
        </ContentCard>
      ))}
      {snapshot.relationships.map((relationship) => (
        <ContentCard
          eyebrow={ontologyLabel(relationship.relationshipTypeKey)}
          key={relationship.relationshipId}
          title={relationship.displayName}
        >
          {relationship.description !== '' && <p>{relationship.description}</p>}
          <StorylineReferenceList
            emptyLabel="没有参与节点"
            label="关系参与者"
            values={relationship.participants.map(
              (participant) =>
                `${nodeNames.get(participant.nodeId) ?? '未识别节点'}（${ontologyLabel(participant.roleKey)}）`,
            )}
          />
        </ContentCard>
      ))}
      {snapshot.facts.map((fact) => (
        <ContentCard
          eyebrow="时间事实"
          key={fact.factId}
          title={subjectNames.get(fact.subjectNodeId) ?? '未识别主体'}
        >
          <p>{knowledgeFactLabel(fact.predicateKey, fact.value)}</p>
          <p className={css.secondaryText}>
            {knowledgeTimeRangeLabel({
              endOrdinal: fact.effectiveEndOrdinal,
              startOrdinal: fact.worldRange.startOrdinal,
            })}
          </p>
        </ContentCard>
      ))}
    </div>
  );
}

function FormalCharacterDesignContent({
  bridge,
  design,
  focusTargetKey,
  mediaWorkspace,
  projectId,
  relationshipVersion,
  visualDocument,
}: {
  readonly bridge?: ProjectSpaceBridge | undefined;
  readonly design: MainAgentCharacterDesignSnapshot;
  readonly focusTargetKey?: string | undefined;
  readonly mediaWorkspace?: MediaGenerationWorkspace | undefined;
  readonly projectId?: string | undefined;
  readonly relationshipVersion?: number | null;
  readonly visualDocument?: CharacterVisualCreativeDocument | null;
}) {
  const names = new Map(
    design.content.characters.map((character) => [character.characterKey, character.name]),
  );
  const roleLabels = {
    mentor: '导师',
    opponent: '对手',
    pressure: '压力角色',
    protagonist: '主角',
    supporting: '重要配角',
  } as const;
  const characterItems = design.content.characters.map((character) => ({
    focusKey: `character:${character.characterKey}`,
    groupKey: character.role,
    groupLabel: roleLabels[character.role],
    key: `character:${character.characterKey}`,
    label: character.name,
    meta: roleLabels[character.role],
    searchText: [
      character.description,
      character.storyFunction,
      character.externalGoal,
      character.internalNeed,
      ...character.personalityTraits,
    ].join('\n'),
    summary: character.storyFunction,
    value: character,
  }));
  const initialCharacterKey = characterItems.find(
    (item) => item.key === focusTargetKey || item.value.characterKey === focusTargetKey,
  )?.key;
  return (
    <>
      <div className={css.storyOverviewNotice}>
        <strong>
          完整人物设计 · 第 {design.version} 版
          {relationshipVersion === null
            ? ' · 关系待补全'
            : relationshipVersion === undefined || relationshipVersion === design.version
              ? ''
              : ` · 关系第 ${String(relationshipVersion)} 版`}
        </strong>
        <span>
          {relationshipVersion === null
            ? '人物档案已正式保存，人物关系尚待补全。'
            : '以下人物档案、逐集状态和关系变化均为正式内容，可直接在对话中让 AI 修改。'}
        </span>
      </div>
      <ContentCard eyebrow="人物设计总纲 · AI 可修改" title="人物共同支撑的戏剧引擎">
        <p>{design.content.summary}</p>
      </ContentCard>
      <FormalCharacterVisualOverview visualDocument={visualDocument ?? null} />
      <CollectionExplorer
        emptyDescription="当前筛选条件下没有人物。"
        initialSelectedKey={initialCharacterKey}
        items={characterItems}
        key={initialCharacterKey ?? 'characters'}
        renderDetail={({ value: character }) => {
          const relationships = design.content.relationships.filter(
            (relationship) =>
              relationship.fromCharacterKey === character.characterKey ||
              relationship.toCharacterKey === character.characterKey,
          );
          return (
            <>
              <ContentCard
                eyebrow={`${roleLabels[character.role]} · 完整档案 · AI 可修改`}
                title={character.name}
              >
                <p>{character.description}</p>
                <div className={css.characterSection}>
                  <strong>目标、需要与人物弧</strong>
                  <p>故事功能：{character.storyFunction}</p>
                  <p>外在目标：{character.externalGoal}</p>
                  <p>内在需要：{character.internalNeed}</p>
                  <p>中心冲突：{character.centralConflict}</p>
                  <p>人物弧：{character.arcDirection}</p>
                </div>
                <div className={css.characterSection}>
                  <strong>人物内核</strong>
                  <p>欲望：{character.desire}</p>
                  <p>恐惧：{character.fear}</p>
                  <p>盲点：{character.blindSpot}</p>
                  <p>底线：{character.bottomLine}</p>
                  <p>资源：{character.resources.join('；')}</p>
                  <p>限制：{character.limitations.join('；')}</p>
                  <p>不可失真：{character.prohibitedBehaviors.join('；')}</p>
                </div>
                <div className={css.characterSection}>
                  <strong>语言与稳定辨识</strong>
                  <p>{character.speechStyle}</p>
                  <p>日常状态：{character.appearance.everydayStyle}</p>
                  <div className={css.inlineStats}>
                    {[...character.personalityTraits, ...character.appearance.identityMarkers].map(
                      (marker) => (
                        <span key={marker}>{marker}</span>
                      ),
                    )}
                  </div>
                </div>
                <FormalCharacterVisualDetails
                  bridge={bridge}
                  characterKey={character.characterKey}
                  characterName={character.name}
                  mediaWorkspace={mediaWorkspace}
                  projectId={projectId}
                  visualDocument={visualDocument ?? null}
                />
                <div className={css.characterSection}>
                  <strong>逐集认知、关系与行动状态</strong>
                  {character.episodeStates.map((state) => (
                    <div className={css.characterState} key={state.episodeNumber}>
                      <strong>第 {state.episodeNumber} 集</strong>
                      <span>{state.relationshipPosition}</span>
                      <p>触发：{state.trigger}</p>
                      <p>抵抗：{state.resistance}</p>
                      <p>行动：{state.action}</p>
                      <p>后果：{state.consequence}</p>
                      <small>已知：{state.knownFacts.join('；')}</small>
                      {state.mistakenBeliefs.length > 0 && (
                        <small>误判：{state.mistakenBeliefs.join('；')}</small>
                      )}
                    </div>
                  ))}
                </div>
              </ContentCard>
              <ContentCard eyebrow="相关关系 · AI 可修改" title={`${character.name}的人物关系`}>
                {relationships.length === 0 && (
                  <p className={css.secondaryText}>这个人物尚未建立正式关系。</p>
                )}
                {relationships.map((relationship) => (
                  <div className={css.characterSection} key={relationship.relationshipKey}>
                    <strong>
                      {names.get(relationship.fromCharacterKey) ?? relationship.fromCharacterKey} ↔{' '}
                      {names.get(relationship.toCharacterKey) ?? relationship.toCharacterKey}：
                      {relationship.label}
                    </strong>
                    <p>起点：{relationship.startState}</p>
                    <p>核心张力：{relationship.coreTension}</p>
                    <p>
                      双方诉求：{relationship.fromWants} / {relationship.toWants}
                    </p>
                    <p>终点：{relationship.finalState}</p>
                    {relationship.changes.map((change) => (
                      <p className={css.secondaryText} key={change.episodeNumber}>
                        第 {change.episodeNumber} 集：{change.before} → {change.after}（
                        {change.cause}）
                      </p>
                    ))}
                  </div>
                ))}
              </ContentCard>
            </>
          );
        }}
        searchLabel="搜索人物、目标或特征"
      />
    </>
  );
}

function FormalCharacterVisualOverview({
  visualDocument,
}: {
  readonly visualDocument: CharacterVisualCreativeDocument | null;
}) {
  if (visualDocument === null) {
    return (
      <div className={css.storyOverviewNotice}>
        <strong>人物图片尚未准备</strong>
        <span>
          在对话中告诉 AI
          要做二维动漫、三维动画还是真人写实，并说明故事发生的国家、城市和时代，即可为全部人物建立装造、三视图和图片提示词。
        </span>
      </div>
    );
  }
  const content = visualDocument.current.content;
  const promptCount = content.characters.reduce(
    (total, character) => total + character.prompts.length,
    0,
  );
  const reviewRequiredPromptCount = content.characters.reduce(
    (total, character) =>
      total + character.prompts.filter((prompt) => prompt.status === 'review_required').length,
    0,
  );
  return (
    <>
      <MetricGrid
        items={[
          { label: '视觉版本', value: `v${String(visualDocument.current.versionNumber)}` },
          { label: '已设计人物', value: String(content.characters.length) },
          { label: '图片提示词', value: String(promptCount) },
          { label: '受影响待复核', value: String(reviewRequiredPromptCount) },
        ]}
      />
      <ContentCard eyebrow="项目视觉本体 · AI 可修改" title="画面风格与故事地域">
        <p>
          {characterVisualMediumLabel(content.projectProfile.visualMedium)} ·{' '}
          {content.projectProfile.styleFamily} · {content.projectProfile.renderTechnique}
        </p>
        <p>
          写实程度：{content.projectProfile.realismLevel}；动作：
          {content.projectProfile.motionStyle}；色彩：{content.projectProfile.paletteMood}
        </p>
        <p className={css.secondaryText}>
          地域与时代：{characterVisualWorldLabel(content.projectProfile.storyWorld)}
        </p>
      </ContentCard>
    </>
  );
}

function FormalCharacterVisualDetails({
  bridge,
  characterKey,
  characterName,
  mediaWorkspace,
  projectId,
  visualDocument,
}: {
  readonly bridge?: ProjectSpaceBridge | undefined;
  readonly characterKey: string;
  readonly characterName: string;
  readonly mediaWorkspace?: MediaGenerationWorkspace | undefined;
  readonly projectId?: string | undefined;
  readonly visualDocument: CharacterVisualCreativeDocument | null;
}) {
  const visual = visualDocument?.current.content.characters.find(
    (character) => character.characterKey === characterKey,
  );
  if (visual === undefined) return null;
  return (
    <div className={css.characterSection}>
      <strong>视觉身份与基础装造</strong>
      <p>
        年龄感：{visual.identity.ageAppearance}；体型比例：{visual.identity.bodyProportions}
      </p>
      <p>
        面部：{visual.identity.facialStructure}；肤色质感：{visual.identity.complexion}
      </p>
      <p>固定发型：{visual.identity.stableHair}</p>
      <p>
        {visual.look.label}：{visual.look.wardrobe.join('；')}
      </p>
      <p className={css.secondaryText}>
        发妆：{visual.look.hair}；{visual.look.makeup}；状态：{visual.look.condition}
      </p>
      <div className={css.inlineStats}>
        {[...visual.identity.identityMarkers, ...visual.identity.immutableConstraints].map(
          (marker, index) => (
            <span key={`${String(index)}:${marker}`}>{marker}</span>
          ),
        )}
      </div>
      <div aria-label="人物图片素材位" className={css.characterMediaGrid}>
        {visual.prompts.map((prompt) => {
          const promptLabel = characterImagePromptLabel(prompt.assetKind, prompt.view);
          const expectedRole = characterImagePromptGenerationRole(prompt.view);
          const binding = mediaWorkspace?.bindings.find(
            (entry) =>
              entry.isPrimary &&
              entry.targetType === 'character' &&
              (entry.targetId === characterKey || entry.targetId === characterName) &&
              (entry.role === expectedRole || entry.role === promptLabel),
          );
          const asset = mediaWorkspace?.assets.find((entry) => entry.id === binding?.assetId);
          return (
            <div
              className={css.characterMediaSlot}
              data-has-media={asset === undefined ? undefined : 'true'}
              data-status={prompt.status}
              key={prompt.promptId}
            >
              {asset !== undefined && bridge !== undefined && projectId !== undefined && (
                <GeneratedMediaPreview
                  artifactId={asset.current.artifactId}
                  bridge={bridge}
                  expectedSha256={null}
                  label={`${characterName} · ${promptLabel}`}
                  mediaKind={asset.mediaKind}
                  projectId={projectId}
                />
              )}
              <span>{promptLabel}</span>
              <strong>
                {asset === undefined
                  ? prompt.status === 'review_required'
                    ? '提示词待复核'
                    : '提示词已就绪'
                  : `正式素材 · 第 ${String(asset.current.version)} 版`}
              </strong>
              <small>
                {asset === undefined ? '尚未采用生成结果' : `${asset.name} · 已绑定当前人物`}
              </small>
            </div>
          );
        })}
      </div>
      <strong>人物图片提示词 · 可分别修改</strong>
      {visual.prompts.map((prompt) => (
        <details className={css.characterPrompt} key={prompt.promptId}>
          <summary>
            {characterImagePromptLabel(prompt.assetKind, prompt.view)} · 第{' '}
            {String(prompt.revision)} 版{prompt.status === 'review_required' ? ' · 待复核' : ''}
          </summary>
          <p>
            <strong>正向提示词</strong>
            {prompt.effectivePositivePrompt}
          </p>
          <p>
            <strong>反向提示词</strong>
            {prompt.effectiveNegativePrompt}
          </p>
          {prompt.editNote !== null && (
            <small>
              修改范围：{characterPromptEditScopeLabel(prompt.editScope)}；{prompt.editNote}
            </small>
          )}
        </details>
      ))}
    </div>
  );
}

function characterVisualMediumLabel(
  value: 'live_action' | 'three_d_animation' | 'two_d_animation',
) {
  return {
    live_action: '真人写实',
    three_d_animation: '三维动画',
    two_d_animation: '二维动漫',
  }[value];
}

function characterVisualWorldLabel(
  world: CharacterVisualCreativeDocument['current']['content']['projectProfile']['storyWorld'],
) {
  return [
    world.country,
    world.region,
    world.city,
    world.locality,
    world.era,
    world.climate,
    ...world.seasons,
    ...world.culturalNotes,
  ]
    .filter((item): item is string => item !== null)
    .join('；');
}

function characterPromptEditScopeLabel(
  scope: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number]['editScope'],
) {
  return {
    character_identity: '人物视觉身份',
    current_look: '当前装造',
    one_image: '仅这张图',
    project_template: '项目模板',
  }[scope];
}

function StoryKnowledgeMetrics({ snapshot }: { readonly snapshot: StoryKnowledgeSnapshot }) {
  return (
    <MetricGrid
      items={[
        { label: '知识节点', value: String(snapshot.nodes.length) },
        { label: '第一类关系', value: String(snapshot.relationships.length) },
        { label: '因果事件', value: String(snapshot.events.length) },
        { label: '时间事实', value: String(snapshot.facts.length) },
        { label: '知识版本', value: `r${String(snapshot.revision.sequence)}` },
      ]}
    />
  );
}

function relationshipParticipantLabel(
  relationship: StoryKnowledgeSnapshot['relationships'][number],
  subjectNodeId: string,
  nodeNames: ReadonlyMap<string, string>,
): string {
  const others = relationship.participants
    .filter((participant) => participant.nodeId !== subjectNodeId)
    .map(
      (participant) =>
        `${nodeNames.get(participant.nodeId) ?? '未识别节点'}（${ontologyLabel(participant.roleKey)}）`,
    );
  return `${relationship.displayName}：${others.join('、') || '仅当前人物'}`;
}

function knowledgeFactLabel(predicateKey: string, value: StoryKnowledgeFactValue): string {
  const renderedValue =
    value.kind === 'node_ref'
      ? `节点 ${value.nodeId}`
      : value.kind === 'boolean'
        ? value.value
          ? '是'
          : '否'
        : String(value.value);
  return `${ontologyLabel(predicateKey)}：${renderedValue}`;
}

function knowledgeTimeRangeLabel(range: {
  readonly endOrdinal: number | null;
  readonly startOrdinal: number;
}): string {
  return range.endOrdinal === null
    ? `#${String(range.startOrdinal)} 起持续有效`
    : `#${String(range.startOrdinal)}–#${String(range.endOrdinal)}`;
}

function ontologyLabel(key: string): string {
  const labels: Readonly<Record<string, string>> = {
    'nos.core.character': '人物',
    'nos.core.concept': '概念',
    'nos.core.location': '地点',
    'nos.core.organization': '组织',
    'nos.core.prop': '道具',
    'nos.core.world_rule': '世界规则',
    'nos.event.relationship_change': '关系变化',
    'nos.predicate.character.goal': '人物目标',
    'nos.predicate.relationship.status': '关系状态',
    'nos.relationship.kinship.parent_child': '亲子关系',
    'nos.role.event.actor': '行动者',
    'nos.role.event.affected': '受影响者',
    'nos.role.kinship.parent': '父母',
    'nos.role.kinship.child': '子女',
  };
  return labels[key] ?? key.split('.').at(-1)?.replaceAll('_', ' ') ?? key;
}

function CharactersContent({
  focusTargetKey,
  snapshot,
  visualBible,
}: {
  readonly focusTargetKey?: string | undefined;
  readonly snapshot: WorldStateSnapshot | null;
  readonly visualBible: VisualBibleWorkspace | null;
}) {
  if (snapshot === null) return <EmptyState description="故事尚未建立正式人物。" />;
  const characters = snapshot.entities.filter(
    (entity) => entity.entityTypeId === 'nos.core.character',
  );
  if (characters.length === 0) return <EmptyState description="当前项目还没有正式人物。" />;
  const currentVisualBible =
    visualBible === null
      ? null
      : (visualBible.versions.find(
          (version) => version.visualBibleVersionId === visualBible.currentVersionId,
        ) ?? null);
  const characterLooks =
    currentVisualBible?.looks.filter((look) => look.kind === 'character') ?? [];
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '人物', value: String(characters.length) },
          {
            label: '完整档案',
            value: String(
              characters.filter((entity) => entity.narrativeProfile?.profileKind === 'character')
                .length,
            ),
          },
          { label: '制作造型', value: String(characterLooks.length) },
        ]}
      />
      {characters.slice(0, 24).map((character) => {
        const profile =
          character.narrativeProfile?.profileKind === 'character'
            ? character.narrativeProfile
            : null;
        const looks = characterLooks.filter(
          (look) => look.storyEntityId === character.storyEntityId,
        );
        const bindings =
          currentVisualBible?.lookBindings.filter(
            (binding) => binding.storyEntityId === character.storyEntityId,
          ) ?? [];
        return (
          <ContentCard
            eyebrow="正式人物档案"
            focusKey={`entity:${character.storyEntityId}`}
            focused={focusTargetKey === `entity:${character.storyEntityId}`}
            key={character.storyEntityId}
            title={character.displayName}
          >
            {character.description !== '' && <p>{character.description}</p>}
            {profile === null ? (
              <p className={css.secondaryText}>人物档案尚未补全，可在对话中让 AI 继续完善。</p>
            ) : (
              <>
                <div className={css.characterSection}>
                  <strong>人物驱动力</strong>
                  <p>故事功能：{profile.storyFunction}</p>
                  <p>外在目标：{profile.externalGoal}</p>
                  <p>内在需要：{profile.internalNeed}</p>
                  <p>人物弧：{profile.arcDirection}</p>
                </div>
                <div className={css.characterSection}>
                  <strong>对白与表演</strong>
                  <p>{profile.speechStyle}</p>
                  <div className={css.inlineStats}>
                    {profile.personalityTraits.map((trait) => (
                      <span key={trait}>{trait}</span>
                    ))}
                  </div>
                </div>
                <div className={css.characterSection}>
                  <strong>叙事身份与日常装造</strong>
                  <p>{profile.appearance.everydayStyle}</p>
                  <p className={css.secondaryText}>发妆：{profile.appearance.hairAndMakeup}</p>
                  <div className={css.inlineStats}>
                    {[
                      ...profile.appearance.stablePhysicalTraits,
                      ...profile.appearance.identityMarkers,
                    ].map((marker) => (
                      <span key={marker}>{marker}</span>
                    ))}
                  </div>
                </div>
                {profile.appearance.states.map((state) => (
                  <div className={css.characterState} key={state.stateKey}>
                    <strong>{state.label}</strong>
                    <span>{state.trigger}</span>
                    <p>{state.description}</p>
                    {state.continuityRequirements.length > 0 && (
                      <small>连续性：{state.continuityRequirements.join('；')}</small>
                    )}
                  </div>
                ))}
              </>
            )}
            {looks.length > 0 && (
              <div className={css.characterSection}>
                <strong>已确认的制作造型</strong>
                {looks.map((look) => (
                  <div className={css.characterLook} key={look.visualLookVersionId}>
                    <div>
                      <strong>{look.label}</strong>
                      <span>
                        {
                          bindings.filter(
                            (binding) => binding.visualLookVersionId === look.visualLookVersionId,
                          ).length
                        }{' '}
                        个场景绑定
                      </span>
                    </div>
                    <p>{look.designIntent}</p>
                    <p className={css.secondaryText}>服装：{look.wardrobe.join('；')}</p>
                    <p className={css.secondaryText}>发型：{look.hair}</p>
                    <p className={css.secondaryText}>妆容：{look.makeup}</p>
                    {look.accessories.length > 0 && (
                      <p className={css.secondaryText}>配饰：{look.accessories.join('；')}</p>
                    )}
                    <div className={css.inlineStats}>
                      {look.colorPalette.map((swatch) => (
                        <span key={`${swatch.hex}:${swatch.name}`}>
                          {swatch.name} {swatch.hex}
                        </span>
                      ))}
                      {look.materialNotes.map((material) => (
                        <span key={material}>{material}</span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {looks.length === 0 && <p className={css.secondaryText}>还没有确认的制作造型。</p>}
          </ContentCard>
        );
      })}
    </div>
  );
}

function WorldContent({
  focusTargetKey,
  snapshot,
  tabId,
}: {
  readonly focusTargetKey?: string | undefined;
  readonly snapshot: WorldStateSnapshot;
  readonly tabId: ProjectSpaceTabId;
}) {
  const characters = snapshot.entities.filter(
    (entity) => entity.entityTypeId === 'nos.core.character',
  );
  const worldEntities = snapshot.entities.filter(
    (entity) => entity.entityTypeId !== 'nos.core.character',
  );
  const entities = tabId === 'characters' ? characters : worldEntities;
  if (entities.length === 0 && (tabId === 'characters' || snapshot.events.length === 0)) {
    return (
      <EmptyState
        description={
          tabId === 'characters' ? '当前项目还没有正式人物。' : '当前项目还没有正式世界内容。'
        }
      />
    );
  }
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '人物', value: String(characters.length) },
          { label: '世界对象', value: String(worldEntities.length) },
          { label: '事件', value: String(snapshot.events.length) },
        ]}
      />
      {entities.slice(0, 24).map((entity) => (
        <ContentCard
          eyebrow={entityTypeLabel(entity.entityTypeId)}
          focusKey={`entity:${entity.storyEntityId}`}
          focused={focusTargetKey === `entity:${entity.storyEntityId}`}
          key={entity.storyEntityId}
          title={entity.displayName}
        >
          {entity.description !== '' && <p>{entity.description}</p>}
        </ContentCard>
      ))}
      {tabId === 'world' &&
        snapshot.events.slice(0, 12).map((event) => (
          <ContentCard
            eyebrow="故事事件"
            focusKey={`event:${event.storyEventId}`}
            focused={focusTargetKey === `event:${event.storyEventId}`}
            key={event.storyEventId}
            title={event.title}
          >
            {event.action !== null && <p>{event.action}</p>}
          </ContentCard>
        ))}
    </div>
  );
}

function StorylineContent({
  focusTargetKey,
  snapshot,
}: {
  readonly focusTargetKey?: string | undefined;
  readonly snapshot: WorldStateSnapshot;
}) {
  const entityNames = new Map(
    snapshot.entities.map((entity) => [entity.storyEntityId, entity.displayName]),
  );
  const eventNames = new Map(snapshot.events.map((event) => [event.storyEventId, event.title]));
  const acceptedEventNames = new Map(
    [...eventNames].map(([eventId, title]) => [`existing:${eventId}`, title]),
  );
  const assertionLabels = new Map(
    snapshot.assertions.map((assertion) => [
      assertion.assertionId,
      acceptedAssertionLabel(assertion, entityNames, acceptedEventNames),
    ]),
  );
  const events = snapshot.events.toSorted(
    (left, right) =>
      left.worldRange.startOrdinal - right.worldRange.startOrdinal ||
      left.title.localeCompare(right.title, 'zh-CN'),
  );
  if (events.length === 0) {
    return <EmptyState description="当前项目还没有正式故事事件。" />;
  }
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '正式事件', value: String(events.length) },
          {
            label: '因果连接',
            value: String(
              events.reduce((count, event) => count + event.causalPredecessorEventIds.length, 0),
            ),
          },
          {
            label: '状态变化',
            value: String(events.reduce((count, event) => count + event.stateDeltas.length, 0)),
          },
        ]}
      />
      {events.map((event, index) => (
        <ContentCard
          eyebrow={`事件 ${String(index + 1)} · ${storyEventTypeLabel(event.eventType)}`}
          focusKey={`event:${event.storyEventId}`}
          focused={focusTargetKey === `event:${event.storyEventId}`}
          key={event.storyEventId}
          title={event.title}
        >
          <p>
            <strong>触发</strong>
            {event.trigger ?? '未填写'}
          </p>
          <p>
            <strong>行动</strong>
            {event.action ?? '未填写'}
          </p>
          <p>
            <strong>目标</strong>
            {event.objective ?? '未填写'}
          </p>
          <p>
            <strong>转折</strong>
            {event.turn ?? '未填写'}
          </p>
          <p>
            <strong>结果</strong>
            {event.outcome ?? '未填写'}
          </p>
          <p>
            <strong>地点</strong>
            {event.locationEntityId === null
              ? '未指定固定地点'
              : (entityNames.get(event.locationEntityId) ?? '未识别的正式地点')}
          </p>
          <p>
            <strong>故事时间</strong>
            {narrativeTimeRangeLabel(event.worldRange)}
          </p>
          <p>
            <strong>叙事呈现时间</strong>
            {event.discourseRange === null
              ? '与故事时间一致'
              : narrativeTimeRangeLabel(event.discourseRange)}
          </p>
          <StorylineReferenceList
            emptyLabel="故事起点（无前置事件）"
            label="因果前置"
            values={event.causalPredecessorEventIds.map(
              (eventId) => eventNames.get(eventId) ?? '未识别的正式事件',
            )}
          />
          <StorylineReferenceList
            emptyLabel="无明确参与者"
            label="参与者"
            values={event.participants.map(
              (participant) =>
                `${entityNames.get(participant.storyEntityId) ?? '未识别的正式人物'}（${storyEventRoleLabel(participant.role)}）`,
            )}
          />
          <StorylineReferenceList
            emptyLabel="没有单独的设定依据"
            label="设定依据"
            values={event.evidence.map((evidence) =>
              evidence.kind === 'author_decision'
                ? evidence.note
                : `来源片段：${evidence.locatorLabel}`,
            )}
          />
          <StorylineReferenceList
            emptyLabel="无正式状态变化"
            label="状态变化"
            values={event.stateDeltas.map((delta) => {
              const assertion = assertionLabels.get(delta.assertionId) ?? '一条正式事实';
              return delta.kind === 'assert_fact'
                ? `建立“${assertion}”`
                : `结束“${assertion}” · 从故事时间 #${String(delta.endWorldOrdinal)} 起`;
            })}
          />
        </ContentCard>
      ))}
    </div>
  );
}

function PlotContent({
  focusTargetKey,
  snapshot,
  tabId,
}: {
  readonly focusTargetKey?: string | undefined;
  readonly snapshot: PlotPlanSnapshot;
  readonly tabId: ProjectSpaceTabId;
}) {
  const plan = snapshot.currentVersion;
  if (plan === null) return <EmptyState description="当前项目还没有正式剧情规划。" />;
  if (tabId === 'scenes') {
    const orderedSceneIds = plan.episodeContracts.flatMap((episode) => episode.sceneContractIds);
    const sceneOrder = new Map(orderedSceneIds.map((id, index) => [id, index]));
    const scenes = plan.sceneContracts.toSorted(
      (left, right) =>
        (sceneOrder.get(left.sceneContractId) ?? Number.MAX_SAFE_INTEGER) -
        (sceneOrder.get(right.sceneContractId) ?? Number.MAX_SAFE_INTEGER),
    );
    return (
      <div className={css.stack}>
        <MetricGrid
          items={[
            { label: '场景', value: String(scenes.length) },
            { label: '节拍', value: String(plan.beatContracts.length) },
            { label: '剧情版本', value: `v${plan.version}` },
          ]}
        />
        {scenes.map((scene, index) => (
          <ContentCard
            eyebrow={`场景 ${index + 1}`}
            focusKey={`scene:${scene.sceneContractId}`}
            focused={focusTargetKey === `scene:${scene.sceneContractId}`}
            key={scene.sceneContractId}
            title={scene.title}
          >
            <p>{scene.goal}</p>
            <p className={css.secondaryText}>{scene.turn}</p>
          </ContentCard>
        ))}
      </div>
    );
  }
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '分集', value: String(plan.episodeContracts.length) },
          { label: '场景', value: String(plan.sceneContracts.length) },
          { label: '剧情版本', value: `v${plan.version}` },
        ]}
      />
      {plan.episodeContracts
        .toSorted((left, right) => left.episodeNumber - right.episodeNumber)
        .map((episode) => (
          <ContentCard
            eyebrow={`第 ${episode.episodeNumber} 集 · ${episode.sceneContractIds.length} 场`}
            focusKey={`episode:${String(episode.episodeNumber)}`}
            focused={focusTargetKey === `episode:${String(episode.episodeNumber)}`}
            key={episode.episodeContractId}
            title={episode.title}
          >
            <p>{episode.logline}</p>
            <p className={css.secondaryText}>结尾：{episode.endingHook}</p>
          </ContentCard>
        ))}
    </div>
  );
}

function ScriptVersions({ collection }: { readonly collection: StructuredScriptCollection }) {
  if (collection.items.length === 0)
    return <EmptyState description="当前项目还没有正式剧本版本。" />;
  return (
    <div className={css.stack}>
      {collection.items
        .toSorted((left, right) => right.version - left.version)
        .map((script) => (
          <ContentCard
            eyebrow={`剧本 v${script.version}`}
            key={script.structuredScriptVersionId}
            title={script.title}
          >
            <div className={css.inlineStats}>
              <span>{script.scenes.length} 场</span>
              <span>{script.dialogueLines.length} 句对白</span>
              <span>{script.actionBlocks.length} 段动作</span>
            </div>
          </ContentCard>
        ))}
    </div>
  );
}

type ScriptDocumentWorkspaceProps = {
  readonly bridge: ProjectSpaceBridge;
  readonly onSaved: () => void;
  readonly context: SeriesCreativeDocumentContext;
  readonly focusTargetKey?: string | undefined;
  readonly view: 'episodes' | 'quality' | 'scenes' | 'versions';
};
function ScriptDocumentWorkspace(props: ScriptDocumentWorkspaceProps) {
  return (
    <div className={css.stack}>
      {props.bridge.screenplay && (
        <ScreenplayExportControls
          key={props.context.project.projectId}
          bridge={props.bridge.screenplay}
          context={props.context}
        />
      )}
      <ScriptDocumentBody {...props} />
    </div>
  );
}
function ScriptDocumentBody({
  bridge,
  onSaved,
  context,
  focusTargetKey,
  view,
}: ScriptDocumentWorkspaceProps) {
  if (view === 'quality')
    return bridge.screenplay ? (
      <ScreenplayQualityWorkspace
        key={context.project.projectId}
        bridge={bridge.screenplay}
        context={context}
        onSaved={onSaved}
      >
        <ScriptQualityContent context={context} />
      </ScreenplayQualityWorkspace>
    ) : (
      <ScriptQualityContent context={context} />
    );
  if (view === 'scenes') {
    return (
      <FormalScreenplayScenes
        bridge={bridge}
        onSaved={onSaved}
        context={context}
        focusTargetKey={focusTargetKey}
      />
    );
  }
  if (view === 'versions')
    return bridge.screenplay ? (
      <ScreenplayVersions
        key={context.project.projectId}
        context={context}
        bridge={bridge.screenplay}
        onSaved={onSaved}
      />
    ) : (
      <FormalScreenplayVersions context={context} />
    );
  return <FormalScreenplayEpisodes context={context} focusTargetKey={focusTargetKey} />;
}

function FormalScreenplayEpisodes({
  context,
  focusTargetKey,
}: {
  readonly context: SeriesCreativeDocumentContext;
  readonly focusTargetKey?: string | undefined;
}) {
  if (context.story === null) {
    return <EmptyState description="请先完成正式故事、人物和故事线，之后再逐集创作文学剧本。" />;
  }
  const episodes = context.story.current.content.completeStory.episodes.toSorted(
    (left, right) => left.episodeNumber - right.episodeNumber,
  );
  const seasons = context.story.current.content.completeStory.seasons;
  const screenplayByEpisode = new Map(
    context.screenplays.map((document) => [document.current.content.episodeNumber, document]),
  );
  const reportByEpisode = new Map(
    context.screenplayQuality.episodeReports.map((report) => [report.episodeNumber, report]),
  );
  const episodeItems = episodes.map((episode) => {
    const screenplay = screenplayByEpisode.get(episode.episodeNumber);
    const report = reportByEpisode.get(episode.episodeNumber);
    const seasonNumber =
      episode.seasonNumber ?? screenplaySeasonNumber(seasons, episode.episodeNumber);
    return {
      focusKey: `episode:${String(episode.episodeNumber)}`,
      groupKey: `season:${String(seasonNumber)}`,
      groupLabel: `第 ${String(seasonNumber)} 季`,
      key: `episode:${String(episode.episodeNumber)}`,
      label: episode.title,
      meta: `第 ${String(seasonNumber)} 季 · 第 ${String(episode.episodeNumber)} 集 · ${screenplay === undefined ? '待创作' : screenplayQualityStatusLabel(report?.status ?? 'ready')}`,
      searchText: [episode.openingHook, episode.stateChange, episode.closingHook].join('\n'),
      summary: episode.episodeGoal,
      value: { episode, report, screenplay, seasonNumber },
    };
  });
  const initialEpisodeKey = episodeItems.find(
    (item) =>
      item.key === focusTargetKey || String(item.value.episode.episodeNumber) === focusTargetKey,
  )?.key;
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          {
            label: '已存稿集数',
            value: `${String(context.screenplayQuality.coverage.completedEpisodes)} / ${String(context.screenplayQuality.coverage.targetEpisodes)}`,
          },
          {
            label: '结构检查通过',
            value: String(
              context.screenplayQuality.episodeReports.filter(({ status }) => status === 'ready')
                .length,
            ),
          },
          { label: 'P0 阻断', value: String(context.screenplayQuality.findingCounts.P0) },
        ]}
      />
      <CollectionExplorer
        emptyDescription="当前筛选条件下没有分集剧本。"
        initialSelectedKey={initialEpisodeKey}
        items={episodeItems}
        key={initialEpisodeKey ?? 'screenplay-episodes'}
        renderDetail={({ value: { episode, report, screenplay, seasonNumber } }) => (
          <ContentCard
            eyebrow={`本集详情 · 第 ${String(seasonNumber)} 季 · 第 ${String(episode.episodeNumber)} 集`}
            title={episode.title}
          >
            <p>{episode.episodeGoal}</p>
            <div className={css.inlineStats}>
              <span>
                {screenplay === undefined
                  ? '尚无正式场景'
                  : `${String(screenplay.current.content.scenes.length)} 场`}
              </span>
              {screenplay !== undefined && (
                <span>正式版本 v{screenplay.current.versionNumber}</span>
              )}
              {report !== undefined && (
                <span>
                  对白粗估 {String(report.durationAssessment.dialogueSecondsMin)}–
                  {String(report.durationAssessment.dialogueSecondsMax)} 秒 / 全片目标{' '}
                  {String(report.targetDurationSeconds)} 秒 · 全片时长未验证
                </span>
              )}
            </div>
            {report !== undefined && (
              <p className={css.secondaryText}>
                {report.durationAssessment.untimedActionCount} 条动作、
                {report.durationAssessment.untimedPerformanceCount}{' '}
                条表演尚未计时。对白范围不代表全片时长；剧情是否足够支撑目标仍需独立审读。
              </p>
            )}
            <p className={css.secondaryText}>开场承诺：{episode.openingHook}</p>
            <p className={css.secondaryText}>集末变化：{episode.stateChange}</p>
            <p className={css.secondaryText}>下一集问题：{episode.closingHook}</p>
          </ContentCard>
        )}
        searchLabel="搜索集数、标题或剧情"
      />
    </div>
  );
}

function FormalScreenplayScenes({
  bridge,
  onSaved,
  context,
  focusTargetKey,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly onSaved: () => void;
  readonly context: SeriesCreativeDocumentContext;
  readonly focusTargetKey?: string | undefined;
}) {
  if (context.screenplays.length === 0) {
    return (
      <EmptyState description="正式分集剧本保存后，场景、动作、对白和表演会在这里按文学剧本顺序展开。" />
    );
  }
  const characterNames = new Map(
    context.characters?.current.content.characters.map((character) => [
      character.characterKey,
      character.name,
    ]) ?? [],
  );
  const screenplays = context.screenplays.toSorted(
    (left, right) => left.current.content.episodeNumber - right.current.content.episodeNumber,
  );
  const sceneItems = screenplays.flatMap((document) => {
    const screenplay = document.current.content;
    return screenplay.scenes.map((scene, index) => ({
      focusKey: `scene:${scene.sceneKey}`,
      groupKey: `episode:${String(screenplay.episodeNumber)}`,
      groupLabel: `第 ${String(screenplay.episodeNumber)} 集`,
      key: `scene:${scene.sceneKey}`,
      label: scene.heading,
      meta: `第 ${String(screenplay.episodeNumber)} 集 · 场景 ${String(index + 1)}`,
      searchText: [scene.location, scene.objective, scene.obstacle, scene.turn, scene.outcome].join(
        '\n',
      ),
      summary: scene.summary,
      value: { document, scene, sceneNumber: index + 1, screenplay },
    }));
  });
  const initialSceneKey = sceneItems.find(
    (item) => item.key === focusTargetKey || item.value.scene.sceneKey === focusTargetKey,
  )?.key;
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '正式分集', value: String(screenplays.length) },
          {
            label: '场景',
            value: String(
              screenplays.reduce(
                (total, screenplay) => total + screenplay.current.content.scenes.length,
                0,
              ),
            ),
          },
          {
            label: '对白',
            value: String(
              screenplays.reduce(
                (total, screenplay) =>
                  total +
                  screenplay.current.content.scenes
                    .flatMap((scene) => scene.elements)
                    .filter((element) => element.kind === 'dialogue').length,
                0,
              ),
            ),
          },
        ]}
      />
      <CollectionExplorer
        emptyDescription="当前筛选条件下没有剧本场景。"
        initialSelectedKey={initialSceneKey}
        items={sceneItems}
        key={initialSceneKey ?? 'screenplay-scenes'}
        renderDetail={({ value: { document, scene, sceneNumber, screenplay } }) => (
          <section className={css.scriptEpisode}>
            <header className={css.scriptEpisodeHeader}>
              <span>
                第 {String(screenplay.seasonNumber)} 季 · 第 {String(screenplay.episodeNumber)} 集
              </span>
              <h3>{screenplay.title}</h3>
              <small>
                场景 {String(sceneNumber)} / {String(screenplay.scenes.length)} · 正式版本 v
                {document.current.versionNumber} · 目标 {screenplay.targetDurationSeconds} 秒
              </small>
            </header>
            <ContentCard eyebrow="本集设计" title={screenplay.episodeObjective}>
              <p>进入状态：{screenplay.entryState}</p>
              <p className={css.secondaryText}>退出状态：{screenplay.exitState}</p>
              <p className={css.secondaryText}>下一集问题：{screenplay.nextQuestion}</p>
            </ContentCard>
            <FormalScreenplayScene
              editing={
                bridge.screenplay && screenplay.status !== 'frozen'
                  ? {
                      bridge: bridge.screenplay,
                      onSaved,
                      projectId: document.projectId,
                      episodeNumber: screenplay.episodeNumber,
                      versionId: document.current.versionId,
                    }
                  : undefined
              }
              characterNames={characterNames}
              scene={scene}
              sceneNumber={sceneNumber}
            />
          </section>
        )}
        searchLabel="搜索场景、地点或剧情动作"
      />
    </div>
  );
}

function FormalScreenplayScene({
  editing,
  characterNames,
  scene,
  sceneNumber,
}: {
  readonly editing?:
    | {
        readonly bridge: NonNullable<ProjectSpaceBridge['screenplay']>;
        readonly onSaved: () => void;
        readonly projectId: string;
        readonly episodeNumber: number;
        readonly versionId: string;
      }
    | undefined;
  readonly characterNames: ReadonlyMap<string, string>;
  readonly scene: EpisodeScreenplayDocumentContent['scenes'][number];
  readonly sceneNumber: number;
}) {
  return (
    <article className={css.scriptScene} data-project-focus-key={`scene:${scene.sceneKey}`}>
      <header className={css.scriptSceneHeader}>
        <span>场景 {String(sceneNumber)}</span>
        <h4>{scene.heading}</h4>
      </header>
      <p className={css.scriptSceneSummary}>{scene.summary}</p>
      <div className={css.inlineStats}>
        <span>{screenplayInteriorExteriorLabel(scene.interiorExterior)}</span>
        <span>{scene.location}</span>
        <span>{scene.timeOfDay}</span>
        <span>{scene.storylineEventKeys.length} 个故事事件</span>
      </div>
      <p className={css.scriptBoundary}>目标：{scene.objective}</p>
      <p className={css.scriptBoundary}>阻碍：{scene.obstacle}</p>
      <p className={css.scriptBoundary}>转折：{scene.turn}</p>
      <p className={css.scriptBoundary}>入场：{scene.entryText}</p>
      <div className={css.scriptFlow}>
        {scene.elements.map((element, index) => {
          const text = element.kind === 'performance' ? element.note : element.text;
          const body =
            editing === undefined ? (
              <p>{text}</p>
            ) : (
              <ScreenplayTextEditor
                maximum={
                  element.kind === 'dialogue' ? 2_000 : element.kind === 'action' ? 8_000 : 1_000
                }
                bridge={editing.bridge}
                onSaved={editing.onSaved}
                target={{
                  projectId: editing.projectId,
                  episodeNumber: editing.episodeNumber,
                  expectedCurrentVersionId: editing.versionId,
                  sceneKey: scene.sceneKey,
                  elementIndex: index,
                  expectedText: text,
                }}
              />
            );
          if (element.kind === 'action') {
            return (
              <div className={css.scriptAction} key={`${scene.sceneKey}:action:${String(index)}`}>
                <span>动作</span>
                {body}
              </div>
            );
          }
          if (element.kind === 'dialogue') {
            return (
              <div
                className={css.scriptDialogue}
                key={`${scene.sceneKey}:dialogue:${String(index)}`}
              >
                <div className={css.scriptSpeaker}>
                  <strong>
                    {characterNames.get(element.characterKey) ?? element.characterKey}
                  </strong>
                  {element.presentation !== 'on_screen' && (
                    <span>{screenplayPresentationLabel(element.presentation)}</span>
                  )}
                </div>
                {body}
                <small>
                  情绪：{element.emotionalIntent} · 表达：{element.deliveryIntent}
                  {element.targetDurationMilliseconds === null
                    ? ''
                    : ` · 约 ${formatMilliseconds(element.targetDurationMilliseconds)}`}
                </small>
              </div>
            );
          }
          return (
            <div
              className={css.scriptPerformance}
              key={`${scene.sceneKey}:performance:${String(index)}`}
            >
              <span>{performanceBeatLabel(element.performanceKind)}</span>
              {body}
              <small>
                {element.characterKeys.map((key) => characterNames.get(key) ?? key).join('、') ||
                  '环境表演'}{' '}
                · {screenplayPerformanceDurationLabel(element.duration)}
              </small>
            </div>
          );
        })}
      </div>
      <p className={css.scriptBoundary}>结果：{scene.outcome}</p>
      <p className={css.scriptBoundary}>离场：{scene.exitText}</p>
      {scene.productionNotes !== '' && (
        <p className={css.scriptProductionNote}>连续性与表演限制：{scene.productionNotes}</p>
      )}
    </article>
  );
}

function ScriptQualityContent({ context }: { readonly context: SeriesCreativeDocumentContext }) {
  const report = context.screenplayQuality;
  const ledgerKinds: readonly ScreenplayQualityReport['ledgers'][number]['kind'][] = [
    'time',
    'character',
    'prop',
    'information',
    'resource',
    'authority',
    'promise',
  ];
  if (report.status === 'empty') {
    return (
      <div className={css.stack}>
        <EmptyState description="还没有正式剧本。质量门会在首集保存后检查结构、时长、文学剧本边界、版本依赖和七类连续性账。" />
        <ContentCard eyebrow="正式标准" title="P0 清零，P1 处理后，才可进入制作转换">
          <p>P0 是逻辑或版本硬矛盾；P1 是必须返修的结构与制作问题；P2 是编辑建议。</p>
        </ContentCard>
      </div>
    );
  }
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '当前状态', value: screenplayQualityStatusLabel(report.status) },
          { label: 'P0 阻断', value: String(report.findingCounts.P0) },
          { label: 'P1 必修', value: String(report.findingCounts.P1) },
          { label: 'P2 建议', value: String(report.findingCounts.P2) },
        ]}
      />
      <ContentCard eyebrow="质量门" title="不是平均分：硬矛盾会直接阻断">
        <p>
          已完成 {String(report.coverage.completedEpisodes)} /{' '}
          {String(report.coverage.targetEpisodes)} 集。这里展示结构与连续性检查，
          不代表文学质量或目标时长已验收；还需审读实际剧情容量，结合试读与分镜核对时长。
        </p>
      </ContentCard>
      {(['P0', 'P1', 'P2'] as const).map((severity) => {
        const findings = report.findings.filter((finding) => finding.severity === severity);
        if (findings.length === 0) return null;
        return (
          <section className={css.scriptEpisode} key={severity}>
            <header className={css.scriptEpisodeHeader}>
              <span>{severity}</span>
              <h3>{screenplaySeverityLabel(severity)}</h3>
              <small>{findings.length} 项</small>
            </header>
            {findings.slice(0, 60).map((finding, index) => (
              <ContentCard
                eyebrow={
                  finding.episodeNumber === null
                    ? '全剧'
                    : `第 ${String(finding.episodeNumber)} 集${finding.sceneKey === null ? '' : ` · ${finding.sceneKey}`}`
                }
                key={`${finding.code}:${String(finding.episodeNumber)}:${finding.sceneKey ?? ''}:${String(index)}`}
                title={finding.message}
              >
                <p>{finding.evidence}</p>
                <p className={css.secondaryText}>建议：{finding.recommendation}</p>
              </ContentCard>
            ))}
          </section>
        );
      })}
      <section className={css.scriptEpisode}>
        <header className={css.scriptEpisodeHeader}>
          <span>连续性</span>
          <h3>七类长篇连续性账</h3>
          <small>从正式故事线状态变化投影，不要求用户手工维护七张表</small>
        </header>
        {ledgerKinds.map((kind) => {
          const entries = report.ledgers.filter((entry) => entry.kind === kind);
          return (
            <ContentCard
              eyebrow={`${String(entries.length)} 条变化`}
              key={kind}
              title={screenplayLedgerLabel(kind)}
            >
              {entries.length === 0 ? (
                <p className={css.secondaryText}>当前正式内容尚未登记这一类变化。</p>
              ) : (
                entries.slice(0, 8).map((entry, index) => (
                  <p key={`${entry.sceneKey}:${String(index)}`}>
                    第 {String(entry.episodeNumber)} 集 ·{' '}
                    {entry.before === null ? '' : `${entry.before} → `}
                    {entry.after}
                  </p>
                ))
              )}
              {entries.length > 8 && <TruncationNotice shown={8} total={entries.length} />}
            </ContentCard>
          );
        })}
      </section>
    </div>
  );
}

function FormalScreenplayVersions({
  context,
}: {
  readonly context: SeriesCreativeDocumentContext;
}) {
  if (context.screenplayVersions.length === 0) {
    return (
      <EmptyState description="当前项目还没有正式剧本版本。每次由 AI 正式保存或修改都会产生不可变新版本。" />
    );
  }
  const titleByEpisode = new Map(
    context.screenplays.map((document) => [
      document.current.content.episodeNumber,
      document.current.content.title,
    ]),
  );
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '分集文档', value: String(context.screenplays.length) },
          { label: '历史版本', value: String(context.screenplayVersions.length) },
          {
            label: '有过修改',
            value: String(
              new Set(
                context.screenplayVersions
                  .filter((version) => version.versionNumber > 1)
                  .map((version) => version.episodeNumber),
              ).size,
            ),
          },
        ]}
      />
      {context.screenplayVersions.slice(0, 200).map((version) => (
        <ContentCard
          eyebrow={`第 ${String(version.episodeNumber)} 集 · v${String(version.versionNumber)}`}
          key={version.versionId}
          title={
            titleByEpisode.get(version.episodeNumber) ?? `第 ${String(version.episodeNumber)} 集`
          }
        >
          <p>{version.changeSummary}</p>
          <p className={css.secondaryText}>
            {version.parentVersionId === null ? '首个正式版本' : '基于上一正式版本修改'} ·{' '}
            {formatScreenplayDateTime(version.createdAt)}
          </p>
        </ContentCard>
      ))}
      {context.screenplayVersions.length > 200 && (
        <TruncationNotice shown={200} total={context.screenplayVersions.length} />
      )}
    </div>
  );
}

function screenplayQualityStatusLabel(
  status: 'blocked' | 'empty' | 'needs_revision' | 'ready',
): string {
  return {
    blocked: '存在 P0 阻断',
    empty: '尚未开始',
    needs_revision: '需要返修',
    ready: '结构检查通过',
  }[status];
}

function screenplaySeasonNumber(
  seasons: NonNullable<
    SeriesCreativeDocumentContext['story']
  >['current']['content']['completeStory']['seasons'],
  episodeNumber: number,
): number {
  return (
    seasons?.find(
      (season) =>
        episodeNumber >= season.startEpisodeNumber && episodeNumber <= season.endEpisodeNumber,
    )?.seasonNumber ?? 1
  );
}

function screenplaySeverityLabel(severity: 'P0' | 'P1' | 'P2'): string {
  return {
    P0: '硬阻断问题',
    P1: '必须返修',
    P2: '编辑建议',
  }[severity];
}

function screenplayLedgerLabel(kind: ScreenplayQualityReport['ledgers'][number]['kind']): string {
  return {
    authority: '权力与授权',
    character: '人物状态与关系',
    information: '信息与知情边界',
    promise: '承诺与未决问题',
    prop: '道具与文件',
    resource: '资源与成本',
    time: '时间、交通与位置',
  }[kind];
}

function screenplayInteriorExteriorLabel(value: 'exterior' | 'interior' | 'mixed'): string {
  return { exterior: '外景', interior: '内景', mixed: '内外景' }[value];
}

function screenplayPresentationLabel(value: 'off_screen' | 'on_screen' | 'voice_over'): string {
  return { off_screen: '画外', on_screen: '画内', voice_over: '旁白' }[value];
}

function screenplayPerformanceDurationLabel(value: 'long' | 'medium' | 'short'): string {
  return { long: '长节拍', medium: '中等节拍', short: '短节拍' }[value];
}

function formatScreenplayDateTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function ScriptEpisodesContent({
  focusTargetKey,
  plot,
  workspace,
}: {
  readonly focusTargetKey?: string | undefined;
  readonly plot: PlotPlanSnapshot;
  readonly workspace: ScreenplayAgentWorkspace;
}) {
  const plotEpisodes = plot.currentVersion?.episodeContracts ?? [];
  const plotByNumber = new Map(plotEpisodes.map((episode) => [episode.episodeNumber, episode]));
  const episodes =
    workspace.episodes.length > 0
      ? workspace.episodes.map((episode) => {
          const contract = plotByNumber.get(episode.episodeNumber);
          return {
            endingHook: contract?.endingHook ?? '',
            episodeNumber: episode.episodeNumber,
            key: episode.episodeContractId,
            logline: contract?.logline ?? '',
            sceneCount: episode.sceneContractIds.length,
            state: episode.state,
            title: episode.title,
          };
        })
      : plotEpisodes.map((episode) => ({
          endingHook: episode.endingHook,
          episodeNumber: episode.episodeNumber,
          key: episode.episodeContractId,
          logline: episode.logline,
          sceneCount: episode.sceneContractIds.length,
          state: 'planned' as const,
          title: episode.title,
        }));
  if (episodes.length === 0) {
    return <EmptyState description="先在对话中完善故事和分集规划，之后就可以逐集写剧本。" />;
  }
  const ordered = episodes.toSorted((left, right) => left.episodeNumber - right.episodeNumber);
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '分集', value: String(ordered.length) },
          {
            label: '待确认',
            value: String(ordered.filter(({ state }) => state === 'reviewable').length),
          },
          {
            label: '正式草稿',
            value: String(ordered.filter(({ state }) => state === 'draft').length),
          },
        ]}
      />
      {ordered.slice(0, 100).map((episode) => (
        <ContentCard
          eyebrow={`第 ${String(episode.episodeNumber)} 集 · ${screenplayEpisodeStateLabel(episode.state)}`}
          focusKey={`episode:${String(episode.episodeNumber)}`}
          focused={focusTargetKey === `episode:${String(episode.episodeNumber)}`}
          key={episode.key}
          title={episode.title}
        >
          {episode.logline !== '' && <p>{episode.logline}</p>}
          <div className={css.inlineStats}>
            <span>{episode.sceneCount} 场</span>
            <span>{screenplayEpisodeStateHint(episode.state)}</span>
          </div>
          {episode.endingHook !== '' && (
            <p className={css.secondaryText}>结尾钩子：{episode.endingHook}</p>
          )}
        </ContentCard>
      ))}
      {ordered.length > 100 && <TruncationNotice shown={100} total={ordered.length} />}
    </div>
  );
}

function ScriptScenesContent({
  collection,
  focusTargetKey,
  snapshot,
  workspace,
}: {
  readonly collection: StructuredScriptCollection;
  readonly focusTargetKey?: string | undefined;
  readonly snapshot: WorldStateSnapshot | null;
  readonly workspace: ScreenplayAgentWorkspace;
}) {
  const scriptsById = new Map(
    collection.items.map((script) => [script.structuredScriptVersionId, script]),
  );
  const selected = workspace.episodes
    .toSorted((left, right) => left.episodeNumber - right.episodeNumber)
    .flatMap((episode) => {
      const script =
        episode.structuredScriptVersionId === null
          ? undefined
          : scriptsById.get(episode.structuredScriptVersionId);
      return script === undefined ? [] : [{ episodeNumber: episode.episodeNumber, script }];
    });
  const selectedIds = new Set(selected.map(({ script }) => script.structuredScriptVersionId));
  const fallback = collection.items
    .filter((script) => !selectedIds.has(script.structuredScriptVersionId))
    .toSorted((left, right) => right.createdAt.localeCompare(left.createdAt))
    .map((script) => ({ episodeNumber: null, script }));
  const scripts = selected.length > 0 ? selected : fallback;
  if (scripts.length === 0) {
    return <EmptyState description="正式分集剧本采用后，场景、动作和对白会在这里按顺序展开。" />;
  }
  const characterNames = new Map(
    (snapshot?.entities ?? [])
      .filter((entity) => entity.entityTypeId === 'nos.core.character')
      .map((entity) => [entity.storyEntityId, entity.displayName]),
  );
  const visibleScripts = scripts.slice(0, 24);
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '正式分集', value: String(scripts.length) },
          {
            label: '场景',
            value: String(scripts.reduce((total, { script }) => total + script.scenes.length, 0)),
          },
          {
            label: '对白',
            value: String(
              scripts.reduce((total, { script }) => total + script.dialogueLines.length, 0),
            ),
          },
        ]}
      />
      {visibleScripts.map(({ episodeNumber, script }) => (
        <section className={css.scriptEpisode} key={script.structuredScriptVersionId}>
          <header className={css.scriptEpisodeHeader}>
            <span>{episodeNumber === null ? '正式剧本' : `第 ${String(episodeNumber)} 集`}</span>
            <h3>{script.title}</h3>
            <small>
              {script.scenes.length} 场 · {script.dialogueLines.length} 句对白 · 草稿 v
              {script.version}
            </small>
          </header>
          {script.scenes
            .toSorted((left, right) => left.order - right.order)
            .slice(0, 40)
            .map((scene, index) => (
              <ScriptSceneCard
                characterNames={characterNames}
                focusTargetKey={focusTargetKey}
                key={scene.scriptSceneId}
                sceneIndex={index}
                script={script}
                scriptSceneId={scene.scriptSceneId}
              />
            ))}
          {script.scenes.length > 40 && (
            <TruncationNotice shown={40} total={script.scenes.length} />
          )}
        </section>
      ))}
      {scripts.length > 24 && <TruncationNotice shown={24} total={scripts.length} />}
    </div>
  );
}

function ScriptSceneCard({
  characterNames,
  focusTargetKey,
  sceneIndex,
  script,
  scriptSceneId,
}: {
  readonly characterNames: ReadonlyMap<string, string>;
  readonly focusTargetKey?: string | undefined;
  readonly sceneIndex: number;
  readonly script: StructuredScriptVersion;
  readonly scriptSceneId: string;
}) {
  const scene = script.scenes.find((candidate) => candidate.scriptSceneId === scriptSceneId);
  if (scene === undefined) return null;
  const beatIds = script.scriptBeats
    .filter((beat) => beat.scriptSceneId === scriptSceneId)
    .toSorted((left, right) => left.order - right.order)
    .map((beat) => beat.scriptBeatId);
  const beatOrder = new Map(beatIds.map((beatId, index) => [beatId, index]));
  const elements = [
    ...script.actionBlocks.map((item) => ({ kind: 'action' as const, item })),
    ...script.dialogueLines.map((item) => ({ kind: 'dialogue' as const, item })),
    ...script.performanceBeats.map((item) => ({ kind: 'performance' as const, item })),
  ]
    .filter(({ item }) => beatOrder.has(item.scriptBeatId))
    .toSorted((left, right) => {
      const beatDifference =
        (beatOrder.get(left.item.scriptBeatId) ?? Number.MAX_SAFE_INTEGER) -
        (beatOrder.get(right.item.scriptBeatId) ?? Number.MAX_SAFE_INTEGER);
      return beatDifference === 0 ? left.item.order - right.item.order : beatDifference;
    });
  return (
    <article
      className={css.scriptScene}
      data-ai-focused={focusTargetKey === `scene:${scene.sceneContractId}` ? '' : undefined}
      data-project-focus-key={`scene:${scene.sceneContractId}`}
    >
      <header className={css.scriptSceneHeader}>
        <span>场景 {sceneIndex + 1}</span>
        <h4>{scene.heading}</h4>
      </header>
      <p className={css.scriptSceneSummary}>{scene.summary}</p>
      {scene.entryText !== '' && <p className={css.scriptBoundary}>入场：{scene.entryText}</p>}
      <div className={css.scriptFlow}>
        {elements.slice(0, 240).map((element) => {
          if (element.kind === 'action') {
            return (
              <div className={css.scriptAction} key={element.item.scriptActionBlockId}>
                <span>动作</span>
                <p>{element.item.text}</p>
              </div>
            );
          }
          if (element.kind === 'dialogue') {
            const interactions = script.dialogueInteractions.filter(
              (interaction) => interaction.entrantDialogueLineId === element.item.dialogueLineId,
            );
            const presentation = speechPresentationLabel(element.item.speechPresentationIntent);
            return (
              <div className={css.scriptDialogue} key={element.item.dialogueLineId}>
                <div className={css.scriptSpeaker}>
                  <strong>
                    {characterNames.get(element.item.speakerCharacterId) ?? '未命名人物'}
                  </strong>
                  {presentation !== '' && <span>{presentation}</span>}
                </div>
                <p>{element.item.text}</p>
                <small>
                  情绪：{element.item.emotionalIntent} · 表达：{element.item.deliveryIntent}
                  {element.item.targetDurationMilliseconds === null
                    ? ''
                    : ` · 约 ${formatMilliseconds(element.item.targetDurationMilliseconds)}`}
                </small>
                {interactions.map((interaction) => (
                  <span className={css.scriptInteraction} key={interaction.dialogueInteractionId}>
                    {dialogueInteractionLabel(interaction.interactionIntent)}：{interaction.reason}
                  </span>
                ))}
              </div>
            );
          }
          const performers = element.item.characterIds
            .map((characterId) => characterNames.get(characterId))
            .filter((name): name is string => name !== undefined);
          return (
            <div className={css.scriptPerformance} key={element.item.scriptPerformanceBeatId}>
              <span>{performanceBeatLabel(element.item.kind)}</span>
              <p>{element.item.note}</p>
              <small>
                {performers.length > 0 ? `${performers.join('、')} · ` : ''}
                {performanceDurationLabel(element.item.durationIntent)}
              </small>
            </div>
          );
        })}
        {elements.length === 0 && (
          <p className={css.scriptBoundary}>这一场还没有正式动作或对白。</p>
        )}
        {elements.length > 240 && <TruncationNotice shown={240} total={elements.length} />}
      </div>
      {scene.exitText !== '' && <p className={css.scriptBoundary}>离场：{scene.exitText}</p>}
      {scene.productionNotes !== '' && (
        <p className={css.scriptProductionNote}>制作提示：{scene.productionNotes}</p>
      )}
    </article>
  );
}

function TruncationNotice({ shown, total }: { readonly shown: number; readonly total: number }) {
  return (
    <p className={css.truncationNotice}>
      内容较多，当前显示前 {shown} 项，共 {total} 项。
    </p>
  );
}

function PendingCandidatesContent({
  creativeBrief,
  directing,
  focusTargetKey,
  onOpenModelSettings,
  onReviewCandidate,
  plot,
  plotStructure,
  reviewInProgress,
  reviewingCandidateId,
  scenePlanning,
  screenplays,
  scripts,
  shotDesign,
  storyboardPanels,
  storyCore,
  worldSnapshot,
}: {
  readonly creativeBrief: CreativeBriefAgentWorkspace;
  readonly directing: SceneDirectingAgentProjectWorkspace;
  readonly focusTargetKey?: string | undefined;
  readonly onOpenModelSettings?: (() => void) | undefined;
  readonly onReviewCandidate: (
    kind: CandidateKind,
    action: CandidateAction,
    candidateId: string,
  ) => Promise<void>;
  readonly plot: PlotPlanSnapshot;
  readonly plotStructure: StoryPlotStageAgentWorkspace;
  readonly reviewInProgress: boolean;
  readonly reviewingCandidateId: string | null;
  readonly scenePlanning: StoryPlotStageAgentWorkspace;
  readonly screenplays: readonly ScreenplayAgentWorkspace[];
  readonly scripts: StructuredScriptCollection;
  readonly shotDesign: SceneShotAgentProjectWorkspace;
  readonly storyboardPanels: StoryboardPanelAgentProjectWorkspace;
  readonly storyCore: StoryAgentWorkspace;
  readonly worldSnapshot: WorldStateSnapshot | null;
}) {
  const briefCandidate = creativeBrief.latestCandidate;
  const coreCandidate = storyCore.latestCandidate;
  const plotCandidate = plotStructure.latestCandidate;
  const sceneCandidate = scenePlanning.latestCandidate;
  const screenplayGenerationWorkspace = screenplays.find(
    (workspace) => workspace.generationBatch !== null,
  );
  const hasVisibleScreenplayWork = screenplays.some(
    (workspace) =>
      workspace.latestCandidate?.status === 'pending' ||
      workspace.generationBatch !== null ||
      (workspace.activeRun !== null && workspace.activeRun.status !== 'reviewable'),
  );
  if (
    briefCandidate?.status !== 'pending' &&
    coreCandidate?.status !== 'pending' &&
    plotCandidate?.status !== 'pending' &&
    sceneCandidate?.status !== 'pending' &&
    creativeBrief.activeRun === null &&
    storyCore.activeRun === null &&
    plotStructure.activeRun === null &&
    scenePlanning.activeRun === null &&
    !hasVisibleScreenplayWork &&
    directing.items.length === 0 &&
    shotDesign.items.length === 0 &&
    storyboardPanels.items.length === 0
  ) {
    return <EmptyState description="在中间对话中让 AI 开始创作，生成的候选会集中出现在这里。" />;
  }

  return (
    <div className={css.stack}>
      <div className={css.reviewNotice}>
        <strong>AI 候选不会自动覆盖项目正式内容</strong>
        <span>先查看内容，再明确采纳或放弃。采纳后才会写入项目事实。</span>
      </div>
      <CandidateRunState
        label="创作设定"
        onOpenModelSettings={onOpenModelSettings}
        workspace={creativeBrief}
      />
      {briefCandidate?.status === 'pending' && (
        <CandidateReviewCard
          candidateId={briefCandidate.candidateId}
          details={[briefCandidate.content.creativeSetting?.thematicDesign.centralTheme ?? '']}
          eyebrow="创作设定候选"
          kind="creative-brief"
          onReviewCandidate={onReviewCandidate}
          openQuestions={briefCandidate.content.openQuestions}
          readiness={creativeBrief.reviewReadiness.state}
          reviewDisabled={reviewInProgress}
          reviewDocument={<CreativeBriefReviewDocument content={briefCandidate.content} />}
          reviewing={reviewingCandidateId === briefCandidate.candidateId}
          status={briefCandidate.status}
          summary={briefCandidate.content.summary}
          title={briefCandidate.content.creativeSetting?.workingTitle ?? '待确认的创作方向'}
        />
      )}
      <CandidateRunState
        label="故事核心"
        onOpenModelSettings={onOpenModelSettings}
        workspace={storyCore}
      />
      {coreCandidate?.status === 'pending' && (
        <CandidateReviewCard
          candidateId={coreCandidate.candidateId}
          details={[
            coreCandidate.content.storyCore?.dramaticQuestion ??
              coreCandidate.content.themeDirection,
          ]}
          eyebrow="故事核心候选"
          kind="story-core"
          onReviewCandidate={onReviewCandidate}
          openQuestions={coreCandidate.content.openQuestions}
          readiness={storyCore.reviewReadiness.state}
          reviewDisabled={reviewInProgress}
          reviewDocument={<StoryCoreReviewDocument content={coreCandidate.content} />}
          reviewing={reviewingCandidateId === coreCandidate.candidateId}
          status={coreCandidate.status}
          summary={coreCandidate.content.logline}
          title={coreCandidate.content.title}
        />
      )}
      <CandidateRunState
        label="剧情结构"
        onOpenModelSettings={onOpenModelSettings}
        workspace={plotStructure}
      />
      {plotCandidate?.status === 'pending' && (
        <StoryPlotCandidateCard
          candidate={plotCandidate}
          kind="plot-structure"
          onReviewCandidate={onReviewCandidate}
          readiness={plotStructure.reviewReadiness.state}
          reviewDisabled={reviewInProgress}
          reviewing={reviewingCandidateId === plotCandidate.candidateId}
          plot={plot}
          worldSnapshot={worldSnapshot}
        />
      )}
      <CandidateRunState
        label="场景规划"
        onOpenModelSettings={onOpenModelSettings}
        workspace={scenePlanning}
      />
      {sceneCandidate?.status === 'pending' &&
        sceneCandidate.content.stageId === 'scene_planning' && (
          <StoryPlotCandidateCard
            candidate={sceneCandidate}
            kind="scene-planning"
            onReviewCandidate={onReviewCandidate}
            readiness={scenePlanning.reviewReadiness.state}
            reviewDisabled={reviewInProgress}
            reviewing={reviewingCandidateId === sceneCandidate.candidateId}
            plot={plot}
            worldSnapshot={worldSnapshot}
          />
        )}
      {screenplays.map((workspace) => {
        const candidate = workspace.latestCandidate;
        const episode = workspace.episodes.find(
          (item) => item.episodeContractId === workspace.episodeContractId,
        );
        const focusKey =
          episode === undefined ? undefined : `episode:${String(episode.episodeNumber)}`;
        return (
          <div
            className={css.stack}
            data-ai-focused={focusKey !== undefined && focusTargetKey === focusKey ? '' : undefined}
            data-project-focus-key={focusKey}
            key={
              workspace.episodeContractId ??
              candidate?.candidateId ??
              workspace.activeRun?.runId ??
              'screenplay-overview'
            }
          >
            <CandidateRunState
              label={
                episode === undefined
                  ? '分集剧本'
                  : `第 ${String(episode.episodeNumber)} 集分集剧本`
              }
              onOpenModelSettings={onOpenModelSettings}
              workspace={workspace}
            />
            {candidate?.status === 'pending' && (
              <ScreenplayCandidateCard
                candidate={candidate}
                episodes={workspace.episodes}
                onReviewCandidate={onReviewCandidate}
                readiness={workspace.reviewReadiness.state}
                reviewDisabled={reviewInProgress}
                reviewing={reviewingCandidateId === candidate.candidateId}
                worldSnapshot={worldSnapshot}
              />
            )}
          </div>
        );
      })}
      {screenplayGenerationWorkspace !== undefined && (
        <div className={css.pendingSection}>
          <span>剧本生成</span>
          <ScreenplayGenerationContent tabId="pending" workspace={screenplayGenerationWorkspace} />
        </div>
      )}
      {directing.items.map((workspace) => {
        const candidate = workspace.latestCandidate;
        const focusKey = productionCandidateFocusKey('directing', plot, scripts, workspace.scene);
        return (
          <div
            className={css.stack}
            data-ai-focused={focusKey !== undefined && focusTargetKey === focusKey ? '' : undefined}
            data-project-focus-key={focusKey}
            key={`directing:${
              workspace.scene?.scriptSceneId ??
              candidate?.candidateId ??
              workspace.activeRun?.runId ??
              workspace.projectId
            }`}
          >
            <CandidateRunState
              label={workspace.scene?.heading ?? '场面导演'}
              onOpenModelSettings={onOpenModelSettings}
              workspace={workspace}
            />
            {candidate?.status === 'pending' && (
              <CandidateReviewCard
                candidateId={candidate.candidateId}
                details={[
                  candidate.content.approach,
                  `场景目标：${candidate.content.analysis.objective}`,
                  `人物走位 ${candidate.content.staging.movements.length} 处 · 覆盖设计 ${candidate.content.coverage.coverageUnits.length} 组`,
                  ...candidate.content.coverage.editorialRiskNotes.slice(0, 2),
                ]}
                eyebrow="场面导演候选"
                kind="scene-directing"
                onReviewCandidate={onReviewCandidate}
                openQuestions={candidate.content.openQuestions}
                readiness={workspace.reviewReadiness.state}
                reviewDisabled={reviewInProgress}
                reviewDocument={
                  <SceneDirectingReviewDocument
                    content={candidate.content}
                    worldSnapshot={worldSnapshot}
                  />
                }
                reviewing={reviewingCandidateId === candidate.candidateId}
                status={candidate.status}
                summary={candidate.content.summary}
                title={workspace.scene?.heading ?? '待确认的场面导演方案'}
              />
            )}
          </div>
        );
      })}
      {shotDesign.items.map((workspace) => {
        const candidate = workspace.latestCandidate;
        const focusKey = productionCandidateFocusKey('shots', plot, scripts, workspace.scene);
        return (
          <div
            className={css.stack}
            data-ai-focused={focusKey !== undefined && focusTargetKey === focusKey ? '' : undefined}
            data-project-focus-key={focusKey}
            key={`shots:${
              workspace.scene?.scriptSceneId ??
              candidate?.candidateId ??
              workspace.activeRun?.runId ??
              workspace.projectId
            }`}
          >
            <CandidateRunState
              label={`${workspace.scene?.heading ?? '场景'}镜头`}
              onOpenModelSettings={onOpenModelSettings}
              workspace={workspace}
            />
            {candidate?.status === 'pending' && (
              <CandidateReviewCard
                candidateId={candidate.candidateId}
                details={candidate.content.shots.map(
                  (shot, index) =>
                    `镜头 ${String(index + 1)} · ${shot.purpose} · ${formatTargetMedia(shot.capabilityRequirement.targetMedia)} · ${String(shot.timing.targetDurationFrames)} 帧`,
                )}
                eyebrow="镜头方案候选"
                kind="scene-shots"
                onReviewCandidate={onReviewCandidate}
                openQuestions={candidate.content.openQuestions}
                readiness={workspace.reviewReadiness.state}
                reviewDisabled={reviewInProgress}
                reviewDocument={
                  <SceneShotReviewDocument
                    content={candidate.content}
                    worldSnapshot={worldSnapshot}
                  />
                }
                reviewing={reviewingCandidateId === candidate.candidateId}
                status={candidate.status}
                summary={candidate.content.summary}
                title={`${workspace.scene?.heading ?? '场景'} · 镜头方案`}
              />
            )}
          </div>
        );
      })}
      {storyboardPanels.items.map((workspace) => {
        const candidate = workspace.latestCandidate;
        const focusKey = productionCandidateFocusKey('panels', plot, scripts, workspace.scene);
        return (
          <div
            className={css.stack}
            data-ai-focused={focusKey !== undefined && focusTargetKey === focusKey ? '' : undefined}
            data-project-focus-key={focusKey}
            key={`panels:${
              workspace.scene?.scriptSceneId ??
              candidate?.candidateId ??
              workspace.activeRun?.runId ??
              workspace.projectId
            }`}
          >
            <CandidateRunState
              label={`${workspace.scene?.heading ?? '场景'}分镜板`}
              onOpenModelSettings={onOpenModelSettings}
              workspace={workspace}
            />
            {candidate?.status === 'pending' && (
              <CandidateReviewCard
                candidateId={candidate.candidateId}
                details={[
                  `共 ${String(candidate.content.panels.length)} 个关键画面 · ${String(candidate.content.timingItems.length)} 段节奏`,
                  ...candidate.content.panels.map(
                    (panel, index) =>
                      `画格 ${String(index + 1)} · ${storyboardPanelKindLabel(panel.kind)} · 第 ${String(panel.relativeFrame)} 帧 · ${panel.caption}`,
                  ),
                ]}
                eyebrow="分镜板候选"
                kind="storyboard-panels"
                onReviewCandidate={onReviewCandidate}
                openQuestions={candidate.openQuestions}
                readiness={workspace.reviewReadiness.state}
                reviewDisabled={reviewInProgress}
                reviewDocument={<StoryboardPanelReviewDocument content={candidate.content} />}
                reviewing={reviewingCandidateId === candidate.candidateId}
                status={candidate.status}
                summary={candidate.summary}
                title={`${workspace.scene?.heading ?? '场景'} · 关键画面`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function StoryPlotCandidateCard({
  candidate,
  kind,
  onReviewCandidate,
  plot,
  readiness,
  reviewDisabled,
  reviewing,
  worldSnapshot,
}: {
  readonly candidate: NonNullable<StoryPlotStageAgentWorkspace['latestCandidate']>;
  readonly kind: 'plot-structure' | 'scene-planning';
  readonly onReviewCandidate: (
    kind: CandidateKind,
    action: CandidateAction,
    candidateId: string,
  ) => Promise<void>;
  readonly plot: PlotPlanSnapshot;
  readonly readiness: StoryPlotStageAgentWorkspace['reviewReadiness']['state'];
  readonly reviewDisabled: boolean;
  readonly reviewing: boolean;
  readonly worldSnapshot: WorldStateSnapshot | null;
}) {
  const proposal = candidate.content;
  if (proposal.stageId === 'scene_planning') {
    return (
      <CandidateReviewCard
        candidateId={candidate.candidateId}
        details={[
          `覆盖：${proposal.coverage.scope}`,
          `场景 ${proposal.changeSet.sceneContractUpserts.length} 场 · 节拍 ${proposal.changeSet.beatContractUpserts.length} 个 · 场景细化 ${proposal.changeSet.sceneTreatmentUpserts.length} 份`,
        ]}
        eyebrow="场景规划候选"
        kind={kind}
        onReviewCandidate={onReviewCandidate}
        openQuestions={proposal.openQuestions}
        readiness={readiness}
        reviewDisabled={reviewDisabled}
        reviewDocument={
          <ScenePlanningReviewDocument
            plot={plot}
            proposal={proposal}
            worldSnapshot={worldSnapshot}
          />
        }
        reviewing={reviewing}
        status={candidate.status}
        summary={presentScenePlanningSummary(proposal.summary)}
        title="场景、节拍与对白意图"
      />
    );
  }

  if ('proposalKind' in proposal) {
    return (
      <CandidateReviewCard
        candidateId={candidate.candidateId}
        details={[
          `第 ${proposal.coverage.fromEpisodeNumber} 至 ${proposal.coverage.throughEpisodeNumber} 集 · 本批新增 ${proposal.changeSet.episodeContractUpserts.length} 集`,
          `目标扩展到 ${proposal.changeSet.targetEpisodeCount} 集${proposal.coverage.nextEpisodeNumber === null ? ' · 本轮规划完成' : ' · 后续继续分批规划'}`,
        ]}
        eyebrow="分集规划候选"
        kind={kind}
        onReviewCandidate={onReviewCandidate}
        openQuestions={proposal.openQuestions}
        readiness={readiness}
        reviewDisabled={reviewDisabled}
        reviewDocument={
          <EpisodeExpansionReviewDocument episodes={proposal.changeSet.episodeContractUpserts} />
        }
        reviewing={reviewing}
        status={candidate.status}
        summary={proposal.summary}
        title="扩展作品分集"
      />
    );
  }

  return (
    <CandidateReviewCard
      candidateId={candidate.candidateId}
      details={[
        `分集 ${proposal.plan.episodeContracts.length} 集 · 场景 ${proposal.plan.sceneContracts.length} 场 · 故事线 ${proposal.plan.plotThreads.length} 条`,
        proposal.plan.themeStatement,
      ]}
      eyebrow="剧情结构候选"
      kind={kind}
      onReviewCandidate={onReviewCandidate}
      openQuestions={proposal.openQuestions}
      readiness={readiness}
      reviewDisabled={reviewDisabled}
      reviewDocument={
        <PlotStructureReviewDocument
          decisions={proposal.decisionProposals ?? []}
          plan={proposal.plan}
          worldSnapshot={worldSnapshot}
        />
      }
      reviewing={reviewing}
      status={candidate.status}
      summary={proposal.summary}
      title="分集结构与剧情推进"
    />
  );
}

function presentScenePlanningSummary(summary: string): string {
  return summary
    .replace(
      /SceneContract\s*\+\s*BeatContract\((\d+),\s*order\s*([^)]+)\)\s*\+\s*完整\s*SceneTreatment/gu,
      (_match, beatCount: string) => `1 个场景、${beatCount} 个节拍和完整场景细化`,
    )
    .replaceAll('SceneContract', '场景')
    .replaceAll('BeatContract', '节拍')
    .replaceAll('SceneTreatment', '场景细化');
}

function EpisodeExpansionReviewDocument({
  episodes,
}: {
  readonly episodes: readonly PlotPlanDraft['episodeContracts'][number][];
}) {
  return (
    <details className={css.candidateDocument} open>
      <summary>完整分集规划</summary>
      <div className={css.candidateDocumentBody}>
        <CandidateDocumentSection title={`本批分集（${String(episodes.length)}）`}>
          <div className={css.candidateDecisions}>
            {episodes
              .toSorted(
                (left, right) =>
                  left.seasonNumber - right.seasonNumber ||
                  left.episodeNumber - right.episodeNumber,
              )
              .map((episode) => (
                <PlotEpisodeDocument episode={episode} key={episode.episodeContractId} />
              ))}
          </div>
        </CandidateDocumentSection>
      </div>
    </details>
  );
}

type ScenePlanningProposal = Extract<
  NonNullable<StoryPlotStageAgentWorkspace['latestCandidate']>['content'],
  { readonly stageId: 'scene_planning' }
>;

function ScenePlanningReviewDocument({
  plot,
  proposal,
  worldSnapshot,
}: {
  readonly plot: PlotPlanSnapshot;
  readonly proposal: ScenePlanningProposal;
  readonly worldSnapshot: WorldStateSnapshot | null;
}) {
  const plan = plot.currentVersion;
  const entityNames = new Map(
    (worldSnapshot?.entities ?? []).map((entity) => [entity.storyEntityId, entity.displayName]),
  );
  const eventNames = new Map(
    (worldSnapshot?.events ?? []).map((event) => [event.storyEventId, event.title]),
  );
  const episodeNames = new Map(
    (plan?.episodeContracts ?? []).map((episode) => [
      episode.episodeContractId,
      `第 ${String(episode.episodeNumber)} 集 · ${episode.title}`,
    ]),
  );
  const threadNames = new Map(
    (plan?.plotThreads ?? []).map((thread) => [thread.plotThreadId, thread.title]),
  );
  const obligationNames = new Map(
    (plan?.dramaticObligations ?? []).map((obligation) => [
      obligation.dramaticObligationId,
      obligation.title,
    ]),
  );
  const existingScenes = new Map(
    (plan?.sceneContracts ?? []).map((scene) => [scene.sceneContractId, scene]),
  );
  const sceneNames = new Map([...existingScenes].map(([sceneId, scene]) => [sceneId, scene.title]));
  const originalEpisodeByScene = new Map<string, string>();
  for (const episode of plan?.episodeContracts ?? []) {
    for (const sceneId of episode.sceneContractIds) {
      originalEpisodeByScene.set(sceneId, episode.episodeContractId);
    }
  }
  proposal.changeSet.sceneContractUpserts.forEach((scene) =>
    sceneNames.set(scene.sceneContractId, scene.title),
  );
  const existingBeats = new Map(
    (plan?.beatContracts ?? []).map((beat) => [beat.beatContractId, beat]),
  );
  const beatNames = new Map(
    [...existingBeats].map(([beatId, beat]) => [
      beatId,
      `${existingScenes.get(beat.sceneContractId)?.title ?? '未识别的正式场景'} · 节拍 ${String(beat.order + 1)}`,
    ]),
  );
  const existingTreatmentsByScene = new Map(
    (plan?.sceneTreatments ?? []).map((treatment) => [treatment.sceneContractId, treatment]),
  );
  const treatmentNames = new Map(
    (plan?.sceneTreatments ?? []).map((treatment) => [
      treatment.sceneTreatmentId,
      treatment.heading,
    ]),
  );
  const removedSceneNames = proposal.changeSet.removedSceneContractIds.map((sceneId) => {
    const title = existingScenes.get(sceneId)?.title ?? '未识别的正式场景';
    const beatCount = [...existingBeats.values()].filter(
      (beat) => beat.sceneContractId === sceneId,
    ).length;
    const treatmentCount = (plan?.sceneTreatments ?? []).filter(
      (treatment) => treatment.sceneContractId === sceneId,
    ).length;
    return `${title}（同时移除：${String(beatCount)} 个节拍、${String(treatmentCount)} 份场景细化）`;
  });

  return (
    <details className={css.candidateDocument} open>
      <summary>完整场景规划</summary>
      <div className={css.candidateDocumentBody}>
        <CandidateDocumentSection title="覆盖范围">
          <p>
            <strong>本次规划</strong>
            {proposal.coverage.scope}
          </p>
          <p>
            <strong>完成状态</strong>
            {proposal.coverage.status === 'complete' ? '当前范围已完成' : '当前范围仍在推进'}
          </p>
          <p>
            <strong>下一步范围</strong>
            {proposal.coverage.nextScope ??
              (proposal.coverage.status === 'complete'
                ? '无，当前范围已经完成'
                : '尚未指定下一范围')}
          </p>
        </CandidateDocumentSection>

        <CandidateDocumentSection
          title={`场景设计（${String(proposal.changeSet.sceneContractUpserts.length)}）`}
        >
          {proposal.changeSet.sceneContractUpserts.length === 0 ? (
            <p>本次不新增或修改场景。</p>
          ) : (
            <div className={css.candidateDecisions}>
              {proposal.changeSet.sceneContractUpserts.map((scene) => (
                <article key={scene.sceneContractId}>
                  <h5>
                    {episodeNames.get(scene.episodeContractId) ?? '未识别的分集'} · {scene.title}（
                    {existingScenes.has(scene.sceneContractId) ? '修改' : '新增'}）
                  </h5>
                  <p>
                    <strong>变更类型</strong>
                    {existingScenes.has(scene.sceneContractId) ? '修改现有场景' : '新增场景'}
                  </p>
                  {existingScenes.has(scene.sceneContractId) && (
                    <p>
                      <strong>分集归属</strong>
                      {episodeNames.get(originalEpisodeByScene.get(scene.sceneContractId) ?? '') ??
                        '原分集未识别'}{' '}
                      → {episodeNames.get(scene.episodeContractId) ?? '未识别的分集'}
                    </p>
                  )}
                  <p>
                    <strong>地点与视角</strong>
                    {plotOptionalName(scene.locationStoryEntityId, entityNames, '未指定固定地点')} ·
                    视角：{entityNames.get(scene.povCharacterId) ?? '未识别的人物'}
                  </p>
                  <p>
                    <strong>在场人物</strong>
                    {plotNames(scene.presentCharacterIds, entityNames, '未识别的人物').join('、')}
                  </p>
                  <p>
                    <strong>故事线</strong>
                    {plotNames(scene.plotThreadIds, threadNames, '未识别的故事线').join('、')}
                  </p>
                  <p>
                    <strong>时间位置</strong>故事时间 #{String(scene.worldStartOrdinal)} · 叙事时间
                    #{String(scene.discourseStartOrdinal)}
                  </p>
                  <p>
                    <strong>目标</strong>
                    {scene.goal}
                  </p>
                  <p>
                    <strong>障碍</strong>
                    {scene.obstacle}
                  </p>
                  <p>
                    <strong>转折</strong>
                    {scene.turn}
                  </p>
                  <p>
                    <strong>结尾钩子</strong>
                    {scene.hook}
                  </p>
                  <p>
                    <strong>离场状态</strong>
                    {scene.exitState}
                  </p>
                  <CandidateDocumentList label="必须发生的动作" values={scene.requiredActions} />
                  <p>
                    <strong>推进的戏剧承诺</strong>
                    {plotNames(
                      scene.advancesObligationIds,
                      obligationNames,
                      '未识别的戏剧承诺',
                    ).join('、') || '无'}
                  </p>
                  <p>
                    <strong>兑现的戏剧承诺</strong>
                    {plotNames(scene.closesObligationIds, obligationNames, '未识别的戏剧承诺').join(
                      '、',
                    ) || '无'}
                  </p>
                </article>
              ))}
            </div>
          )}
        </CandidateDocumentSection>

        <CandidateDocumentSection
          title={`场内节拍（${String(proposal.changeSet.beatContractUpserts.length)}）`}
        >
          {proposal.changeSet.beatContractUpserts.length === 0 ? (
            <p>本次不新增或修改节拍。</p>
          ) : (
            <div className={css.candidateDecisions}>
              {proposal.changeSet.beatContractUpserts
                .toSorted((left, right) =>
                  left.sceneContractId === right.sceneContractId
                    ? left.order - right.order
                    : (sceneNames.get(left.sceneContractId) ?? '').localeCompare(
                        sceneNames.get(right.sceneContractId) ?? '',
                        'zh-CN',
                      ),
                )
                .map((beat) => (
                  <article key={beat.beatContractId}>
                    <h5>
                      {sceneNames.get(beat.sceneContractId) ?? '未识别的正式场景'} · 节拍{' '}
                      {String(beat.order + 1)}（
                      {existingBeats.has(beat.beatContractId) ? '修改' : '新增'}）
                    </h5>
                    <p>
                      <strong>变更类型</strong>
                      {existingBeats.has(beat.beatContractId) ? '修改现有节拍' : '新增节拍'}
                    </p>
                    {existingBeats.has(beat.beatContractId) && (
                      <p>
                        <strong>场景归属</strong>
                        {existingScenes.get(
                          existingBeats.get(beat.beatContractId)?.sceneContractId ?? '',
                        )?.title ?? '原场景未识别'}{' '}
                        → {sceneNames.get(beat.sceneContractId) ?? '未识别的正式场景'}
                      </p>
                    )}
                    <p>
                      <strong>目标</strong>
                      {beat.goal}
                    </p>
                    <p>
                      <strong>行动</strong>
                      {beat.action}
                    </p>
                    <p>
                      <strong>反应</strong>
                      {beat.reaction}
                    </p>
                    <p>
                      <strong>信息变化</strong>
                      {beat.informationChange}
                    </p>
                  </article>
                ))}
            </div>
          )}
        </CandidateDocumentSection>

        <CandidateDocumentSection
          title={`可直接写作的场景细化（${String(proposal.changeSet.sceneTreatmentUpserts.length)}）`}
        >
          {proposal.changeSet.sceneTreatmentUpserts.length === 0 ? (
            <p>本次没有提供可直接写作的场景细化。</p>
          ) : (
            <div className={css.candidateDecisions}>
              {proposal.changeSet.sceneTreatmentUpserts.map((treatment) => (
                <article key={treatment.sceneTreatmentId}>
                  <h5>
                    {sceneNames.get(treatment.sceneContractId) ?? '未识别的正式场景'}（
                    {existingTreatmentsByScene.has(treatment.sceneContractId)
                      ? '替换细化'
                      : '新增细化'}
                    ）
                  </h5>
                  {existingTreatmentsByScene.has(treatment.sceneContractId) && (
                    <p>
                      <strong>覆盖提醒</strong>
                      采纳后将替换该场景现有细化“
                      {existingTreatmentsByScene.get(treatment.sceneContractId)?.heading ??
                        '未识别的正式场景细化'}
                      ”，不会并存两份。
                    </p>
                  )}
                  <PlotSceneTreatmentDocument
                    entityNames={entityNames}
                    eventNames={eventNames}
                    treatment={treatment}
                  />
                </article>
              ))}
            </div>
          )}
        </CandidateDocumentSection>

        <CandidateDocumentSection title="移除内容">
          {removedSceneNames.length === 0 &&
          proposal.changeSet.removedBeatContractIds.length === 0 &&
          proposal.changeSet.removedSceneTreatmentIds.length === 0 ? (
            <p>本次不移除现有场景、节拍或场景细化。</p>
          ) : (
            <>
              <CandidateDocumentList label="移除场景" values={removedSceneNames} />
              <CandidateDocumentList
                label="移除节拍"
                values={plotNames(
                  proposal.changeSet.removedBeatContractIds,
                  beatNames,
                  '未识别的正式节拍',
                )}
              />
              <CandidateDocumentList
                label="移除场景细化"
                values={plotNames(
                  proposal.changeSet.removedSceneTreatmentIds,
                  treatmentNames,
                  '未识别的正式场景细化',
                )}
              />
            </>
          )}
        </CandidateDocumentSection>
        <CandidateDecisionDocument
          decisions={proposal.decisionProposals ?? []}
          title="待决定的场景方向"
        />
      </div>
    </details>
  );
}

function PlotStructureReviewDocument({
  decisions,
  plan,
  worldSnapshot,
}: {
  readonly decisions: readonly CreativeDecisionProposal[];
  readonly plan: PlotPlanDraft;
  readonly worldSnapshot: WorldStateSnapshot | null;
}) {
  const entityNames = new Map(
    (worldSnapshot?.entities ?? []).map((entity) => [entity.storyEntityId, entity.displayName]),
  );
  const eventNames = new Map(
    (worldSnapshot?.events ?? []).map((event) => [event.storyEventId, event.title]),
  );
  const acceptedEventNames = new Map(
    [...eventNames].map(([eventId, title]) => [`existing:${eventId}`, title]),
  );
  const assertionLabels = new Map(
    (worldSnapshot?.assertions ?? []).map((assertion) => [
      assertion.assertionId,
      acceptedAssertionLabel(assertion, entityNames, acceptedEventNames),
    ]),
  );
  const sceneNames = new Map(
    plan.sceneContracts.map((scene) => [scene.sceneContractId, scene.title]),
  );
  const threadNames = new Map(
    plan.plotThreads.map((thread) => [thread.plotThreadId, thread.title]),
  );
  const obligationNames = new Map(
    plan.dramaticObligations.map((obligation) => [
      obligation.dramaticObligationId,
      obligation.title,
    ]),
  );
  const arcNames = new Map(
    plan.arcContracts.map((arc) => [
      arc.arcContractId,
      plotArcSubjectLabel(arc.subject, entityNames, threadNames),
    ]),
  );
  const episodeByScene = new Map<string, PlotPlanDraft['episodeContracts'][number]>();
  for (const episode of plan.episodeContracts) {
    for (const sceneId of episode.sceneContractIds) episodeByScene.set(sceneId, episode);
  }
  return (
    <details className={css.candidateDocument} open>
      <summary>完整剧情结构</summary>
      <div className={css.candidateDocumentBody}>
        <CandidateDocumentSection title="主题与总体设计">
          <p>{plan.themeStatement}</p>
          <p>
            共 {String(plan.episodeContracts.length)} 集、{String(plan.plotThreads.length)}{' '}
            条故事线、
            {String(plan.dramaticObligations.length)} 项戏剧承诺、
            {String(plan.sceneContracts.length)} 场、{String(plan.beatContracts.length)} 个节拍
          </p>
        </CandidateDocumentSection>

        <CandidateDocumentSection title={`分集结构（${String(plan.episodeContracts.length)}）`}>
          <div className={css.candidateDecisions}>
            {plan.episodeContracts
              .toSorted(
                (left, right) =>
                  left.seasonNumber - right.seasonNumber ||
                  left.episodeNumber - right.episodeNumber,
              )
              .map((episode) => (
                <PlotEpisodeDocument
                  episode={episode}
                  key={episode.episodeContractId}
                  sceneNames={sceneNames}
                />
              ))}
          </div>
        </CandidateDocumentSection>

        <CandidateDocumentSection title={`故事线（${String(plan.plotThreads.length)}）`}>
          <div className={css.candidateDecisions}>
            {plan.plotThreads.map((thread) => (
              <article key={thread.plotThreadId}>
                <h5>
                  {thread.title} · {plotThreadKindLabel(thread.kind)} ·{' '}
                  {plotThreadPhaseLabel(thread.phase)}
                </h5>
                <p>
                  <strong>人物</strong>
                  {plotNames(thread.participantCharacterIds, entityNames, '未识别的人物').join(
                    '、',
                  )}
                </p>
                <p>
                  <strong>目标</strong>
                  {thread.goal}
                </p>
                <p>
                  <strong>冲突</strong>
                  {thread.conflict}
                </p>
                <p>
                  <strong>收束要求</strong>
                  {thread.endingRequirement}
                </p>
                <p>
                  <strong>场景范围</strong>
                  {plotOptionalName(
                    thread.startSceneContractId,
                    sceneNames,
                    '尚未指定起始场景',
                  )} → {plotOptionalName(thread.endSceneContractId, sceneNames, '尚未指定结束场景')}
                </p>
                <CandidateDocumentList
                  label="关联人物弧"
                  values={plotNames(thread.arcContractIds, arcNames, '未识别的人物弧')}
                />
              </article>
            ))}
          </div>
        </CandidateDocumentSection>

        <CandidateDocumentSection
          title={`伏笔、目标与戏剧承诺（${String(plan.dramaticObligations.length)}）`}
        >
          <div className={css.candidateDecisions}>
            {plan.dramaticObligations.map((obligation) => (
              <article key={obligation.dramaticObligationId}>
                <h5>
                  {obligation.title} · {plotObligationKindLabel(obligation.kind)} · 重要度{' '}
                  {String(obligation.importance)}/5
                </h5>
                <p>
                  <strong>所属故事线</strong>
                  {threadNames.get(obligation.plotThreadId) ?? '未识别的故事线'}
                </p>
                <p>
                  <strong>预期兑现</strong>
                  {obligation.expectedPayoff}
                </p>
                <p>
                  <strong>当前状态</strong>
                  {plotObligationStateLabel(obligation.lifecycleState)}
                </p>
                <p>
                  <strong>建立与兑现</strong>
                  {sceneNames.get(obligation.setupSceneContractId) ?? '未识别的建立场景'} →{' '}
                  {plotOptionalName(
                    obligation.actualPayoffSceneContractId,
                    sceneNames,
                    '尚待后续兑现',
                  )}
                </p>
                <p>
                  <strong>计划兑现时段</strong>
                  {plotTimeRangeLabel(obligation.payoffDiscourseRange)}
                </p>
              </article>
            ))}
          </div>
        </CandidateDocumentSection>

        {plan.arcContracts.length > 0 && (
          <CandidateDocumentSection title={`人物与故事弧（${String(plan.arcContracts.length)}）`}>
            <div className={css.candidateDecisions}>
              {plan.arcContracts.map((arc) => (
                <article key={arc.arcContractId}>
                  <h5>{plotArcSubjectLabel(arc.subject, entityNames, threadNames)}</h5>
                  <p>
                    <strong>起点</strong>
                    {arc.startState}
                  </p>
                  <p>
                    <strong>欲望</strong>
                    {arc.desire}
                  </p>
                  <p>
                    <strong>内在需要</strong>
                    {arc.need}
                  </p>
                  <p>
                    <strong>主要障碍</strong>
                    {arc.obstacle}
                  </p>
                  <p>
                    <strong>关键选择</strong>
                    {arc.criticalChoice}
                  </p>
                  <p>
                    <strong>代价</strong>
                    {arc.cost}
                  </p>
                  <p>
                    <strong>终点</strong>
                    {arc.endState}
                  </p>
                  <p>
                    <strong>主题关系</strong>
                    {arc.themeRelation}
                  </p>
                  <CandidateDocumentList label="转折点" values={arc.turningPoints} />
                  <CandidateDocumentList
                    label="必须承接的正式事件"
                    values={plotNames(arc.requiredStoryEventIds, eventNames, '未识别的正式事件')}
                  />
                  <CandidateDocumentList
                    label="禁止提前发生的正式事件"
                    values={plotNames(arc.forbiddenStoryEventIds, eventNames, '未识别的正式事件')}
                  />
                  <CandidateDocumentList
                    label="关联戏剧承诺"
                    values={plotNames(arc.obligationIds, obligationNames, '未识别的戏剧承诺')}
                  />
                </article>
              ))}
            </div>
          </CandidateDocumentSection>
        )}

        <CandidateDocumentSection title="高潮与结局约束">
          <article>
            <h5>
              {entityNames.get(plan.climaxContract.protagonistCharacterId) ?? '未识别的主角'} ·{' '}
              {threadNames.get(plan.climaxContract.primaryPlotThreadId) ?? '未识别的主线'}
            </h5>
            <p>
              <strong>主题问题</strong>
              {plan.climaxContract.themeQuestion}
            </p>
            <p>
              <strong>对抗力量</strong>
              {plan.climaxContract.opposingForce}
            </p>
            <p>
              <strong>失败风险</strong>
              {plan.climaxContract.failureRisk}
            </p>
            <p>
              <strong>主动选择</strong>
              {plan.climaxContract.activeChoice}
            </p>
            <p>
              <strong>选择代价</strong>
              {plan.climaxContract.cost}
            </p>
            <p>
              <strong>余波</strong>
              {plan.climaxContract.aftermath}
            </p>
            <p>
              <strong>人物最终状态</strong>
              {plan.climaxContract.finalCharacterState}
            </p>
            <CandidateDocumentList
              label="高潮前置事件"
              values={plotNames(
                plan.climaxContract.predecessorStoryEventIds,
                eventNames,
                '未识别的正式事件',
              )}
            />
            <CandidateDocumentList
              label="高潮前必须建立"
              values={plotNames(
                plan.climaxContract.requiredSetupObligationIds,
                obligationNames,
                '未识别的戏剧承诺',
              )}
            />
            <CandidateDocumentList
              label="高潮必须兑现"
              values={plotNames(
                plan.climaxContract.mustResolveObligationIds,
                obligationNames,
                '未识别的戏剧承诺',
              )}
            />
            <CandidateDocumentList
              label="允许保留未解"
              values={plotNames(
                plan.climaxContract.allowedUnresolvedObligationIds,
                obligationNames,
                '未识别的戏剧承诺',
              )}
            />
            <CandidateDocumentList
              label="不可逆状态变化"
              values={plan.climaxContract.irreversibleStateDeltaRequirements.map((requirement) =>
                plotStateDeltaRequirementLabel(
                  requirement,
                  assertionLabels,
                  entityNames,
                  obligationNames,
                ),
              )}
            />
          </article>
        </CandidateDocumentSection>

        <CandidateDocumentSection title={`场景骨架（${String(plan.sceneContracts.length)}）`}>
          <div className={css.candidateDecisions}>
            {plan.sceneContracts
              .toSorted(
                (left, right) =>
                  left.worldRange.startOrdinal - right.worldRange.startOrdinal ||
                  left.discourseRange.startOrdinal - right.discourseRange.startOrdinal,
              )
              .map((scene) => {
                const episode = episodeByScene.get(scene.sceneContractId);
                const beats = plan.beatContracts
                  .filter((beat) => beat.sceneContractId === scene.sceneContractId)
                  .toSorted((left, right) => left.order - right.order);
                const treatment = plan.sceneTreatments.find(
                  (item) => item.sceneContractId === scene.sceneContractId,
                );
                return (
                  <PlotSceneDocument
                    assertionLabels={assertionLabels}
                    beats={beats}
                    entityNames={entityNames}
                    episode={episode}
                    eventNames={eventNames}
                    key={scene.sceneContractId}
                    obligationNames={obligationNames}
                    scene={scene}
                    threadNames={threadNames}
                    treatment={treatment}
                  />
                );
              })}
          </div>
        </CandidateDocumentSection>
        <CandidateDecisionDocument decisions={decisions} title="待决定的剧情结构方向" />
      </div>
    </details>
  );
}

function PlotEpisodeDocument({
  episode,
  sceneNames = new Map(),
}: {
  readonly episode: PlotPlanDraft['episodeContracts'][number];
  readonly sceneNames?: ReadonlyMap<string, string>;
}) {
  return (
    <article>
      <h5>
        第 {String(episode.episodeNumber)} 集 · {episode.title}
      </h5>
      <p>
        <strong>规格</strong>第 {String(episode.seasonNumber)} 季 · 目标时长{' '}
        {String(episode.targetDurationSeconds)} 秒
      </p>
      <p>
        <strong>本集梗概</strong>
        {episode.logline}
      </p>
      <p>
        <strong>开场钩子</strong>
        {episode.openingHook}
      </p>
      <p>
        <strong>结尾钩子</strong>
        {episode.endingHook}
      </p>
      <CandidateDocumentList
        label="包含场景"
        values={plotNames(episode.sceneContractIds, sceneNames, '待后续规划的场景')}
      />
    </article>
  );
}

type PlotStateDeltaRequirement =
  PlotPlanDraft['sceneContracts'][number]['stateDeltaRequirements'][number];

function PlotSceneDocument({
  assertionLabels,
  beats,
  entityNames,
  episode,
  eventNames,
  obligationNames,
  scene,
  threadNames,
  treatment,
}: {
  readonly assertionLabels: ReadonlyMap<string, string>;
  readonly beats: readonly PlotPlanDraft['beatContracts'][number][];
  readonly entityNames: ReadonlyMap<string, string>;
  readonly episode: PlotPlanDraft['episodeContracts'][number] | undefined;
  readonly eventNames: ReadonlyMap<string, string>;
  readonly obligationNames: ReadonlyMap<string, string>;
  readonly scene: PlotPlanDraft['sceneContracts'][number];
  readonly threadNames: ReadonlyMap<string, string>;
  readonly treatment: PlotPlanDraft['sceneTreatments'][number] | undefined;
}) {
  return (
    <article>
      <h5>
        {episode === undefined ? '未归集场景' : `第 ${String(episode.episodeNumber)} 集`} ·{' '}
        {scene.title}
      </h5>
      <p>
        <strong>地点与视角</strong>
        {plotOptionalName(scene.locationStoryEntityId, entityNames, '未指定固定地点')} · 视角：
        {entityNames.get(scene.povCharacterId) ?? '未识别的人物'}
      </p>
      <p>
        <strong>在场人物</strong>
        {plotNames(scene.presentCharacterIds, entityNames, '未识别的人物').join('、')}
      </p>
      <p>
        <strong>故事线</strong>
        {plotNames(scene.plotThreadIds, threadNames, '未识别的故事线').join('、')}
      </p>
      <p>
        <strong>时间</strong>故事时间 {plotTimeRangeLabel(scene.worldRange)} · 叙事时间{' '}
        {plotTimeRangeLabel(scene.discourseRange)}
      </p>
      <p>
        <strong>目标</strong>
        {scene.goal}
      </p>
      <p>
        <strong>障碍</strong>
        {scene.obstacle}
      </p>
      <p>
        <strong>转折</strong>
        {scene.turn}
      </p>
      <p>
        <strong>结尾钩子</strong>
        {scene.hook}
      </p>
      <p>
        <strong>离场状态</strong>
        {scene.exitState}
      </p>
      <CandidateDocumentList label="前置条件" values={scene.preconditions} />
      <CandidateDocumentList label="必须发生的动作" values={scene.requiredActions} />
      <CandidateDocumentList label="必须做出的选择" values={scene.requiredChoices} />
      <CandidateDocumentList label="交给下一场的条件" values={scene.nextPreconditions} />
      <CandidateDocumentList label="实现约束" values={scene.realizationConstraints} />
      <CandidateDocumentList
        label="必须承接的正式事件"
        values={plotNames(scene.requiredStoryEventIds, eventNames, '未识别的正式事件')}
      />
      <CandidateDocumentList
        label="禁止提前发生的正式事件"
        values={plotNames(scene.forbiddenStoryEventIds, eventNames, '未识别的正式事件')}
      />
      <CandidateDocumentList
        label="推进的戏剧承诺"
        values={plotNames(scene.advancesObligationIds, obligationNames, '未识别的戏剧承诺')}
      />
      <CandidateDocumentList
        label="兑现的戏剧承诺"
        values={plotNames(scene.closesObligationIds, obligationNames, '未识别的戏剧承诺')}
      />
      <CandidateDocumentList
        label="状态变化要求"
        values={scene.stateDeltaRequirements.map((requirement) =>
          plotStateDeltaRequirementLabel(
            requirement,
            assertionLabels,
            entityNames,
            obligationNames,
          ),
        )}
      />
      <CandidateDocumentList
        label="允许揭示"
        values={scene.disclosureContract.allowedReveals.map(
          (reveal) =>
            `${plotDisclosureModeLabel(reveal.mode)} · 观众知情状态 ${plotDisclosureStateLabel(reveal.targetBeforeState)} → ${plotDisclosureStateLabel(reveal.targetAfterState)}`,
        )}
      />
      {scene.disclosureContract.mustNotRevealPropositionIds.length > 0 && (
        <p>
          <strong>保密要求</strong>
          本场有 {String(scene.disclosureContract.mustNotRevealPropositionIds.length)}{' '}
          项关键信息不得提前揭示
        </p>
      )}
      {scene.productionNotes !== '' && (
        <p>
          <strong>制作提示</strong>
          {scene.productionNotes}
        </p>
      )}
      {beats.length > 0 && (
        <div>
          <strong>节拍（{String(beats.length)}）</strong>
          <ol>
            {beats.map((beat) => (
              <li key={beat.beatContractId}>
                <strong>
                  节拍 {String(beat.order + 1)}：{beat.goal}
                </strong>
                <span>行动：{beat.action}</span>
                <span>反应：{beat.reaction}</span>
                <span>信息变化：{beat.informationChange}</span>
                {beat.referencedStoryEventIds.length > 0 && (
                  <small>
                    承接事件：
                    {plotNames(beat.referencedStoryEventIds, eventNames, '未识别的正式事件').join(
                      '、',
                    )}
                  </small>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
      {treatment !== undefined && (
        <PlotSceneTreatmentDocument
          entityNames={entityNames}
          eventNames={eventNames}
          treatment={treatment}
        />
      )}
    </article>
  );
}

function PlotSceneTreatmentDocument({
  entityNames,
  eventNames,
  treatment,
}: {
  readonly entityNames: ReadonlyMap<string, string>;
  readonly eventNames: ReadonlyMap<string, string>;
  readonly treatment: PlotPlanDraft['sceneTreatments'][number];
}) {
  return (
    <div>
      <strong>场景细化：{treatment.heading}</strong>
      <p>氛围：{treatment.atmosphere}</p>
      <p>戏剧动作：{treatment.dramaticAction}</p>
      <p>转折：{treatment.turn}</p>
      <p>离场钩子：{treatment.exitHook}</p>
      <CandidateDocumentList
        label="人物行动意图"
        values={treatment.participants.map(
          (participant) =>
            `${entityNames.get(participant.characterId) ?? '未识别的人物'}：表面目标“${participant.visibleGoal}”；隐藏目标“${participant.hiddenGoal}”；策略“${participant.tactic}”；离场变化“${participant.exitChange}”`,
        )}
      />
      <div>
        <strong>动作与对白</strong>
        <ol>
          {treatment.elements.map((element) => (
            <li key={element.sceneTreatmentElementId}>
              {element.kind === 'action' ? (
                <>
                  <strong>动作</strong>
                  <span>{element.text}</span>
                </>
              ) : (
                <>
                  <strong>
                    {entityNames.get(element.speakerCharacterId) ?? '未识别的人物'} ·{' '}
                    {plotDialoguePurposeLabel(element.purpose)}
                  </strong>
                  <span>{element.text}</span>
                  {element.subtext !== '' && <small>潜台词：{element.subtext}</small>}
                  <small>
                    台词要求：
                    {element.preservation === 'preserve_exact' ? '逐字保留' : '可按表演调整'}
                    {element.addresseeCharacterIds.length === 0
                      ? ''
                      : ` · 对 ${plotNames(element.addresseeCharacterIds, entityNames, '未识别的人物').join('、')} 说`}
                  </small>
                </>
              )}
              {element.referencedStoryEventIds.length > 0 && (
                <small>
                  承接事件：
                  {plotNames(element.referencedStoryEventIds, eventNames, '未识别的正式事件').join(
                    '、',
                  )}
                </small>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function plotNames(
  ids: readonly string[],
  names: ReadonlyMap<string, string>,
  fallback: string,
): string[] {
  return ids.map((id) => names.get(id) ?? fallback);
}

function plotOptionalName(
  id: string | null,
  names: ReadonlyMap<string, string>,
  fallback: string,
): string {
  return id === null ? fallback : (names.get(id) ?? fallback);
}

function plotArcSubjectLabel(
  subject: PlotPlanDraft['arcContracts'][number]['subject'],
  entityNames: ReadonlyMap<string, string>,
  threadNames: ReadonlyMap<string, string>,
): string {
  return subject.kind === 'character'
    ? `${entityNames.get(subject.characterId) ?? '未识别的人物'} · 人物弧`
    : `${threadNames.get(subject.plotThreadId) ?? '未识别的故事线'} · 故事线弧`;
}

function plotStateDeltaRequirementLabel(
  requirement: PlotStateDeltaRequirement,
  assertionLabels: ReadonlyMap<string, string>,
  entityNames: ReadonlyMap<string, string>,
  obligationNames: ReadonlyMap<string, string>,
): string {
  if (requirement.kind === 'assertion_required') {
    return assertionLabels.get(requirement.assertionId) ?? '必须建立一项指定的正式事实';
  }
  if (requirement.kind === 'epistemic_transition_required') {
    return `${entityNames.get(requirement.holderCharacterId) ?? '未识别的人物'}对一项关键信息的认知：${plotEpistemicStanceLabel(requirement.fromStance)} → ${plotEpistemicStanceLabel(requirement.toStance)}`;
  }
  if (requirement.kind === 'disclosure_transition_required') {
    return `观众对一项关键信息的知情状态：${plotDisclosureStateLabel(requirement.fromState)} → ${plotDisclosureStateLabel(requirement.toState)}`;
  }
  return `“${obligationNames.get(requirement.obligationId) ?? '一项戏剧承诺'}”：${plotObligationStateLabel(requirement.fromState)} → ${plotObligationStateLabel(requirement.toState)}`;
}

function plotTimeRangeLabel(range: {
  readonly endOrdinal: number | null;
  readonly startOrdinal: number;
}) {
  return range.endOrdinal === null
    ? `#${String(range.startOrdinal)} 起`
    : `#${String(range.startOrdinal)}–#${String(range.endOrdinal - 1)}`;
}

function plotThreadKindLabel(kind: PlotPlanDraft['plotThreads'][number]['kind']): string {
  return kind === 'primary' ? '主线' : '副线';
}

function plotThreadPhaseLabel(phase: PlotPlanDraft['plotThreads'][number]['phase']): string {
  const labels: Readonly<Record<PlotPlanDraft['plotThreads'][number]['phase'], string>> = {
    climax: '高潮',
    escalation: '升级',
    resolution: '收束',
    rising: '上升',
    setup: '建立',
  };
  return labels[phase];
}

function plotObligationKindLabel(
  kind: PlotPlanDraft['dramaticObligations'][number]['kind'],
): string {
  const labels: Readonly<Record<PlotPlanDraft['dramaticObligations'][number]['kind'], string>> = {
    debt: '待偿还代价',
    foreshadow: '伏笔',
    goal: '目标',
    promise: '叙事承诺',
    question: '悬念问题',
    setup: '前置铺垫',
    threat: '威胁',
  };
  return labels[kind];
}

function plotObligationStateLabel(
  state: PlotPlanDraft['dramaticObligations'][number]['lifecycleState'],
): string {
  const labels: Readonly<
    Record<PlotPlanDraft['dramaticObligations'][number]['lifecycleState'], string>
  > = {
    advanced: '持续推进',
    fulfilled: '已兑现',
    intentionally_abandoned: '有意保留未解',
    invalidated: '已失效',
    opened: '已建立',
  };
  return labels[state];
}

function plotDisclosureModeLabel(
  mode: PlotPlanDraft['sceneContracts'][number]['disclosureContract']['allowedReveals'][number]['mode'],
): string {
  const labels: Readonly<Record<typeof mode, string>> = {
    action: '通过动作揭示',
    dialogue: '通过对白揭示',
    discovery: '通过发现揭示',
    image: '通过画面揭示',
    narration: '通过旁白揭示',
  };
  return labels[mode];
}

function plotDisclosureStateLabel(
  state: PlotPlanDraft['sceneContracts'][number]['disclosureContract']['allowedReveals'][number]['targetAfterState'],
): string {
  const labels: Readonly<Record<typeof state, string>> = {
    disconfirmed: '已证伪',
    hidden: '未知',
    hinted: '已有暗示',
    partial: '部分知晓',
    revealed: '明确知晓',
  };
  return labels[state];
}

function plotEpistemicStanceLabel(
  stance: Extract<
    PlotStateDeltaRequirement,
    { readonly kind: 'epistemic_transition_required' }
  >['fromStance'],
): string {
  if (stance === null) return '尚未形成判断';
  const labels: Readonly<Record<Exclude<typeof stance, null>, string>> = {
    believes: '相信',
    denies: '否认',
    forgotten: '已经遗忘',
    knows: '明确知道',
    misinformed: '被错误信息误导',
    suspects: '有所怀疑',
    unknown: '未知',
  };
  return labels[stance];
}

function plotDialoguePurposeLabel(
  purpose: PlotPlanDraft['sceneTreatments'][number]['elements'][number] extends infer Element
    ? Element extends { readonly kind: 'dialogue'; readonly purpose: infer Purpose }
      ? Purpose
      : never
    : never,
): string {
  const labels = {
    conceal: '隐瞒',
    confront: '对峙',
    coordinate: '协调',
    deflect: '回避',
    persuade: '说服',
    probe: '试探',
    reassure: '安抚',
    reveal: '揭示',
    threaten: '威胁',
  } as const;
  return labels[purpose];
}

function ScreenplayCandidateCard({
  candidate,
  episodes,
  onReviewCandidate,
  readiness,
  reviewDisabled,
  reviewing,
  worldSnapshot,
}: {
  readonly candidate: NonNullable<ScreenplayAgentWorkspace['latestCandidate']>;
  readonly episodes: ScreenplayAgentWorkspace['episodes'];
  readonly onReviewCandidate: (
    kind: CandidateKind,
    action: CandidateAction,
    candidateId: string,
  ) => Promise<void>;
  readonly readiness: ScreenplayAgentWorkspace['reviewReadiness']['state'];
  readonly reviewDisabled: boolean;
  readonly reviewing: boolean;
  readonly worldSnapshot: WorldStateSnapshot | null;
}) {
  const episode = episodes.find(
    (candidateEpisode) => candidateEpisode.episodeContractId === candidate.episodeContractId,
  );
  const script = candidate.content.script;
  return (
    <CandidateReviewCard
      candidateId={candidate.candidateId}
      details={[
        `${script.scenes.length} 场 · ${script.dialogueLines.length} 句对白 · ${script.actionBlocks.length} 段动作`,
        candidate.content.coverage.status === 'complete'
          ? '本集规划场景已全部写入候选剧本'
          : `本次完成部分场景${candidate.content.coverage.nextScope === null ? '' : ` · 下一步：${candidate.content.coverage.nextScope}`}`,
      ]}
      eyebrow="分集剧本候选"
      kind="screenplay"
      onReviewCandidate={onReviewCandidate}
      openQuestions={[]}
      readiness={readiness}
      reviewDisabled={reviewDisabled}
      reviewDocument={<ScreenplayReviewDocument script={script} worldSnapshot={worldSnapshot} />}
      reviewing={reviewing}
      status={candidate.status}
      summary={candidate.content.summary}
      title={
        episode === undefined ? script.title : `第 ${episode.episodeNumber} 集 · ${episode.title}`
      }
    />
  );
}

function ScreenplayReviewDocument({
  script,
  worldSnapshot,
}: {
  readonly script: NonNullable<ScreenplayAgentWorkspace['latestCandidate']>['content']['script'];
  readonly worldSnapshot: WorldStateSnapshot | null;
}) {
  const entityNames = new Map(
    (worldSnapshot?.entities ?? []).map((entity) => [entity.storyEntityId, entity.displayName]),
  );
  const beatsByScene = new Map<string, typeof script.scriptBeats>();
  script.scriptBeats.forEach((beat) => {
    beatsByScene.set(beat.scriptSceneId, [...(beatsByScene.get(beat.scriptSceneId) ?? []), beat]);
  });

  return (
    <details className={css.candidateDocument} open>
      <summary>完整分集剧本</summary>
      <div className={css.candidateDocumentBody}>
        {script.scenes
          .toSorted((left, right) => left.order - right.order)
          .map((scene, sceneIndex) => {
            const beats = (beatsByScene.get(scene.scriptSceneId) ?? []).toSorted(
              (left, right) => left.order - right.order,
            );
            return (
              <CandidateDocumentSection
                key={scene.scriptSceneId}
                title={`第 ${String(sceneIndex + 1)} 场 · ${scene.heading}`}
              >
                <p>
                  <strong>场景梗概</strong>
                  {scene.summary}
                </p>
                {scene.entryText.length > 0 && (
                  <p>
                    <strong>入场</strong>
                    {scene.entryText}
                  </p>
                )}
                <div className={css.candidateDecisions}>
                  {beats.map((beat, beatIndex) => (
                    <article key={beat.scriptBeatId}>
                      <h5>节拍 {String(beatIndex + 1)}</h5>
                      <p>{beat.realizationSummary}</p>
                      <ScreenplayBeatElements
                        beatId={beat.scriptBeatId}
                        entityNames={entityNames}
                        script={script}
                      />
                    </article>
                  ))}
                </div>
                {scene.exitText.length > 0 && (
                  <p>
                    <strong>离场</strong>
                    {scene.exitText}
                  </p>
                )}
                {scene.productionNotes.length > 0 && (
                  <p>
                    <strong>制作提示</strong>
                    {scene.productionNotes}
                  </p>
                )}
              </CandidateDocumentSection>
            );
          })}
        {script.dialogueInteractions.length > 0 && (
          <CandidateDocumentSection title="对白互动">
            <ul>
              {script.dialogueInteractions.map((interaction) => (
                <li key={interaction.dialogueInteractionId}>
                  <strong>
                    {candidateDialogueInteractionLabel(interaction.interactionIntent)}
                  </strong>
                  <span>{interaction.reason}</span>
                  <small>{dialogueTimingLabel(interaction.timingRelation)}</small>
                </li>
              ))}
            </ul>
          </CandidateDocumentSection>
        )}
      </div>
    </details>
  );
}

function ScreenplayBeatElements({
  beatId,
  entityNames,
  script,
}: {
  readonly beatId: string;
  readonly entityNames: ReadonlyMap<string, string>;
  readonly script: NonNullable<ScreenplayAgentWorkspace['latestCandidate']>['content']['script'];
}) {
  const elements = [
    ...script.actionBlocks
      .filter((action) => action.scriptBeatId === beatId)
      .map((action) => ({ item: action, kind: 'action' as const, order: action.order })),
    ...script.dialogueLines
      .filter((line) => line.scriptBeatId === beatId)
      .map((line) => ({ item: line, kind: 'dialogue' as const, order: line.order })),
    ...script.performanceBeats
      .filter((performance) => performance.scriptBeatId === beatId)
      .map((performance) => ({
        item: performance,
        kind: 'performance' as const,
        order: performance.order,
      })),
  ].toSorted((left, right) => left.order - right.order || left.kind.localeCompare(right.kind));

  if (elements.length === 0) return <p>这一节拍还没有可审阅的动作、对白或表演。</p>;
  return (
    <ul>
      {elements.map((element) => {
        if (element.kind === 'action') {
          return (
            <li key={element.item.scriptActionBlockId}>
              <strong>动作</strong>
              <span>{element.item.text}</span>
            </li>
          );
        }
        if (element.kind === 'dialogue') {
          const duration = element.item.targetDurationMilliseconds;
          return (
            <li key={element.item.dialogueLineId}>
              <strong>
                {entityNames.get(element.item.speakerCharacterId) ?? '未识别的人物'}（
                {candidateSpeechPresentationLabel(element.item.speechPresentationIntent)}）
              </strong>
              <span>“{element.item.text}”</span>
              <small>
                {element.item.deliveryIntent} · 情绪：{element.item.emotionalIntent}
                {duration === null ? '' : ` · 预计 ${(duration / 1_000).toFixed(1)} 秒`}
              </small>
            </li>
          );
        }
        const performers = element.item.characterIds
          .map((characterId) => entityNames.get(characterId) ?? '未识别的人物')
          .join('、');
        return (
          <li key={element.item.scriptPerformanceBeatId}>
            <strong>
              {performers.length === 0 ? '表演' : performers} ·{' '}
              {candidatePerformanceBeatLabel(element.item.kind)}
            </strong>
            <span>{element.item.note}</span>
            <small>{candidatePerformanceDurationLabel(element.item.durationIntent)}</small>
          </li>
        );
      })}
    </ul>
  );
}

function candidateSpeechPresentationLabel(
  value: NonNullable<
    ScreenplayAgentWorkspace['latestCandidate']
  >['content']['script']['dialogueLines'][number]['speechPresentationIntent'],
): string {
  return {
    off_screen: '画外',
    on_screen: '画内',
    unspecified: '声音位置未指定',
    voice_over: '旁白',
  }[value];
}

function candidatePerformanceBeatLabel(
  value: NonNullable<
    ScreenplayAgentWorkspace['latestCandidate']
  >['content']['script']['performanceBeats'][number]['kind'],
): string {
  return {
    breath: '呼吸',
    hesitation: '迟疑',
    nonverbal_vocalization: '非语言发声',
    pause: '停顿',
    reaction: '反应',
    silence: '静默',
  }[value];
}

function candidatePerformanceDurationLabel(
  value: NonNullable<
    ScreenplayAgentWorkspace['latestCandidate']
  >['content']['script']['performanceBeats'][number]['durationIntent'],
): string {
  if (value.kind === 'milliseconds') {
    return `时长 ${(value.minimum / 1_000).toFixed(1)}–${(value.maximum / 1_000).toFixed(1)} 秒，建议 ${(value.preferred / 1_000).toFixed(1)} 秒`;
  }
  if (value.kind === 'qualitative') {
    return { long: '较长停留', medium: '中等停留', short: '短暂停留' }[value.value];
  }
  return '时长未指定';
}

function candidateDialogueInteractionLabel(
  value: NonNullable<
    ScreenplayAgentWorkspace['latestCandidate']
  >['content']['script']['dialogueInteractions'][number]['interactionIntent'],
): string {
  return {
    chorus: '齐声',
    interruption: '打断',
    neutral_overlap: '自然重叠',
  }[value];
}

function dialogueTimingLabel(
  value: NonNullable<
    ScreenplayAgentWorkspace['latestCandidate']
  >['content']['script']['dialogueInteractions'][number]['timingRelation'],
): string {
  return value === 'overlap' ? '对白发生重叠' : '对白同时开始';
}

function CandidateRunState({
  label,
  onOpenModelSettings,
  workspace,
}: {
  readonly label: string;
  readonly onOpenModelSettings?: (() => void) | undefined;
  readonly workspace:
    | CreativeBriefAgentWorkspace
    | ScreenplayAgentWorkspace
    | SceneDirectingAgentWorkspace
    | SceneShotAgentWorkspace
    | StoryboardPanelAgentWorkspace
    | StoryAgentWorkspace
    | StoryPlotStageAgentWorkspace;
}) {
  const run = workspace.activeRun;
  if (run === null || run.status === 'reviewable') return null;
  if (run.status === 'prepared' || run.status === 'running') {
    return (
      <div className={css.runState} role="status">
        <span aria-hidden="true" />
        <div>
          <strong>{label}子 Agent 正在创作</strong>
          <small>完成后候选会自动出现在这里。</small>
        </div>
      </div>
    );
  }
  if (run.status === 'failed' || run.status === 'interrupted') {
    const canSwitchModel =
      run.errorCode === 'AI_CREDIT_EXHAUSTED' && onOpenModelSettings !== undefined;
    return (
      <div className={css.runState} data-status="failed" role="alert">
        <div>
          <strong>{label}生成失败</strong>
          <small>{agentRunFailureMessage(run.errorCode)}</small>
          {canSwitchModel && (
            <button className={css.runStateAction} onClick={onOpenModelSettings} type="button">
              切换模型
            </button>
          )}
        </div>
      </div>
    );
  }
  return null;
}

function agentRunFailureMessage(errorCode: string | null): string {
  switch (errorCode) {
    case 'AI_CREDIT_EXHAUSTED':
      return '当前模型服务余额不足，请充值或在模型设置中切换到可用模型后重试；项目正式内容没有变化。';
    case 'AGENT_RUNTIME_TIMEOUT':
      return '生成等待时间过长，请回到对话中重试；项目正式内容没有变化。';
    case 'AGENT_OUTPUT_MISSING':
    case 'AGENT_OUTPUT_REJECTED':
      return '本次候选没有通过完整性检查，请回到对话中重试；项目正式内容没有变化。';
    case 'KERNEL_RESTARTED':
    case 'KERNEL_RESTARTED_DURING_PROVIDER_CALL':
      return '应用重启中断了本次生成，请回到对话中重新开始；项目正式内容没有变化。';
    default:
      return '本次生成未完成，请回到对话中重试；项目正式内容没有变化。';
  }
}

function CreativeBriefReviewDocument({
  content,
}: {
  readonly content: CreativeBriefCandidateContent;
}) {
  const setting = content.creativeSetting;
  if (setting === undefined) return null;
  const analysis = content.briefAnalysis;
  const decisions = content.decisionProposals ?? [];
  return (
    <details className={css.candidateDocument} open>
      <summary>完整创作设定</summary>
      <div className={css.candidateDocumentBody}>
        <CandidateDocumentSection title="一句话故事">
          <p>{setting.logline}</p>
        </CandidateDocumentSection>
        <CandidateDocumentSection title="故事概览">
          <p>{setting.storyOverview}</p>
        </CandidateDocumentSection>
        <CandidateDocumentSection title="背景与世界">
          <p>
            <strong>时间与地点</strong>
            {setting.backgroundAndWorld.timeAndPlace}
          </p>
          <p>
            <strong>世界前提</strong>
            {setting.backgroundAndWorld.worldPremise}
          </p>
          <CandidateDocumentList
            label="世界规则"
            values={setting.backgroundAndWorld.governingRules}
          />
        </CandidateDocumentSection>
        <CandidateDocumentSection title="故事引擎">
          <p>
            <strong>主角焦点</strong>
            {setting.storyEngine.protagonistFocus}
          </p>
          <p>
            <strong>核心冲突</strong>
            {setting.storyEngine.centralConflict}
          </p>
          <p>
            <strong>失败代价</strong>
            {setting.storyEngine.stakes}
          </p>
          <p>
            <strong>故事方向</strong>
            {setting.storyEngine.direction}
          </p>
        </CandidateDocumentSection>
        <CandidateDocumentSection title="主题与情感">
          <p>
            <strong>中心主题</strong>
            {setting.thematicDesign.centralTheme}
          </p>
          <p>
            <strong>戏剧问题</strong>
            {setting.thematicDesign.dramaticQuestion}
          </p>
          <p>
            <strong>情感体验</strong>
            {setting.thematicDesign.emotionalExperience}
          </p>
        </CandidateDocumentSection>
        <CandidateDocumentSection title="表达方式">
          <p>
            <strong>基调与风格</strong>
            {setting.creativeExpression.toneAndStyle}
          </p>
          <p>
            <strong>节奏</strong>
            {setting.creativeExpression.pacing}
          </p>
          <p>
            <strong>叙事视角</strong>
            {setting.creativeExpression.pointOfView}
          </p>
        </CandidateDocumentSection>
        {analysis !== undefined && (
          <CandidateDocumentSection title="创作边界">
            <p>
              <strong>目标体验</strong>
              {analysis.desiredExperience}
            </p>
            {analysis.audienceDescription !== null && (
              <p>
                <strong>目标观众</strong>
                {analysis.audienceDescription}
              </p>
            )}
            <CandidateDocumentList label="创作优先级" values={analysis.creativePriorities} />
            <CandidateDocumentList label="必须保留" values={analysis.mustKeep} />
            <CandidateDocumentList label="需要避免" values={analysis.avoid} />
            <CandidateDocumentList label="制作约束" values={analysis.productionConstraints} />
          </CandidateDocumentSection>
        )}
        <CandidateDecisionDocument decisions={decisions} title="待决定的创作方向" />
      </div>
    </details>
  );
}

function StoryCoreReviewDocument({ content }: { readonly content: StoryCoreCandidateContent }) {
  const storyCore = content.storyCore;
  if (storyCore === undefined) return null;
  const decisions = content.decisionProposals ?? [];
  return (
    <details className={css.candidateDocument} open>
      <summary>完整故事核心</summary>
      <div className={css.candidateDocumentBody}>
        <CandidateDocumentSection title="核心前提">
          <p>{storyCore.premise}</p>
          <p>
            <strong>主题方向</strong>
            {content.themeDirection}
          </p>
          <p>
            <strong>戏剧问题</strong>
            {storyCore.dramaticQuestion}
          </p>
        </CandidateDocumentSection>
        <CandidateDocumentSection title="主角驱动力">
          <p>
            <strong>故事角色</strong>
            {storyCore.protagonistDrive.role}
          </p>
          <p>
            <strong>外在目标</strong>
            {storyCore.protagonistDrive.externalGoal}
          </p>
          <p>
            <strong>内在需要</strong>
            {storyCore.protagonistDrive.innerNeed}
          </p>
        </CandidateDocumentSection>
        <CandidateDocumentSection title="核心冲突">
          <p>
            <strong>两难选择</strong>
            {storyCore.centralConflict.dilemma}
          </p>
          <p>
            <strong>阻力</strong>
            {storyCore.centralConflict.opposition}
          </p>
        </CandidateDocumentSection>
        <CandidateDocumentSection title="失败代价">
          <p>
            <strong>个人</strong>
            {storyCore.stakes.personal}
          </p>
          <p>
            <strong>关系</strong>
            {storyCore.stakes.relational}
          </p>
          <p>
            <strong>更广影响</strong>
            {storyCore.stakes.wider}
          </p>
        </CandidateDocumentSection>
        <CandidateDocumentSection title="主题论证">
          <p>
            <strong>作品立场</strong>
            {storyCore.thematicArgument.position}
          </p>
          <p>
            <strong>反方立场</strong>
            {storyCore.thematicArgument.counterPosition}
          </p>
          <p>
            <strong>人物转变</strong>
            {storyCore.thematicArgument.transformation}
          </p>
        </CandidateDocumentSection>
        <CandidateDocumentSection title="故事引擎">
          <p>
            <strong>反复机制</strong>
            {storyCore.storyEngine.recurringMechanism}
          </p>
          <p>
            <strong>升级方式</strong>
            {storyCore.storyEngine.escalationPattern}
          </p>
        </CandidateDocumentSection>
        <CandidateDocumentSection title="情感承诺">
          <p>
            <strong>观众体验</strong>
            {storyCore.emotionalPromise.audienceExperience}
          </p>
          <p>
            <strong>结局方向</strong>
            {storyCore.emotionalPromise.endingDirection}
          </p>
        </CandidateDocumentSection>
        <CandidateDecisionDocument decisions={decisions} title="待决定的故事方向" />
      </div>
    </details>
  );
}

function StorylineReferenceList({
  emptyLabel,
  label,
  values,
}: {
  readonly emptyLabel: string;
  readonly label: string;
  readonly values: readonly string[];
}) {
  return (
    <div>
      <strong>{label}</strong>
      {values.length === 0 ? (
        <p>{emptyLabel}</p>
      ) : (
        <ul>
          {values.map((value, index) => (
            <li key={`${value}:${String(index)}`}>{value}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function acceptedAssertionLabel(
  assertion: WorldStateSnapshot['assertions'][number],
  entityNames: ReadonlyMap<string, string>,
  eventNames: ReadonlyMap<string, string>,
): string {
  const subject = storyNodeRefLabel(assertion.subject, entityNames, eventNames);
  const object =
    assertion.predicateKind === 'relation'
      ? storyNodeRefLabel(assertion.object, entityNames, eventNames)
      : storyScalarLabel(assertion.scalarValue);
  return `${subject} · ${storyPredicateLabel(assertion.predicateDefinitionId)} · ${object}`;
}

function storyNodeRefLabel(
  ref: WorldStateSnapshot['assertions'][number]['subject'],
  entityNames: ReadonlyMap<string, string>,
  eventNames: ReadonlyMap<string, string>,
): string {
  return ref.kind === 'entity'
    ? (entityNames.get(ref.storyEntityId) ?? '未识别的正式对象')
    : (eventNames.get(`existing:${ref.storyEventId}`) ?? '既有正式事件');
}

function storyEventTypeLabel(eventType: WorldStateSnapshot['events'][number]['eventType']): string {
  const labels: Readonly<Record<WorldStateSnapshot['events'][number]['eventType'], string>> = {
    action: '行动',
    decision: '决定',
    death: '死亡',
    deception: '欺骗',
    discovery: '发现',
    injury: '受伤',
    movement: '移动',
    relationship_change: '关系变化',
    revelation: '揭示',
    rule_effect: '规则作用',
    transfer: '交接',
  };
  return labels[eventType];
}

function storyEventRoleLabel(
  role: WorldStateSnapshot['events'][number]['participants'][number]['role'],
): string {
  const labels: Readonly<
    Record<WorldStateSnapshot['events'][number]['participants'][number]['role'], string>
  > = {
    actor: '行动者',
    affected: '受影响者',
    beneficiary: '受益者',
    instigator: '发起者',
    observer: '观察者',
    recipient: '接收者',
    target: '目标对象',
  };
  return labels[role];
}

function storyScalarLabel(
  value: Extract<
    WorldStateSnapshot['assertions'][number],
    { readonly predicateKind: 'field' }
  >['scalarValue'],
): string {
  if (value.kind === 'boolean') return value.value ? '是' : '否';
  return String(value.value);
}

function narrativeTimeRangeLabel(
  range: WorldStateSnapshot['events'][number]['worldRange'],
): string {
  return range.endOrdinal === null
    ? `#${String(range.startOrdinal)} 起`
    : `#${String(range.startOrdinal)}–#${String(range.endOrdinal - 1)}`;
}

function storyPredicateLabel(predicateDefinitionId: string): string {
  const labels: Readonly<Record<string, string>> = {
    'nos.field.character.name': '姓名',
    'nos.field.character.role_function': '故事功能',
    'nos.rel.causes': '导致',
    'nos.rel.contains': '包含',
    'nos.rel.located_at': '位于',
    'nos.rel.related_to': '相关',
  };
  return (
    labels[predicateDefinitionId] ??
    predicateDefinitionId.replace(/^nos\.(?:field|rel)\./u, '').replaceAll(/[._]/gu, ' · ')
  );
}

function CandidateDecisionDocument({
  decisions,
  title,
}: {
  readonly decisions: readonly CreativeDecisionProposal[];
  readonly title: string;
}) {
  if (decisions.length === 0) return null;
  return (
    <CandidateDocumentSection title={title}>
      <div className={css.candidateDecisions}>
        {decisions.map((decision) => (
          <article key={decision.question}>
            <h5>{decision.question}</h5>
            <p>{decision.context}</p>
            <ul>
              {decision.options.map((option) => (
                <li key={option.optionId}>
                  <strong>
                    {option.label}
                    {option.optionId === decision.recommendedOptionId ? '（推荐）' : ''}
                  </strong>
                  <span>{option.description}</span>
                  <small>影响：{option.impact}</small>
                </li>
              ))}
            </ul>
            <p>
              <strong>推荐理由</strong>
              {decision.recommendationReason}
            </p>
          </article>
        ))}
      </div>
    </CandidateDocumentSection>
  );
}

function CandidateDocumentSection({
  children,
  title,
}: {
  readonly children: ReactNode;
  readonly title: string;
}) {
  return (
    <section>
      <h4>{title}</h4>
      {children}
    </section>
  );
}

function CandidateDocumentList({
  label,
  values,
}: {
  readonly label: string;
  readonly values: readonly string[];
}) {
  if (values.length === 0) return null;
  return (
    <div className={css.candidateDocumentList}>
      <strong>{label}</strong>
      <ul>
        {values.map((value, index) => (
          <li key={`${String(index)}:${value}`}>{value}</li>
        ))}
      </ul>
    </div>
  );
}

type SceneDirectingCandidateContent = NonNullable<
  SceneDirectingAgentWorkspace['latestCandidate']
>['content'];
type SceneShotCandidateContent = NonNullable<SceneShotAgentWorkspace['latestCandidate']>['content'];
type StoryboardPanelCandidateContent = NonNullable<
  StoryboardPanelAgentWorkspace['latestCandidate']
>['content'];

function SceneDirectingReviewDocument({
  content,
  worldSnapshot,
}: {
  readonly content: SceneDirectingCandidateContent;
  readonly worldSnapshot: WorldStateSnapshot | null;
}) {
  const entityNames = storyEntityNames(worldSnapshot);
  const anchorNames = new Map(
    content.staging.spatialAnchors.map((anchor) => [anchor.spatialAnchorId, anchor.label]),
  );
  return (
    <details className={css.candidateDocument} open>
      <summary>完整导演方案</summary>
      <div className={css.candidateDocumentBody}>
        <CandidateDocumentSection title="场景戏剧分析">
          <p>
            <strong>导演方法</strong>
            {content.approach}
          </p>
          <p>
            <strong>场景目标</strong>
            {content.analysis.objective}
          </p>
          <p>
            <strong>冲突</strong>
            {content.analysis.conflict}
          </p>
          <p>
            <strong>价值变化</strong>
            {content.analysis.valueShift.from} → {content.analysis.valueShift.to}
          </p>
          <p>
            <strong>离场状态</strong>
            {content.analysis.exitState}
          </p>
          <CandidateDocumentList label="必须保留" values={content.analysis.mustPreserve} />
          <CandidateDocumentList
            label="视点人物"
            values={content.analysis.pointOfViewCharacterIds.map((id) =>
              entityLabel(id, entityNames),
            )}
          />
          <p>
            <strong>正式对白保护</strong>
            必须保留 {String(content.analysis.requiredDialogueLineIds.length)} 句；禁止提前披露{' '}
            {String(content.analysis.prohibitedEarlyDisclosurePropositionIds.length)} 项。
          </p>
        </CandidateDocumentSection>

        <CandidateDocumentSection
          title={`逐节拍表演设计（${String(content.analysis.beatAnalyses.length)}）`}
        >
          <div className={css.candidateDecisions}>
            {content.analysis.beatAnalyses.map((beat, index) => (
              <article key={beat.scriptBeatId}>
                <h5>节拍 {String(index + 1)}</h5>
                <p>
                  <strong>目标与冲突</strong>
                  {beat.objective}；{beat.conflict}
                </p>
                <p>
                  <strong>策略</strong>
                  {beat.strategy}
                </p>
                <p>
                  <strong>潜台词</strong>
                  {beat.subtext}
                </p>
                <p>
                  <strong>观众认知</strong>
                  {audienceIntentLabel(beat.audienceIntent)}
                </p>
                <p>
                  <strong>转折</strong>
                  {beat.turningPoint}
                </p>
                <CandidateDocumentList label="表演动作" values={beat.performanceActions} />
              </article>
            ))}
          </div>
        </CandidateDocumentSection>

        <CandidateDocumentSection title="观众信息控制">
          {content.analysis.audienceInformation.length === 0 ? (
            <p>没有额外的信息披露安排。</p>
          ) : (
            <div className={css.candidateDecisions}>
              {content.analysis.audienceInformation.map((item, index) => (
                <article key={`${item.propositionId}:${String(index)}`}>
                  <h5>信息安排 {String(index + 1)}</h5>
                  <p>
                    <strong>{audienceIntentLabel(item.intent)}</strong>
                    {item.note}
                  </p>
                </article>
              ))}
            </div>
          )}
        </CandidateDocumentSection>

        <CandidateDocumentSection
          title={`空间调度（${String(content.staging.movements.length)} 处移动）`}
        >
          <p>
            <strong>空间轴线</strong>
            {content.staging.spatialAxis}
          </p>
          <CandidateDocumentList
            label="空间锚点"
            values={content.staging.spatialAnchors.map(
              (anchor) => `${anchor.label} · ${stagingAnchorLabel(anchor.anchorKind)}`,
            )}
          />
          <CandidateDocumentList
            label="主体起止与朝向"
            values={content.staging.participants.map(
              (participant) =>
                `${entityLabel(participant.storyEntityId, entityNames)}：${anchorNames.get(participant.entryAnchorId) ?? '未命名入口'} → ${anchorNames.get(participant.exitAnchorId) ?? '未命名出口'}；${stagingFacingLabel(participant.initialFacing)} → ${stagingFacingLabel(participant.finalFacing)}`,
            )}
          />
          <div className={css.candidateDecisions}>
            {content.staging.movements.map((movement, index) => (
              <article key={movement.movementId}>
                <h5>
                  移动 {String(index + 1)} · {entityLabel(movement.storyEntityId, entityNames)}
                </h5>
                <p>{movement.description}</p>
                <small>
                  {anchorNames.get(movement.fromAnchorId) ?? '未命名起点'} →{' '}
                  {anchorNames.get(movement.toAnchorId) ?? '未命名终点'}
                </small>
              </article>
            ))}
          </div>
        </CandidateDocumentSection>

        <CandidateDocumentSection
          title={`镜头覆盖设计（${String(content.coverage.coverageUnits.length)}）`}
        >
          <div className={css.candidateDecisions}>
            {content.coverage.coverageUnits.map((unit, index) => (
              <article key={unit.coverageUnitId}>
                <h5>
                  覆盖 {String(index + 1)} · {coverageTypeLabel(unit.coverageType)} ·{' '}
                  {unit.required ? '必拍' : '可选'}
                </h5>
                <p>{unit.purpose}</p>
                <CandidateDocumentList label="表演保护" values={unit.performanceActions} />
                <CandidateDocumentList
                  label="连续性保护"
                  values={unit.continuityProtections.map(coverageProtectionLabel)}
                />
                {unit.alternativeStrategy !== null && (
                  <p>
                    <strong>替代方案</strong>
                    {unit.alternativeStrategy}
                  </p>
                )}
              </article>
            ))}
          </div>
          <CandidateDocumentList label="剪辑风险" values={content.coverage.editorialRiskNotes} />
        </CandidateDocumentSection>

        {content.profile !== null && (
          <CandidateDocumentSection title="本场导演风格">
            <p>
              <strong>叙事视点</strong>
              {directingPovLabel(content.profile.narrativePov)} ·{' '}
              {audienceRelationshipLabel(content.profile.audienceRelationship)} ·{' '}
              {continuityStrategyLabel(content.profile.continuityStrategy)}
            </p>
            <p>
              <strong>节奏策略</strong>
              {content.profile.rhythmStrategy}
            </p>
            <CandidateDocumentList label="视觉原则" values={content.profile.visualPrinciples} />
            <CandidateDocumentList
              label="表演原则"
              values={content.profile.performancePrinciples}
            />
            <CandidateDocumentList label="声音原则" values={content.profile.soundPrinciples} />
          </CandidateDocumentSection>
        )}
      </div>
    </details>
  );
}

function SceneShotReviewDocument({
  content,
  worldSnapshot,
}: {
  readonly content: SceneShotCandidateContent;
  readonly worldSnapshot: WorldStateSnapshot | null;
}) {
  const entityNames = storyEntityNames(worldSnapshot);
  const shots = new Map(content.shots.map((shot) => [shot.shotId, shot]));
  return (
    <details className={css.candidateDocument} open>
      <summary>完整镜头方案（{String(content.shots.length)} 个镜头）</summary>
      <div className={css.candidateDocumentBody}>
        <CandidateDocumentSection title="镜头顺序与完整设计">
          <div className={css.candidateDecisions}>
            {content.sequence.map((item, index) => {
              const shot = shots.get(item.shotId);
              if (shot === undefined) return null;
              return (
                <article key={item.shotId}>
                  <h5>
                    镜头 {String(index + 1)} · {cinematicConceptLabel(shot.camera.scaleConceptId)} ·{' '}
                    {formatFrameDuration(item.targetDurationFrames, shot.timing.frameRate)}
                  </h5>
                  <p>
                    <strong>叙事目的</strong>
                    {shot.purpose}
                  </p>
                  <p>
                    <strong>情绪目标</strong>
                    {shot.emotionalTarget}
                  </p>
                  <p>
                    <strong>导演依据</strong>
                    {shot.directorRationale}
                  </p>
                  <p>
                    <strong>摄影机</strong>
                    {cameraHeightLabel(shot.camera.cameraHeight)}；
                    {shot.camera.angleConceptId === null
                      ? '中性角度'
                      : cinematicConceptLabel(shot.camera.angleConceptId)}
                    ；{cameraMovementLabel(shot.camera.movementConceptIds)}；
                    {screenDirectionLabel(shot.camera.screenDirection)}
                  </p>
                  <p>
                    <strong>镜头与焦点</strong>
                    {shot.camera.lensIntent}；{shot.camera.depthOfFieldIntent}
                  </p>
                  <CandidateDocumentList label="表演与动作" values={shot.performanceActions} />
                  <CandidateDocumentList
                    label="画面主体"
                    values={shot.subjectBindings.map(
                      (subject) =>
                        `${entityLabel(subject.storyEntityId, entityNames)} · ${shotSubjectRoleLabel(subject.role)}`,
                    )}
                  />
                  <p>
                    <strong>声音</strong>
                    {shot.sound.ambienceIntent}；
                    {audiblePerspectiveLabel(shot.sound.audiblePerspective)}
                    {shot.sound.silenceRequired ? '；必须静默' : ''}
                  </p>
                  <CandidateDocumentList label="声音意图" values={shot.sound.soundIntents} />
                  <p>
                    <strong>剪辑</strong>
                    {rhythmRoleLabel(shot.editorial.rhythmRole)}；
                    {shotTransitionLabel(item.transitionIn)}入，
                    {shotTransitionLabel(item.transitionOut)}出。切入：
                    {shot.editorial.cutInMotivation}
                    ；切出：{shot.editorial.cutOutMotivation}
                  </p>
                  <div className={css.candidateDocumentList}>
                    <strong>连续性约束</strong>
                    {shot.continuityIntents.length === 0 ? (
                      <p>没有额外连续性约束。</p>
                    ) : (
                      <ul>
                        {shot.continuityIntents.map((intent, intentIndex) => (
                          <li key={`${intent.dimension}:${String(intentIndex)}`}>
                            {continuityDimensionLabel(intent.dimension)} ·{' '}
                            {continuityTransitionLabel(intent.transition)}：{intent.note}
                            {intent.entryState === null ? '' : `；入场 ${intent.entryState}`}
                            {intent.exitState === null ? '' : `；离场 ${intent.exitState}`}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <p>
                    <strong>时长范围</strong>
                    {String(shot.timing.minimumDurationFrames)}–
                    {String(shot.timing.maximumDurationFrames)} 帧，目标{' '}
                    {String(shot.timing.targetDurationFrames)} 帧
                  </p>
                  <p>
                    <strong>生成规格</strong>
                    {formatTargetMedia(shot.capabilityRequirement.targetMedia)} ·{' '}
                    {String(shot.capabilityRequirement.widthPixels)} ×{' '}
                    {String(shot.capabilityRequirement.heightPixels)} ·{' '}
                    {controlCapabilitiesLabel(shot.capabilityRequirement.controlCapabilities)} ·{' '}
                    {privacyLabel(shot.capabilityRequirement.privacy)}
                  </p>
                  <p>
                    <strong>替代覆盖边界</strong>
                    {shot.alternativeCoverageBoundary}
                  </p>
                  <CandidateDocumentList
                    label="允许探索"
                    values={shot.variationPolicy.explorationDirections}
                  />
                  <p>
                    <strong>降级策略</strong>
                    {shot.fallbackPolicy.note}
                  </p>
                </article>
              );
            })}
          </div>
        </CandidateDocumentSection>
      </div>
    </details>
  );
}

function StoryboardPanelReviewDocument({
  content,
}: {
  readonly content: StoryboardPanelCandidateContent;
}) {
  const panelsById = new Map(content.panels.map((panel) => [panel.panelId, panel]));
  return (
    <details className={css.candidateDocument} open>
      <summary>完整分镜板（{String(content.panels.length)} 个画格）</summary>
      <div className={css.candidateDocumentBody}>
        <CandidateDocumentSection title={`节奏安排（${String(content.timingItems.length)}）`}>
          <div className={css.candidateDecisions}>
            {content.timingItems.map((item, index) => (
              <article key={item.sequenceItemId}>
                <h5>镜头段 {String(index + 1)}</h5>
                <p>
                  <strong>节奏</strong>共 {String(item.durationFrames)} 帧 · 入转场{' '}
                  {String(item.transitionInFrames)} 帧 · 出转场 {String(item.transitionOutFrames)}{' '}
                  帧
                </p>
                <CandidateDocumentList
                  label="包含画格"
                  values={item.panelIds.map((panelId) => {
                    const panel = panelsById.get(panelId);
                    return panel === undefined
                      ? '未识别的画格'
                      : `${storyboardPanelKindLabel(panel.kind)} · 第 ${String(panel.relativeFrame)} 帧 · ${panel.caption}`;
                  })}
                />
              </article>
            ))}
          </div>
        </CandidateDocumentSection>
        <CandidateDocumentSection title={`逐格画面（${String(content.panels.length)}）`}>
          <div className={css.candidateDecisions}>
            {content.panels.map((panel, index) => (
              <article key={panel.panelId}>
                <h5>
                  画格 {String(index + 1)} · {storyboardPanelKindLabel(panel.kind)} · 第{' '}
                  {String(panel.relativeFrame)} 帧
                </h5>
                <p>
                  <strong>画面说明</strong>
                  {panel.caption}
                </p>
                <p>
                  <strong>动作状态</strong>
                  {panel.actionState}
                </p>
                <p>
                  <strong>构图与机位</strong>
                  {cinematicConceptLabel(panel.framing.scaleConceptId)}；
                  {panel.framing.angleConceptId === null
                    ? '中性角度'
                    : cinematicConceptLabel(panel.framing.angleConceptId)}
                  ；{panel.framing.cameraState}
                </p>
                <CandidateDocumentList
                  label="构图原则"
                  values={panel.framing.compositionConceptIds.map(cinematicConceptLabel)}
                />
                <p>
                  <strong>剧本锚点</strong>
                  节拍 {String(panel.anchors.scriptBeatIds.length)} 项 · 动作{' '}
                  {String(panel.anchors.scriptActionBlockIds.length)} 项 · 对白{' '}
                  {String(panel.anchors.scriptDialogueLineIds.length)} 项 · 声音{' '}
                  {String(panel.anchors.soundIntentOrdinals.length)} 项
                </p>
                <small>{panel.artifact === null ? '尚未绘制正式画面' : '已经绑定正式画面'}</small>
              </article>
            ))}
          </div>
        </CandidateDocumentSection>
      </div>
    </details>
  );
}

function CandidateReviewCard({
  candidateId,
  details,
  eyebrow,
  kind,
  onReviewCandidate,
  openQuestions,
  readiness,
  reviewDisabled,
  reviewDocument,
  reviewing,
  status,
  summary,
  title,
}: {
  readonly candidateId: string;
  readonly details: readonly string[];
  readonly eyebrow: string;
  readonly kind: CandidateKind;
  readonly onReviewCandidate: (
    kind: CandidateKind,
    action: CandidateAction,
    candidateId: string,
  ) => Promise<void>;
  readonly openQuestions: readonly string[];
  readonly readiness: CreativeBriefAgentWorkspace['reviewReadiness']['state'];
  readonly reviewDisabled: boolean;
  readonly reviewDocument?: ReactNode;
  readonly reviewing: boolean;
  readonly status: 'adopted' | 'pending' | 'rejected';
  readonly summary: string;
  readonly title: string;
}) {
  const actionable = status === 'pending' && readiness === 'actionable';
  return (
    <article className={css.candidateCard} data-status={status}>
      <div className={css.candidateHeader}>
        <div>
          <span>{eyebrow}</span>
          <h3>{title}</h3>
        </div>
        <span className={css.candidateStatus}>{candidateReviewLabel(status, readiness)}</span>
      </div>
      <p className={css.candidateSummary}>{summary}</p>
      {details.filter(Boolean).map((detail) => (
        <p className={css.candidateDetail} key={detail}>
          {detail}
        </p>
      ))}
      {reviewDocument}
      {openQuestions.length > 0 && (
        <div className={css.openQuestions}>
          <strong>还需要你决定</strong>
          {openQuestions.map((question) => (
            <span key={question}>{question}</span>
          ))}
        </div>
      )}
      {actionable && (
        <div className={css.candidateActions}>
          <button
            disabled={reviewDisabled}
            onClick={() => void onReviewCandidate(kind, 'reject', candidateId)}
            type="button"
          >
            放弃
          </button>
          <button
            data-primary
            disabled={reviewDisabled}
            onClick={() => void onReviewCandidate(kind, 'adopt', candidateId)}
            type="button"
          >
            {reviewing ? '处理中…' : '采纳并写入'}
          </button>
        </div>
      )}
    </article>
  );
}

function hasActiveCandidateRun(data: Extract<ProjectSpaceViewData, { readonly kind: 'pending' }>) {
  const hasActiveRun = [
    data.creativeBrief.activeRun,
    data.storyCore.activeRun,
    data.plotStructure.activeRun,
    data.scenePlanning.activeRun,
    ...data.screenplays.map((workspace) => workspace.activeRun),
    ...data.directing.items.map((workspace) => workspace.activeRun),
    ...data.shotDesign.items.map((workspace) => workspace.activeRun),
    ...data.storyboardPanels.items.map((workspace) => workspace.activeRun),
  ].some((run) => run?.status === 'prepared' || run?.status === 'running');
  return (
    hasActiveRun ||
    data.screenplays.some(
      (workspace) =>
        workspace.generationBatch?.entries.some(
          (entry) => entry.status === 'queued' || entry.status === 'running',
        ) === true,
    )
  );
}

function productionCandidateFocusKey(
  kind: 'directing' | 'panels' | 'shots',
  plot: PlotPlanSnapshot,
  scripts: StructuredScriptCollection,
  scene: { readonly scriptSceneId: string } | null,
): string | undefined {
  const plan = plot.currentVersion;
  if (plan === null || scene === null) return undefined;
  const formalScene = scripts.items
    .flatMap((script) => script.scenes)
    .find((item) => item.scriptSceneId === scene.scriptSceneId);
  if (formalScene === undefined) return undefined;
  const episode = plan.episodeContracts.find((item) =>
    item.sceneContractIds.includes(formalScene.sceneContractId),
  );
  if (episode === undefined) return undefined;
  const sceneIndex = episode.sceneContractIds.indexOf(formalScene.sceneContractId);
  if (sceneIndex < 0) return undefined;
  return `production:${kind}:${String(episode.episodeNumber)}:${String(sceneIndex + 1)}`;
}

function storyEntityNames(snapshot: WorldStateSnapshot | null): ReadonlyMap<string, string> {
  return new Map(
    (snapshot?.entities ?? []).map((entity) => [entity.storyEntityId, entity.displayName]),
  );
}

function entityLabel(id: string, names: ReadonlyMap<string, string>): string {
  return names.get(id) ?? '未识别的故事对象';
}

function audienceIntentLabel(
  value: SceneDirectingCandidateContent['analysis']['beatAnalyses'][number]['audienceIntent'],
): string {
  return {
    anticipate: '让观众提前预感',
    hide: '暂时隐藏',
    misunderstand: '让观众暂时误判',
    understand: '让观众明确理解',
  }[value];
}

function stagingAnchorLabel(
  value: SceneDirectingCandidateContent['staging']['spatialAnchors'][number]['anchorKind'],
): string {
  return { entry: '入口', exit: '出口', prop_position: '道具位置', zone: '活动区域' }[value];
}

function stagingFacingLabel(
  value: SceneDirectingCandidateContent['staging']['participants'][number]['initialFacing'],
): string {
  return {
    camera: '面向镜头',
    camera_left: '朝镜头左侧',
    camera_right: '朝镜头右侧',
    scene_back: '朝场景后方',
    scene_front: '朝场景前方',
    unknown: '朝向不限定',
  }[value];
}

function coverageTypeLabel(
  value: SceneDirectingCandidateContent['coverage']['coverageUnits'][number]['coverageType'],
): string {
  return {
    insert: '插入镜头',
    master: '主镜头',
    other: '其他覆盖',
    pov: '主观镜头',
    reaction: '反应镜头',
    single: '单人镜头',
    two_shot: '双人镜头',
  }[value];
}

function coverageProtectionLabel(
  value: SceneDirectingCandidateContent['coverage']['coverageUnits'][number]['continuityProtections'][number],
): string {
  return {
    action: '动作衔接',
    axis: '轴线',
    eyeline: '视线',
    look: '造型',
    screen_direction: '画面方向',
    sound: '声音',
    spatial: '空间',
  }[value];
}

function directingPovLabel(
  value: NonNullable<SceneDirectingCandidateContent['profile']>['narrativePov'],
): string {
  return {
    multiple_character: '多人物视点',
    objective: '客观观察视点',
    omniscient: '全知视点',
    single_character: '单人物视点',
  }[value];
}

function audienceRelationshipLabel(
  value: NonNullable<SceneDirectingCandidateContent['profile']>['audienceRelationship'],
): string {
  return {
    intimate: '亲密贴近',
    observational: '观察关系',
    participatory: '参与关系',
    subjective: '主观体验',
  }[value];
}

function continuityStrategyLabel(
  value: NonNullable<SceneDirectingCandidateContent['profile']>['continuityStrategy'],
): string {
  return {
    classical: '经典连续性',
    discontinuous: '非连续表达',
    expressive: '表现性连续',
    mixed: '混合策略',
  }[value];
}

function shotSubjectRoleLabel(
  value: SceneShotCandidateContent['shots'][number]['subjectBindings'][number]['role'],
): string {
  return { background: '背景主体', primary: '主要主体', secondary: '次要主体' }[value];
}

function audiblePerspectiveLabel(
  value: SceneShotCandidateContent['shots'][number]['sound']['audiblePerspective'],
): string {
  return { objective: '客观听感', subjective: '主观听感', transitioning: '听感过渡' }[value];
}

function continuityTransitionLabel(
  value: SceneShotCandidateContent['shots'][number]['continuityIntents'][number]['transition'],
): string {
  return {
    maintain: '保持',
    must_change: '必须变化',
    unconstrained: '不限制',
    unknown: '待确认',
  }[value];
}

function formatTargetMedia(targetMedia: 'still_image' | 'storyboard_image' | 'video'): string {
  if (targetMedia === 'video') return '视频';
  if (targetMedia === 'still_image') return '静帧';
  return '分镜图';
}

function storyboardPanelKindLabel(
  kind: 'camera_key' | 'end' | 'key_action' | 'start' | 'transition',
): string {
  return {
    camera_key: '机位关键画面',
    end: '收尾',
    key_action: '关键动作',
    start: '起始',
    transition: '转折',
  }[kind];
}

function projectSpaceViewKey(
  projectId: string,
  moduleId: ProjectSpaceModuleId,
  tabId: ProjectSpaceTabId,
  storyboardSceneId: string | null,
): string {
  return `${projectId}:${moduleId}:${tabId}:${
    moduleId === 'storyboard' || moduleId === 'generation'
      ? (storyboardSceneId ?? 'auto')
      : 'project'
  }`;
}

function candidateReviewLabel(
  status: 'adopted' | 'pending' | 'rejected',
  readiness: CreativeBriefAgentWorkspace['reviewReadiness']['state'],
): string {
  if (status === 'adopted') return '已采纳';
  if (status === 'rejected') return '已放弃';
  if (readiness === 'actionable') return '等待确认';
  if (readiness === 'stale') return '内容已过期';
  return '不可操作';
}

function ScreenplayGenerationContent({
  tabId,
  workspace,
}: {
  readonly tabId: 'generation-history' | 'generation-results' | 'pending';
  readonly workspace: ScreenplayAgentWorkspace;
}) {
  const batch = workspace.generationBatch;
  if (tabId === 'generation-history') {
    if (workspace.candidateHistory.length === 0) {
      return <EmptyState description="当前项目还没有剧本候选历史。" />;
    }
    return (
      <div className={css.stack}>
        {workspace.candidateHistory.map((entry) => (
          <ContentCard
            eyebrow={`候选修订 ${entry.revision}`}
            key={entry.candidate.candidateId}
            title={entry.candidate.content.summary}
          >
            <p>{candidateStatusLabel(entry.candidate.status)}</p>
          </ContentCard>
        ))}
      </div>
    );
  }
  if (batch === null) return <EmptyState description="当前没有正在进行或已保存的批量生成任务。" />;
  const entries =
    tabId === 'generation-results'
      ? batch.entries.filter((entry) => entry.status === 'reviewable')
      : batch.entries;
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '批次状态', value: generationStatusLabel(batch.status) },
          { label: '分集任务', value: String(batch.entries.length) },
          {
            label: '待确认',
            value: String(batch.entries.filter((entry) => entry.status === 'reviewable').length),
          },
        ]}
      />
      {entries.length === 0 ? (
        <EmptyState description="当前没有可查看的生成结果。" />
      ) : (
        entries.map((entry) => {
          const episode = workspace.episodes.find(
            (candidate) => candidate.episodeContractId === entry.episodeContractId,
          );
          return (
            <ContentCard
              eyebrow={generationStatusLabel(entry.status)}
              key={entry.entryId}
              title={episode?.title ?? '分集任务'}
            >
              <p>已尝试 {entry.attemptCount} 次</p>
            </ContentCard>
          );
        })
      )}
    </div>
  );
}

function MediaGenerationContent({
  action,
  bridge,
  error,
  imageRun,
  mediaWorkspace,
  outdatedImageRun,
  onCancel,
  onOpenModelSettings,
  onRetry,
  onStart,
  projectId,
  selectedSceneId,
  tabId,
  targets,
  workspace,
}: {
  readonly action: SceneImageGenerationAction['kind'] | null;
  readonly bridge: ProjectSpaceBridge;
  readonly error: string | null;
  readonly imageRun: ScenePanelImageGenerationRun | null;
  readonly mediaWorkspace: MediaGenerationWorkspace;
  readonly outdatedImageRun: ScenePanelImageGenerationRun | null;
  readonly onCancel: (runId: string) => Promise<void>;
  readonly onOpenModelSettings?: (() => void) | undefined;
  readonly onRetry: (runId: string) => Promise<void>;
  readonly onStart: (handoff: SceneMediaGenerationHandoff, scriptSceneId: string) => Promise<void>;
  readonly projectId: string;
  readonly selectedSceneId: string | null;
  readonly tabId: ProjectSpaceTabId;
  readonly targets: readonly ProjectSpaceMediaTargetOption[];
  readonly workspace: SceneMediaGenerationWorkspace;
}) {
  const [localMediaWorkspace, setLocalMediaWorkspace] = useState({
    base: mediaWorkspace,
    current: mediaWorkspace,
  });
  const currentMediaWorkspace =
    localMediaWorkspace.base === mediaWorkspace ? localMediaWorkspace.current : mediaWorkspace;
  const refreshMediaWorkspace = useCallback(async (): Promise<void> => {
    const current = await bridge.mediaGeneration.getWorkspace(projectId);
    setLocalMediaWorkspace({ base: mediaWorkspace, current });
  }, [bridge.mediaGeneration, mediaWorkspace, projectId]);
  useEffect(() => {
    const hasActiveJobs = currentMediaWorkspace.jobs.some(
      (job) => !['canceled', 'completed', 'failed'].includes(job.status),
    );
    if (!hasActiveJobs) return;
    const timer = window.setInterval(() => void refreshMediaWorkspace(), 1_500);
    return () => window.clearInterval(timer);
  }, [currentMediaWorkspace.jobs, refreshMediaWorkspace]);
  const handoff = workspace.currentHandoff;
  if (tabId === 'prompt-templates') {
    return (
      <MediaPromptTemplateCatalog
        bridge={bridge}
        onWorkspaceChanged={refreshMediaWorkspace}
        projectId={projectId}
        workspace={currentMediaWorkspace}
      />
    );
  }
  if (tabId === 'media-library') {
    return (
      <VersionedMediaLibrary
        bridge={bridge}
        currentHandoffVersionId={handoff?.generationHandoffVersionId ?? null}
        onWorkspaceChanged={refreshMediaWorkspace}
        projectId={projectId}
        workspace={currentMediaWorkspace}
      />
    );
  }
  if (tabId === 'generation-tasks') {
    return (
      <UnifiedGenerationTaskList
        bridge={bridge}
        onWorkspaceChanged={refreshMediaWorkspace}
        projectId={projectId}
        workspace={currentMediaWorkspace}
      />
    );
  }
  if (handoff === null) {
    return (
      <div className={css.stack}>
        <MediaGenerationWorkbench
          bridge={bridge}
          onWorkspaceChanged={refreshMediaWorkspace}
          projectId={projectId}
          sourceHandoff={null}
          targets={targets}
          workspace={currentMediaWorkspace}
        />
        <EmptyState description="在中间告诉 AI 想准备哪一场的关键画面或镜头视频，这里会显示生成前还缺什么。" />
        <IssueList issues={workspace.issues} />
      </div>
    );
  }
  const imageUnits = handoff.units.filter((unit) => unit.kind === 'panel_image');
  return (
    <div className={css.stack}>
      <MediaGenerationWorkbench
        bridge={bridge}
        onWorkspaceChanged={refreshMediaWorkspace}
        projectId={projectId}
        sourceHandoff={handoff}
        targets={targets}
        workspace={currentMediaWorkspace}
      />
      <MetricGrid
        items={[
          { label: '准备状态', value: mediaReadinessLabel(workspace.state) },
          { label: '关键画面', value: String(imageUnits.length) },
          {
            label: '已生成',
            value: `${String(imageRun?.progress.completed ?? 0)}/${String(imageUnits.length)}`,
          },
        ]}
      />
      <SceneImageGenerationControl
        action={action}
        error={error}
        handoff={handoff}
        onCancel={onCancel}
        onOpenModelSettings={onOpenModelSettings}
        onRetry={onRetry}
        onStart={onStart}
        outdatedImageRun={outdatedImageRun}
        run={imageRun}
        scriptSceneId={selectedSceneId}
        workspaceState={workspace.state}
      />
      <WorkspaceState state={workspace.state} />
      <ContentCard eyebrow={`第 ${String(handoff.version)} 版`} title={handoff.reason}>
        <p>
          {handoff.readiness === 'ready'
            ? '正式分镜、节奏与连续性已锁定，可以选择外部图片或视频服务继续生成。'
            : '先解决下面的问题；系统不会把不完整或过期的分镜交给外部服务。'}
        </p>
      </ContentCard>
      <IssueList issues={workspace.issues} />
      {handoff.units.length === 0 ? (
        <EmptyState description="当前还没有可交付的生成规格，请先处理“准备”中的问题。" />
      ) : (
        <MediaGenerationResultPage
          bridge={bridge}
          handoff={handoff}
          key={handoff.generationHandoffVersionId}
          projectId={projectId}
          run={imageRun}
        />
      )}
    </div>
  );
}

const MEDIA_CATALOG_PAGE_SIZE = 8;

function MediaGenerationWorkbench({
  bridge,
  onWorkspaceChanged,
  projectId,
  sourceHandoff,
  targets,
  workspace,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly onWorkspaceChanged: () => Promise<void>;
  readonly projectId: string;
  readonly sourceHandoff: SceneMediaGenerationWorkspace['currentHandoff'];
  readonly targets: readonly ProjectSpaceMediaTargetOption[];
  readonly workspace: MediaGenerationWorkspace;
}) {
  const initialPreset = workspace.presets[0];
  const initialTemplate = workspace.promptTemplates.find(
    (template) => template.current.versionId === initialPreset?.current.promptTemplateVersionId,
  );
  const initialTargetType = initialPreset?.current.supportedTargetTypes[0] ?? 'character';
  const initialTarget = targets.find((target) => target.targetType === initialTargetType);
  const initialRole = initialTarget?.roles[0];
  const [presetVersionId, setPresetVersionId] = useState(initialPreset?.current.versionId ?? '');
  const [targetType, setTargetType] =
    useState<MediaGenerationWorkspace['jobs'][number]['targetType']>(initialTargetType);
  const [targetId, setTargetId] = useState(initialTarget?.id ?? '');
  const [role, setRole] = useState(initialRole?.value ?? '');
  const [positivePrompt, setPositivePrompt] = useState(
    initialRole?.positivePrompt ?? initialTemplate?.current.positiveTemplate ?? '',
  );
  const [negativePrompt, setNegativePrompt] = useState(
    initialRole?.negativePrompt ?? initialTemplate?.current.negativeTemplate ?? '',
  );
  const [candidateCount, setCandidateCount] = useState(
    normalizeMediaCandidateCount(initialPreset?.current.defaultParameters.candidateCount),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workflowCatalog, setWorkflowCatalog] = useState<WorkflowCatalog | null>(null);
  useEffect(() => {
    if (bridge.execution === undefined) return;
    let active = true;
    void bridge.execution
      .getWorkflowCatalog(projectId)
      .then((catalog) => {
        if (active) setWorkflowCatalog(catalog);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorMessage(reason));
      });
    return () => {
      active = false;
    };
  }, [bridge.execution, projectId]);
  const selectedPreset =
    workspace.presets.find((preset) => preset.current.versionId === presetVersionId) ??
    workspace.presets[0];
  const hasMultipleTargetTypes = (selectedPreset?.current.supportedTargetTypes.length ?? 0) > 1;
  const selectedTemplate = workspace.promptTemplates.find(
    (template) => template.current.versionId === selectedPreset?.current.promptTemplateVersionId,
  );
  const selectedWorkflow = workflowCatalog?.profiles.find(
    (profile) =>
      profile.profileVersionId === selectedPreset?.current.workflowProfileVersionId &&
      profile.status === 'published',
  );
  const workflowInputSlots = selectedWorkflow?.manifest.inputSlots.map((slot) => slot.slotId) ?? [];
  const supportsNegativePrompt = workflowInputSlots.includes('negative_prompt');
  const workflowModelNames =
    selectedWorkflow?.manifest.dependencies
      .filter((dependency) => dependency.kind === 'model')
      .map((dependency) => dependency.packageName) ?? [];
  const targetOptions = targets.filter((target) => target.targetType === targetType);
  const selectedTarget = targetOptions.find((target) => target.id === targetId) ?? targetOptions[0];
  const selectedRole =
    selectedTarget?.roles.find((option) => option.value === role) ?? selectedTarget?.roles[0];
  const latestJob = workspace.jobs[0];
  const applyTargetDefaults = (
    target: ProjectSpaceMediaTargetOption | undefined,
    template: MediaGenerationWorkspace['promptTemplates'][number] | undefined,
  ): void => {
    const nextRole = target?.roles[0];
    setTargetId(target?.id ?? '');
    setRole(nextRole?.value ?? '');
    setPositivePrompt(nextRole?.positivePrompt ?? template?.current.positiveTemplate ?? '');
    setNegativePrompt(nextRole?.negativePrompt ?? template?.current.negativeTemplate ?? '');
  };
  const choosePreset = (versionId: string): void => {
    setPresetVersionId(versionId);
    const preset = workspace.presets.find((item) => item.current.versionId === versionId);
    const template = workspace.promptTemplates.find(
      (item) => item.current.versionId === preset?.current.promptTemplateVersionId,
    );
    const nextTargetType = preset?.current.supportedTargetTypes.includes(targetType)
      ? targetType
      : (preset?.current.supportedTargetTypes[0] ?? 'character');
    setTargetType(nextTargetType);
    applyTargetDefaults(
      targets.find((target) => target.targetType === nextTargetType),
      template,
    );
    setCandidateCount(
      normalizeMediaCandidateCount(preset?.current.defaultParameters.candidateCount),
    );
  };
  const chooseTargetType = (
    nextTargetType: MediaGenerationWorkspace['jobs'][number]['targetType'],
  ): void => {
    setTargetType(nextTargetType);
    applyTargetDefaults(
      targets.find((target) => target.targetType === nextTargetType),
      selectedTemplate,
    );
  };
  const chooseTarget = (nextTargetId: string): void => {
    applyTargetDefaults(
      targetOptions.find((target) => target.id === nextTargetId),
      selectedTemplate,
    );
  };
  const chooseRole = (nextRoleValue: string): void => {
    const nextRole = selectedTarget?.roles.find((option) => option.value === nextRoleValue);
    setRole(nextRole?.value ?? '');
    setPositivePrompt(nextRole?.positivePrompt ?? selectedTemplate?.current.positiveTemplate ?? '');
    setNegativePrompt(nextRole?.negativePrompt ?? selectedTemplate?.current.negativeTemplate ?? '');
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (selectedPreset === undefined) {
      setError('请先在“提示词模板 → 生成预设”中创建一个生成预设。');
      return;
    }
    if (selectedTarget === undefined || selectedRole === undefined) {
      setError('当前类型还没有可生成的正式对象或素材用途。');
      return;
    }
    if (positivePrompt.trim() === '') {
      setError('请填写正向提示词。');
      return;
    }
    if (workflowCatalog === null || selectedWorkflow === undefined) {
      setError('正在读取工作流能力，请稍后再试。');
      return;
    }
    const workflowValues = {
      effectiveNegativePrompt: supportsNegativePrompt ? negativePrompt : '',
      effectivePositivePrompt: positivePrompt,
      parametersSnapshot: { ...selectedPreset.current.defaultParameters, candidateCount },
    };
    const compatibilityIssue = comfyUiWorkflowInputIssue(selectedWorkflow.manifest, workflowValues);
    if (compatibilityIssue !== null) {
      setError(compatibilityIssue);
      return;
    }
    if (!workflowInputSlots.includes('positive_prompt')) {
      setError('当前工作流没有正向提示词输入，不能执行文本生成。');
      return;
    }
    if (containsUnquotedHan(positivePrompt)) {
      setError('正向提示词必须使用英文；只有画面中需要准确呈现的中文文字可以放在英文引号内。');
      return;
    }
    if (supportsNegativePrompt && containsUnquotedHan(negativePrompt)) {
      setError('负向提示词必须使用英文。');
      return;
    }
    setBusy(true);
    setError(null);
    void bridge.mediaGeneration
      .createJob({
        contextSnapshot: {
          inputSource: '桌面生成工作台',
          targetName: selectedTarget.label,
          ...(sourceHandoff === null
            ? {}
            : {
                generationHandoffContentHash: sourceHandoff.contentHash,
                generationHandoffVersionId: sourceHandoff.generationHandoffVersionId,
                scriptSceneId: sourceHandoff.scriptSceneRef.scriptSceneId,
              }),
        },
        ...workflowValues,
        idempotencyKey: crypto.randomUUID(),
        presetVersionId: selectedPreset.current.versionId,
        projectId,
        role: selectedRole.value,
        targetId: selectedTarget.id,
        targetType,
      })
      .then(onWorkspaceChanged)
      .catch((reason: unknown) => setError(errorMessage(reason)))
      .finally(() => setBusy(false));
  };
  return (
    <div className={css.stack}>
      <ContentCard eyebrow="图片 / 视频生成" title="生成工作台">
        {workspace.presets.length === 0 ? (
          <p>先导入并发布一个 ComfyUI 工作流，再把它和提示词模板组合成生成预设。</p>
        ) : (
          <form
            className={`${css.generationWorkbenchForm} ${css.generationWorkbenchLayout}`}
            onSubmit={submit}
          >
            <label className={css.generationPresetField}>
              <span>生成预设</span>
              <select
                onChange={(event) => choosePreset(event.target.value)}
                value={selectedPreset?.current.versionId ?? ''}
              >
                {workspace.presets.map((preset) => (
                  <option key={preset.current.versionId} value={preset.current.versionId}>
                    {preset.name}
                  </option>
                ))}
              </select>
            </label>
            <div
              className={css.generationObjectFields}
              data-single-type={hasMultipleTargetTypes ? undefined : 'true'}
            >
              {hasMultipleTargetTypes && (
                <label>
                  <span>对象类型</span>
                  <select
                    onChange={(event) => chooseTargetType(event.target.value as typeof targetType)}
                    value={targetType}
                  >
                    {selectedPreset?.current.supportedTargetTypes.map((type) => (
                      <option key={type} value={type}>
                        {mediaTargetTypeLabel(type)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                <span className={css.generationFieldLabel}>
                  <span>生成对象</span>
                  {!hasMultipleTargetTypes && <small>{mediaTargetTypeLabel(targetType)}</small>}
                </span>
                <select
                  aria-label="生成对象"
                  disabled={targetOptions.length === 0}
                  onChange={(event) => chooseTarget(event.target.value)}
                  value={selectedTarget?.id ?? ''}
                >
                  {targetOptions.length === 0 && (
                    <option value="">{mediaTargetEmptyLabel(targetType)}</option>
                  )}
                  {targetOptions.map((target) => (
                    <option key={`${target.targetType}:${target.id}`} value={target.id}>
                      {target.label}
                    </option>
                  ))}
                </select>
                <small>
                  {targetOptions.length > 0
                    ? `来自当前项目的 ${String(targetOptions.length)} 个正式${mediaTargetTypeLabel(targetType)}`
                    : '当前项目还没有可选的正式内容'}
                </small>
              </label>
            </div>
            <label className={css.generationRoleField}>
              <span>素材用途</span>
              <select
                disabled={selectedTarget === undefined || selectedTarget.roles.length === 0}
                onChange={(event) => chooseRole(event.target.value)}
                value={selectedRole?.value ?? ''}
              >
                {selectedTarget?.roles.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            {selectedWorkflow !== undefined && (
              <p className={css.generationPromptField}>
                当前工作流：{selectedWorkflow.manifest.displayName}
                {workflowModelNames.length > 0 ? ` · ${workflowModelNames.join('、')}` : ''} ·
                {supportsNegativePrompt ? ' 支持正向与负向提示词' : ' 仅支持正向提示词'}
              </p>
            )}
            <label className={css.generationPromptField}>
              <span>英文正向提示词（可随意修改）</span>
              <textarea
                onChange={(event) => setPositivePrompt(event.target.value)}
                rows={5}
                value={positivePrompt}
              />
            </label>
            <label className={css.generationPromptField}>
              <span>
                {supportsNegativePrompt
                  ? '英文负向提示词（可随意修改）'
                  : '负向提示词（当前工作流不支持）'}
              </span>
              <textarea
                disabled={!supportsNegativePrompt}
                onChange={(event) => setNegativePrompt(event.target.value)}
                placeholder={supportsNegativePrompt ? undefined : '此工作流不会接收负向提示词'}
                rows={4}
                value={supportsNegativePrompt ? negativePrompt : ''}
              />
            </label>
            {error !== null && <p className={css.inlineError}>{error}</p>}
            <div className={css.generationActionRow}>
              <label>
                <span>候选数量</span>
                <input
                  max={8}
                  min={1}
                  onChange={(event) => setCandidateCount(Number(event.target.value))}
                  type="number"
                  value={candidateCount}
                />
              </label>
              <button
                className={css.catalogAction}
                disabled={busy || selectedTarget === undefined || selectedRole === undefined}
                type="submit"
              >
                {busy ? '正在创建任务…' : `生成 ${String(candidateCount)} 个候选`}
              </button>
            </div>
          </form>
        )}
      </ContentCard>
      {latestJob !== undefined && (
        <ContentCard
          eyebrow={`${mediaTargetTypeLabel(latestJob.targetType)} · ${mediaGenerationJobStatusLabel(latestJob.status)}`}
          title={`${mediaGenerationJobTargetName(latestJob)} · ${latestJob.role}`}
        >
          <p>{latestJob.effectivePositivePrompt}</p>
          {latestJob.attempts.at(-1) !== undefined && (
            <p>当前进度 {String(Math.round((latestJob.attempts.at(-1)?.progress ?? 0) * 100))}%</p>
          )}
          {latestJob.candidates.length > 0 && (
            <div className={css.mediaCatalogGrid}>
              {latestJob.candidates.slice(0, 4).map((candidate) => (
                <article className={css.mediaCatalogCard} key={candidate.id}>
                  <GeneratedMediaPreview
                    artifactId={candidate.artifactId}
                    bridge={bridge}
                    expectedSha256={candidate.sha256}
                    label={`${mediaGenerationJobTargetName(latestJob)}候选结果`}
                    mediaKind={candidate.mediaKind}
                    projectId={projectId}
                  />
                  <p>候选 {String(candidate.ordinal + 1)}</p>
                </article>
              ))}
            </div>
          )}
        </ContentCard>
      )}
    </div>
  );
}

function MediaPromptTemplateCatalog({
  bridge,
  onWorkspaceChanged,
  projectId,
  workspace,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly onWorkspaceChanged: () => Promise<void>;
  readonly projectId: string;
  readonly workspace: MediaGenerationWorkspace;
}) {
  const [catalogView, setCatalogView] = useState<'presets' | 'prompts' | 'workflows'>('prompts');
  const [page, setPage] = useState(0);
  const [workflowCatalog, setWorkflowCatalog] = useState<WorkflowCatalog | null>(null);
  const [workflowAnalysis, setWorkflowAnalysis] = useState<ComfyUiWorkflowAnalysis | null>(null);
  const [workflowMediaKind, setWorkflowMediaKind] = useState<'image' | 'video'>('image');
  const [workflowBusy, setWorkflowBusy] = useState<
    'import' | 'preset' | 'publish' | 'save' | 'validate' | null
  >(null);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [presetName, setPresetName] = useState('项目常用生成预设');
  const [presetCandidateCount, setPresetCandidateCount] = useState(4);
  const [presetPromptVersionId, setPresetPromptVersionId] = useState('');
  const [presetWorkflowVersionId, setPresetWorkflowVersionId] = useState('');
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState('');
  const [templatePositive, setTemplatePositive] = useState('');
  const [templateNegative, setTemplateNegative] = useState('');
  const execution = bridge.execution;
  const refreshWorkflows = useCallback(async (): Promise<void> => {
    if (execution === undefined) return;
    setWorkflowCatalog(await execution.getWorkflowCatalog(projectId));
  }, [execution, projectId]);
  useEffect(() => {
    if (execution === undefined) return;
    let active = true;
    void execution
      .getWorkflowCatalog(projectId)
      .then((catalog) => {
        if (active) setWorkflowCatalog(catalog);
      })
      .catch((reason: unknown) => {
        if (active) setWorkflowError(errorMessage(reason));
      });
    return () => {
      active = false;
    };
  }, [execution, projectId]);
  const pageCount = Math.max(
    1,
    Math.ceil(workspace.promptTemplates.length / MEDIA_CATALOG_PAGE_SIZE),
  );
  const visiblePage = Math.min(page, pageCount - 1);
  const templates = workspace.promptTemplates.slice(
    visiblePage * MEDIA_CATALOG_PAGE_SIZE,
    (visiblePage + 1) * MEDIA_CATALOG_PAGE_SIZE,
  );
  const importWorkflow = (): void => {
    const importArtifact = bridge.artifacts.import;
    const selectFile = bridge.artifacts.selectFile;
    if (
      workflowBusy !== null ||
      execution === undefined ||
      selectFile === undefined ||
      importArtifact === undefined
    ) {
      return;
    }
    setWorkflowError(null);
    setWorkflowAnalysis(null);
    setWorkflowBusy('import');
    void selectFile()
      .then(async (grant) => {
        if (grant === undefined) return null;
        if (!grant.displayName.toLowerCase().endsWith('.json')) {
          throw new Error('请选择从 ComfyUI 导出的 JSON 工作流文件。');
        }
        const artifact = await importArtifact(projectId, grant.grantId, crypto.randomUUID());
        return execution.analyzeComfyUiWorkflow({
          displayName: grant.displayName.replace(/\.json$/iu, ''),
          mediaKind: workflowMediaKind,
          projectId,
          workflowArtifact: {
            artifactId: artifact.artifactId,
            expectedSha256: artifact.sha256,
          },
        });
      })
      .then((analysis) => {
        if (analysis !== null) setWorkflowAnalysis(analysis);
      })
      .catch((reason: unknown) => setWorkflowError(errorMessage(reason)))
      .finally(() => setWorkflowBusy(null));
  };
  const saveWorkflow = (): void => {
    if (
      workflowBusy !== null ||
      execution === undefined ||
      workflowAnalysis?.suggestedManifest === null ||
      workflowAnalysis?.suggestedManifest === undefined
    ) {
      return;
    }
    setWorkflowError(null);
    setWorkflowBusy('save');
    void execution
      .importWorkflowCandidate({
        idempotencyKey: crypto.randomUUID(),
        manifest: workflowAnalysis.suggestedManifest,
        projectId,
        reason: '用户从生成模块导入 ComfyUI API 工作流。',
      })
      .then(async () => {
        setWorkflowAnalysis(null);
        await refreshWorkflows();
      })
      .catch((reason: unknown) => setWorkflowError(errorMessage(reason)))
      .finally(() => setWorkflowBusy(null));
  };
  const validateWorkflow = (candidateId: string): void => {
    if (workflowBusy !== null || execution === undefined) return;
    const connection =
      workspace.connections.find((item) => item.isDefault) ?? workspace.connections[0];
    if (connection === undefined) {
      setWorkflowError('请先到“设置 → 生成服务”保存并测试一个 ComfyUI 连接。');
      return;
    }
    setWorkflowError(null);
    setWorkflowBusy('validate');
    void execution
      .validateComfyUiWorkflow({ candidateId, connectionId: connection.id, projectId })
      .then(refreshWorkflows)
      .catch((reason: unknown) => setWorkflowError(errorMessage(reason)))
      .finally(() => setWorkflowBusy(null));
  };
  const publishWorkflow = (candidateId: string): void => {
    if (workflowBusy !== null || execution === undefined || workflowCatalog === null) return;
    const candidate = workflowCatalog.candidates.find((item) => item.candidateId === candidateId);
    const validation = workflowCatalog.validationReports.find(
      (item) => item.candidateId === candidateId,
    );
    if (candidate === undefined || validation?.status !== 'passed') {
      setWorkflowError('请先完成依赖检查和真实试跑。');
      return;
    }
    setWorkflowError(null);
    setWorkflowBusy('publish');
    void (async () => {
      for (const dependency of candidate.manifest.dependencies) {
        await execution.reviewWorkflowDependency({
          candidateId,
          decision: 'approved',
          dependencyId: dependency.dependencyId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          reason: '用户已在桌面端查看依赖名称与许可说明，并确认用于当前项目。',
        });
      }
      await execution.publishWorkflowProfile({
        candidateId,
        idempotencyKey: crypto.randomUUID(),
        profileId: null,
        projectId,
      });
      await refreshWorkflows();
    })()
      .catch((reason: unknown) => setWorkflowError(errorMessage(reason)))
      .finally(() => setWorkflowBusy(null));
  };
  const savePreset = (): void => {
    if (workflowBusy !== null || workflowCatalog === null) return;
    const promptTemplate =
      workspace.promptTemplates.find(
        (template) => template.current.versionId === presetPromptVersionId,
      ) ?? workspace.promptTemplates[0];
    const profile =
      workflowCatalog.profiles.find(
        (item) => item.profileVersionId === presetWorkflowVersionId && item.status === 'published',
      ) ?? workflowCatalog.profiles.find((item) => item.status === 'published');
    const connection =
      workspace.connections.find((item) => item.isDefault && item.status === 'available') ??
      workspace.connections.find((item) => item.status === 'available');
    if (promptTemplate === undefined || profile === undefined || connection === undefined) {
      setWorkflowError('创建预设前，需要可用连接、提示词模板和已发布工作流。');
      return;
    }
    const targetType =
      promptTemplate.scope === 'storyboard' ? 'storyboard_panel' : promptTemplate.scope;
    setWorkflowError(null);
    setWorkflowBusy('preset');
    void bridge.mediaGeneration
      .savePreset({
        changeSummary: '在桌面端创建生成预设。',
        connectionId: connection.id,
        defaultParameters: {
          candidateCount: normalizeMediaCandidateCount(presetCandidateCount),
        },
        expectedCurrentVersionId: null,
        mediaKind: profile.capability.targetMedia.includes('video') ? 'video' : 'image',
        name: presetName.trim() || '项目常用生成预设',
        projectId,
        promptTemplateVersionId: promptTemplate.current.versionId,
        supportedTargetTypes: [targetType],
        workflowProfileVersionId: profile.profileVersionId,
      })
      .then(onWorkspaceChanged)
      .catch((reason: unknown) => setWorkflowError(errorMessage(reason)))
      .finally(() => setWorkflowBusy(null));
  };
  const beginTemplateEdit = (
    template: MediaGenerationWorkspace['promptTemplates'][number],
  ): void => {
    setEditingTemplateId(template.id);
    setTemplateName(
      template.sourceType === 'builtin' ? `${template.name}（项目版）` : template.name,
    );
    setTemplatePositive(template.current.positiveTemplate);
    setTemplateNegative(template.current.negativeTemplate);
    setWorkflowError(null);
  };
  const saveTemplate = (): void => {
    if (workflowBusy !== null || editingTemplateId === null) return;
    const template = workspace.promptTemplates.find((item) => item.id === editingTemplateId);
    if (template === undefined || templateName.trim() === '' || templatePositive.trim() === '') {
      setWorkflowError('模板名称和正向提示词不能为空。');
      return;
    }
    if (containsUnquotedHan(templatePositive)) {
      setWorkflowError(
        '正向提示词模板必须使用英文；只有画面中需要准确呈现的中文文字可以放在英文引号内。',
      );
      return;
    }
    if (containsUnquotedHan(templateNegative)) {
      setWorkflowError('负向提示词模板必须使用英文。');
      return;
    }
    const isBuiltIn = template.sourceType === 'builtin';
    setWorkflowBusy('save');
    setWorkflowError(null);
    void bridge.mediaGeneration
      .savePromptTemplate({
        changeSummary: isBuiltIn ? '复制系统模板并按当前项目调整。' : '用户在桌面端修改提示词。',
        expectedCurrentVersionId: isBuiltIn ? null : template.current.versionId,
        ...(isBuiltIn ? {} : { id: template.id }),
        locale: template.locale,
        mediaKind: template.mediaKind,
        name: templateName.trim(),
        negativeTemplate: templateNegative,
        positiveTemplate: templatePositive,
        projectId,
        projectTypeConstraints: template.current.projectTypeConstraints,
        scope: template.scope,
        variableSchema: template.current.variableSchema,
      })
      .then(async () => {
        setEditingTemplateId(null);
        await onWorkspaceChanged();
      })
      .catch((reason: unknown) => setWorkflowError(errorMessage(reason)))
      .finally(() => setWorkflowBusy(null));
  };
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '提示词模板', value: String(workspace.promptTemplates.length) },
          { label: '生成预设', value: String(workspace.presets.length) },
          {
            label: 'ComfyUI 连接',
            value: String(
              workspace.connections.filter((connection) => connection.status === 'available')
                .length,
            ),
          },
        ]}
      />
      <ContentCard eyebrow="模板关系" title="提示词、工作流与预设分开管理">
        <p>
          提示词决定生成什么，ComfyUI
          工作流决定如何生成，生成预设把两者和尺寸、候选数量等参数组合起来。
        </p>
      </ContentCard>
      <nav aria-label="生成配置类型" className={css.catalogTabs}>
        {[
          ['prompts', '提示词模板'],
          ['workflows', '工作流模板'],
          ['presets', '生成预设'],
        ].map(([value, label]) => (
          <button
            aria-current={catalogView === value ? 'page' : undefined}
            key={value}
            onClick={() => setCatalogView(value as typeof catalogView)}
            type="button"
          >
            {label}
          </button>
        ))}
      </nav>
      {catalogView === 'prompts' && templates.length === 0 ? (
        <EmptyState description="当前项目还没有图片或视频提示词模板。" />
      ) : catalogView === 'prompts' ? (
        <div className={css.stack}>
          {editingTemplateId !== null && (
            <ContentCard eyebrow="版本化编辑" title="修改提示词模板">
              <div className={css.generationWorkbenchForm}>
                <label>
                  <span>模板名称</span>
                  <input
                    onChange={(event) => setTemplateName(event.target.value)}
                    value={templateName}
                  />
                </label>
                <label className={css.generationPromptField}>
                  <span>英文正向提示词</span>
                  <textarea
                    onChange={(event) => setTemplatePositive(event.target.value)}
                    rows={6}
                    value={templatePositive}
                  />
                </label>
                <label className={css.generationPromptField}>
                  <span>英文负向提示词</span>
                  <textarea
                    onChange={(event) => setTemplateNegative(event.target.value)}
                    rows={4}
                    value={templateNegative}
                  />
                </label>
                {workflowError !== null && <p className={css.inlineError}>{workflowError}</p>}
                <div className={css.catalogToolbar}>
                  <button onClick={() => setEditingTemplateId(null)} type="button">
                    取消
                  </button>
                  <button disabled={workflowBusy !== null} onClick={saveTemplate} type="button">
                    {workflowBusy === 'save' ? '正在保存…' : '保存为新版本'}
                  </button>
                </div>
              </div>
            </ContentCard>
          )}
          <div className={css.mediaCatalogGrid}>
            {templates.map((template) => (
              <article className={css.mediaCatalogCard} key={template.id}>
                <header>
                  <span>{mediaPromptScopeLabel(template.scope)}</span>
                  <small>{template.sourceType === 'builtin' ? '系统内置' : '我的模板'}</small>
                </header>
                <h3>{template.name}</h3>
                <p>
                  第 {String(template.current.version)} 版 · {mediaKindLabel(template.mediaKind)}
                </p>
                <details className={css.characterPrompt}>
                  <summary>查看正向提示词</summary>
                  <p>{template.current.positiveTemplate}</p>
                </details>
                <details className={css.characterPrompt}>
                  <summary>查看负向提示词</summary>
                  <p>{template.current.negativeTemplate || '当前未设置负向提示词。'}</p>
                </details>
                <small>{template.current.changeSummary}</small>
                <button
                  className={css.catalogAction}
                  onClick={() => beginTemplateEdit(template)}
                  type="button"
                >
                  {template.sourceType === 'builtin' ? '复制并修改' : '修改模板'}
                </button>
              </article>
            ))}
          </div>
        </div>
      ) : null}
      {catalogView === 'prompts' && (
        <PreviewPagination
          ariaLabel="提示词模板分页"
          onPageChange={setPage}
          page={visiblePage}
          pageCount={pageCount}
        />
      )}
      {catalogView === 'workflows' && (
        <div className={css.stack}>
          <div className={css.catalogToolbar}>
            <label>
              <span>工作流输出</span>
              <select
                onChange={(event) =>
                  setWorkflowMediaKind(event.target.value === 'video' ? 'video' : 'image')
                }
                value={workflowMediaKind}
              >
                <option value="image">图片</option>
                <option value="video">视频</option>
              </select>
            </label>
            <button disabled={workflowBusy !== null} onClick={importWorkflow} type="button">
              {workflowBusy === 'import' ? '正在读取…' : '导入 ComfyUI 工作流'}
            </button>
          </div>
          {workflowError !== null && <p className={css.inlineError}>{workflowError}</p>}
          {workflowAnalysis !== null && (
            <WorkflowImportPreview analysis={workflowAnalysis} onSave={saveWorkflow} />
          )}
          {execution === undefined ? (
            <EmptyState description="当前桌面版本还没有启用工作流管理能力。" />
          ) : workflowCatalog === null ? (
            <LoadingState />
          ) : workflowCatalog.candidates.length === 0 && workflowCatalog.profiles.length === 0 ? (
            <EmptyState description="可以导入自己在 ComfyUI 中导出的 workflow_api.json；普通界面工作流会被识别并提示重新导出。" />
          ) : (
            <WorkflowCatalogCards
              busy={workflowBusy !== null}
              catalog={workflowCatalog}
              onPublish={publishWorkflow}
              onValidate={validateWorkflow}
            />
          )}
        </div>
      )}
      {catalogView === 'presets' && (
        <div className={css.stack}>
          <ContentCard eyebrow="快速组合" title="新建生成预设">
            <div className={css.generationWorkbenchForm}>
              <label>
                <span>预设名称</span>
                <input onChange={(event) => setPresetName(event.target.value)} value={presetName} />
              </label>
              <label>
                <span>提示词模板</span>
                <select
                  onChange={(event) => setPresetPromptVersionId(event.target.value)}
                  value={
                    presetPromptVersionId || workspace.promptTemplates[0]?.current.versionId || ''
                  }
                >
                  {workspace.promptTemplates.map((template) => (
                    <option key={template.current.versionId} value={template.current.versionId}>
                      {template.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>已发布工作流</span>
                <select
                  onChange={(event) => setPresetWorkflowVersionId(event.target.value)}
                  value={
                    presetWorkflowVersionId ||
                    workflowCatalog?.profiles.find((profile) => profile.status === 'published')
                      ?.profileVersionId ||
                    ''
                  }
                >
                  {workflowCatalog?.profiles
                    .filter((profile) => profile.status === 'published')
                    .map((profile) => (
                      <option key={profile.profileVersionId} value={profile.profileVersionId}>
                        {profile.manifest.displayName}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                <span>默认候选数量</span>
                <input
                  max={8}
                  min={1}
                  onChange={(event) =>
                    setPresetCandidateCount(normalizeMediaCandidateCount(event.target.value))
                  }
                  type="number"
                  value={presetCandidateCount}
                />
              </label>
              {workflowError !== null && <p className={css.inlineError}>{workflowError}</p>}
              <button
                className={css.catalogAction}
                disabled={workflowBusy !== null}
                onClick={savePreset}
                type="button"
              >
                {workflowBusy === 'preset' ? '正在保存…' : '保存生成预设'}
              </button>
            </div>
          </ContentCard>
          {workspace.presets.length === 0 ? (
            <EmptyState description="工作流完成真实试跑并发布后，可以与提示词模板和常用参数组成生成预设。" />
          ) : (
            <div className={css.mediaCatalogGrid}>
              {workspace.presets.map((preset) => (
                <article className={css.mediaCatalogCard} key={preset.id}>
                  <header>
                    <span>{mediaKindLabel(preset.mediaKind)}</span>
                    <small>第 {String(preset.current.version)} 版</small>
                  </header>
                  <h3>{preset.name}</h3>
                  <p>{preset.current.changeSummary}</p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function WorkflowImportPreview({
  analysis,
  onSave,
}: {
  readonly analysis: ComfyUiWorkflowAnalysis;
  readonly onSave: () => void;
}) {
  return (
    <ContentCard
      eyebrow={analysis.format === 'api' ? 'API 工作流' : '需要重新导出'}
      title={analysis.executable ? '已识别业务输入与输出' : '当前文件还不能执行'}
    >
      {analysis.findings.map((finding) => (
        <p key={`${finding.code}:${finding.message}`}>{finding.message}</p>
      ))}
      {analysis.suggestedManifest !== null && (
        <>
          <div className={css.mappingList}>
            {analysis.suggestedManifest.inputSlots.map((slot) => (
              <span key={slot.slotId}>
                {workflowSlotLabel(slot.slotId)} · 节点 {slot.nodeId} / {slot.inputName}
              </span>
            ))}
            {analysis.suggestedManifest.outputSlots.map((slot) => (
              <span key={slot.slotId}>
                {workflowSlotLabel(slot.slotId)} · 输出节点 {slot.nodeId}
              </span>
            ))}
          </div>
          <p>
            依赖 {String(analysis.nodeTypes.length)} 类节点
            {analysis.modelFiles.length === 0
              ? '，未识别到模型文件名。'
              : `，识别到 ${String(analysis.modelFiles.length)} 个模型文件。`}
          </p>
          <button className={css.catalogAction} onClick={onSave} type="button">
            确认映射并保存草稿
          </button>
        </>
      )}
    </ContentCard>
  );
}

function WorkflowCatalogCards({
  busy,
  catalog,
  onPublish,
  onValidate,
}: {
  readonly busy: boolean;
  readonly catalog: WorkflowCatalog;
  readonly onPublish: (candidateId: string) => void;
  readonly onValidate: (candidateId: string) => void;
}) {
  return (
    <div className={css.mediaCatalogGrid}>
      {catalog.candidates.map((candidate) => {
        const validation = catalog.validationReports.find(
          (report) => report.candidateId === candidate.candidateId,
        );
        return (
          <article className={css.mediaCatalogCard} key={candidate.candidateId}>
            <header>
              <span>{candidate.manifest.displayName}</span>
              <small>
                {workflowCandidateStatusLabel(candidate.status, validation?.runtime.status)}
              </small>
            </header>
            <h3>{String(candidate.graphSummary.nodeCount)} 个节点</h3>
            <p>
              {candidate.manifest.inputSlots
                .map((slot) => workflowSlotLabel(slot.slotId))
                .join('、')}
            </p>
            <details className={css.characterPrompt}>
              <summary>查看节点与模型依赖</summary>
              {candidate.manifest.dependencies.map((dependency) => (
                <p key={dependency.dependencyId}>
                  {dependency.packageName} · {dependency.license}
                </p>
              ))}
            </details>
            {validation !== undefined && validation.findings.length > 0 && (
              <details className={css.characterPrompt}>
                <summary>查看检查结果</summary>
                {validation.findings.map((finding) => (
                  <p key={`${finding.code}:${finding.message}`}>{finding.message}</p>
                ))}
              </details>
            )}
            <button
              className={css.catalogAction}
              disabled={busy}
              onClick={() => onValidate(candidate.candidateId)}
              type="button"
            >
              检查依赖并真实试跑
            </button>
            {validation?.status === 'passed' && (
              <button
                className={css.catalogAction}
                disabled={busy}
                onClick={() => onPublish(candidate.candidateId)}
                type="button"
              >
                确认依赖许可并发布
              </button>
            )}
          </article>
        );
      })}
      {catalog.profiles.map((profile) => (
        <article className={css.mediaCatalogCard} key={profile.profileVersionId}>
          <header>
            <span>已发布</span>
            <small>第 {String(profile.version)} 版</small>
          </header>
          <h3>{profile.manifest.displayName}</h3>
          <p>已完成依赖确认和真实试跑，可用于生成预设。</p>
        </article>
      ))}
    </div>
  );
}

function workflowSlotLabel(slotId: string): string {
  return (
    {
      character_reference: '人物参考图',
      duration_frames: '视频帧数',
      height: '画面高度',
      negative_prompt: '负向提示词',
      positive_prompt: '正向提示词',
      primary_image: '主要图片',
      primary_video: '主要视频',
      seed: '随机种子',
      width: '画面宽度',
    }[slotId] ?? slotId
  );
}

function workflowCandidateStatusLabel(
  status: WorkflowCatalog['candidates'][number]['status'],
  runtimeStatus?: WorkflowCatalog['validationReports'][number]['runtime']['status'],
): string {
  if (status === 'validated') return '真实试跑通过 · 待发布';
  if (runtimeStatus === 'compatible') return '依赖可用 · 试跑未通过';
  if (runtimeStatus === 'incompatible') return '缺少依赖';
  if (status === 'blocked') return '需要处理';
  return '草稿';
}

function VersionedMediaLibrary({
  bridge,
  currentHandoffVersionId,
  onWorkspaceChanged,
  projectId,
  workspace,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly currentHandoffVersionId: string | null;
  readonly onWorkspaceChanged: () => Promise<void>;
  readonly projectId: string;
  readonly workspace: MediaGenerationWorkspace;
}) {
  const [page, setPage] = useState(0);
  const [candidatePage, setCandidatePage] = useState(0);
  const [adoptingCandidateId, setAdoptingCandidateId] = useState<string | null>(null);
  const [adoptError, setAdoptError] = useState<string | null>(null);
  const pageCount = Math.max(1, Math.ceil(workspace.assets.length / MEDIA_CATALOG_PAGE_SIZE));
  const visiblePage = Math.min(page, pageCount - 1);
  const assets = workspace.assets.slice(
    visiblePage * MEDIA_CATALOG_PAGE_SIZE,
    (visiblePage + 1) * MEDIA_CATALOG_PAGE_SIZE,
  );
  const pendingCandidates = workspace.jobs.flatMap((job) =>
    job.candidates
      .filter((candidate) => candidate.status === 'pending')
      .map((candidate) => ({ candidate, job })),
  );
  const candidatePageCount = Math.max(
    1,
    Math.ceil(pendingCandidates.length / MEDIA_CATALOG_PAGE_SIZE),
  );
  const visibleCandidatePage = Math.min(candidatePage, candidatePageCount - 1);
  const visibleCandidates = pendingCandidates.slice(
    visibleCandidatePage * MEDIA_CATALOG_PAGE_SIZE,
    (visibleCandidatePage + 1) * MEDIA_CATALOG_PAGE_SIZE,
  );
  const adoptCandidate = (entry: (typeof pendingCandidates)[number]): void => {
    if (adoptingCandidateId !== null) return;
    setAdoptingCandidateId(entry.candidate.id);
    setAdoptError(null);
    void bridge.mediaGeneration
      .adoptCandidate({
        assetId: null,
        assetName: `${mediaGenerationJobTargetName(entry.job)}-${entry.job.role}`,
        candidateId: entry.candidate.id,
        isPrimary: true,
        projectId,
        role: entry.job.role,
        targetId: entry.job.targetId,
        targetType: entry.job.targetType,
      })
      .then(onWorkspaceChanged)
      .catch((reason: unknown) => setAdoptError(errorMessage(reason)))
      .finally(() => setAdoptingCandidateId(null));
  };
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '正式素材', value: String(workspace.assets.length) },
          { label: '待选择候选', value: String(pendingCandidates.length) },
          { label: '业务绑定', value: String(workspace.bindings.length) },
        ]}
      />
      {assets.length === 0 ? (
        <EmptyState description="生成结果采用后会成为有版本、可回退的正式素材。" />
      ) : (
        <div className={css.mediaCatalogGrid}>
          {assets.map((asset) => {
            const binding = workspace.bindings.find((entry) => entry.assetId === asset.id);
            const sourceHandoffVersionId = mediaAssetSourceHandoffVersionId(asset);
            const possiblyOutdated =
              binding?.targetType === 'storyboard_panel' &&
              currentHandoffVersionId !== null &&
              sourceHandoffVersionId !== null &&
              sourceHandoffVersionId !== currentHandoffVersionId;
            return (
              <article className={css.mediaCatalogCard} key={asset.id}>
                <GeneratedMediaPreview
                  artifactId={asset.current.artifactId}
                  bridge={bridge}
                  expectedSha256={null}
                  label={asset.name}
                  mediaKind={asset.mediaKind}
                  projectId={projectId}
                />
                <header>
                  <span>{mediaKindLabel(asset.mediaKind)}</span>
                  <small>第 {String(asset.current.version)} 版</small>
                </header>
                <h3>{asset.name}</h3>
                <p>
                  {binding === undefined
                    ? '尚未绑定业务对象'
                    : `${mediaTargetTypeLabel(binding.targetType)} · ${binding.role}`}
                </p>
                {possiblyOutdated && (
                  <p className={css.inlineWarning}>
                    分镜已经更新，这份素材可能过期；可继续沿用，也可以创建变体或重新生成。
                  </p>
                )}
                <details className={css.characterPrompt}>
                  <summary>版本历史（{String(asset.versions?.length ?? 1)}）</summary>
                  {(asset.versions ?? [asset.current]).map((version) => (
                    <p key={version.id}>
                      第 {String(version.version)} 版
                      {version.id === asset.current.id ? ' · 当前使用' : ''}
                    </p>
                  ))}
                </details>
              </article>
            );
          })}
        </div>
      )}
      <PreviewPagination
        ariaLabel="正式素材分页"
        onPageChange={setPage}
        page={visiblePage}
        pageCount={pageCount}
      />
      {pendingCandidates.length > 0 && (
        <>
          <ContentCard
            eyebrow="候选区"
            title={`${String(pendingCandidates.length)} 个结果等待采用`}
          >
            <p>候选结果不会自动覆盖人物、场景或分镜；采用后才会进入正式素材版本。</p>
            {adoptError !== null && <p className={css.inlineError}>{adoptError}</p>}
          </ContentCard>
          <div className={css.mediaCatalogGrid}>
            {visibleCandidates.map((entry) => (
              <article className={css.mediaCatalogCard} key={entry.candidate.id}>
                <GeneratedMediaPreview
                  artifactId={entry.candidate.artifactId}
                  bridge={bridge}
                  expectedSha256={entry.candidate.sha256}
                  label={`${mediaGenerationJobTargetName(entry.job)}候选结果`}
                  mediaKind={entry.candidate.mediaKind}
                  projectId={projectId}
                />
                <header>
                  <span>{mediaTargetTypeLabel(entry.job.targetType)}</span>
                  <small>候选 {String(entry.candidate.ordinal + 1)}</small>
                </header>
                <h3>{mediaGenerationJobTargetName(entry.job)}</h3>
                <p>{entry.job.role}</p>
                <button
                  className={css.catalogAction}
                  disabled={adoptingCandidateId !== null}
                  onClick={() => adoptCandidate(entry)}
                  type="button"
                >
                  {adoptingCandidateId === entry.candidate.id ? '正在采用…' : '采用为正式素材'}
                </button>
              </article>
            ))}
          </div>
          <PreviewPagination
            ariaLabel="生成候选分页"
            onPageChange={setCandidatePage}
            page={visibleCandidatePage}
            pageCount={candidatePageCount}
          />
        </>
      )}
    </div>
  );
}

function mediaAssetSourceHandoffVersionId(
  asset: MediaGenerationWorkspace['assets'][number],
): string | null {
  const context = asset.current.generationSnapshot.context;
  if (context === null || typeof context !== 'object' || Array.isArray(context)) return null;
  const value = context.generationHandoffVersionId;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function ManagedMediaPreview({
  artifactId,
  bridge,
  expectedSha256,
  label,
  projectId,
}: {
  readonly artifactId: string;
  readonly bridge: ProjectSpaceBridge;
  readonly expectedSha256: string | null;
  readonly label: string;
  readonly projectId: string;
}) {
  const preview = useVerifiedArtifactPreview({
    artifactId,
    bridge,
    expectedSha256,
    projectId,
  });
  return (
    <div className={css.mediaResultPreview} data-preview-state={preview.status}>
      {preview.url === null ? (
        <span>
          {preview.status === 'error' ? '图片已安全归档，但暂时无法预览。' : '正在准备图片预览…'}
        </span>
      ) : (
        <img alt={label} src={preview.url} />
      )}
    </div>
  );
}

function GeneratedMediaPreview({
  artifactId,
  bridge,
  expectedSha256,
  label,
  mediaKind,
  projectId,
}: {
  readonly artifactId: string;
  readonly bridge: ProjectSpaceBridge;
  readonly expectedSha256: string | null;
  readonly label: string;
  readonly mediaKind: MediaGenerationWorkspace['jobs'][number]['candidates'][number]['mediaKind'];
  readonly projectId: string;
}) {
  if (mediaKind === 'image') {
    return (
      <ManagedMediaPreview
        artifactId={artifactId}
        bridge={bridge}
        expectedSha256={expectedSha256}
        label={label}
        projectId={projectId}
      />
    );
  }
  return (
    <ManagedPlayablePreview
      artifactId={artifactId}
      bridge={bridge}
      expectedSha256={expectedSha256}
      label={label}
      mediaKind={mediaKind}
      projectId={projectId}
    />
  );
}

function ManagedPlayablePreview({
  artifactId,
  bridge,
  expectedSha256,
  label,
  mediaKind,
  projectId,
}: {
  readonly artifactId: string;
  readonly bridge: ProjectSpaceBridge;
  readonly expectedSha256: string | null;
  readonly label: string;
  readonly mediaKind: 'audio' | 'video';
  readonly projectId: string;
}) {
  const preview = useVerifiedMediaPreview({ artifactId, bridge, expectedSha256, projectId });
  return (
    <div className={css.mediaResultPreview} data-preview-state={preview.status}>
      {preview.url === null ? (
        <span>
          {preview.status === 'error'
            ? '媒体已安全归档，但文件过大或暂时无法预览。'
            : '正在准备媒体预览…'}
        </span>
      ) : mediaKind === 'video' ? (
        <video aria-label={label} controls playsInline preload="metadata" src={preview.url} />
      ) : (
        <audio aria-label={label} controls preload="metadata" src={preview.url} />
      )}
    </div>
  );
}

function useVerifiedMediaPreview(input: {
  readonly artifactId: string;
  readonly bridge: ProjectSpaceBridge;
  readonly expectedSha256: string | null;
  readonly projectId: string;
}): { readonly status: 'error' | 'idle' | 'loading' | 'ready'; readonly url: string | null } {
  const [loaded, setLoaded] = useState<VerifiedArtifactPreviewState | null>(null);
  const readMediaPreview = input.bridge.artifacts.readMediaPreview;
  const key = `${input.projectId}:${input.artifactId}:${input.expectedSha256 ?? 'any'}:media`;

  useEffect(() => {
    if (readMediaPreview === undefined) return;
    let disposed = false;
    let objectUrl: string | null = null;
    void readMediaPreview(input.projectId, input.artifactId)
      .then((result) => {
        if (input.expectedSha256 !== null && result.sha256 !== input.expectedSha256) {
          throw new Error('Media preview digest does not match the generated candidate.');
        }
        const bytes = Uint8Array.from(result.bytes);
        objectUrl = URL.createObjectURL(new Blob([bytes.buffer], { type: result.mediaType }));
        if (disposed) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setLoaded({ key, status: 'ready', url: objectUrl });
      })
      .catch(() => {
        if (!disposed) setLoaded({ key, status: 'error', url: null });
      });
    return () => {
      disposed = true;
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    };
  }, [input.artifactId, input.expectedSha256, input.projectId, key, readMediaPreview]);

  if (readMediaPreview === undefined) return { status: 'idle', url: null };
  if (loaded?.key !== key) return { status: 'loading', url: null };
  return { status: loaded.status, url: loaded.url };
}

function UnifiedGenerationTaskList({
  bridge,
  onWorkspaceChanged,
  projectId,
  workspace,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly onWorkspaceChanged: () => Promise<void>;
  readonly projectId: string;
  readonly workspace: MediaGenerationWorkspace;
}) {
  const [page, setPage] = useState(0);
  const [cancelingJobId, setCancelingJobId] = useState<string | null>(null);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const pageCount = Math.max(1, Math.ceil(workspace.jobs.length / MEDIA_CATALOG_PAGE_SIZE));
  const visiblePage = Math.min(page, pageCount - 1);
  const jobs = workspace.jobs.slice(
    visiblePage * MEDIA_CATALOG_PAGE_SIZE,
    (visiblePage + 1) * MEDIA_CATALOG_PAGE_SIZE,
  );
  const activeStatuses = ['canceling', 'collecting', 'preparing', 'queued', 'running', 'submitted'];
  const retryableStatuses = ['failed', 'reconnect_required', 'unknown'];
  const activeCount = workspace.jobs.filter((job) => activeStatuses.includes(job.status)).length;
  const cancelJob = (jobId: string): void => {
    if (cancelingJobId !== null) return;
    setCancelingJobId(jobId);
    setTaskError(null);
    void bridge.mediaGeneration
      .cancelJob({ jobId, projectId })
      .then(onWorkspaceChanged)
      .catch((reason: unknown) => setTaskError(errorMessage(reason)))
      .finally(() => setCancelingJobId(null));
  };
  const retryJob = (jobId: string): void => {
    if (retryingJobId !== null) return;
    setRetryingJobId(jobId);
    setTaskError(null);
    void bridge.mediaGeneration
      .retryJob({ jobId, projectId })
      .then(onWorkspaceChanged)
      .catch((reason: unknown) => setTaskError(errorMessage(reason)))
      .finally(() => setRetryingJobId(null));
  };
  return (
    <div className={css.stack}>
      <MetricGrid
        items={[
          { label: '全部任务', value: String(workspace.jobs.length) },
          { label: '正在处理', value: String(activeCount) },
          {
            label: '已完成',
            value: String(workspace.jobs.filter((job) => job.status === 'completed').length),
          },
        ]}
      />
      {workspace.jobs.length === 0 ? (
        <EmptyState description="从工作台发起的图片和视频生成会在这里持续显示，离开页面不会丢失。" />
      ) : (
        jobs.map((job) => {
          const latestAttempt = job.attempts.at(-1);
          return (
            <ContentCard
              eyebrow={`${mediaTargetTypeLabel(job.targetType)} · ${mediaGenerationJobStatusLabel(job.status)}`}
              key={job.id}
              title={job.role}
            >
              <p>{job.effectivePositivePrompt}</p>
              <p>
                {latestAttempt === undefined
                  ? '等待提交到 ComfyUI'
                  : `第 ${String(latestAttempt.attemptNumber)} 次执行 · ${String(Math.round(latestAttempt.progress * 100))}%`}
              </p>
              {latestAttempt?.errorMessage !== null &&
                latestAttempt?.errorMessage !== undefined && <p>{latestAttempt.errorMessage}</p>}
              {activeStatuses.includes(job.status) && (
                <button
                  className={css.catalogAction}
                  disabled={cancelingJobId !== null}
                  onClick={() => cancelJob(job.id)}
                  type="button"
                >
                  {cancelingJobId === job.id ? '正在取消…' : '取消任务'}
                </button>
              )}
              {retryableStatuses.includes(job.status) && (
                <button
                  className={css.catalogAction}
                  disabled={retryingJobId !== null}
                  onClick={() => retryJob(job.id)}
                  type="button"
                >
                  {retryingJobId === job.id ? '正在重新提交…' : '修复后重试'}
                </button>
              )}
            </ContentCard>
          );
        })
      )}
      {taskError !== null && <p className={css.inlineError}>{taskError}</p>}
      <PreviewPagination
        ariaLabel="生成任务分页"
        onPageChange={setPage}
        page={visiblePage}
        pageCount={pageCount}
      />
    </div>
  );
}

function mediaPromptScopeLabel(
  scope: MediaGenerationWorkspace['promptTemplates'][number]['scope'],
) {
  return {
    character: '人物',
    prop: '道具',
    scene: '场景',
    storyboard: '分镜',
  }[scope];
}

function mediaKindLabel(kind: MediaGenerationWorkspace['assets'][number]['mediaKind']) {
  return { audio: '音频', image: '图片', video: '视频' }[kind];
}

function normalizeMediaCandidateCount(value: unknown, fallback = 4): number {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof parsed !== 'number' || !Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(8, Math.trunc(parsed)));
}

function mediaTargetTypeLabel(type: MediaGenerationWorkspace['jobs'][number]['targetType']) {
  return {
    character: '人物',
    prop: '道具',
    scene: '场景',
    storyboard_panel: '分镜',
  }[type];
}

function mediaTargetEmptyLabel(type: MediaGenerationWorkspace['jobs'][number]['targetType']) {
  return {
    character: '当前项目还没有正式人物',
    prop: '当前项目还没有正式道具',
    scene: '当前项目还没有正式场景',
    storyboard_panel: '当前项目还没有正式分镜画面',
  }[type];
}

function mediaGenerationJobTargetName(job: MediaGenerationWorkspace['jobs'][number]): string {
  const targetName = job.contextSnapshot.targetName;
  return typeof targetName === 'string' && targetName.trim() !== '' ? targetName : job.targetId;
}

function mediaGenerationJobStatusLabel(status: MediaGenerationWorkspace['jobs'][number]['status']) {
  return {
    canceled: '已取消',
    canceling: '正在取消',
    collecting: '正在归档',
    completed: '已完成',
    failed: '生成失败',
    preparing: '准备中',
    queued: '排队中',
    reconnect_required: '等待重新连接',
    running: '生成中',
    submitted: '已提交',
    unknown: '状态待确认',
  }[status];
}

function SceneImageGenerationControl({
  action,
  error,
  handoff,
  onCancel,
  onOpenModelSettings,
  onRetry,
  onStart,
  outdatedImageRun,
  run,
  scriptSceneId,
  workspaceState,
}: {
  readonly action: SceneImageGenerationAction['kind'] | null;
  readonly error: string | null;
  readonly handoff: SceneMediaGenerationHandoff;
  readonly onCancel: (runId: string) => Promise<void>;
  readonly onOpenModelSettings?: (() => void) | undefined;
  readonly onRetry: (runId: string) => Promise<void>;
  readonly onStart: (handoff: SceneMediaGenerationHandoff, scriptSceneId: string) => Promise<void>;
  readonly outdatedImageRun: ScenePanelImageGenerationRun | null;
  readonly run: ScenePanelImageGenerationRun | null;
  readonly scriptSceneId: string | null;
  readonly workspaceState: SceneMediaGenerationWorkspace['state'];
}) {
  const active = run?.status === 'queued' || run?.status === 'running';
  const outdatedActive =
    outdatedImageRun?.status === 'queued' ||
    outdatedImageRun?.status === 'running' ||
    outdatedImageRun?.status === 'blocked';
  const retryableState = run?.status === 'blocked' || run?.status === 'failed';
  const imageCount = handoff.units.filter((unit) => unit.kind === 'panel_image').length;
  const displayedRun = outdatedActive ? outdatedImageRun : run;
  const completed = displayedRun?.progress.completed ?? 0;
  const total = displayedRun?.progress.total ?? imageCount;
  const canStart =
    workspaceState === 'ready' &&
    handoff.readiness === 'ready' &&
    scriptSceneId !== null &&
    imageCount > 0 &&
    !outdatedActive;
  const showModelSettings =
    onOpenModelSettings !== undefined && sceneImageGenerationNeedsModelSettings(run, error);
  return (
    <article
      aria-live="polite"
      className={css.autonomousSceneControl}
      data-status={outdatedActive ? 'blocked' : (run?.status ?? 'idle')}
    >
      <div className={css.autonomousSceneHeader}>
        <div>
          <span>{outdatedActive ? '旧版分镜任务' : 'AI 关键画面'}</span>
          <h3>{outdatedActive ? '先停止旧版画面任务' : sceneImageGenerationTitle(run)}</h3>
        </div>
        <strong>
          {completed}/{total}
        </strong>
      </div>
      <p>
        {outdatedActive
          ? '这项任务属于已经更新前的分镜，不会绑定到当前版本；停止后才能为当前分镜重新生成。'
          : sceneImageGenerationMessage(run, canStart)}
      </p>
      <div
        aria-label={`图片生成进度 ${String(completed)}/${String(total)}`}
        className={css.progressTrack}
      >
        <span style={{ width: `${String(total === 0 ? 0 : (completed / total) * 100)}%` }} />
      </div>
      <p>
        {handoff.units.some(
          (unit) =>
            unit.kind === 'panel_image' && unit.capabilityRequirement.privacy === 'cloud_allowed',
        )
          ? '项目允许将本场画面提示发送给已配置的云端图片模型。'
          : '本场画面只能交给本地图片模型处理。'}
      </p>
      {outdatedImageRun !== null && !outdatedActive && (
        <p>上一次图片结果属于旧版分镜，系统没有把它套用到当前版本。</p>
      )}
      {error !== null && (
        <div className={css.autonomousSceneError} role="alert">
          {error}
        </div>
      )}
      <div className={css.autonomousSceneActions}>
        {showModelSettings && (
          <button onClick={onOpenModelSettings} type="button">
            配置图片模型
          </button>
        )}
        {outdatedActive && outdatedImageRun !== null ? (
          <button
            data-primary
            disabled={action !== null}
            onClick={() => void onCancel(outdatedImageRun.runId)}
            type="button"
          >
            {action === 'cancel' ? '正在停止…' : '停止旧任务'}
          </button>
        ) : active && run !== null ? (
          <button disabled={action !== null} onClick={() => void onCancel(run.runId)} type="button">
            {action === 'cancel' ? '正在停止…' : '停止生成'}
          </button>
        ) : retryableState && run !== null ? (
          <button
            data-primary
            disabled={action !== null}
            onClick={() => void onRetry(run.runId)}
            type="button"
          >
            {action === 'retry' ? '正在重试…' : '修复后继续生成'}
          </button>
        ) : (
          <button
            data-primary
            disabled={action !== null || !canStart}
            onClick={() =>
              scriptSceneId === null ? undefined : void onStart(handoff, scriptSceneId)
            }
            type="button"
          >
            {action === 'start'
              ? '正在启动…'
              : run?.status === 'completed'
                ? '重新生成本场关键画面'
                : 'AI 生成本场全部关键画面'}
          </button>
        )}
      </div>
    </article>
  );
}

function MediaGenerationResultPage({
  bridge,
  handoff,
  projectId,
  run,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly handoff: SceneMediaGenerationHandoff;
  readonly projectId: string;
  readonly run: ScenePanelImageGenerationRun | null;
}) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(handoff.units.length / IMAGE_PREVIEW_PAGE_SIZE));
  const visiblePage = Math.min(page, pageCount - 1);
  const start = visiblePage * IMAGE_PREVIEW_PAGE_SIZE;
  const units = handoff.units.slice(start, start + IMAGE_PREVIEW_PAGE_SIZE);

  return (
    <>
      {units.map((unit, index) => (
        <MediaGenerationUnitCard
          bridge={bridge}
          index={start + index}
          key={unit.unitId}
          projectId={projectId}
          run={run}
          unit={unit}
        />
      ))}
      <PreviewPagination
        ariaLabel="生成结果分页"
        onPageChange={setPage}
        page={visiblePage}
        pageCount={pageCount}
      />
    </>
  );
}

function PreviewPagination({
  ariaLabel,
  onPageChange,
  page,
  pageCount,
}: {
  readonly ariaLabel: string;
  readonly onPageChange: (page: number) => void;
  readonly page: number;
  readonly pageCount: number;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label={ariaLabel} className={css.previewPagination}>
      <button disabled={page === 0} onClick={() => onPageChange(page - 1)} type="button">
        上一页
      </button>
      <span>
        第 {page + 1}/{pageCount} 页
      </span>
      <button disabled={page >= pageCount - 1} onClick={() => onPageChange(page + 1)} type="button">
        下一页
      </button>
    </nav>
  );
}

function MediaGenerationUnitCard({
  bridge,
  index,
  projectId,
  run,
  unit,
}: {
  readonly bridge: ProjectSpaceBridge;
  readonly index: number;
  readonly projectId: string;
  readonly run: ScenePanelImageGenerationRun | null;
  readonly unit: SceneMediaGenerationHandoff['units'][number];
}) {
  const unitRun = run?.units.find((candidate) => candidate.unitId === unit.unitId) ?? null;
  const preview = useVerifiedArtifactPreview({
    artifactId: unitRun?.artifactId ?? null,
    bridge,
    expectedSha256: null,
    projectId,
  });
  return (
    <ContentCard
      eyebrow={`${unit.kind === 'panel_image' ? '关键画面' : '镜头视频'} ${String(index + 1)} · ${sceneImageUnitStatusLabel(unitRun?.status ?? null)}`}
      title={unit.intent.caption}
    >
      {unit.kind === 'panel_image' && (
        <div className={css.mediaResultPreview} data-preview-state={preview.status}>
          {preview.url === null ? (
            <span>{sceneImageUnitPreviewLabel(unitRun, preview.status)}</span>
          ) : (
            <img alt={`生成画面：${unit.intent.caption}`} src={preview.url} />
          )}
        </div>
      )}
      <p>{unit.intent.actionState}</p>
      <p>{unit.intent.cameraIntent}</p>
      <p>
        {unit.capabilityRequirement.widthPixels} × {unit.capabilityRequirement.heightPixels}
        {' · '}
        {mediaPrivacyLabel(unit.capabilityRequirement.privacy)}
        {unit.durationFrames === null
          ? ''
          : ` · ${String(generationFramesToSeconds(unit.durationFrames, unit.frameRate))} 秒`}
      </p>
      {unit.referenceRequirement.requiredKinds.length > 0 && (
        <p>
          参考约束：{unit.referenceRequirement.requiredKinds.map(mediaReferenceLabel).join('、')}
        </p>
      )}
      {unitRun?.failure !== null && unitRun?.failure !== undefined && (
        <p>{sceneImageGenerationIssueMessage(unitRun.failure.code)}</p>
      )}
    </ContentCard>
  );
}

function sceneImageGenerationTitle(run: ScenePanelImageGenerationRun | null): string {
  if (run === null) return '让 AI 一次生成整场画面';
  if (run.status === 'queued') return '画面任务已排队';
  if (run.status === 'running') return '正在生成并写入正式分镜';
  if (run.status === 'completed') return '本场关键画面已完成';
  if (run.status === 'cancelled') return '本次图片生成已停止';
  if (run.status === 'blocked') return '需要处理后继续';
  return '本次图片生成未完成';
}

function sceneImageGenerationMessage(
  run: ScenePanelImageGenerationRun | null,
  canStart: boolean,
): string {
  if (run === null) {
    return canStart
      ? '点击一次，AI 会按镜头顺序逐张生成、校验、保存，并自动绑定到正式分镜。'
      : '需要先让 AI 完成并锁定正式分镜、节奏和连续性。';
  }
  if (run.status === 'queued' || run.status === 'running') {
    return '任务会在后台逐张处理；离开当前页面不会丢失进度。';
  }
  if (run.status === 'completed') return '所有图片均已校验并绑定，可在“结果”或“分镜板”中直接查看。';
  if (run.status === 'cancelled') return '已完成的正式画面会保留，未开始的画面不会继续生成。';
  return sceneImageGenerationIssueMessage(run.blocked?.code ?? run.failure?.code ?? '');
}

function sceneImageGenerationIssueMessage(code: string): string {
  if (/PROVIDER_QUOTA|CREDIT|BALANCE|QUOTA/iu.test(code)) {
    return '图片模型额度不足；已完成内容保持不变，补充额度后可以继续。';
  }
  if (/PROVIDER|MODEL|CREDENTIAL|AUTH/iu.test(code)) {
    return '还没有可用的图片模型或凭证，请完成配置后继续。';
  }
  if (/NETWORK|TIMEOUT/iu.test(code)) return '图片服务暂时无法连接，可以稍后继续。';
  if (/RETRY_LIMIT/iu.test(code))
    return '连续尝试次数已达上限，请检查图片模型或调整上游分镜后重新开始。';
  if (/RESTART|RESULT_UNKNOWN/iu.test(code)) {
    return '上次退出时图片仍在生成，为避免重复扣费，请确认模型侧结果后再继续。';
  }
  if (/BIND|CONFLICT/iu.test(code)) return '生成期间分镜发生了变化，图片已保留但没有覆盖新版本。';
  return '当前画面暂未完成，正式分镜与已经生成的图片都保持不变。';
}

function sceneImageGenerationNeedsModelSettings(
  run: ScenePanelImageGenerationRun | null,
  error: string | null,
): boolean {
  const code = run?.blocked?.code ?? run?.failure?.code ?? '';
  return (
    /PROVIDER|MODEL|CREDENTIAL|AUTH|CREDIT|BALANCE|QUOTA/iu.test(code) ||
    (error !== null && /模型|凭证|API Key|额度/iu.test(error))
  );
}

function sceneImageUnitStatusLabel(
  status: ScenePanelImageGenerationRun['units'][number]['status'] | null,
): string {
  if (status === null) return '待生成';
  return {
    blocked: '等待处理',
    cancelled: '已停止',
    completed: '已完成',
    failed: '未完成',
    queued: '排队中',
    running: '生成中',
  }[status];
}

function sceneImageUnitPreviewLabel(
  unit: ScenePanelImageGenerationRun['units'][number] | null,
  previewStatus: 'error' | 'idle' | 'loading' | 'ready',
): string {
  if (previewStatus === 'loading') return '正在载入已生成画面…';
  if (previewStatus === 'error') return '画面已保存，但暂时无法预览';
  if (unit?.status === 'running') return 'AI 正在生成这张画面…';
  if (unit?.status === 'blocked' || unit?.status === 'failed') return '这张画面需要处理后继续';
  if (unit?.status === 'cancelled') return '这张画面未继续生成';
  return '等待 AI 生成画面';
}

function mediaReadinessLabel(state: SceneMediaGenerationWorkspace['state']): string {
  if (state === 'ready') return '可生成';
  if (state === 'stale') return '需要更新';
  if (state === 'blocked') return '还缺内容';
  return '尚未准备';
}

function generationFramesToSeconds(
  frames: number,
  frameRate: { readonly denominator: number; readonly numerator: number },
): number {
  return Number(((frames * frameRate.denominator) / frameRate.numerator).toFixed(2));
}

function mediaPrivacyLabel(value: string): string {
  if (value === 'local_only') return '仅限本地生成';
  if (value === 'cloud_allowed') return '允许云端生成';
  return '可按项目策略生成';
}

function mediaReferenceLabel(value: string): string {
  return (
    {
      character_look: '人物形象',
      environment: '场景环境',
      object: '关键道具',
      previous_frame: '前一画面',
    }[value] ?? value
  );
}

function ArtifactContent({
  items,
  tabId,
}: {
  readonly items: readonly ArtifactRecord[];
  readonly tabId: ProjectSpaceTabId;
}) {
  const filtered = items.filter((item) => {
    if (tabId === 'images') return item.mediaType.startsWith('image/');
    if (tabId === 'audio-assets') return item.mediaType.startsWith('audio/');
    if (tabId === 'documents') {
      return item.mediaType.startsWith('text/') || item.mediaType === 'application/pdf';
    }
    return true;
  });
  if (filtered.length === 0) return <EmptyState description="这个分类下还没有项目素材。" />;
  return (
    <div className={css.stack}>
      {filtered.map((item) => (
        <ContentCard
          eyebrow={mediaTypeLabel(item.mediaType)}
          key={item.artifactId}
          title={item.displayName}
        >
          <p>{formatBytes(item.byteSize)}</p>
        </ContentCard>
      ))}
    </div>
  );
}

function WorkflowContent({
  autonomousRun,
  projectRun,
  workflow,
}: {
  readonly autonomousRun: AutonomousStoryCreationRun | null;
  readonly projectRun: AutonomousProjectCreationRun | null;
  readonly workflow: StoryDevelopmentWorkflow;
}) {
  const progress = autonomousRun?.progress ?? workflow.progress;
  const visibleStoryStages =
    autonomousRun?.target === 'story_core' ? workflow.stages.slice(0, 2) : workflow.stages;
  const showScreenplays = autonomousRun?.target !== 'story_core';
  const screenplayState = projectScreenplayTimelineState(projectRun);
  return (
    <div className={css.stack}>
      <div className={css.progressCard}>
        <div className={css.progressCopy}>
          <span>整体进度</span>
          <strong>
            {progress.completed}/{progress.total}
          </strong>
        </div>
        <div className={css.progressTrack}>
          <span style={{ width: `${(progress.completed / progress.total) * 100}%` }} />
        </div>
      </div>
      <ol
        aria-label={
          autonomousRun?.target === 'story_core' ? '故事创作时间线' : '故事、人物与剧本创作时间线'
        }
        className={css.creationTimeline}
      >
        {visibleStoryStages.map((stage, index) => {
          const label = workflowStageStatusLabel(stage, index, workflow, autonomousRun);
          const description =
            autonomousRun?.status === 'blocked' && autonomousRun.activeStageId === stage.stageId
              ? autonomousBlockerDescription(autonomousRun)
              : stage.description;
          return (
            <li
              className={css.creationTimelineItem}
              data-state={timelineState(label)}
              key={stage.stageId}
            >
              <span aria-hidden="true" className={css.creationTimelineMarker} />
              <div className={css.creationTimelineContent}>
                <small>
                  步骤 {index + 1} · {label}
                </small>
                <strong>{stage.label}</strong>
                <p>{description}</p>
              </div>
            </li>
          );
        })}
        {showScreenplays && (
          <li className={css.creationTimelineItem} data-state={screenplayState}>
            <span aria-hidden="true" className={css.creationTimelineMarker} />
            <div className={css.creationTimelineContent}>
              <small>步骤 9 · {timelineStateLabel(screenplayState)}</small>
              <strong>全部逐集正式剧本</strong>
              <p>{projectScreenplayTimelineDescription(projectRun)}</p>
            </div>
          </li>
        )}
      </ol>
    </div>
  );
}

function autonomousBlockerDescription(run: AutonomousStoryCreationRun): string {
  const blocker = run.blocked;
  if (blocker === null) return 'AI 自动修复后仍有内容无法通过质量门。';
  if (isModelTimeout(blocker.code, blocker.message)) {
    return '当前模型等待超时，没有生成可采用的内容。系统已停止原样重试；请切换一个支持结构化创作的模型后继续。';
  }
  if (blocker.code === 'VALIDATION_REPAIR_LIMIT_REACHED') {
    return 'AI 已尝试自动修复，但故事中的关系或时间事实仍未通过检查。正式内容已经保留，可以继续让 AI 自动整理。';
  }
  if (blocker.code === 'STORY_GRAPH_CONFLICT') {
    return '故事中的人物、道具或因果关系存在冲突，需要 AI 重新整理后再继续。';
  }
  if (
    /(?:[A-Z][A-Z0-9_]{2,}|nos\.|story_graph:|[0-9a-f]{8}-[0-9a-f-]{27,})/iu.test(blocker.message)
  ) {
    return '当前内容没有通过自动检查，正式内容已经保留，可以继续让 AI 处理。';
  }
  return blocker.message;
}

function workflowStageStatusLabel(
  stage: StoryDevelopmentWorkflow['stages'][number],
  index: number,
  workflow: StoryDevelopmentWorkflow,
  run: AutonomousStoryCreationRun | null,
): string {
  if (run?.activeStageId === stage.stageId) {
    if (run.status === 'queued' || run.status === 'running') {
      return stage.readiness === 'complete' ? '自动修复中' : '自动创作中';
    }
    if (run.status === 'blocked') return '需要处理';
    if (run.status === 'failed') return '未完成';
  }
  if (stage.readiness === 'complete') return '完成';
  const activeIndex = workflow.stages.findIndex(
    ({ stageId }) => stageId === workflow.activeStageId,
  );
  if (stage.readiness === 'blocked' && activeIndex >= 0 && index > activeIndex) return '等待';
  return readinessLabel(stage.readiness);
}

type CreationTimelineState = 'complete' | 'current' | 'waiting';

function timelineState(label: string): CreationTimelineState {
  if (label === '完成') return 'complete';
  if (label === '自动创作中' || label === '自动修复中' || label === '需要处理') {
    return 'current';
  }
  return 'waiting';
}

function timelineStateLabel(state: CreationTimelineState): string {
  if (state === 'complete') return '完成';
  if (state === 'current') return '自动创作中';
  return '等待';
}

function projectScreenplayTimelineState(
  run: AutonomousProjectCreationRun | null,
): CreationTimelineState {
  if (run?.completedStageIds.includes('screenplays') === true || run?.status === 'completed') {
    return 'complete';
  }
  if (
    run?.activeStageId === 'screenplays' &&
    (run.status === 'queued' || run.status === 'running' || run.status === 'blocked')
  ) {
    return 'current';
  }
  return 'waiting';
}

function projectScreenplayTimelineDescription(run: AutonomousProjectCreationRun | null): string {
  if (run === null || run.progress.episodes.total === 0) {
    return '故事与人物定稿后，AI 会按分集计划生成、检查并采用每一集正式剧本。';
  }
  return `已完成 ${String(run.progress.episodes.completed)} / ${String(run.progress.episodes.total)} 集；镜头与分镜不在本阶段生成。`;
}

function WorkspaceState({ state }: { readonly state: string }) {
  if (state === 'ready' || state === 'released') {
    return <ContentCard eyebrow="当前状态" title={workspaceStateLabel(state)} />;
  }
  return <EmptyState description={workspaceStateDescription(state)} />;
}

function IssueList({ issues }: { readonly issues: readonly string[] }) {
  const visibleIssues = [...new Set(issues.map(creatorIssueLabel))];
  if (visibleIssues.length === 0) return null;
  return (
    <div className={css.issueList}>
      <strong>需要关注</strong>
      {visibleIssues.slice(0, 12).map((issue) => (
        <p key={issue}>{issue}</p>
      ))}
    </div>
  );
}

function creatorIssueLabel(issue: string): string {
  const labels: Readonly<Record<string, string>> = {
    'A fresh and ready current Shot Sequence is required.':
      '当前场景还没有可用且与最新剧本一致的镜头顺序。',
    'Animatic preview Artifact is invalid or has changed.': '动态预演的预览文件不可用或已经变化。',
    'Animatic requires the current formal Timing Plan.':
      '请先确认并提交当前场景最新的节奏计划，再建立动态预演。',
    'Current directing, delivery and visual releases are required.':
      '当前场景还缺少已确认的导演方案、交付规格或人物与场景视觉设定。',
    'Current formal Storyboard and Shot Sequence are required.':
      '当前场景还缺少已确认的分镜面板或镜头顺序。',
    'Formal Storyboard Panels are incomplete.': '当前场景的正式分镜面板还不完整。',
    'Select a released Script Scene.': '请选择一个已经发布剧本的场景。',
    'Select one Scene to assess freshness.': '请选择一个场景来检查分镜是否需要更新。',
    'Storyboard Draft is based on a stale Shot Sequence.':
      '当前分镜草稿基于旧的镜头顺序，需要更新后再继续。',
    'Storyboard Release does not belong to the selected Scene.': '这份分镜发布记录不属于当前场景。',
    'Storyboard Release requires current passing Continuity and Animatic versions.':
      '请先完成并通过最新的连续性检查和动态预演，再发布分镜。',
    'Animatic 缺失或已过期。': '动态预演缺失或已过期。',
    '当前 Timing 基于旧的镜头顺序。': '当前节奏计划基于旧的镜头顺序。',
    '请先提交正式 Storyboard Panel/Timing。': '请先确认并提交这一场的分镜面板和节奏计划。',
    '请选择一个已提交正式 Panel/Timing 的场景。':
      '请选择一个已经提交正式分镜面板和节奏计划的场景。',
  };
  if (/^Panel .+ 的规划图摘要不匹配。$/u.test(issue)) {
    return '有一张分镜面板的规划图已经变化，请重新确认。';
  }
  if (/^Panel .+ 的规划图当前不可用。$/u.test(issue)) {
    return '有一张分镜面板的规划图当前不可用。';
  }
  return labels[issue] ?? issue;
}

function MetricGrid({
  items,
}: {
  readonly items: readonly { readonly label: string; readonly value: string }[];
}) {
  return (
    <div className={css.metrics}>
      {items.map((item) => (
        <div className={css.metric} key={item.label}>
          <strong>{item.value}</strong>
          <span>{item.label}</span>
        </div>
      ))}
    </div>
  );
}

type CollectionExplorerItem<T> = {
  readonly focusKey?: string | undefined;
  readonly groupKey?: string | undefined;
  readonly groupLabel?: string | undefined;
  readonly key: string;
  readonly label: string;
  readonly meta: string;
  readonly searchText?: string | undefined;
  readonly summary: string;
  readonly value: T;
};

function CollectionExplorer<T>({
  emptyDescription,
  initialSelectedKey,
  items,
  renderDetail,
  searchLabel,
}: {
  readonly emptyDescription: string;
  readonly initialSelectedKey?: string | undefined;
  readonly items: readonly CollectionExplorerItem<T>[];
  readonly renderDetail: (item: CollectionExplorerItem<T>) => ReactNode;
  readonly searchLabel: string;
}) {
  const [query, setQuery] = useState('');
  const [groupKey, setGroupKey] = useState('all');
  const [selectedKey, setSelectedKey] = useState(initialSelectedKey ?? items[0]?.key ?? '');
  const normalizedQuery = query.trim().toLocaleLowerCase('zh-CN');
  const groups = [
    ...new Map(
      items
        .filter((item) => item.groupKey !== undefined)
        .map((item) => [item.groupKey as string, item.groupLabel ?? item.groupKey ?? '']),
    ),
  ];
  const filteredItems = items.filter((item) => {
    if (groupKey !== 'all' && item.groupKey !== groupKey) return false;
    if (normalizedQuery === '') return true;
    return [item.label, item.meta, item.summary, item.searchText]
      .filter((value): value is string => value !== undefined)
      .join('\n')
      .toLocaleLowerCase('zh-CN')
      .includes(normalizedQuery);
  });
  const selectedIndex = Math.max(
    0,
    filteredItems.findIndex((item) => item.key === selectedKey),
  );
  const selectedItem = filteredItems[selectedIndex];

  const selectRelativeItem = (offset: number): void => {
    if (selectedItem === undefined) return;
    const nextIndex = Math.min(Math.max(selectedIndex + offset, 0), filteredItems.length - 1);
    const next = filteredItems[nextIndex];
    if (next !== undefined) setSelectedKey(next.key);
  };

  return (
    <div className={css.collectionExplorer}>
      <section aria-label="内容目录" className={css.collectionNavigator}>
        <div className={css.collectionTools}>
          <label className={css.collectionSearch}>
            <span className={css.visuallyHidden}>{searchLabel}</span>
            <input
              aria-label={searchLabel}
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder={searchLabel}
              type="search"
              value={query}
            />
          </label>
          {groups.length > 1 && (
            <select
              aria-label="筛选分组"
              className={css.collectionFilter}
              onChange={(event) => setGroupKey(event.currentTarget.value)}
              value={groupKey}
            >
              <option value="all">全部</option>
              {groups.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </div>
        <span className={css.collectionCount}>
          {filteredItems.length === items.length
            ? `共 ${String(items.length)} 项`
            : `找到 ${String(filteredItems.length)} 项，共 ${String(items.length)} 项`}
        </span>
        <div aria-label="可选内容" className={css.collectionList} role="listbox">
          {filteredItems.map((item) => (
            <button
              aria-label={`查看${item.meta}：${item.label}`}
              aria-selected={item.key === selectedItem?.key}
              className={css.collectionItem}
              data-project-focus-key={item.focusKey}
              key={item.key}
              onClick={() => setSelectedKey(item.key)}
              role="option"
              type="button"
            >
              <span>{item.meta}</span>
              <strong>{item.label}</strong>
              <small>{item.summary}</small>
            </button>
          ))}
          {filteredItems.length === 0 && (
            <p className={css.collectionEmpty}>没有找到匹配内容，换个关键词试试。</p>
          )}
        </div>
      </section>
      <section aria-label="当前内容详情" className={css.collectionDetail}>
        {selectedItem === undefined ? (
          <EmptyState description={emptyDescription} />
        ) : (
          <>
            <div className={css.collectionDetailToolbar}>
              <span>
                第 {String(selectedIndex + 1)} 项 / 共 {String(filteredItems.length)} 项
              </span>
              <div>
                <button
                  disabled={selectedIndex === 0}
                  onClick={() => selectRelativeItem(-1)}
                  type="button"
                >
                  上一项
                </button>
                <button
                  disabled={selectedIndex === filteredItems.length - 1}
                  onClick={() => selectRelativeItem(1)}
                  type="button"
                >
                  下一项
                </button>
              </div>
            </div>
            {renderDetail(selectedItem)}
          </>
        )}
      </section>
    </div>
  );
}

function ContentCard({
  children,
  eyebrow,
  focused = false,
  focusKey,
  title,
}: {
  readonly children?: ReactNode;
  readonly eyebrow: string;
  readonly focused?: boolean;
  readonly focusKey?: string | undefined;
  readonly title: string;
}) {
  return (
    <article
      className={css.card}
      data-ai-focused={focused || undefined}
      data-project-focus-key={focusKey}
    >
      <span>{eyebrow}</span>
      <h3>{title}</h3>
      {children}
    </article>
  );
}

function LoadingState() {
  return (
    <div aria-label="正在载入项目内容" className={css.loadingState} role="status">
      <span />
      <span />
      <span />
    </div>
  );
}

function EmptyState({ description }: { readonly description: string }) {
  return (
    <div className={css.emptyState}>
      <span aria-hidden="true" className={css.emptyMark}>
        N
      </span>
      <strong>这里会随项目一起更新</strong>
      <p>{description}</p>
    </div>
  );
}

function ErrorState({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) {
  return (
    <div className={css.errorState} role="alert">
      <strong>暂时无法读取项目内容</strong>
      <p>{message}</p>
      <button onClick={onRetry} type="button">
        重试
      </button>
    </div>
  );
}

function IconButton({
  active,
  children,
  disabled = false,
  label,
  onClick,
}: {
  readonly active?: boolean;
  readonly children: ReactNode;
  readonly disabled?: boolean;
  readonly label: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className={css.iconButton}
      data-active={active === true || undefined}
      disabled={disabled}
      onClick={onClick}
      title={label}
      type="button"
    >
      {children}
    </button>
  );
}

function FollowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <path d="M3 10c2.4-4.2 4.7-6.2 7-6.2s4.6 2 7 6.2c-2.4 4.2-4.7 6.2-7 6.2S5.4 14.2 3 10Z" />
      <circle cx="10" cy="10" r="2.2" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <path d="m7 3 6 0-1 4 2.5 2.5v1H10v6l-1 1-1-7H3.5v-1L6 7 7 3Z" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <path d="M15.5 7A6 6 0 1 0 16 12" />
      <path d="M15.5 3v4h-4" />
    </svg>
  );
}

function ExpandIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <path d="M7.5 3.5h-4v4M12.5 3.5h4v4M7.5 16.5h-4v-4M12.5 16.5h4v-4" />
      <path d="m3.5 7.5 4-4m9 4-4-4m-9 9 4 4m9-4-4 4" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <path d="m5 5 10 10M15 5 5 15" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg aria-hidden="true" className={css.chevron} viewBox="0 0 20 20">
      <path d="m6 8 4 4 4-4" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg aria-hidden="true" className={css.check} viewBox="0 0 20 20">
      <path d="m4.5 10 3.5 3.5L15.5 6" />
    </svg>
  );
}

function interactionModeLabel(mode: InteractionMode): string {
  if (mode === 'follow') return '跟随 AI';
  if (mode === 'pinned') return '已固定';
  return '手动浏览';
}

function focusLabel(request: ProjectSpaceFocusRequest): string {
  if (request.target !== undefined) return request.target.label;
  const module = getProjectSpaceModule(request.moduleId);
  const tab = module.tabs.find((candidate) => candidate.id === request.tabId);
  return `${module.label} · ${tab?.label ?? module.label}`;
}

function autonomousProjectStageLabel(
  stageId: AutonomousProjectCreationRun['activeStageId'],
): string {
  if (stageId === 'story') return '正式故事';
  if (stageId === 'screenplays') return '逐集正式剧本';
  if (stageId === 'storyboards') return '逐场正式分镜';
  return '全部内容';
}

function autonomousProjectStages(
  run: AutonomousProjectCreationRun | null,
): readonly NonNullable<AutonomousProjectCreationRun['activeStageId']>[] {
  return run?.target === 'formal_storyboards'
    ? ['story', 'screenplays', 'storyboards']
    : ['story', 'screenplays'];
}

function autonomousProjectStageState(
  run: AutonomousProjectCreationRun | null,
  stageId: NonNullable<AutonomousProjectCreationRun['activeStageId']>,
  index: number,
): 'complete' | 'current' | 'waiting' {
  if (run?.completedStageIds.includes(stageId) === true || run?.status === 'completed') {
    return 'complete';
  }
  if (
    run?.activeStageId === stageId &&
    (run.status === 'queued' || run.status === 'running' || run.status === 'blocked')
  ) {
    return 'current';
  }
  if (run !== null && index < run.progress.stages.completed) return 'complete';
  return 'waiting';
}

function autonomousProjectRunTitle(run: AutonomousProjectCreationRun | null): string {
  if (run === null) return '先完成故事、人物与正式剧本';
  if (run.status === 'queued') return '正在准备故事与剧本创作';
  if (run.status === 'running') {
    return `正在完成：${autonomousProjectStageLabel(run.activeStageId)}`;
  }
  if (run.status === 'completed') {
    return run.target === 'formal_screenplays'
      ? '故事、人物与正式剧本已完成'
      : '故事、剧本与正式分镜已完成';
  }
  if (run.status === 'cancelled') return '本次一条龙创作已停止';
  if (run.status === 'blocked') return 'AI 需要处理一个问题后继续';
  return '本次一条龙创作未完成';
}

function autonomousProjectRunMessage(run: AutonomousProjectCreationRun | null): string {
  if (run === null) {
    return '点击一次，AI 会依次完成正式故事、人物关系和所有分集剧本；人物、事件因果与知识状态会在后台自动检查。镜头和分镜稍后单独制作。';
  }
  if (run.status === 'queued' || run.status === 'running') {
    return `正在自动完成${autonomousProjectStageLabel(run.activeStageId)}。你可以离开这个页面，任务会继续运行；只有 AI 无法自行解决时才会停下来。`;
  }
  if (run.status === 'completed') {
    return run.target === 'formal_screenplays'
      ? '故事与剧本已经通过质量门并写入正式内容；后续仍可在对话中要求 AI 修改任意故事、人物或剧本节点。'
      : '三个阶段均已通过质量门并写入正式内容；后续仍可在对话中要求 AI 修改任意人物、故事、剧本或分镜节点。';
  }
  if (run.status === 'cancelled') return '停止前已经通过质量门的正式内容会继续保留。';
  if (run.status === 'blocked') return autonomousProjectBlockerMessage(run);
  return autonomousProjectFailureMessage(run.failure?.code ?? '');
}

function autonomousProjectBlockerMessage(run: AutonomousProjectCreationRun): string {
  const code = run.blocked?.code ?? '';
  const message = run.blocked?.message ?? '';
  if (isModelTimeout(code, message)) {
    return '当前模型连续超时，没有生成可采用的内容。已经完成的正式内容不会丢失，请切换一个支持结构化创作的模型后继续。';
  }
  if (/CREDIT|BALANCE|QUOTA/iu.test(code)) {
    return '当前模型额度不足。已经完成的正式内容不会丢失，补充额度或切换可用模型后让 AI 继续即可。';
  }
  if (/MODEL|PROVIDER|CREDENTIAL|AUTH/iu.test(code)) {
    return '当前模型配置不可用。已经完成的正式内容不会丢失，切换或重新配置模型后让 AI 继续即可。';
  }
  if (run.blocked?.stageId === 'story') {
    return '故事中的人物关系、事件因果或知识状态仍有冲突。正式内容已经保留，让 AI 继续后会从这个检查点自动修复。';
  }
  if (run.blocked?.stageId === 'screenplays') {
    return '有一集剧本还没有通过完整性或连续性检查。已完成的剧集不会重做，让 AI 继续后会只处理未通过的部分。';
  }
  return '有一场分镜还没有通过导演、镜头或连续性检查。已完成的场景不会重做，让 AI 继续后会从当前场恢复。';
}

function autonomousProjectFailureMessage(code: string): string {
  if (/CREDIT|BALANCE|QUOTA/iu.test(code)) {
    return '当前模型额度不足，正式内容没有被破坏。切换可用模型或补充额度后可以重新开始。';
  }
  if (/MODEL|PROVIDER|CREDENTIAL|AUTH/iu.test(code)) {
    return '当前模型配置不可用，正式内容没有被破坏。请切换或重新配置模型后再试。';
  }
  return '本次任务没有得到可采用的完整结果，已经通过质量门的正式内容保持不变，可以重新开始。';
}

function autonomousProjectNeedsModelSettings(
  run: AutonomousProjectCreationRun | null,
  error: string | null,
): boolean {
  const code = run?.blocked?.code ?? run?.failure?.code ?? '';
  const message = run?.blocked?.message ?? run?.failure?.message ?? '';
  return (
    /CREDIT|BALANCE|QUOTA|MODEL|PROVIDER|CREDENTIAL|AUTH|TIMEOUT/iu.test(code) ||
    /AGENT_RUNTIME_TIMEOUT|模型.*超时/iu.test(message) ||
    (error !== null && /额度|模型|API Key/iu.test(error))
  );
}

function isModelTimeout(code: string, message: string): boolean {
  return /TIMEOUT/iu.test(code) || /AGENT_RUNTIME_TIMEOUT|模型.*超时/iu.test(message);
}

function autonomousProjectCommandErrorMessage(error: unknown): string {
  const message = errorMessage(error);
  if (/CREDIT|BALANCE|QUOTA|insufficient balance|额度/iu.test(message)) {
    return '当前模型额度不足。切换可用模型或补充额度后即可继续。';
  }
  if (/MODEL|PROVIDER|CREDENTIAL|AUTH|API Key|模型/iu.test(message)) {
    return '当前模型配置不可用，请切换或重新配置模型后再试。';
  }
  if (/CONFLICT|ALREADY_EXISTS/iu.test(message)) {
    return '这个项目已有一条龙任务，请刷新查看当前进度。';
  }
  if (/NETWORK|TIMEOUT|KERNEL_TIMEOUT|KERNEL_UNAVAILABLE/iu.test(message)) {
    return '创作服务暂时无法连接，请稍后重试；正式内容没有变化。';
  }
  return '当前无法执行一条龙创作，请稍后重试；正式内容没有变化。';
}

function isAutonomousProjectFocus(toolName: string): boolean {
  return (
    toolName === 'workflow.start_autonomous_creation' ||
    toolName === 'workflow.start_story_creation' ||
    toolName === 'workflow.get_story_creation_status' ||
    toolName === 'workflow.cancel_story_creation' ||
    toolName === 'workflow.resume_autonomous_creation'
  );
}

function progressCounterLabel(counter: {
  readonly completed: number;
  readonly total: number;
}): string {
  return counter.total === 0 ? '待规划' : `${String(counter.completed)}/${String(counter.total)}`;
}

function autonomousSceneStageLabel(stageId: AutonomousSceneCreationRun['activeStageId']): string {
  if (stageId === 'directing') return '场面导演';
  if (stageId === 'shots') return '镜头设计';
  if (stageId === 'storyboard_panels') return '完整分镜板';
  return '本场制作';
}

function autonomousSceneStageState(
  run: AutonomousSceneCreationRun | null,
  stageId: NonNullable<AutonomousSceneCreationRun['activeStageId']>,
  index: number,
): 'complete' | 'current' | 'waiting' {
  if (run?.completedStageIds.includes(stageId) === true || run?.status === 'completed') {
    return 'complete';
  }
  if (run?.activeStageId === stageId && (run.status === 'queued' || run.status === 'running')) {
    return 'current';
  }
  if (run !== null && index < run.progress.completed) return 'complete';
  return 'waiting';
}

function autonomousSceneRunTitle(run: AutonomousSceneCreationRun | null): string {
  if (run === null) return '从剧本直接得到可用分镜';
  if (run.status === 'queued') return '正在准备本场制作';
  if (run.status === 'running') return `正在制作：${autonomousSceneStageLabel(run.activeStageId)}`;
  if (run.status === 'completed') return '本场正式分镜已完成';
  if (run.status === 'cancelled') return '本次制作已停止';
  if (run.status === 'blocked') return 'AI 需要处理后再继续';
  return 'AI 未能完成本场制作';
}

function autonomousSceneRunMessage(run: AutonomousSceneCreationRun | null): string {
  if (run === null) {
    return '点击一次，AI 会依次完成场面导演、完整镜头和完整分镜板；每一步通过硬门后自动写入正式内容。';
  }
  if (run.status === 'queued' || run.status === 'running') {
    return `正在自动完成${autonomousSceneStageLabel(run.activeStageId)}。你可以离开当前页面，任务会继续运行。`;
  }
  if (run.status === 'completed') {
    return '场面导演、镜头和分镜板均已通过检查并写入正式内容；需要调整时可以让 AI 重新制作。';
  }
  if (run.status === 'cancelled') return '正式内容保留在停止前最后一次通过硬门的版本。';
  const code = run.blocked?.code ?? run.failure?.code ?? '';
  if (/CREDIT|BALANCE|QUOTA/iu.test(code)) {
    return '当前模型额度不足，正式内容没有被破坏。切换可用模型或补充额度后即可重新制作。';
  }
  if (/MODEL|PROVIDER|CREDENTIAL|AUTH/iu.test(code)) {
    return '当前模型配置不可用，正式内容没有被破坏。请切换或重新配置模型后再试。';
  }
  if (/DEPENDENCY|NOT_FOUND|VALIDATION/iu.test(code)) {
    return '当前场景还缺少可用的正式剧本或上游制作内容。补齐后即可重新制作。';
  }
  if (code === 'STAGE_RETRY_LIMIT') {
    return 'AI 已自动重试多次，但当前步骤仍未通过硬门。正式内容保持不变，可以调整上游内容后重新制作。';
  }
  return '本次自动制作没有得到可采用的结果，正式内容保持不变。你可以重新制作或切换模型。';
}

function autonomousSceneNeedsModelSettings(
  run: AutonomousSceneCreationRun | null,
  error: string | null,
): boolean {
  const code = run?.blocked?.code ?? run?.failure?.code ?? '';
  return (
    /CREDIT|BALANCE|QUOTA|MODEL|PROVIDER|CREDENTIAL|AUTH/iu.test(code) ||
    (error !== null && /额度|模型|API Key/iu.test(error))
  );
}

function autonomousSceneCommandErrorMessage(error: unknown): string {
  const message = errorMessage(error);
  if (/CREDIT|BALANCE|QUOTA|insufficient balance|额度/iu.test(message)) {
    return '当前模型额度不足。切换可用模型或补充额度后即可重新制作。';
  }
  if (/MODEL|PROVIDER|CREDENTIAL|AUTH|API Key|模型/iu.test(message)) {
    return message.startsWith('当前')
      ? message
      : '当前模型配置不可用，请切换或重新配置模型后再试。';
  }
  if (/DEPENDENCY_ERROR|NOT_FOUND|VALIDATION_ERROR/iu.test(message)) {
    return '当前场景还缺少可用的正式剧本或上游制作内容，请补齐后再试。';
  }
  return '当前无法启动本场制作，请稍后重试；正式内容没有变化。';
}

function sceneImageGenerationCommandErrorMessage(error: unknown): string {
  const message = errorMessage(error);
  if (/PROVIDER_QUOTA|CREDIT|BALANCE|QUOTA|额度/iu.test(message)) {
    return '图片模型额度不足。补充额度或切换图片模型后可以继续。';
  }
  if (/PROVIDER|MODEL|CREDENTIAL|AUTH|API Key|图片模型|模型/iu.test(message)) {
    return '还没有可用的图片模型或凭证，请完成配置后继续。';
  }
  if (/NETWORK|TIMEOUT|KERNEL_TIMEOUT|KERNEL_UNAVAILABLE/iu.test(message)) {
    return '图片服务暂时无法连接，请稍后再试；正式内容没有变化。';
  }
  if (/CONFLICT/iu.test(message)) {
    return '当前分镜或生成任务已经变化，请刷新后继续。';
  }
  if (/DEPENDENCY_ERROR|NOT_FOUND|VALIDATION_ERROR/iu.test(message)) {
    return '当前场景还缺少可用且最新的正式分镜，请先让 AI 补齐。';
  }
  return '当前无法执行图片生成操作，请刷新后重试；正式内容没有变化。';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '发生了未知错误。';
}

function entityTypeLabel(type: string): string {
  const labels: Readonly<Record<string, string>> = {
    'nos.core.character': '人物',
    'nos.core.concept': '概念',
    'nos.core.location': '地点',
    'nos.core.organization': '组织',
    'nos.core.prop': '道具',
    'nos.core.world_rule': '世界规则',
  };
  return labels[type] ?? '故事对象';
}

function screenplayEpisodeStateLabel(
  state: ScreenplayAgentWorkspace['episodes'][number]['state'],
): string {
  return {
    draft: '正式草稿',
    failed: '生成失败',
    generating: '正在生成',
    planned: '待写剧本',
    reviewable: '待确认',
    unplanned: '剧情待规划',
  }[state];
}

function screenplayEpisodeStateHint(
  state: ScreenplayAgentWorkspace['episodes'][number]['state'],
): string {
  return {
    draft: '已写入项目正式内容',
    failed: '可在对话中调整要求后重试',
    generating: '完成后进入待确认',
    planned: '可在对话中让 AI 开始写',
    reviewable: '请在待确认中审阅',
    unplanned: '先补全这一集的剧情规划',
  }[state];
}

function speechPresentationLabel(
  intent: StructuredScriptVersion['dialogueLines'][number]['speechPresentationIntent'],
): string {
  return {
    off_screen: '画外',
    on_screen: '',
    unspecified: '',
    voice_over: '旁白',
  }[intent];
}

function performanceBeatLabel(
  kind: StructuredScriptVersion['performanceBeats'][number]['kind'],
): string {
  return {
    breath: '呼吸',
    hesitation: '迟疑',
    nonverbal_vocalization: '非语言声音',
    pause: '停顿',
    reaction: '反应',
    silence: '沉默',
  }[kind];
}

function performanceDurationLabel(
  intent: StructuredScriptVersion['performanceBeats'][number]['durationIntent'],
): string {
  if (intent.kind === 'milliseconds') return `约 ${formatMilliseconds(intent.preferred)}`;
  if (intent.kind === 'qualitative') {
    return { long: '长', medium: '中等', short: '短' }[intent.value];
  }
  return '时长由表演决定';
}

function dialogueInteractionLabel(
  intent: StructuredScriptVersion['dialogueInteractions'][number]['interactionIntent'],
): string {
  return {
    chorus: '齐声',
    interruption: '打断',
    neutral_overlap: '重叠对白',
  }[intent];
}

function formatMilliseconds(milliseconds: number): string {
  if (milliseconds < 1_000) return `${milliseconds} 毫秒`;
  const seconds = milliseconds / 1_000;
  return `${seconds % 1 === 0 ? String(seconds) : seconds.toFixed(1)} 秒`;
}

function formatFrameDuration(
  frames: number,
  frameRate: { readonly denominator: number; readonly numerator: number },
): string {
  const seconds = (frames * frameRate.denominator) / frameRate.numerator;
  return `${seconds % 1 === 0 ? String(seconds) : seconds.toFixed(1)} 秒`;
}

function cinematicConceptLabel(value: string): string {
  const key = value.split('.').at(-1) ?? '';
  const labels: Readonly<Record<string, string>> = {
    close_up: '特写',
    dutch_angle: '倾斜角',
    eye_level: '平视',
    extreme_close_up: '大特写',
    full_shot: '全身镜头',
    handheld: '手持',
    high_angle: '俯拍',
    insert: '插入镜头',
    long_shot: '远景',
    low_angle: '仰拍',
    medium_close_up: '中近景',
    medium_shot: '中景',
    over_the_shoulder: '过肩',
    pan: '摇镜',
    push_in: '推进',
    static: '固定机位',
    symmetrical: '对称构图',
    tracking: '跟拍',
    two_shot: '双人镜头',
    wide_shot: '大全景',
  };
  return labels[key] ?? '未标注摄影概念';
}

function panelKindLabel(value: StoryboardWorkspace['panelVersions'][number]['kind']): string {
  return {
    camera_key: '摄影机关键帧',
    end: '结束画面',
    key_action: '关键动作',
    start: '起始画面',
    transition: '转场画面',
  }[value];
}

function transitionLabel(transitionInFrames: number, transitionOutFrames: number): string {
  if (transitionInFrames === 0 && transitionOutFrames === 0) return '直接剪辑';
  return `入场 ${transitionInFrames} 帧 · 出场 ${transitionOutFrames} 帧`;
}

function shotReviewLabel(value: ShotWorkspace['planVersions'][number]['reviewState']): string {
  return { approved: '已确认', draft: '草稿', in_review: '待确认' }[value];
}

function cameraHeightLabel(value: ShotWorkspace['planVersions'][number]['camera']['cameraHeight']) {
  return {
    aerial: '航拍高度',
    eye_level: '平视',
    high: '高机位',
    low: '低机位',
    overhead: '顶视',
    unknown: '机位待确认',
  }[value];
}

function cameraMovementLabel(
  values: ShotWorkspace['planVersions'][number]['camera']['movementConceptIds'],
): string {
  return values.length === 0
    ? '固定机位'
    : values.slice(0, 2).map(cinematicConceptLabel).join(' · ');
}

function screenDirectionLabel(
  value: ShotWorkspace['planVersions'][number]['camera']['screenDirection'],
): string {
  return {
    left_to_right: '画面方向：从左向右',
    neutral: '画面方向：中性',
    right_to_left: '画面方向：从右向左',
    unknown: '画面方向待确认',
  }[value];
}

function rhythmRoleLabel(
  value: ShotWorkspace['planVersions'][number]['editorial']['rhythmRole'],
): string {
  return {
    acceleration: '加速节奏',
    breath: '呼吸留白',
    emphasis: '重点强调',
    establish: '建立场景',
    transition: '承接过渡',
  }[value];
}

function shotTransitionLabel(
  value: ShotWorkspace['planVersions'][number]['editorial']['transitionOut'],
): string {
  return {
    cut: '直接切换',
    dissolve: '叠化',
    fade: '淡出',
    match_cut: '匹配剪辑',
    none: '镜头内结束',
    wipe: '划变',
  }[value];
}

function controlCapabilitiesLabel(
  values: ShotWorkspace['planVersions'][number]['capabilityRequirement']['controlCapabilities'],
): string {
  const labels: Readonly<Record<(typeof values)[number], string>> = {
    camera_path: '摄影机路径',
    character_reference: '人物参考',
    depth: '深度控制',
    end_frame: '结束帧',
    layout: '构图布局',
    location_reference: '场景参考',
    pose: '姿势控制',
    start_frame: '起始帧',
  };
  if (values.length === 0) return '无需额外生成控制';
  return `生成控制：${values.map((value) => labels[value]).join('、')}`;
}

function mediaTargetLabel(
  value: ShotWorkspace['planVersions'][number]['capabilityRequirement']['targetMedia'],
): string {
  return { still_image: '静帧图片', storyboard_image: '分镜图', video: '视频镜头' }[value];
}

function privacyLabel(
  value: ShotWorkspace['planVersions'][number]['capabilityRequirement']['privacy'],
): string {
  return value === 'local_only' ? '仅限本地生成' : '允许云端生成';
}

function continuityDimensionLabel(
  value: ShotWorkspace['planVersions'][number]['continuityIntents'][number]['dimension'],
): string {
  return {
    action: '动作',
    camera: '摄影机',
    eyeline: '视线',
    lighting: '光线',
    look: '人物装造',
    prop: '道具',
    screen_direction: '画面方向',
    sound: '声音',
    spatial: '空间',
    story_state: '故事状态',
  }[value];
}

function continuityResultLabel(
  value:
    | StoryboardReleaseWorkspace['continuityReports'][number]['overallResult']
    | StoryboardReleaseWorkspace['continuityReports'][number]['items'][number]['outcome'],
): string {
  return {
    fail: '不通过',
    intentional_deviation: '有意偏离',
    pass: '通过',
    unknown: '待确认',
    warning: '需注意',
  }[value];
}

function releaseLifecycleLabel(
  value: StoryboardReleaseWorkspace['releases'][number]['lifecycle'],
): string {
  return { released: '已发布', revoked: '已撤回', superseded: '已被新版替代' }[value];
}

function readinessLabel(readiness: string): string {
  const labels: Readonly<Record<string, string>> = {
    blocked: '受阻',
    complete: '完成',
    ready: '就绪',
    stale: '需更新',
  };
  return labels[readiness] ?? readiness;
}

function workspaceStateLabel(state: string): string {
  const labels: Readonly<Record<string, string>> = {
    blocked: '等待上游内容',
    empty: '尚未建立',
    ready: '可以继续',
    released: '已经发布',
    stale: '需要更新',
  };
  return labels[state] ?? state;
}

function workspaceStateDescription(state: string): string {
  if (state === 'blocked') return '完成所需的上游内容后，这里会自动显示对应结果。';
  if (state === 'stale') return '上游内容已经变化，这里的结果需要重新确认。';
  return '当前项目还没有建立这部分正式内容。';
}

function generationStatusLabel(status: string): string {
  const labels: Readonly<Record<string, string>> = {
    cancelled: '已取消',
    completed: '已完成',
    failed: '失败',
    needs_attention: '需要处理',
    queued: '等待中',
    reviewable: '待确认',
    running: '生成中',
  };
  return labels[status] ?? status;
}

function candidateStatusLabel(status: string): string {
  const labels: Readonly<Record<string, string>> = {
    adopted: '已采用',
    pending: '待确认',
    rejected: '已退回',
  };
  return labels[status] ?? status;
}

function mediaTypeLabel(mediaType: string): string {
  if (mediaType.startsWith('image/')) return '图片';
  if (mediaType.startsWith('audio/')) return '音频';
  if (mediaType.startsWith('video/')) return '视频';
  if (mediaType === 'application/pdf') return 'PDF';
  return '文档';
}

function containsUnquotedHan(value: string): boolean {
  const withoutQuotedText = value.replace(/(["'])(?:\\.|(?!\1).)*\1/gu, '');
  return /\p{Script=Han}/u.test(withoutQuotedText);
}

function formatBytes(bytes: number): string {
  if (bytes < 1_024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}
