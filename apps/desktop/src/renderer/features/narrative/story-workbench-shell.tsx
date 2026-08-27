import {
  BookOpenText,
  Boxes,
  CheckCircle2,
  CircleAlert,
  Clock3,
  GitBranch,
  History,
  ListChecks,
  Map,
  Network,
  Route,
  ScrollText,
  Sparkles,
  Users,
} from 'lucide-react';

import type {
  CreativeBriefAgentWorkspace,
  NarrativeOverview,
  StoryAgentWorkspace,
  StoryDevelopmentWorkflow,
  StoryPlotStageAgentWorkspace,
  StoryStageAgentWorkspace,
  StoryWorkflowStageId,
} from '@narrativeos/contracts';

import type { StoryWorkspaceSection } from '../../app-routes';
import {
  actionableStoryDecisionCount,
  hasActionableStoryCandidate,
  sectionForStage,
  type StoryReviewWorkspace,
  type StoryWorkbenchCounts,
} from './story-workbench-model';

interface StoryWorkbenchDirectoryProps {
  readonly counts: StoryWorkbenchCounts;
  readonly id?: string;
  readonly onSectionChange: (section: StoryWorkspaceSection) => void;
  readonly overview: NarrativeOverview | null;
  readonly section: StoryWorkspaceSection;
  readonly workflow: StoryDevelopmentWorkflow | null;
}

const storyDirectoryGroups: readonly {
  readonly label: string;
  readonly sections: readonly {
    readonly icon: typeof Sparkles;
    readonly id: StoryWorkspaceSection;
    readonly label: string;
  }[];
}[] = [
  {
    label: '作品',
    sections: [
      { icon: BookOpenText, id: 'overview', label: '故事总览' },
      { icon: Sparkles, id: 'setting', label: '作品设定' },
      { icon: ScrollText, id: 'core', label: '故事核心' },
    ],
  },
  {
    label: '故事内容',
    sections: [
      { icon: Users, id: 'characters', label: '人物' },
      { icon: Map, id: 'world', label: '世界' },
      { icon: Network, id: 'relations', label: '关系与规则' },
      { icon: Route, id: 'storyline', label: '故事线' },
      { icon: GitBranch, id: 'plot', label: '剧情结构' },
      { icon: Boxes, id: 'scenes', label: '场景' },
    ],
  },
  {
    label: '检查与历史',
    sections: [
      { icon: ListChecks, id: 'review', label: '待确认' },
      { icon: CircleAlert, id: 'diagnostics', label: '诊断与影响' },
      { icon: History, id: 'history', label: '版本历史' },
    ],
  },
];

const storyStageGuidance: Record<StoryWorkflowStageId, string> = {
  creative_brief: '确认作品方向、背景和表达方式。',
  story_core: '明确主角、目标、冲突和故事承诺。',
  world_building: '完善人物、地点、关系和世界规则。',
  storyline: '梳理关键事件的因果与人物变化。',
  plot_structure: '安排主线、支线、转折与高潮。',
  scene_planning: '把剧情拆成可阅读、可继续写作的场景。',
  validation: '检查事实、因果和人物行为是否一致。',
  script_handoff: '锁定当前故事，开始逐集创作剧本。',
};

export function StoryWorkbenchDirectory({
  counts,
  id,
  onSectionChange,
  overview,
  section,
  workflow,
}: StoryWorkbenchDirectoryProps) {
  return (
    <aside className="story-outline story-directory" aria-label="故事内容目录" id={id}>
      <header>
        <div>
          <strong>故事目录</strong>
          <small>{overview === null ? '从一个想法开始' : '同一作品的全部内容'}</small>
        </div>
      </header>
      <nav className="story-directory__scroll" aria-label="故事内容">
        {storyDirectoryGroups.map((group) => (
          <section className="story-directory__group" key={group.label} aria-label={group.label}>
            <p>{group.label}</p>
            {group.sections.map((item) => {
              const Icon = item.icon;
              const meta = directoryMeta(item.id, counts, overview, workflow);
              return (
                <button
                  aria-current={section === item.id ? 'page' : undefined}
                  className={section === item.id ? 'is-selected' : undefined}
                  key={item.id}
                  onClick={() => onSectionChange(item.id)}
                  type="button"
                >
                  <Icon aria-hidden="true" size={14} />
                  <span>{item.label}</span>
                  <small>{meta}</small>
                </button>
              );
            })}
          </section>
        ))}
      </nav>
    </aside>
  );
}

export function StoryOverviewCanvas({
  counts,
  onSectionChange,
  overview,
  workflow,
}: {
  readonly counts: StoryWorkbenchCounts;
  readonly onSectionChange: (section: StoryWorkspaceSection) => void;
  readonly overview: NarrativeOverview;
  readonly workflow: StoryDevelopmentWorkflow | null;
}) {
  const recommendedStage =
    workflow?.stages.find(({ readiness }) => readiness === 'stale' || readiness === 'ready') ??
    workflow?.stages.find(({ readiness }) => readiness !== 'complete') ??
    workflow?.stages.find(({ isActive }) => isActive) ??
    null;
  const nextSection = sectionForStage(recommendedStage?.stageId ?? 'creative_brief');
  const unsatisfied = recommendedStage?.requirements.filter(({ satisfied }) => !satisfied) ?? [];

  return (
    <article className="story-overview-canvas">
      <header>
        <small>故事总览</small>
        <h2>{overview.currentStoryDesign.title}</h2>
        <p>{overview.currentStoryDesign.logline}</p>
        <span>
          {overview.mode === 'adaptation' ? '改编作品' : '原创作品'} · 已保存第
          {overview.currentStoryBaseline.version} 版
        </span>
      </header>

      <section aria-labelledby="story-overview-progress-title">
        <div className="story-section-heading">
          <div>
            <h3 id="story-overview-progress-title">创作状态</h3>
            <p>
              {counts.pending > 0
                ? '故事整体结构已经建立，先确认待处理草稿，再继续细化。'
                : '系统会持续检查故事是否完整，你只需要继续完善作品内容。'}
            </p>
          </div>
          <strong>
            {counts.pending > 0
              ? `${counts.pending} 项待确认`
              : workflow === null
                ? '尚未加载'
                : `${workflow.progress.completed}/${workflow.progress.total}`}
          </strong>
        </div>
        {counts.pending > 0 ? null : (
          <div className="story-progress-track" aria-hidden="true">
            <span
              style={{
                width: `${workflow === null ? 0 : (workflow.progress.completed / workflow.progress.total) * 100}%`,
              }}
            />
          </div>
        )}
      </section>

      <section aria-labelledby="story-overview-content-title">
        <div className="story-section-heading">
          <div>
            <h3 id="story-overview-content-title">作品内容</h3>
            <p>人物、世界、故事线和剧情结构会始终围绕同一部作品更新。</p>
          </div>
        </div>
        <div className="story-overview-stats">
          <button onClick={() => onSectionChange('characters')} type="button">
            <span>人物</span>
            <strong>{counts.characters}</strong>
          </button>
          <button onClick={() => onSectionChange('world')} type="button">
            <span>地点与组织</span>
            <strong>{counts.placesAndOrganizations}</strong>
          </button>
          <button onClick={() => onSectionChange('relations')} type="button">
            <span>关系与规则</span>
            <strong>{counts.relationsAndRules}</strong>
          </button>
          <button onClick={() => onSectionChange('storyline')} type="button">
            <span>故事事件</span>
            <strong>{counts.events}</strong>
          </button>
          <button onClick={() => onSectionChange('plot')} type="button">
            <span>剧情线</span>
            <strong>{counts.plotThreads}</strong>
          </button>
          <button onClick={() => onSectionChange('scenes')} type="button">
            <span>场景</span>
            <strong>{counts.scenes}</strong>
          </button>
        </div>
      </section>

      <section className="story-overview-next" aria-labelledby="story-overview-next-title">
        <div>
          <small>当前建议</small>
          <h3 id="story-overview-next-title">{recommendedStage?.label ?? '建立作品设定'}</h3>
          <p>
            {recommendedStage === null
              ? '先确认故事的创作边界和基础方向。'
              : storyStageGuidance[recommendedStage.stageId]}
          </p>
          {unsatisfied.length === 0 ? null : (
            <p>{unsatisfied.map(({ message }) => message).join('；')}</p>
          )}
        </div>
        <button
          className="secondary-button"
          onClick={() => onSectionChange(nextSection)}
          type="button"
        >
          继续创作
        </button>
      </section>
    </article>
  );
}

export function StoryReviewCanvas({
  briefWorkspace,
  onSectionChange,
  storyWorkspace,
  storylineWorkspace,
  plotWorkspace,
  sceneWorkspace,
  workflow,
  worldWorkspace,
}: {
  readonly briefWorkspace: CreativeBriefAgentWorkspace;
  readonly onSectionChange: (section: StoryWorkspaceSection) => void;
  readonly storyWorkspace: StoryAgentWorkspace;
  readonly storylineWorkspace: StoryStageAgentWorkspace;
  readonly plotWorkspace: StoryPlotStageAgentWorkspace;
  readonly sceneWorkspace: StoryPlotStageAgentWorkspace;
  readonly workflow: StoryDevelopmentWorkflow | null;
  readonly worldWorkspace: StoryStageAgentWorkspace;
}) {
  const reviewItems = [
    reviewItem('作品设定', 'setting', briefWorkspace, workflow, 'creative_brief'),
    reviewItem('故事核心', 'core', storyWorkspace, workflow, 'story_core'),
    reviewItem('人物与世界', 'characters', worldWorkspace, workflow, 'world_building'),
    reviewItem('故事线', 'storyline', storylineWorkspace, workflow, 'storyline'),
    reviewItem('剧情结构', 'plot', plotWorkspace, workflow, 'plot_structure'),
    reviewItem('场景规划', 'scenes', sceneWorkspace, workflow, 'scene_planning'),
  ].filter((item): item is NonNullable<typeof item> => item !== null);
  const stageItems =
    workflow?.stages.filter(({ readiness }) => readiness === 'ready' || readiness === 'stale') ??
    [];

  return (
    <WorkbenchListCanvas
      description="AI 候选和会改变作品方向的决策集中在这里；只有你明确采用或确认后才进入正式版本。"
      title="待确认"
    >
      {reviewItems.length === 0 && stageItems.length === 0 ? (
        <WorkbenchEmptyState text="当前没有等待确认的候选或创作决策。" />
      ) : (
        <div className="story-workbench-list">
          {reviewItems.map((item) => (
            <button key={item.section} onClick={() => onSectionChange(item.section)} type="button">
              <span>
                <strong>{item.label}</strong>
                <small>{item.detail}</small>
              </span>
              <span>打开处理</span>
            </button>
          ))}
          {stageItems.map((item) => (
            <button
              key={item.stageId}
              onClick={() => onSectionChange(sectionForStage(item.stageId))}
              type="button"
            >
              <span>
                <strong>{item.label}</strong>
                <small>
                  {item.readiness === 'stale'
                    ? '上游已变化，需要重新检查'
                    : '正式内容已满足确认条件'}
                </small>
              </span>
              <span>{item.readiness === 'stale' ? '去复核' : '去确认'}</span>
            </button>
          ))}
        </div>
      )}
    </WorkbenchListCanvas>
  );
}

export function StoryDiagnosticsCanvas({
  workflow,
}: {
  readonly workflow: StoryDevelopmentWorkflow | null;
}) {
  const findings =
    workflow?.stages.flatMap((stage) => [
      ...(stage.staleReason === null
        ? []
        : [{ kind: 'stale' as const, label: stage.label, message: stage.staleReason }]),
      ...stage.requirements
        .filter(({ satisfied }) => !satisfied)
        .map((requirement) => ({
          kind: requirement.kind,
          label: `${stage.label} · ${requirement.label}`,
          message: requirement.message,
        })),
    ]) ?? [];

  return (
    <WorkbenchListCanvas
      description="这里汇总 Kernel 从正式版本计算的门禁、新鲜度与下游影响；AI 不会静默修复正式事实。"
      title="诊断与影响"
    >
      {findings.length === 0 ? (
        <WorkbenchEmptyState text="当前没有需要处理的门禁或版本影响。" />
      ) : (
        <div className="story-diagnostic-list">
          {findings.map((finding) => (
            <article key={`${finding.kind}-${finding.label}-${finding.message}`}>
              {finding.kind === 'soft' ? (
                <Clock3 aria-hidden="true" size={16} />
              ) : (
                <CircleAlert aria-hidden="true" size={16} />
              )}
              <span>
                <strong>{finding.label}</strong>
                <small>{finding.message}</small>
              </span>
            </article>
          ))}
        </div>
      )}
    </WorkbenchListCanvas>
  );
}

export function StoryHistoryCanvas({
  briefWorkspace,
  overview,
  storyWorkspace,
  storylineWorkspace,
  plotWorkspace,
  sceneWorkspace,
  workflow,
  worldWorkspace,
}: {
  readonly briefWorkspace: CreativeBriefAgentWorkspace;
  readonly overview: NarrativeOverview;
  readonly storyWorkspace: StoryAgentWorkspace;
  readonly storylineWorkspace: StoryStageAgentWorkspace;
  readonly plotWorkspace: StoryPlotStageAgentWorkspace;
  readonly sceneWorkspace: StoryPlotStageAgentWorkspace;
  readonly workflow: StoryDevelopmentWorkflow | null;
  readonly worldWorkspace: StoryStageAgentWorkspace;
}) {
  const rows = [
    ['正式故事基线', `v${overview.currentStoryBaseline.version}`],
    ['作品设定候选', `${briefWorkspace.candidateHistory.length} 个版本`],
    ['故事核心候选', `${storyWorkspace.candidateHistory.length} 个版本`],
    ['人物与世界候选', `${worldWorkspace.candidateHistory.length} 个版本`],
    ['故事线候选', `${storylineWorkspace.candidateHistory.length} 个版本`],
    ['剧情结构候选', `${plotWorkspace.candidateHistory.length} 个版本`],
    ['场景规划候选', `${sceneWorkspace.candidateHistory.length} 个版本`],
    [
      '工作流确认记录',
      `${workflow?.stages.filter(({ completion }) => completion !== null).length ?? 0} 条`,
    ],
  ] as const;
  return (
    <WorkbenchListCanvas
      description="版本按正式基线、候选和阶段确认分别保留；这里不把聊天消息当成正式版本。"
      title="版本历史"
    >
      <dl className="story-history-summary">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </WorkbenchListCanvas>
  );
}

function directoryMeta(
  section: StoryWorkspaceSection,
  counts: StoryWorkbenchCounts,
  overview: NarrativeOverview | null,
  workflow: StoryDevelopmentWorkflow | null,
): string {
  if (section === 'overview')
    return overview === null ? '未建立' : `第 ${overview.currentStoryBaseline.version} 版`;
  if (section === 'characters') return `${counts.characters}`;
  if (section === 'world') return `${counts.placesAndOrganizations}`;
  if (section === 'relations') return `${counts.relationsAndRules}`;
  if (section === 'storyline') return `${counts.events}`;
  if (section === 'plot') return `${counts.plotThreads}`;
  if (section === 'scenes') return `${counts.scenes}`;
  if (section === 'review') return counts.pending === 0 ? '无' : `${counts.pending}`;
  if (section === 'diagnostics') return counts.diagnostics === 0 ? '正常' : `${counts.diagnostics}`;
  if (section === 'history')
    return overview === null ? '—' : `第 ${overview.currentStoryBaseline.version} 版`;
  const stageId = section === 'setting' ? 'creative_brief' : 'story_core';
  const stage = workflow?.stages.find((item) => item.stageId === stageId);
  return stage === undefined ? '—' : readinessText(stage.readiness);
}

function readinessText(readiness: StoryDevelopmentWorkflow['stages'][number]['readiness']): string {
  if (readiness === 'complete') return '已确认';
  if (readiness === 'ready') return '可确认';
  if (readiness === 'stale') return '需复核';
  return '待完善';
}

function reviewItem(
  label: string,
  section: StoryWorkspaceSection,
  workspace: StoryReviewWorkspace,
  workflow: StoryDevelopmentWorkflow | null,
  stageId: StoryWorkflowStageId,
): {
  readonly detail: string;
  readonly label: string;
  readonly section: StoryWorkspaceSection;
} | null {
  if (workflow !== null && workflow.activeStageId !== stageId) return null;
  const pendingDecisionCount = actionableStoryDecisionCount(workspace);
  const hasCandidate = hasActionableStoryCandidate(workspace);
  if (!hasCandidate && pendingDecisionCount === 0) return null;
  return {
    detail: [
      hasCandidate ? '1 个候选' : null,
      pendingDecisionCount > 0 ? `${pendingDecisionCount} 个决策` : null,
    ]
      .filter((item): item is string => item !== null)
      .join(' · '),
    label,
    section,
  };
}

function WorkbenchListCanvas({
  children,
  description,
  title,
}: {
  readonly children: React.ReactNode;
  readonly description: string;
  readonly title: string;
}) {
  return (
    <article className="story-workbench-aggregate">
      <header>
        <h2>{title}</h2>
        <p>{description}</p>
      </header>
      {children}
    </article>
  );
}

function WorkbenchEmptyState({ text }: { readonly text: string }) {
  return (
    <div className="story-workbench-empty">
      <CheckCircle2 aria-hidden="true" size={18} />
      <span>{text}</span>
    </div>
  );
}
