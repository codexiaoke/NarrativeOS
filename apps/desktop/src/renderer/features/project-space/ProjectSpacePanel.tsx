import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import type {
  ArtifactRecord,
  CreativeBriefAgentWorkspace,
  PlotPlanSnapshot,
  ProjectSummary,
  ScreenplayAgentWorkspace,
  StoryAgentWorkspace,
  StoryDevelopmentWorkflow,
  StoryPlotStageAgentWorkspace,
  StoryStageAgentWorkspace,
  StructuredScriptCollection,
  StructuredScriptVersion,
  VisualBibleWorkspace,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import {
  getDefaultProjectSpaceTab,
  getProjectSpaceModule,
  loadProjectSpaceView,
  PROJECT_SPACE_MODULES,
  type ProjectSpaceBridge,
  type ProjectSpaceModuleId,
  type ProjectSpaceTabId,
  type ProjectSpaceViewData,
} from './project-space-model';
import type { ProjectSpaceFocusRequest } from './project-space-focus';
import css from './ProjectSpacePanel.module.css';

export interface ProjectSpacePanelProps {
  readonly bridge: ProjectSpaceBridge;
  readonly contentRevision?: number;
  readonly focusRequest?: ProjectSpaceFocusRequest | null;
  readonly onClose: () => void;
  readonly project: ProjectSummary;
  readonly topInset?: number;
}

type InteractionMode = 'follow' | 'manual' | 'pinned';
type CandidateKind =
  | 'creative-brief'
  | 'plot-structure'
  | 'scene-planning'
  | 'screenplay'
  | 'story-core'
  | 'storyline'
  | 'world-building';
type CandidateAction = 'adopt' | 'reject';
type CandidateReview = {
  readonly candidateId: string;
  readonly projectId: string;
};
type CandidateReviewError = {
  readonly message: string;
  readonly projectId: string;
};

type ViewState =
  | { readonly status: 'loading'; readonly viewKey: string }
  | { readonly data: ProjectSpaceViewData; readonly status: 'ready'; readonly viewKey: string }
  | { readonly message: string; readonly status: 'error'; readonly viewKey: string };

export function ProjectSpacePanel({
  bridge,
  contentRevision = 0,
  focusRequest = null,
  onClose,
  project,
  topInset = 0,
}: ProjectSpacePanelProps) {
  const [moduleId, setModuleId] = useState<ProjectSpaceModuleId>('story');
  const [tabId, setTabId] = useState<ProjectSpaceTabId>('overview');
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('follow');
  const [moduleMenuOpen, setModuleMenuOpen] = useState(false);
  const [activeFocus, setActiveFocus] = useState<ProjectSpaceFocusRequest | null>(null);
  const [pendingFocus, setPendingFocus] = useState<ProjectSpaceFocusRequest | null>(null);
  const [reloadRevision, setReloadRevision] = useState(0);
  const [candidateReview, setCandidateReview] = useState<CandidateReview | null>(null);
  const [reviewError, setReviewError] = useState<CandidateReviewError | null>(null);
  const [viewState, setViewState] = useState<ViewState>({
    status: 'loading',
    viewKey: '',
  });
  const loadSequence = useRef(0);
  const cache = useRef(new Map<string, ProjectSpaceViewData>());
  const reviewingCandidateRef = useRef<string | null>(null);
  const activeProjectId = useRef(project.projectId);
  const lastFollowRevision = useRef(contentRevision);
  const lastSeenFocusRequestByProject = useRef(new Map<string, string>());
  const previousProjectId = useRef(project.projectId);
  const moduleMenu = useRef<HTMLDetailsElement | null>(null);
  const content = useRef<HTMLElement | null>(null);
  const module = getProjectSpaceModule(moduleId);
  const currentTab = module.tabs.find((tab) => tab.id === tabId) ?? module.tabs[0];
  const viewKey = `${project.projectId}:${moduleId}:${tabId}`;

  const applyFocus = useCallback(
    (request: ProjectSpaceFocusRequest): void => {
      const nextViewKey = `${project.projectId}:${request.moduleId}:${request.tabId}`;
      cache.current.delete(nextViewKey);
      setModuleId(request.moduleId);
      setTabId(request.tabId);
      setActiveFocus(request);
      setPendingFocus(null);
      setReloadRevision((current) => current + 1);
    },
    [project.projectId],
  );

  useEffect(() => {
    activeProjectId.current = project.projectId;
    if (previousProjectId.current === project.projectId) return;
    previousProjectId.current = project.projectId;
    cache.current.clear();
    setReviewError(null);
    setModuleId('story');
    setTabId('overview');
    setInteractionMode('follow');
    setActiveFocus(null);
    setPendingFocus(null);
    setReloadRevision((current) => current + 1);
  }, [project.projectId]);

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
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (interactionMode === 'follow') applyFocus(focusRequest);
    else setPendingFocus(focusRequest);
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
    const followedUpdate =
      interactionMode === 'follow' && contentRevision !== lastFollowRevision.current;
    lastFollowRevision.current = contentRevision;
    if (followedUpdate) cache.current.delete(viewKey);
    const sequence = ++loadSequence.current;
    const cached = cache.current.get(viewKey);
    if (cached !== undefined) {
      setViewState({ data: cached, status: 'ready', viewKey });
      return;
    }

    setViewState({ status: 'loading', viewKey });
    void loadProjectSpaceView({ bridge, moduleId, project, tabId })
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
  }, [bridge, contentRevision, interactionMode, moduleId, project, reloadRevision, tabId, viewKey]);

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

  const selectModule = (nextModuleId: ProjectSpaceModuleId): void => {
    setModuleId(nextModuleId);
    setTabId(getDefaultProjectSpaceTab(nextModuleId));
    setActiveFocus(null);
    setInteractionMode((current) => (current === 'pinned' ? current : 'manual'));
    if (moduleMenu.current !== null) moduleMenu.current.open = false;
  };

  const selectTab = (nextTabId: ProjectSpaceTabId): void => {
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
      } else if (kind === 'world-building' || kind === 'storyline') {
        const stageId = kind === 'world-building' ? 'world_building' : 'storyline';
        if (action === 'adopt') {
          const adopt = bridge.narrative.adoptStoryStageAgentCandidate;
          if (adopt === undefined) throw new Error('当前桌面版本不支持采纳人物与故事线。');
          await adopt({ ...input, stageId });
        } else {
          const reject = bridge.narrative.rejectStoryStageAgentCandidate;
          if (reject === undefined) throw new Error('当前桌面版本不支持放弃人物与故事线。');
          await reject({ ...input, stageId });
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
    <aside aria-label={`项目空间：${project.name}`} className={css.root}>
      <header className={css.header} style={{ paddingTop: topInset + 12 }}>
        <div className={css.projectIdentity}>
          <span className={css.projectKicker}>当前项目</span>
          <strong className={css.projectName}>{project.name}</strong>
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
            <span aria-hidden="true" className={css.moduleGlyph}>
              {module.glyph}
            </span>
            <span className={css.moduleSummaryText}>
              <strong>{module.label}</strong>
              <span>{module.description}</span>
            </span>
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
          <ProjectSpaceContent
            data={viewState.data}
            focusTargetKey={activeFocus?.target?.key}
            onReviewCandidate={reviewCandidate}
            reviewInProgress={candidateReview !== null}
            reviewingCandidateId={
              candidateReview?.projectId === project.projectId ? candidateReview.candidateId : null
            }
            tabId={tabId}
          />
        )}
      </section>
    </aside>
  );
}

function ProjectSpaceContent({
  data,
  focusTargetKey,
  onReviewCandidate,
  reviewInProgress,
  reviewingCandidateId,
  tabId,
}: {
  readonly data: ProjectSpaceViewData;
  readonly focusTargetKey?: string | undefined;
  readonly onReviewCandidate: (
    kind: CandidateKind,
    action: CandidateAction,
    candidateId: string,
  ) => Promise<void>;
  readonly reviewInProgress: boolean;
  readonly reviewingCandidateId: string | null;
  readonly tabId: ProjectSpaceTabId;
}) {
  if (data.kind === 'overview') {
    if (data.overview === null) {
      return <EmptyState description="在对话中描述你的故事，AI 建立的正式内容会出现在这里。" />;
    }
    const design = data.overview.currentStoryDesign;
    return (
      <div className={css.stack}>
        <MetricGrid
          items={[
            { label: '故事版本', value: `v${design.version}` },
            { label: '来源', value: String(data.overview.sources.length) },
            { label: '实现', value: String(data.overview.realizations.length) },
          ]}
        />
        <ContentCard eyebrow="故事梗概" title={design.title}>
          <p>{design.logline}</p>
        </ContentCard>
        {design.storyCore !== null && (
          <>
            <ContentCard eyebrow="核心前提" title="这个故事为何成立">
              <p>{design.storyCore.premise}</p>
            </ContentCard>
            <ContentCard eyebrow="核心冲突" title={design.storyCore.dramaticQuestion}>
              <p>{design.storyCore.centralConflict.dilemma}</p>
            </ContentCard>
          </>
        )}
      </div>
    );
  }

  if (data.kind === 'world') {
    if (data.snapshot === null) {
      return <EmptyState description="故事尚未建立人物与世界内容。" />;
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

  if (data.kind === 'plot') {
    return <PlotContent focusTargetKey={focusTargetKey} snapshot={data.snapshot} tabId={tabId} />;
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
    const workspace = data.workspace;
    return (
      <div className={css.stack}>
        <MetricGrid
          items={[
            { label: '面板', value: String(workspace.panelVersions.length) },
            { label: '草稿', value: String(workspace.draftSessions.length) },
            { label: '时间计划', value: String(workspace.timingPlanVersions.length) },
          ]}
        />
        <WorkspaceState state={workspace.state} />
        <IssueList issues={workspace.issues} />
      </div>
    );
  }

  if (data.kind === 'shots') {
    const workspace = data.workspace;
    return (
      <div className={css.stack}>
        <MetricGrid
          items={[
            { label: '镜头方案', value: String(workspace.planVersions.length) },
            { label: '镜头序列', value: String(workspace.sequenceVersions.length) },
            { label: '就绪状态', value: readinessLabel(workspace.freshness.readiness) },
          ]}
        />
        <WorkspaceState state={workspace.state} />
        <IssueList issues={workspace.freshness.issues.map((issue) => issue.message)} />
      </div>
    );
  }

  if (data.kind === 'storyboardRelease' || data.kind === 'productionIssues') {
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
    return <GenerationContent tabId={tabId} workspace={data.workspace} />;
  }

  if (data.kind === 'pending') {
    return (
      <PendingCandidatesContent
        creativeBrief={data.creativeBrief}
        onReviewCandidate={onReviewCandidate}
        plotStructure={data.plotStructure}
        reviewInProgress={reviewInProgress}
        reviewingCandidateId={reviewingCandidateId}
        scenePlanning={data.scenePlanning}
        screenplay={data.screenplay}
        storyCore={data.storyCore}
        storyline={data.storyline}
        worldBuilding={data.worldBuilding}
      />
    );
  }

  if (data.kind === 'artifacts') return <ArtifactContent items={data.items} tabId={tabId} />;
  if (data.kind === 'workflow') return <WorkflowContent workflow={data.workflow} />;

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
  if (tabId === 'storyline') {
    return (
      <div className={css.stack}>
        <MetricGrid
          items={[
            { label: '故事线', value: String(plan.plotThreads.length) },
            { label: '戏剧义务', value: String(plan.dramaticObligations.length) },
            { label: '人物弧', value: String(plan.arcContracts.length) },
          ]}
        />
        {plan.plotThreads.map((thread) => (
          <ContentCard
            eyebrow={plotThreadKindLabel(thread.kind)}
            key={thread.plotThreadId}
            title={thread.title}
          >
            <p>{thread.goal}</p>
            <p className={css.secondaryText}>{thread.conflict}</p>
          </ContentCard>
        ))}
      </div>
    );
  }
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
  onReviewCandidate,
  plotStructure,
  reviewInProgress,
  reviewingCandidateId,
  scenePlanning,
  screenplay,
  storyCore,
  storyline,
  worldBuilding,
}: {
  readonly creativeBrief: CreativeBriefAgentWorkspace;
  readonly onReviewCandidate: (
    kind: CandidateKind,
    action: CandidateAction,
    candidateId: string,
  ) => Promise<void>;
  readonly plotStructure: StoryPlotStageAgentWorkspace;
  readonly reviewInProgress: boolean;
  readonly reviewingCandidateId: string | null;
  readonly scenePlanning: StoryPlotStageAgentWorkspace;
  readonly screenplay: ScreenplayAgentWorkspace;
  readonly storyCore: StoryAgentWorkspace;
  readonly storyline: StoryStageAgentWorkspace;
  readonly worldBuilding: StoryStageAgentWorkspace;
}) {
  const briefCandidate = creativeBrief.latestCandidate;
  const coreCandidate = storyCore.latestCandidate;
  const worldCandidate = worldBuilding.latestCandidate;
  const storylineCandidate = storyline.latestCandidate;
  const plotCandidate = plotStructure.latestCandidate;
  const sceneCandidate = scenePlanning.latestCandidate;
  const screenplayCandidate = screenplay.latestCandidate;
  const hasScreenplayWork = screenplay.generationBatch !== null;
  if (
    briefCandidate?.status !== 'pending' &&
    coreCandidate?.status !== 'pending' &&
    worldCandidate?.status !== 'pending' &&
    storylineCandidate?.status !== 'pending' &&
    plotCandidate?.status !== 'pending' &&
    sceneCandidate?.status !== 'pending' &&
    screenplayCandidate?.status !== 'pending' &&
    creativeBrief.activeRun === null &&
    storyCore.activeRun === null &&
    worldBuilding.activeRun === null &&
    storyline.activeRun === null &&
    plotStructure.activeRun === null &&
    scenePlanning.activeRun === null &&
    screenplay.activeRun === null &&
    !hasScreenplayWork
  ) {
    return <EmptyState description="在中间对话中让 AI 开始创作，生成的候选会集中出现在这里。" />;
  }

  return (
    <div className={css.stack}>
      <div className={css.reviewNotice}>
        <strong>AI 候选不会自动覆盖正式故事</strong>
        <span>先查看内容，再明确采纳或放弃。采纳后才会写入项目事实。</span>
      </div>
      <CandidateRunState label="创作设定" workspace={creativeBrief} />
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
          reviewing={reviewingCandidateId === briefCandidate.candidateId}
          status={briefCandidate.status}
          summary={briefCandidate.content.summary}
          title={briefCandidate.content.creativeSetting?.workingTitle ?? '待确认的创作方向'}
        />
      )}
      <CandidateRunState label="故事核心" workspace={storyCore} />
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
          reviewing={reviewingCandidateId === coreCandidate.candidateId}
          status={coreCandidate.status}
          summary={coreCandidate.content.logline}
          title={coreCandidate.content.title}
        />
      )}
      <CandidateRunState label="人物与世界" workspace={worldBuilding} />
      {worldCandidate?.status === 'pending' &&
        worldCandidate.content.stageId === 'world_building' && (
          <CandidateReviewCard
            candidateId={worldCandidate.candidateId}
            details={[
              `新增 ${worldCandidate.content.entities.length} 项 · 修订 ${worldCandidate.content.entityRevisions.length} 项 · 关系与事实 ${worldCandidate.content.assertions.length + worldCandidate.content.assertionEnds.length} 项`,
            ]}
            eyebrow="人物与世界候选"
            kind="world-building"
            onReviewCandidate={onReviewCandidate}
            openQuestions={worldCandidate.content.openQuestions}
            readiness={worldBuilding.reviewReadiness.state}
            reviewDisabled={reviewInProgress}
            reviewing={reviewingCandidateId === worldCandidate.candidateId}
            status={worldCandidate.status}
            summary={worldCandidate.content.summary}
            title="人物、地点与世界规则"
          />
        )}
      <CandidateRunState label="故事线" workspace={storyline} />
      {storylineCandidate?.status === 'pending' &&
        storylineCandidate.content.stageId === 'storyline' && (
          <CandidateReviewCard
            candidateId={storylineCandidate.candidateId}
            details={[
              `新增故事事件 ${storylineCandidate.content.events.length} 项 · 修订 ${storylineCandidate.content.eventRevisions.length} 项`,
            ]}
            eyebrow="故事线候选"
            kind="storyline"
            onReviewCandidate={onReviewCandidate}
            openQuestions={storylineCandidate.content.openQuestions}
            readiness={storyline.reviewReadiness.state}
            reviewDisabled={reviewInProgress}
            reviewing={reviewingCandidateId === storylineCandidate.candidateId}
            status={storylineCandidate.status}
            summary={storylineCandidate.content.summary}
            title="事件因果与人物推进"
          />
        )}
      <CandidateRunState label="剧情结构" workspace={plotStructure} />
      {plotCandidate?.status === 'pending' && (
        <StoryPlotCandidateCard
          candidate={plotCandidate}
          kind="plot-structure"
          onReviewCandidate={onReviewCandidate}
          readiness={plotStructure.reviewReadiness.state}
          reviewDisabled={reviewInProgress}
          reviewing={reviewingCandidateId === plotCandidate.candidateId}
        />
      )}
      <CandidateRunState label="场景规划" workspace={scenePlanning} />
      {sceneCandidate?.status === 'pending' &&
        sceneCandidate.content.stageId === 'scene_planning' && (
          <StoryPlotCandidateCard
            candidate={sceneCandidate}
            kind="scene-planning"
            onReviewCandidate={onReviewCandidate}
            readiness={scenePlanning.reviewReadiness.state}
            reviewDisabled={reviewInProgress}
            reviewing={reviewingCandidateId === sceneCandidate.candidateId}
          />
        )}
      <CandidateRunState label="分集剧本" workspace={screenplay} />
      {screenplayCandidate?.status === 'pending' && (
        <ScreenplayCandidateCard
          candidate={screenplayCandidate}
          episodes={screenplay.episodes}
          onReviewCandidate={onReviewCandidate}
          readiness={screenplay.reviewReadiness.state}
          reviewDisabled={reviewInProgress}
          reviewing={reviewingCandidateId === screenplayCandidate.candidateId}
        />
      )}
      {hasScreenplayWork && (
        <div className={css.pendingSection}>
          <span>剧本生成</span>
          <GenerationContent tabId="pending" workspace={screenplay} />
        </div>
      )}
    </div>
  );
}

function StoryPlotCandidateCard({
  candidate,
  kind,
  onReviewCandidate,
  readiness,
  reviewDisabled,
  reviewing,
}: {
  readonly candidate: NonNullable<StoryPlotStageAgentWorkspace['latestCandidate']>;
  readonly kind: 'plot-structure' | 'scene-planning';
  readonly onReviewCandidate: (
    kind: CandidateKind,
    action: CandidateAction,
    candidateId: string,
  ) => Promise<void>;
  readonly readiness: StoryPlotStageAgentWorkspace['reviewReadiness']['state'];
  readonly reviewDisabled: boolean;
  readonly reviewing: boolean;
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
        reviewing={reviewing}
        status={candidate.status}
        summary={proposal.summary}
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
      reviewing={reviewing}
      status={candidate.status}
      summary={proposal.summary}
      title="分集结构与剧情推进"
    />
  );
}

function ScreenplayCandidateCard({
  candidate,
  episodes,
  onReviewCandidate,
  readiness,
  reviewDisabled,
  reviewing,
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
      reviewing={reviewing}
      status={candidate.status}
      summary={candidate.content.summary}
      title={
        episode === undefined ? script.title : `第 ${episode.episodeNumber} 集 · ${episode.title}`
      }
    />
  );
}

function CandidateRunState({
  label,
  workspace,
}: {
  readonly label: string;
  readonly workspace:
    | CreativeBriefAgentWorkspace
    | ScreenplayAgentWorkspace
    | StoryAgentWorkspace
    | StoryPlotStageAgentWorkspace
    | StoryStageAgentWorkspace;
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
    return (
      <div className={css.runState} data-status="failed" role="alert">
        <div>
          <strong>{label}生成失败</strong>
          <small>{run.errorCode ?? '请回到对话中重试。'}</small>
        </div>
      </div>
    );
  }
  return null;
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
      {openQuestions.length > 0 && (
        <div className={css.openQuestions}>
          <strong>还需要你决定</strong>
          {openQuestions.slice(0, 4).map((question) => (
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
    data.worldBuilding.activeRun,
    data.storyline.activeRun,
    data.plotStructure.activeRun,
    data.scenePlanning.activeRun,
    data.screenplay.activeRun,
  ].some((run) => run?.status === 'prepared' || run?.status === 'running');
  return (
    hasActiveRun ||
    data.screenplay.generationBatch?.entries.some(
      (entry) => entry.status === 'queued' || entry.status === 'running',
    ) === true
  );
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

function GenerationContent({
  tabId,
  workspace,
}: {
  readonly tabId: ProjectSpaceTabId;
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

function WorkflowContent({ workflow }: { readonly workflow: StoryDevelopmentWorkflow }) {
  return (
    <div className={css.stack}>
      <div className={css.progressCard}>
        <div className={css.progressCopy}>
          <span>整体进度</span>
          <strong>
            {workflow.progress.completed}/{workflow.progress.total}
          </strong>
        </div>
        <div className={css.progressTrack}>
          <span
            style={{ width: `${(workflow.progress.completed / workflow.progress.total) * 100}%` }}
          />
        </div>
      </div>
      {workflow.stages.map((stage, index) => (
        <ContentCard
          eyebrow={`步骤 ${index + 1} · ${readinessLabel(stage.readiness)}`}
          key={stage.stageId}
          title={stage.label}
        >
          <p>{stage.description}</p>
        </ContentCard>
      ))}
    </div>
  );
}

function WorkspaceState({ state }: { readonly state: string }) {
  if (state === 'ready' || state === 'released') {
    return <ContentCard eyebrow="当前状态" title={workspaceStateLabel(state)} />;
  }
  return <EmptyState description={workspaceStateDescription(state)} />;
}

function IssueList({ issues }: { readonly issues: readonly string[] }) {
  if (issues.length === 0) return null;
  return (
    <div className={css.issueList}>
      <strong>需要关注</strong>
      {issues.slice(0, 12).map((issue) => (
        <p key={issue}>{issue}</p>
      ))}
    </div>
  );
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

function plotThreadKindLabel(kind: string): string {
  const labels: Readonly<Record<string, string>> = {
    antagonist: '对抗线',
    mystery: '悬念线',
    primary: '主线',
    relationship: '关系线',
    secondary: '副线',
  };
  return labels[kind] ?? '故事线';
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

function formatBytes(bytes: number): string {
  if (bytes < 1_024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}
