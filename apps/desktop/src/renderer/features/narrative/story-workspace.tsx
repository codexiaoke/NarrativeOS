import {
  Bot,
  Boxes,
  BrainCircuit,
  CircleAlert,
  Clock3,
  FileClock,
  GitBranch,
  LayoutGrid,
  ListTree,
  Network,
  RefreshCcw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import type {
  NarrativeMode,
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryAssertion,
  StoryEntityVersion,
  StoryEventVersion,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

interface StoryWorkspaceProps {
  readonly projectId: string;
}

type AssistantTab = 'ai' | 'checks' | 'context' | 'versions';
type LoadPhase = 'error' | 'initializing' | 'loading' | 'ready';
type StoryStage = 'core' | 'plot' | 'scenes' | 'storyline' | 'world';
type StoryView = 'board' | 'editor' | 'graph' | 'timeline';

const stages: readonly {
  readonly description: string;
  readonly id: StoryStage;
  readonly label: string;
}[] = [
  { description: '标题、梗概与创作边界', id: 'core', label: '故事核心' },
  { description: '人物、地点、组织与规则', id: 'world', label: '人物与世界' },
  { description: '事件、关系与状态变化', id: 'storyline', label: '故事线' },
  { description: '主线、支线、义务与弧光', id: 'plot', label: '剧情结构' },
  { description: '场景合同与节拍规划', id: 'scenes', label: '场景规划' },
];

const views: readonly { readonly id: StoryView; readonly label: string }[] = [
  { id: 'editor', label: '编辑' },
  { id: 'graph', label: '图谱' },
  { id: 'timeline', label: '时间线' },
  { id: 'board', label: '剧情板' },
];

const assistantTabs: readonly { readonly id: AssistantTab; readonly label: string }[] = [
  { id: 'ai', label: 'AI 助手' },
  { id: 'checks', label: '诊断' },
  { id: 'context', label: '上下文' },
  { id: 'versions', label: '版本' },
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
  const [stage, setStage] = useState<StoryStage>('core');
  const [view, setView] = useState<StoryView>('editor');
  const [assistantTab, setAssistantTab] = useState<AssistantTab>('ai');
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<NarrativeMode>('original');
  const [title, setTitle] = useState('');
  const [logline, setLogline] = useState('');

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    setOverview(null);
    setWorldState(null);
    setPlotPlan(null);
    try {
      const nextOverview = await window.narrativeOS.narrative.getOverview(projectId);
      setOverview(nextOverview);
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
            worldOrdinal: 0,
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
            className="secondary-button"
            disabled={overview === null}
            onClick={() => setAssistantTab('checks')}
            type="button"
          >
            故事诊断
          </button>
          <button
            className="secondary-button"
            disabled={overview === null}
            onClick={() => setAssistantTab('versions')}
            type="button"
          >
            历史版本
          </button>
          <button
            className="primary-button"
            disabled
            title="基础布局阶段尚未接入故事基线发布"
            type="button"
          >
            锁定故事基线
          </button>
        </div>
      </header>

      <nav className="story-stage-nav" aria-label="故事创作阶段">
        {stages.map((item, index) => (
          <button
            aria-current={stage === item.id ? 'step' : undefined}
            className={stage === item.id ? 'is-active' : undefined}
            key={item.id}
            onClick={() => setStage(item.id)}
            type="button"
          >
            <span>{String(index + 1).padStart(2, '0')}</span>
            <strong>{item.label}</strong>
          </button>
        ))}
      </nav>

      <div className="story-layout">
        <aside className="story-outline" aria-label="故事内容导航">
          <header>
            <div>
              <strong>{stageLabel(stage)}</strong>
              <small>{stageDescription(stage)}</small>
            </div>
            <button disabled title="基础布局阶段尚未接入新建操作" type="button">
              ＋
            </button>
          </header>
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
          <StoryOutlineContent
            entities={filteredEntities}
            events={filteredEvents}
            overview={overview}
            plotPlan={plotPlan}
            stage={stage}
          />
        </aside>

        <main className="story-canvas" aria-label="故事创作画布">
          <div className="story-canvas__toolbar">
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
            <span>
              {overview === null
                ? '尚无正式故事数据'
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
                entities={entities}
                events={events}
                overview={overview}
                plotPlan={plotPlan}
                stage={stage}
              />
            )}
          </div>
        </main>

        <aside className="story-assistant" aria-label="故事创作辅助">
          <div className="story-assistant__tabs" role="tablist" aria-label="创作辅助视图">
            {assistantTabs.map((tab) => (
              <button
                aria-selected={assistantTab === tab.id}
                key={tab.id}
                onClick={() => setAssistantTab(tab.id)}
                role="tab"
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="story-assistant__content">
            <StoryAssistantContent
              activeTab={assistantTab}
              overview={overview}
              plotPlan={plotPlan}
              worldState={worldState}
            />
          </div>
        </aside>
      </div>

      <footer className="story-statusbar">
        <span>Story Graph · {entities.length} 实体</span>
        <span>{events.length} 事件</span>
        <span>{relations.length} 关系</span>
        <span>{currentPlot === null ? '剧情计划未建立' : `剧情计划 v${currentPlot.version}`}</span>
      </footer>
    </section>
  );
}

function StoryOutlineContent({
  entities,
  events,
  overview,
  plotPlan,
  stage,
}: {
  readonly entities: readonly StoryEntityVersion[];
  readonly events: readonly StoryEventVersion[];
  readonly overview: NarrativeOverview | null;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly stage: StoryStage;
}) {
  if (stage === 'core') {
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
  if (stage === 'world') {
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
  if (stage === 'plot') {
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
  entities,
  events,
  overview,
  plotPlan,
  stage,
}: {
  readonly entities: readonly StoryEntityVersion[];
  readonly events: readonly StoryEventVersion[];
  readonly overview: NarrativeOverview | null;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly stage: StoryStage;
}) {
  if (overview === null)
    return (
      <StoryEmpty
        icon={<Sparkles size={24} />}
        title="尚未建立故事基线"
        text="切回编辑视图，从标题和一句话故事开始。"
      />
    );
  if (stage === 'core') {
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
  if (stage === 'world') {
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
  if (stage === 'plot') {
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
  return <StoryBoard plotPlan={plotPlan} />;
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

function StoryAssistantContent({
  activeTab,
  overview,
  plotPlan,
  worldState,
}: {
  readonly activeTab: AssistantTab;
  readonly overview: NarrativeOverview | null;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly worldState: WorldStateSnapshot | null;
}) {
  if (activeTab === 'ai')
    return (
      <div className="story-assistant-state">
        <span className="story-assistant-state__icon">
          <Bot aria-hidden="true" size={18} />
        </span>
        <strong>故事 Agent 尚未接入</strong>
        <p>未来可以基于当前正典提出人物、事件和剧情候选；只有你确认后，候选才会进入正式版本。</p>
        <div className="story-ai-actions">
          <button disabled type="button">
            <Sparkles size={14} />
            拓展故事核心
          </button>
          <button disabled type="button">
            <BrainCircuit size={14} />
            检查人物动机
          </button>
          <button disabled type="button">
            <Network size={14} />
            建议缺失关系
          </button>
        </div>
      </div>
    );
  if (activeTab === 'checks') {
    const conflicts = worldState?.conflicts.length ?? 0;
    return (
      <div className="story-assistant-state">
        <span className="story-assistant-state__icon">
          <CircleAlert aria-hidden="true" size={18} />
        </span>
        <strong>确定性检查</strong>
        <p>
          {overview === null
            ? '建立故事基线后可检查事实冲突和剧情完整性。'
            : conflicts === 0
              ? '当前世界状态没有检测到事实冲突。'
              : `发现 ${conflicts} 组事实冲突，需要人工确认。`}
        </p>
        <dl className="story-metrics">
          <div>
            <dt>事实冲突</dt>
            <dd>{conflicts}</dd>
          </div>
          <div>
            <dt>剧情义务</dt>
            <dd>{plotPlan?.currentVersion?.dramaticObligations.length ?? 0}</dd>
          </div>
          <div>
            <dt>场景合同</dt>
            <dd>{plotPlan?.currentVersion?.sceneContracts.length ?? 0}</dd>
          </div>
        </dl>
      </div>
    );
  }
  if (activeTab === 'context')
    return (
      <div className="story-context-list">
        <div>
          <small>正典范围</small>
          <strong>{overview?.targetCanon.label ?? '尚未建立'}</strong>
        </div>
        <div>
          <small>事实游标</small>
          <strong>世界序位 {worldState?.cursor.worldOrdinal ?? 0}</strong>
        </div>
        <div>
          <small>本体版本</small>
          <strong>
            {overview?.currentStoryBaseline.ontologyVersionKey ?? 'core:narrative:v1'}
          </strong>
        </div>
        <p>故事、剧情和剧本读取同一条明确版本链；视图切换不会创建新的事实。</p>
      </div>
    );
  return (
    <div className="story-version-list">
      <article>
        <FileClock aria-hidden="true" size={16} />
        <span>
          <strong>
            {overview === null
              ? '故事基线未建立'
              : `故事基线 v${overview.currentStoryBaseline.version}`}
          </strong>
          <small>{overview === null ? '等待首次确认' : '当前 Target Canon'}</small>
        </span>
      </article>
      {overview === null ? null : (
        <article>
          <GitBranch aria-hidden="true" size={16} />
          <span>
            <strong>故事设计 v{overview.currentStoryDesign.version}</strong>
            <small>标题与一句话故事</small>
          </span>
        </article>
      )}
      {plotPlan?.currentVersion === null || plotPlan === null ? null : (
        <article>
          <ListTree aria-hidden="true" size={16} />
          <span>
            <strong>剧情计划 v{plotPlan.currentVersion.version}</strong>
            <small>{plotPlan.currentVersion.sceneContracts.length} 个场景合同</small>
          </span>
        </article>
      )}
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

function stageLabel(stage: StoryStage): string {
  return stages.find((item) => item.id === stage)?.label ?? '故事核心';
}

function stageDescription(stage: StoryStage): string {
  return stages.find((item) => item.id === stage)?.description ?? '';
}
