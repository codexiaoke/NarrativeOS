import {
  Boxes,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock3,
  GitBranch,
  LayoutGrid,
  ListTree,
  Network,
  RefreshCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Tags,
  Workflow,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import type {
  CreativeBriefAgentWorkspace,
  CreativeClassificationSnapshot,
  NarrativeClassificationScopeSnapshot,
  NarrativeMode,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryDevelopmentWorkflow,
  StoryWorkflowStageId,
  StoryAssertion,
  StoryEntityVersion,
  StoryEventVersion,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import { StoryAgentPanel } from './story-agent-panel';
import { StoryStageAgentPanel } from './story-stage-agent-panel';
import { StoryPlotStageAgentPanel } from './story-plot-stage-agent-panel';
import { StoryFinalizationPanel } from './story-finalization-panel';
import { CreativeBriefAgentPanel } from './creative-brief-agent-panel';
import { CreativeBriefClassificationEditor } from './creative-brief-classification-editor';

interface StoryWorkspaceProps {
  readonly projectId: string;
}

type LoadPhase = 'error' | 'initializing' | 'loading' | 'ready';
type StoryStage = StoryWorkflowStageId;
type StoryView = 'board' | 'editor' | 'graph' | 'timeline';
type CreativeBriefSection = 'canon' | 'classification' | 'mode' | 'ontology';

const stages: readonly {
  readonly description: string;
  readonly id: StoryStage;
  readonly label: string;
}[] = [
  { description: '模式、目标正典与本体基线', id: 'creative_brief', label: '创作设定' },
  { description: '标题、梗概与创作边界', id: 'story_core', label: '故事核心' },
  { description: '人物、地点、组织与规则', id: 'world_building', label: '人物与世界' },
  { description: '事件、关系与状态变化', id: 'storyline', label: '故事线' },
  { description: '主线、支线、义务与弧光', id: 'plot_structure', label: '剧情结构' },
  { description: '场景合同与节拍规划', id: 'scene_planning', label: '场景规划' },
  { description: '事实、因果、弧光与覆盖检查', id: 'validation', label: '验证锁定' },
  { description: '冻结输入并进入剧本工作台', id: 'script_handoff', label: '剧本交接' },
];

const views: readonly { readonly id: StoryView; readonly label: string }[] = [
  { id: 'editor', label: '编辑' },
  { id: 'graph', label: '图谱' },
  { id: 'timeline', label: '时间线' },
  { id: 'board', label: '剧情板' },
];

const entityTypeLabels: Readonly<Record<StoryEntityVersion['entityTypeId'], string>> = {
  'nos.core.character': '角色',
  'nos.core.concept': '概念',
  'nos.core.location': '地点',
  'nos.core.organization': '组织',
  'nos.core.prop': '道具',
  'nos.core.world_rule': '世界规则',
};

const eventTypeLabels: Readonly<Record<StoryEventVersion['eventType'], string>> = {
  action: '行动',
  decision: '决定',
  death: '死亡',
  deception: '欺骗',
  discovery: '发现',
  injury: '受伤',
  movement: '移动',
  relationship_change: '关系变化',
  revelation: '揭示',
  rule_effect: '规则生效',
  transfer: '转移',
};

export function StoryWorkspace({ projectId }: StoryWorkspaceProps) {
  const [phase, setPhase] = useState<LoadPhase>('loading');
  const [overview, setOverview] = useState<NarrativeOverview | null>(null);
  const [worldState, setWorldState] = useState<WorldStateSnapshot | null>(null);
  const [plotPlan, setPlotPlan] = useState<PlotPlanSnapshot | null>(null);
  const [workflow, setWorkflow] = useState<StoryDevelopmentWorkflow | null>(null);
  const [classification, setClassification] = useState<CreativeClassificationSnapshot | null>(null);
  const [ontology, setOntology] = useState<NarrativeOntologySnapshot | null>(null);
  const [briefAgentWorkspace, setBriefAgentWorkspace] = useState<CreativeBriefAgentWorkspace>({
    activeRun: null,
    latestCandidate: null,
    messages: [],
  });
  const [briefSection, setBriefSection] = useState<CreativeBriefSection>('classification');
  const [briefReviewBusy, setBriefReviewBusy] = useState(false);
  const [stage, setStage] = useState<StoryStage>('creative_brief');
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [view, setView] = useState<StoryView>('editor');
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<NarrativeMode>('original');
  const [title, setTitle] = useState('');
  const [logline, setLogline] = useState('');

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    setOverview(null);
    setWorldState(null);
    setPlotPlan(null);
    setWorkflow(null);
    setClassification(null);
    setOntology(null);
    setWorkflowError(null);
    try {
      const [nextOverview, nextWorkflow, nextClassification, nextOntology, nextBriefWorkspace] =
        await Promise.all([
          window.narrativeOS.narrative.getOverview(projectId),
          window.narrativeOS.narrative.getStoryWorkflow(projectId),
          window.narrativeOS.creativeClassification.getSnapshot(projectId),
          window.narrativeOS.narrative.getOntology(projectId),
          window.narrativeOS.narrative.getCreativeBriefAgentWorkspace(projectId),
        ]);
      setOverview(nextOverview);
      setWorkflow(nextWorkflow);
      setClassification(nextClassification);
      setOntology(nextOntology);
      setBriefAgentWorkspace(nextBriefWorkspace);
      setStage(nextWorkflow.activeStageId);
      if (nextOverview !== null) {
        const baseline = nextOverview.currentStoryBaseline;
        const [nextWorldState, nextPlotPlan] = await Promise.all([
          window.narrativeOS.narrative.getWorldState({
            branchId: baseline.mainBranchId,
            canonScopeId: baseline.canonScopeId,
            entityIds: [],
            projectId,
            realityFrameId: baseline.mainRealityFrameId,
            reviewScope: 'accepted',
            storyBaselineId: baseline.storyBaselineId,
            worldOrdinal: 2_147_483_647,
          }),
          window.narrativeOS.narrative.getPlotPlan({ plotPlanVersionId: null, projectId }),
        ]);
        setWorldState(nextWorldState);
        setPlotPlan(nextPlotPlan);
      }
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, [projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const entities = useMemo(() => worldState?.entities ?? [], [worldState]);
  const events = useMemo(() => worldState?.events ?? [], [worldState]);
  const relations = useMemo(
    () => worldState?.assertions.filter(isRelationAssertion) ?? [],
    [worldState],
  );
  const currentPlot = plotPlan?.currentVersion ?? null;
  const query = search.trim().toLocaleLowerCase('zh-CN');
  const filteredEntities = useMemo(
    () =>
      query.length === 0
        ? entities
        : entities.filter(
            (entity) =>
              entity.displayName.toLocaleLowerCase('zh-CN').includes(query) ||
              entity.description.toLocaleLowerCase('zh-CN').includes(query),
          ),
    [entities, query],
  );
  const filteredEvents = useMemo(
    () =>
      query.length === 0
        ? events
        : events.filter((event) => event.title.toLocaleLowerCase('zh-CN').includes(query)),
    [events, query],
  );

  async function initialize(event: FormEvent): Promise<void> {
    event.preventDefault();
    setPhase('initializing');
    try {
      await window.narrativeOS.narrative.initialize({
        idempotencyKey: crypto.randomUUID(),
        logline,
        mode,
        projectId,
        title,
      });
      await load();
    } catch {
      setPhase('error');
    }
  }

  async function activateStage(nextStage: StoryStage): Promise<void> {
    if (workflow === null || nextStage === workflow.activeStageId || workflowBusy) return;
    setWorkflowBusy(true);
    setWorkflowError(null);
    try {
      const next = await window.narrativeOS.narrative.activateStoryWorkflowStage({
        expectedWorkflowVersion: workflow.version,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        stageId: nextStage,
      });
      setWorkflow(next);
      setStage(next.activeStageId);
      if (next.activeStageId === 'creative_brief') setView('editor');
    } catch {
      setWorkflowError('阶段切换失败，请刷新当前工作流后重试。');
    } finally {
      setWorkflowBusy(false);
    }
  }

  async function completeStage(): Promise<void> {
    if (workflow === null || workflowBusy) return;
    setWorkflowBusy(true);
    setWorkflowError(null);
    try {
      let next = await window.narrativeOS.narrative.completeStoryWorkflowStage({
        expectedWorkflowVersion: workflow.version,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: `用户在故事工作台确认“${stageLabel(stage)}”阶段产物与门禁。`,
        stageId: stage,
      });
      if (stage === 'creative_brief') {
        next = await window.narrativeOS.narrative.activateStoryWorkflowStage({
          expectedWorkflowVersion: next.version,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          stageId: 'story_core',
        });
        setView('editor');
      }
      setWorkflow(next);
      setStage(next.activeStageId);
    } catch {
      setWorkflowError('当前阶段尚未满足完成条件，请先处理左侧的必要项。');
    } finally {
      setWorkflowBusy(false);
    }
  }

  async function reviewBriefCandidate(action: 'adopt' | 'reject'): Promise<void> {
    const candidate = briefAgentWorkspace.latestCandidate;
    if (candidate === null || candidate.status !== 'pending') return;
    setBriefReviewBusy(true);
    setWorkflowError(null);
    try {
      if (action === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptCreativeBriefAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
        });
        setBriefAgentWorkspace(result.workspace);
        await load();
      } else {
        setBriefAgentWorkspace(
          await window.narrativeOS.narrative.rejectCreativeBriefAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
          }),
        );
      }
    } catch {
      setWorkflowError(
        action === 'adopt' ? '采用失败：目标分类版本可能已经变化。' : '拒绝候选失败。',
      );
    } finally {
      setBriefReviewBusy(false);
    }
  }

  if (phase === 'loading') {
    return (
      <section className="story-workspace story-workspace--state" aria-live="polite">
        <span className="project-state-panel__spinner" aria-hidden="true" />
        <strong>正在打开故事工作台</strong>
        <p>读取故事基线、知识图谱和剧情结构。</p>
      </section>
    );
  }

  const visibleTitle =
    phase === 'error' ? '读取失败' : (overview?.currentStoryDesign.title ?? '尚未建立');

  const selectedWorkflowStage = workflow?.stages.find((item) => item.stageId === stage) ?? null;
  const canComplete =
    selectedWorkflowStage !== null &&
    selectedWorkflowStage.isActive &&
    selectedWorkflowStage.readiness !== 'blocked' &&
    selectedWorkflowStage.readiness !== 'complete';

  return (
    <section className="story-workspace" aria-labelledby="story-workspace-title">
      <header className="story-toolbar">
        <div className="story-toolbar__title">
          <span>故事</span>
          <strong id="story-workspace-title">{visibleTitle}</strong>
          <small>
            {phase === 'error'
              ? '可以重新加载'
              : overview === null
                ? '等待建立故事基线'
                : `${overview.mode === 'adaptation' ? '改编' : '原创'} · 基线 v${overview.currentStoryBaseline.version}`}
          </small>
        </div>
        <div className="story-toolbar__actions">
          <button
            className="primary-button"
            disabled={!canComplete || workflowBusy}
            onClick={() => void completeStage()}
            title={
              canComplete
                ? stage === 'creative_brief'
                  ? '确认当前正式设定并进入故事核心'
                  : '确认当前正式产物，完成后不会自动推进下一阶段'
                : '请先满足本阶段必要条件'
            }
            type="button"
          >
            {workflowBusy
              ? '处理中'
              : stage === 'creative_brief'
                ? '确认设定并进入故事核心'
                : `确认完成「${stageLabel(stage)}」`}
          </button>
        </div>
      </header>

      <nav className="story-stage-nav" aria-label="故事创作阶段">
        {(workflow?.stages ?? []).map((item, index) => (
          <button
            aria-current={stage === item.stageId ? 'step' : undefined}
            aria-label={`${item.label}，${readinessLabel(item.readiness)}`}
            className={`${stage === item.stageId ? 'is-active ' : ''}is-${item.readiness}`}
            disabled={workflowBusy}
            key={item.stageId}
            onClick={() => void activateStage(item.stageId)}
            type="button"
          >
            <span>
              {item.readiness === 'complete' ? (
                <Check aria-hidden="true" size={12} />
              ) : (
                String(index + 1).padStart(2, '0')
              )}
            </span>
            <strong>{item.label}</strong>
            <i aria-hidden="true" />
          </button>
        ))}
      </nav>

      <div className="story-layout">
        <aside className="story-outline" aria-label="故事内容导航">
          <header>
            <div>
              <strong>{selectedWorkflowStage?.label ?? stageLabel(stage)}</strong>
              <small>{selectedWorkflowStage?.description ?? stageDescription(stage)}</small>
            </div>
            {stage === 'creative_brief' ? null : (
              <button disabled title="基础布局阶段尚未接入新建操作" type="button">
                ＋
              </button>
            )}
          </header>
          {stage === 'creative_brief' ? null : (
            <label className="story-search">
              <Search aria-hidden="true" size={14} />
              <span className="visually-hidden">搜索故事内容</span>
              <input
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索当前阶段"
                type="search"
                value={search}
              />
            </label>
          )}
          <div className="story-outline-scroll">
            <StoryStageRequirements stage={selectedWorkflowStage} />
            <StoryOutlineContent
              briefSection={briefSection}
              entities={filteredEntities}
              events={filteredEvents}
              classification={classification}
              onBriefSectionChange={setBriefSection}
              overview={overview}
              plotPlan={plotPlan}
              stage={stage}
            />
          </div>
        </aside>

        <main className="story-canvas" aria-label="故事创作画布">
          <div className="story-canvas__toolbar">
            {stage === 'creative_brief' ? (
              <strong>创作设定 · {briefSectionLabel(briefSection)}</strong>
            ) : (
              <div className="story-view-switcher" aria-label="故事视图" role="tablist">
                {views.map((item) => (
                  <button
                    aria-selected={view === item.id}
                    key={item.id}
                    onClick={() => setView(item.id)}
                    role="tab"
                    type="button"
                  >
                    <ViewIcon view={item.id} />
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            <span>
              {overview === null
                ? '尚无正式故事数据'
                : stage === 'creative_brief'
                  ? `目标正典 · ${targetClassificationVersionLabel(classification)}`
                  : `Target Canon · ${overview.targetCanon.label}`}
            </span>
          </div>

          <div className="story-canvas__body">
            {phase === 'error' ? (
              <StoryError onRetry={() => void load()} />
            ) : overview === null && view === 'editor' ? (
              <StoryInitializer
                initializing={phase === 'initializing'}
                logline={logline}
                mode={mode}
                onLoglineChange={setLogline}
                onModeChange={setMode}
                onSubmit={initialize}
                onTitleChange={setTitle}
                title={title}
              />
            ) : view === 'graph' ? (
              <StoryGraph entities={entities} events={events} relations={relations} />
            ) : view === 'timeline' ? (
              <StoryTimeline events={events} plotPlan={plotPlan} />
            ) : view === 'board' ? (
              <StoryBoard plotPlan={plotPlan} />
            ) : (
              <StoryEditor
                briefAgentWorkspace={briefAgentWorkspace}
                briefReviewBusy={briefReviewBusy}
                briefSection={briefSection}
                classification={classification}
                entities={entities}
                events={events}
                onBriefCandidateReview={reviewBriefCandidate}
                onClassificationSaved={load}
                ontology={ontology}
                overview={overview}
                plotPlan={plotPlan}
                projectId={projectId}
                stage={stage}
                worldState={worldState}
              />
            )}
          </div>
        </main>

        <aside className="story-assistant" aria-label="故事创作辅助">
          <div className="story-assistant__content">
            <StoryAssistantContent
              briefAgentWorkspace={briefAgentWorkspace}
              cloudAllowed={classification?.delivery.privacy !== 'local-only'}
              onBriefAgentWorkspaceChange={setBriefAgentWorkspace}
              onAdopted={load}
              overview={overview}
              plotPlan={plotPlan}
              projectId={projectId}
              stage={selectedWorkflowStage}
            />
          </div>
        </aside>
      </div>

      <footer className="story-statusbar">
        <span>
          {workflow === null
            ? '工作流未加载'
            : `故事流程 ${workflow.progress.completed}/${workflow.progress.total}`}
        </span>
        <span>Story Graph · {entities.length} 实体</span>
        <span>{events.length} 事件</span>
        <span>{relations.length} 关系</span>
        <span>
          {workflowError ??
            (currentPlot === null ? '剧情计划未建立' : `剧情计划 v${currentPlot.version}`)}
        </span>
      </footer>
    </section>
  );
}

function StoryStageRequirements({
  stage,
}: {
  readonly stage: StoryDevelopmentWorkflow['stages'][number] | null;
}) {
  if (stage === null) return null;
  return (
    <section className="story-stage-requirements" aria-label="当前阶段门禁">
      <header>
        <span className={`is-${stage.readiness}`}>{readinessLabel(stage.readiness)}</span>
        {stage.staleReason === null ? null : <small>{stage.staleReason}</small>}
      </header>
      {stage.requirements.map((requirement) => (
        <div
          className={requirement.satisfied ? 'is-satisfied' : undefined}
          key={requirement.requirementId}
        >
          <span>{requirement.satisfied ? <Check size={12} /> : '·'}</span>
          <span>
            <strong>{requirement.label}</strong>
            <small>
              {requirement.kind === 'hard' ? '必要' : '建议'} · {requirement.message}
            </small>
          </span>
        </div>
      ))}
    </section>
  );
}

function StoryOutlineContent({
  briefSection,
  classification,
  entities,
  events,
  onBriefSectionChange,
  overview,
  plotPlan,
  stage,
}: {
  readonly briefSection: CreativeBriefSection;
  readonly classification: CreativeClassificationSnapshot | null;
  readonly entities: readonly StoryEntityVersion[];
  readonly events: readonly StoryEventVersion[];
  readonly onBriefSectionChange: (section: CreativeBriefSection) => void;
  readonly overview: NarrativeOverview | null;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly stage: StoryStage;
}) {
  if (stage === 'creative_brief') {
    const targetClassification = targetClassificationScope(classification)?.currentClassification;
    const items: readonly {
      readonly id: CreativeBriefSection;
      readonly label: string;
      readonly meta: string;
    }[] = [
      {
        id: 'mode',
        label: '创作模式',
        meta: overview?.mode === 'adaptation' ? '改编' : '原创',
      },
      {
        id: 'canon',
        label: '正典边界',
        meta: overview?.mode === 'adaptation' ? '来源 / 目标隔离' : '目标正典',
      },
      {
        id: 'classification',
        label: '故事分类',
        meta:
          targetClassification === null || targetClassification === undefined
            ? '待确认'
            : `正式 v${targetClassification.version}`,
      },
      {
        id: 'ontology',
        label: '本体约束',
        meta: overview?.currentStoryBaseline.ontologyVersionKey ?? '等待初始化',
      },
    ];
    return (
      <div className="story-outline-list">
        {items.map((item, index) => (
          <button
            aria-current={briefSection === item.id ? 'page' : undefined}
            className={briefSection === item.id ? 'is-selected' : undefined}
            key={item.id}
            onClick={() => onBriefSectionChange(item.id)}
            type="button"
          >
            <span>{String(index + 1).padStart(2, '0')}</span>
            <span>
              <strong>{item.label}</strong>
              <small>{item.meta}</small>
            </span>
          </button>
        ))}
      </div>
    );
  }
  if (stage === 'story_core') {
    return (
      <div className="story-outline-list">
        <button className="is-selected" type="button">
          <span>01</span>
          <strong>一句话故事</strong>
        </button>
        <button disabled type="button">
          <span>02</span>
          <strong>主题与创作承诺</strong>
        </button>
        <button disabled type="button">
          <span>03</span>
          <strong>{overview?.mode === 'adaptation' ? '改编边界' : '正典边界'}</strong>
        </button>
      </div>
    );
  }
  if (stage === 'world_building') {
    return (
      <OutlineItems
        empty="尚无人物或世界实体"
        items={entities.map((item) => ({
          id: item.storyEntityId,
          label: item.displayName,
          meta: entityTypeLabels[item.entityTypeId],
        }))}
      />
    );
  }
  if (stage === 'storyline') {
    return (
      <OutlineItems
        empty="尚无故事事件"
        items={events.map((item) => ({
          id: item.storyEventId,
          label: item.title,
          meta: `世界序位 ${item.worldRange.startOrdinal}`,
        }))}
      />
    );
  }
  if (stage === 'plot_structure') {
    return (
      <OutlineItems
        empty="尚无剧情结构"
        items={(plotPlan?.currentVersion?.plotThreads ?? []).map((item) => ({
          id: item.plotThreadId,
          label: item.title,
          meta: item.kind === 'primary' ? '主线' : '支线',
        }))}
      />
    );
  }
  return (
    <OutlineItems
      empty="尚无场景规划"
      items={(plotPlan?.currentVersion?.sceneContracts ?? []).map((item, index) => ({
        id: item.sceneContractId,
        label: item.title,
        meta: `场景 ${String(index + 1).padStart(2, '0')}`,
      }))}
    />
  );
}

function OutlineItems({
  empty,
  items,
}: {
  readonly empty: string;
  readonly items: readonly { readonly id: string; readonly label: string; readonly meta: string }[];
}) {
  if (items.length === 0) return <p className="story-outline-empty">{empty}</p>;
  return (
    <div className="story-outline-list">
      {items.map((item, index) => (
        <button className={index === 0 ? 'is-selected' : undefined} key={item.id} type="button">
          <span>{String(index + 1).padStart(2, '0')}</span>
          <span>
            <strong>{item.label}</strong>
            <small>{item.meta}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

function StoryInitializer({
  initializing,
  logline,
  mode,
  onLoglineChange,
  onModeChange,
  onSubmit,
  onTitleChange,
  title,
}: {
  readonly initializing: boolean;
  readonly logline: string;
  readonly mode: NarrativeMode;
  readonly onLoglineChange: (value: string) => void;
  readonly onModeChange: (value: NarrativeMode) => void;
  readonly onSubmit: (event: FormEvent) => Promise<void>;
  readonly onTitleChange: (value: string) => void;
  readonly title: string;
}) {
  return (
    <form className="story-initializer" onSubmit={(event) => void onSubmit(event)}>
      <span className="story-initializer__icon">
        <Sparkles aria-hidden="true" size={20} />
      </span>
      <div>
        <small>从这里开始</small>
        <h2>先写下这个故事最重要的一句话</h2>
        <p>建立故事基线后，人物、世界、事件和剧情结构会围绕同一套正典继续生长。</p>
      </div>
      <div className="story-mode" aria-label="创作模式">
        <button
          aria-pressed={mode === 'original'}
          onClick={() => onModeChange('original')}
          type="button"
        >
          <strong>原创故事</strong>
          <small>从目标正典开始</small>
        </button>
        <button
          aria-pressed={mode === 'adaptation'}
          onClick={() => onModeChange('adaptation')}
          type="button"
        >
          <strong>改编故事</strong>
          <small>保留独立来源正典</small>
        </button>
      </div>
      <label>
        <span>故事标题</span>
        <input
          maxLength={120}
          onChange={(event) => onTitleChange(event.target.value)}
          placeholder="给这个故事一个工作标题"
          required
          value={title}
        />
      </label>
      <label>
        <span>一句话故事</span>
        <textarea
          maxLength={500}
          onChange={(event) => onLoglineChange(event.target.value)}
          placeholder="谁，为了什么，面对什么阻力，最终必须做出什么选择？"
          required
          value={logline}
        />
      </label>
      <button className="primary-button" disabled={initializing} type="submit">
        {initializing ? '建立中' : '建立故事基线'}
      </button>
    </form>
  );
}

function StoryEditor({
  briefAgentWorkspace,
  briefReviewBusy,
  briefSection,
  classification,
  entities,
  events,
  onBriefCandidateReview,
  onClassificationSaved,
  ontology,
  overview,
  plotPlan,
  projectId,
  stage,
  worldState,
}: {
  readonly briefAgentWorkspace: CreativeBriefAgentWorkspace;
  readonly briefReviewBusy: boolean;
  readonly briefSection: CreativeBriefSection;
  readonly classification: CreativeClassificationSnapshot | null;
  readonly entities: readonly StoryEntityVersion[];
  readonly events: readonly StoryEventVersion[];
  readonly onBriefCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onClassificationSaved: () => Promise<void>;
  readonly ontology: NarrativeOntologySnapshot | null;
  readonly overview: NarrativeOverview | null;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly projectId: string;
  readonly stage: StoryStage;
  readonly worldState: WorldStateSnapshot | null;
}) {
  if (overview === null)
    return (
      <StoryEmpty
        icon={<Sparkles size={24} />}
        title="尚未建立故事基线"
        text="切回编辑视图，从标题和一句话故事开始。"
      />
    );
  if (stage === 'creative_brief') {
    return (
      <CreativeBriefCanvas
        agentWorkspace={briefAgentWorkspace}
        classification={classification}
        onCandidateReview={onBriefCandidateReview}
        onClassificationSaved={onClassificationSaved}
        ontology={ontology}
        overview={overview}
        projectId={projectId}
        reviewBusy={briefReviewBusy}
        section={briefSection}
      />
    );
  }
  if (stage === 'story_core') {
    return (
      <article className="story-document">
        <header>
          <small>STORY PREMISE</small>
          <h2>{overview.currentStoryDesign.title}</h2>
          <p>{overview.currentStoryDesign.logline}</p>
        </header>
        <section>
          <h3>创作边界</h3>
          <div className="story-boundary-note">
            <ShieldCheck aria-hidden="true" size={18} />
            <span>
              <strong>
                {overview.mode === 'adaptation' ? '来源与改编目标保持隔离' : '故事事实归属目标正典'}
              </strong>
              <small>
                {overview.mode === 'adaptation'
                  ? '导入的原作不会覆盖目标故事信息。'
                  : '正文、剧本和生成结果不会自动写入 Story Bible。'}
              </small>
            </span>
          </div>
        </section>
        <footer>
          <span>设计 v{overview.currentStoryDesign.version}</span>
          <span>基线 v{overview.currentStoryBaseline.version}</span>
        </footer>
      </article>
    );
  }
  if (stage === 'world_building') {
    return entities.length === 0 ? (
      <StoryEmpty
        icon={<Boxes size={24} />}
        title="还没有人物与世界"
        text="人物、地点、组织、道具和世界规则会在这里共同组成 Story Bible。"
      />
    ) : (
      <section className="story-card-grid">
        {entities.map((entity) => (
          <article key={entity.storyEntityId}>
            <small>{entityTypeLabels[entity.entityTypeId]}</small>
            <h3>{entity.displayName}</h3>
            <p>{entity.description || '尚未补充说明。'}</p>
          </article>
        ))}
      </section>
    );
  }
  if (stage === 'storyline') {
    return events.length === 0 ? (
      <StoryEmpty
        icon={<GitBranch size={24} />}
        title="还没有故事事件"
        text="事件记录发生了什么；时间线负责展示它们何时发生、何时被观众知道。"
      />
    ) : (
      <StoryTimeline events={events} plotPlan={plotPlan} />
    );
  }
  if (stage === 'plot_structure') {
    const plot = plotPlan?.currentVersion;
    return plot === undefined || plot === null ? (
      <StoryEmpty
        icon={<ListTree size={24} />}
        title="还没有剧情结构"
        text="先完成故事事实，再把主线、人物弧光和戏剧义务组织成剧情计划。"
      />
    ) : (
      <article className="story-document">
        <header>
          <small>PLOT PLAN · v{plot.version}</small>
          <h2>{plot.themeStatement}</h2>
          <p>
            {plot.plotThreads.length} 条故事线 · {plot.dramaticObligations.length} 个戏剧义务 ·{' '}
            {plot.arcContracts.length} 条弧光
          </p>
        </header>
        <section className="story-thread-list">
          {plot.plotThreads.map((thread) => (
            <article key={thread.plotThreadId}>
              <small>
                {thread.kind === 'primary' ? '主线' : '支线'} · {thread.phase}
              </small>
              <h3>{thread.title}</h3>
              <p>{thread.goal}</p>
              <span>{thread.conflict}</span>
            </article>
          ))}
        </section>
      </article>
    );
  }
  if (stage === 'scene_planning') return <StoryBoard plotPlan={plotPlan} />;
  if (stage === 'validation') {
    return <StoryValidation overview={overview} plotPlan={plotPlan} worldState={worldState} />;
  }
  return (
    <article className="story-document story-handoff">
      <header>
        <small>SCRIPT HANDOFF</small>
        <h2>故事输入将以版本引用交给剧本工作台</h2>
        <p>交接不会复制第二份故事，也不会让剧本或 Agent 静默改写 Story Bible。</p>
      </header>
      <section className="story-handoff-chain">
        <span>Story Baseline v{overview.currentStoryBaseline.version}</span>
        <i>→</i>
        <span>
          {plotPlan?.currentVersion === null || plotPlan === null
            ? 'Plot Plan 待建立'
            : `Plot Plan v${plotPlan.currentVersion.version}`}
        </span>
        <i>→</i>
        <span>Structured Script</span>
      </section>
    </article>
  );
}

function CreativeBriefCanvas({
  agentWorkspace,
  classification,
  onCandidateReview,
  onClassificationSaved,
  ontology,
  overview,
  projectId,
  reviewBusy,
  section,
}: {
  readonly agentWorkspace: CreativeBriefAgentWorkspace;
  readonly classification: CreativeClassificationSnapshot | null;
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onClassificationSaved: () => Promise<void>;
  readonly ontology: NarrativeOntologySnapshot | null;
  readonly overview: NarrativeOverview;
  readonly projectId: string;
  readonly reviewBusy: boolean;
  readonly section: CreativeBriefSection;
}) {
  const targetScope = targetClassificationScope(classification);
  const candidate = agentWorkspace.latestCandidate;
  if (candidate?.status === 'pending' && classification !== null) {
    const current = targetScope?.currentClassification?.selection ?? null;
    const next = candidate.content.selection;
    const rows = [
      {
        current: current === null ? '未配置' : termLabel(classification, current.storyEraTermId),
        label: '故事时代',
        next: termLabel(classification, next.storyEraTermId),
      },
      {
        current: current === null ? '未配置' : termLabel(classification, current.worldModeTermId),
        label: '世界类型',
        next: termLabel(classification, next.worldModeTermId),
      },
      {
        current:
          current?.primaryGenreTermId === null || current === null
            ? '未指定'
            : termLabel(classification, current.primaryGenreTermId),
        label: '主题材',
        next:
          next.primaryGenreTermId === null
            ? '未指定'
            : termLabel(classification, next.primaryGenreTermId),
      },
      {
        current: current === null ? '未配置' : termLabels(classification, current.settingTermIds),
        label: '叙事场域',
        next: termLabels(classification, next.settingTermIds),
      },
      {
        current: current === null ? '未配置' : termLabels(classification, current.toneTermIds),
        label: '叙事基调',
        next: termLabels(classification, next.toneTermIds),
      },
    ];
    return (
      <article className="story-document creative-brief-candidate-review">
        <header>
          <small>AI 分类候选 · 待评审</small>
          <h2>{candidate.content.summary}</h2>
          <p>{candidate.content.rationale}</p>
        </header>
        <section className="creative-brief-diff">
          <div className="creative-brief-diff__heading">
            <span>维度</span>
            <span>当前正式版本</span>
            <span>候选</span>
          </div>
          {rows.map((row) => (
            <div key={row.label}>
              <strong>{row.label}</strong>
              <span>{row.current}</span>
              <span>{row.next}</span>
            </div>
          ))}
        </section>
        {candidate.content.openQuestions.length === 0 ? null : (
          <section className="creative-brief-open-questions">
            <h3>采用前建议确认</h3>
            {candidate.content.openQuestions.map((question) => (
              <p key={question}>{question}</p>
            ))}
          </section>
        )}
        <footer className="creative-brief-review-actions">
          <button
            className="primary-button"
            disabled={reviewBusy}
            onClick={() => void onCandidateReview('adopt')}
            type="button"
          >
            采用并创建正式版本
          </button>
          <button
            className="secondary-button"
            disabled={reviewBusy}
            onClick={() => void onCandidateReview('reject')}
            type="button"
          >
            拒绝候选
          </button>
        </footer>
      </article>
    );
  }

  if (section === 'classification') {
    if (classification === null || targetScope === undefined) {
      return (
        <StoryEmpty
          icon={<Tags size={24} />}
          text="目标正典或分类词汇尚未就绪，请重新加载项目。"
          title="故事分类暂不可用"
        />
      );
    }
    return (
      <CreativeBriefClassificationEditor
        key={
          targetScope.currentClassification?.narrativeClassificationVersionId ??
          'classification-new'
        }
        onSaved={onClassificationSaved}
        projectId={projectId}
        snapshot={classification}
        targetScope={targetScope}
      />
    );
  }

  if (section === 'mode') {
    return (
      <article className="story-document story-workflow-brief">
        <header>
          <small>创作模式</small>
          <h2>{overview.mode === 'adaptation' ? '改编项目' : '原创项目'}</h2>
          <p>
            {overview.mode === 'adaptation'
              ? '原作信息与目标改编信息分别归属 Source Canon 和 Target Canon，后续采用不会覆盖原作。'
              : '所有正式故事事实从 Target Canon 开始建立；生成结果仍需显式采用才会成为项目事实。'}
          </p>
        </header>
        <section className="story-brief-grid">
          <div>
            <small>模式</small>
            <strong>{overview.mode === 'adaptation' ? '改编' : '原创'}</strong>
          </div>
          <div>
            <small>状态</small>
            <strong>初始化时已锁定</strong>
          </div>
        </section>
        <div className="story-boundary-note">
          <ShieldCheck aria-hidden="true" size={18} />
          <span>
            <strong>模式不是内容形态</strong>
            <small>
              短剧、动态漫画和电影等属于项目交付分类，不会在这里暗推时代、题材或视觉风格。
            </small>
          </span>
        </div>
      </article>
    );
  }

  if (section === 'canon') {
    return (
      <article className="story-document story-workflow-brief">
        <header>
          <small>正典边界</small>
          <h2>事实归属必须先于故事生成</h2>
          <p>原作、目标改编与最终媒介实现是独立版本链，不通过“当前最新”彼此覆盖。</p>
        </header>
        <section className="creative-brief-canon-list">
          {overview.sourceCanons.map((canon) => (
            <div key={canon.canonScopeId}>
              <span>来源正典</span>
              <strong>{canon.label}</strong>
              <small>只保存原作来源事实和抽取结果</small>
            </div>
          ))}
          <div className="is-target">
            <span>目标正典</span>
            <strong>{overview.targetCanon.label}</strong>
            <small>当前故事工作流唯一允许写入的正典范围</small>
          </div>
        </section>
      </article>
    );
  }

  return (
    <article className="story-document story-workflow-brief">
      <header>
        <small>本体约束</small>
        <h2>{overview.currentStoryBaseline.ontologyVersionKey}</h2>
        <p>本体定义 Agent 能识别和提出的实体、字段与关系；它不是一份待填写的故事事实清单。</p>
      </header>
      {ontology?.state === 'ready' ? (
        <section className="story-brief-grid">
          <div>
            <small>实体类型</small>
            <strong>{ontology.release.types.length}</strong>
          </div>
          <div>
            <small>字段定义</small>
            <strong>{ontology.release.fields.length}</strong>
          </div>
          <div>
            <small>关系定义</small>
            <strong>{ontology.release.relations.length}</strong>
          </div>
          <div>
            <small>项目绑定</small>
            <strong>v{ontology.binding.version}</strong>
          </div>
        </section>
      ) : (
        <p className="story-outline-empty">本体尚未初始化。</p>
      )}
      <div className="story-boundary-note">
        <ShieldCheck aria-hidden="true" size={18} />
        <span>
          <strong>Agent 只能提出受本体校验的候选</strong>
          <small>人物、地点、事件和关系要到后续阶段采用，创作设定不会提前写入 Story Bible。</small>
        </span>
      </div>
    </article>
  );
}

function StoryGraph({
  entities,
  events,
  relations,
}: {
  readonly entities: readonly StoryEntityVersion[];
  readonly events: readonly StoryEventVersion[];
  readonly relations: readonly RelationAssertion[];
}) {
  const nodes = [
    ...entities.map((entity) => ({
      id: entity.storyEntityId,
      kind: entityTypeLabels[entity.entityTypeId],
      label: entity.displayName,
      type: 'entity' as const,
    })),
    ...events.map((event) => ({
      id: event.storyEventId,
      kind: eventTypeLabels[event.eventType],
      label: event.title,
      type: 'event' as const,
    })),
  ];
  const nodePositions = new Map(
    nodes.map((node, index) => [node.id, graphPosition(index, nodes.length)]),
  );
  if (nodes.length === 0)
    return (
      <StoryEmpty
        icon={<Network size={26} />}
        title="知识图谱还没有节点"
        text="创建人物、地点、规则或事件后，它们会作为同一 Story Baseline 的另一种视图出现在这里。"
      />
    );
  return (
    <section className="story-graph" aria-label="故事知识图谱">
      <div className="story-graph__legend">
        <span>
          <i className="is-entity" />
          实体
        </span>
        <span>
          <i className="is-event" />
          事件
        </span>
        <span>{relations.length} 条正式关系</span>
      </div>
      <svg
        aria-hidden="true"
        className="story-graph__edges"
        preserveAspectRatio="none"
        viewBox="0 0 1000 620"
      >
        {relations.map((relation) => {
          const subject = nodePositions.get(relation.subject.storyEntityId);
          const object =
            relation.object.kind === 'entity'
              ? nodePositions.get(relation.object.storyEntityId)
              : nodePositions.get(relation.object.storyEventId);
          if (subject === undefined || object === undefined) return null;
          return (
            <line
              key={relation.assertionId}
              x1={subject.x * 10}
              x2={object.x * 10}
              y1={subject.y * 6.2}
              y2={object.y * 6.2}
            />
          );
        })}
      </svg>
      {nodes.slice(0, 18).map((node, index) => {
        const position = graphPosition(index, nodes.length);
        return (
          <article
            className={`story-graph-node story-graph-node--${node.type}`}
            key={node.id}
            style={{ left: `${position.x}%`, top: `${position.y}%` }}
          >
            <span>{node.kind}</span>
            <strong>{node.label}</strong>
          </article>
        );
      })}
      {relations.length > 0 ? (
        <div className="story-graph__relations">
          {relations.slice(0, 5).map((relation) => (
            <span key={relation.assertionId}>
              {nodeLabel(relation.subject, entities, events)}{' '}
              <strong>{relationLabel(relation.predicateDefinitionId)}</strong>{' '}
              {nodeLabel(relation.object, entities, events)}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function StoryTimeline({
  events,
  plotPlan,
}: {
  readonly events: readonly StoryEventVersion[];
  readonly plotPlan: PlotPlanSnapshot | null;
}) {
  const items = [...events].sort(
    (left, right) => left.worldRange.startOrdinal - right.worldRange.startOrdinal,
  );
  if (items.length === 0)
    return (
      <StoryEmpty
        icon={<Clock3 size={24} />}
        title="时间线上还没有事件"
        text="这里会区分故事世界发生顺序与观众看到的叙事顺序。"
      />
    );
  return (
    <section className="story-timeline">
      <header>
        <div>
          <small>WORLD ORDER</small>
          <strong>故事世界时间</strong>
        </div>
        <span>
          {plotPlan?.currentVersion === null || plotPlan === null
            ? '剧情顺序尚未规划'
            : '可与剧情话语顺序对照'}
        </span>
      </header>
      {items.map((event) => (
        <article key={event.storyEventId}>
          <span>{event.worldRange.startOrdinal}</span>
          <i />
          <div>
            <small>{eventTypeLabels[event.eventType]}</small>
            <h3>{event.title}</h3>
            <p>
              世界区间 {event.worldRange.startOrdinal} → {event.worldRange.endOrdinal ?? '持续'}
            </p>
          </div>
        </article>
      ))}
    </section>
  );
}

function StoryBoard({ plotPlan }: { readonly plotPlan: PlotPlanSnapshot | null }) {
  const scenes = plotPlan?.currentVersion?.sceneContracts ?? [];
  if (scenes.length === 0)
    return (
      <StoryEmpty
        icon={<LayoutGrid size={24} />}
        title="还没有剧情板"
        text="剧情计划发布后，场景合同会按叙事顺序形成可检查的剧情板。"
      />
    );
  return (
    <section className="story-board">
      {scenes.map((scene, index) => (
        <article key={scene.sceneContractId}>
          <header>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <small>话语序位 {scene.discourseRange.startOrdinal}</small>
          </header>
          <h3>{scene.title}</h3>
          <p>
            <strong>目标</strong>
            {scene.goal}
          </p>
          <p>
            <strong>阻力</strong>
            {scene.obstacle}
          </p>
          <footer>
            <span>{scene.requiredActions.length} 个必要行动</span>
            <span>{scene.stateDeltaRequirements.length} 个状态变化</span>
          </footer>
        </article>
      ))}
    </section>
  );
}

function StoryValidation({
  overview,
  plotPlan,
  worldState,
}: {
  readonly overview: NarrativeOverview;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly worldState: WorldStateSnapshot | null;
}) {
  const checks = [
    {
      detail: `${worldState?.conflicts.length ?? 0} 组冲突`,
      label: '世界事实一致性',
      passed: (worldState?.conflicts.length ?? 0) === 0,
    },
    {
      detail: `${plotPlan?.currentVersion?.plotThreads.length ?? 0} 条故事线`,
      label: '剧情结构已发布',
      passed: plotPlan?.currentVersion !== null && plotPlan !== null,
    },
    {
      detail: `${plotPlan?.currentVersion?.sceneContracts.length ?? 0} 个场景`,
      label: '场景覆盖',
      passed: (plotPlan?.currentVersion?.sceneContracts.length ?? 0) > 0,
    },
    {
      detail: `Story Baseline v${overview.currentStoryBaseline.version}`,
      label: '故事基线可追溯',
      passed: true,
    },
  ];
  return (
    <section className="story-validation-panel">
      <header>
        <small>DETERMINISTIC VALIDATION</small>
        <h2>先检查，再由用户锁定</h2>
        <p>硬校验决定能否交接；软诊断只提醒，不允许 Agent 静默修复正式事实。</p>
      </header>
      <div>
        {checks.map((check) => (
          <article className={check.passed ? 'is-passed' : 'is-pending'} key={check.label}>
            {check.passed ? (
              <CheckCircle2 aria-hidden="true" size={18} />
            ) : (
              <CircleAlert aria-hidden="true" size={18} />
            )}
            <span>
              <strong>{check.label}</strong>
              <small>{check.detail}</small>
            </span>
          </article>
        ))}
      </div>
    </section>
  );
}

function StoryAssistantContent({
  briefAgentWorkspace,
  cloudAllowed,
  onBriefAgentWorkspaceChange,
  onAdopted,
  overview,
  plotPlan,
  projectId,
  stage,
}: {
  readonly briefAgentWorkspace: CreativeBriefAgentWorkspace;
  readonly cloudAllowed: boolean;
  readonly onBriefAgentWorkspaceChange: (workspace: CreativeBriefAgentWorkspace) => void;
  readonly onAdopted: () => Promise<void>;
  readonly overview: NarrativeOverview | null;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly projectId: string;
  readonly stage: StoryDevelopmentWorkflow['stages'][number] | null;
}) {
  if (overview === null) {
    return (
      <div className="story-assistant-state">
        <strong>先建立故事基线</strong>
        <p>Story Architect 需要锁定的 Target Canon、Ontology 和 Story Graph 上下文。</p>
      </div>
    );
  }
  if (stage?.stageId === 'creative_brief') {
    return (
      <CreativeBriefAgentPanel
        cloudAllowed={cloudAllowed}
        onWorkspaceChange={onBriefAgentWorkspaceChange}
        projectId={projectId}
        workspace={briefAgentWorkspace}
      />
    );
  }
  if (stage?.stageId === 'world_building' || stage?.stageId === 'storyline') {
    return (
      <StoryStageAgentPanel
        cloudAllowed={cloudAllowed}
        key={stage.stageId}
        onAdopted={onAdopted}
        projectId={projectId}
        stageId={stage.stageId}
      />
    );
  }
  if (stage?.stageId === 'plot_structure' || stage?.stageId === 'scene_planning') {
    return (
      <StoryPlotStageAgentPanel
        cloudAllowed={cloudAllowed}
        key={stage.stageId}
        onAdopted={onAdopted}
        projectId={projectId}
        stageId={stage.stageId}
      />
    );
  }
  if (stage?.stageId === 'validation' || stage?.stageId === 'script_handoff') {
    return (
      <StoryFinalizationPanel
        key={stage.stageId}
        onChanged={onAdopted}
        overview={overview}
        plotPlan={plotPlan}
        projectId={projectId}
        stageId={stage.stageId}
      />
    );
  }
  if (stage?.stageId === 'story_core') {
    return (
      <StoryAgentPanel
        cloudAllowed={cloudAllowed}
        onAdopted={onAdopted}
        overview={overview}
        projectId={projectId}
      />
    );
  }
  return (
    <div className="story-assistant-state story-stage-agent-state">
      <span className="story-assistant-state__icon">
        <Workflow aria-hidden="true" size={18} />
      </span>
      <small>当前节点</small>
      <strong>{stage?.label ?? '故事工作流'}</strong>
      <p>{stage?.description ?? '选择一个故事阶段，Agent 会只读取该节点允许的上下文与工具。'}</p>
      <div className="story-agent-policy">
        <span>
          <CheckCircle2 aria-hidden="true" size={13} />
          只生成当前阶段候选
        </span>
        <span>
          <CheckCircle2 aria-hidden="true" size={13} />
          采用后仍需用户确认完成
        </span>
        <span>
          <CheckCircle2 aria-hidden="true" size={13} />
          不直接修改 Story Bible
        </span>
      </div>
    </div>
  );
}

function StoryError({ onRetry }: { readonly onRetry: () => void }) {
  return (
    <div className="story-empty" role="alert">
      <CircleAlert aria-hidden="true" size={28} />
      <h2>故事工作台暂时不可用</h2>
      <p>没有展示底层错误或项目路径。请重新加载当前项目的故事数据。</p>
      <button className="secondary-button" onClick={onRetry} type="button">
        <RefreshCcw aria-hidden="true" size={14} />
        重新加载
      </button>
    </div>
  );
}

function StoryEmpty({
  icon,
  text,
  title,
}: {
  readonly icon: React.ReactNode;
  readonly text: string;
  readonly title: string;
}) {
  return (
    <div className="story-empty">
      <span>{icon}</span>
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}

function ViewIcon({ view }: { readonly view: StoryView }) {
  if (view === 'graph') return <Network aria-hidden="true" size={13} />;
  if (view === 'timeline') return <Clock3 aria-hidden="true" size={13} />;
  if (view === 'board') return <LayoutGrid aria-hidden="true" size={13} />;
  return <ListTree aria-hidden="true" size={13} />;
}

type RelationAssertion = Extract<StoryAssertion, { predicateKind: 'relation' }> & {
  readonly subject: { readonly kind: 'entity'; readonly storyEntityId: string };
};

function isRelationAssertion(assertion: StoryAssertion): assertion is RelationAssertion {
  return assertion.predicateKind === 'relation' && assertion.subject.kind === 'entity';
}

function nodeLabel(
  node: StoryAssertion['subject'],
  entities: readonly StoryEntityVersion[],
  events: readonly StoryEventVersion[],
): string {
  return node.kind === 'entity'
    ? (entities.find((item) => item.storyEntityId === node.storyEntityId)?.displayName ??
        '未知实体')
    : (events.find((item) => item.storyEventId === node.storyEventId)?.title ?? '未知事件');
}

function relationLabel(id: string): string {
  const labels: Readonly<Record<string, string>> = {
    'nos.rel.located_at': '位于',
    'nos.rel.member_of': '隶属于',
    'nos.rel.possesses': '持有',
  };
  return labels[id] ?? '关联';
}

function graphPosition(index: number, total: number): { readonly x: number; readonly y: number } {
  const columns = total <= 4 ? 2 : total <= 9 ? 3 : 4;
  const rows = Math.ceil(Math.min(total, 18) / columns);
  const column = index % columns;
  const row = Math.floor(index / columns);
  return {
    x: 14 + (column * 72) / Math.max(columns - 1, 1),
    y: 18 + (row * 65) / Math.max(rows - 1, 1),
  };
}

function targetClassificationScope(
  snapshot: CreativeClassificationSnapshot | null,
): NarrativeClassificationScopeSnapshot | undefined {
  if (snapshot?.narrative.state !== 'ready') return undefined;
  return snapshot.narrative.scopes.find(({ canonScope }) => canonScope.kind === 'target');
}

function targetClassificationVersionLabel(snapshot: CreativeClassificationSnapshot | null): string {
  const current = targetClassificationScope(snapshot)?.currentClassification;
  return current === null || current === undefined ? '分类待确认' : `分类 v${current.version}`;
}

function termLabel(snapshot: CreativeClassificationSnapshot, termId: string): string {
  return snapshot.vocabularyRelease.terms.find((term) => term.termId === termId)?.label ?? termId;
}

function termLabels(snapshot: CreativeClassificationSnapshot, termIds: readonly string[]): string {
  return termIds.length === 0
    ? '未指定'
    : termIds.map((termId) => termLabel(snapshot, termId)).join('、');
}

function briefSectionLabel(section: CreativeBriefSection): string {
  const labels: Readonly<Record<CreativeBriefSection, string>> = {
    canon: '正典边界',
    classification: '故事分类',
    mode: '创作模式',
    ontology: '本体约束',
  };
  return labels[section];
}

function stageLabel(stage: StoryStage): string {
  return stages.find((item) => item.id === stage)?.label ?? '故事核心';
}

function stageDescription(stage: StoryStage): string {
  return stages.find((item) => item.id === stage)?.description ?? '';
}

function readinessLabel(
  readiness: StoryDevelopmentWorkflow['stages'][number]['readiness'],
): string {
  if (readiness === 'complete') return '已确认';
  if (readiness === 'stale') return '需复核';
  if (readiness === 'ready') return '可确认';
  return '有前置条件';
}
