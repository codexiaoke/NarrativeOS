import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  ExternalLink,
  FlaskConical,
  ListChecks,
  LoaderCircle,
  Sparkles,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

import type {
  CreativeBriefAgentWorkspace,
  CreativeClassificationSnapshot,
  NarrativeClassificationScopeSnapshot,
  NarrativeOverview,
} from '@narrativeos/contracts';

import type { CreativeSettingSection } from './creative-setting-workbench-model';
import { actionableStoryDecisions, hasActionableStoryCandidate } from './story-workbench-model';

interface CreativeSettingOutlineProps {
  readonly agentWorkspace: CreativeBriefAgentWorkspace;
  readonly classification: CreativeClassificationSnapshot | null;
  readonly onSectionChange: (section: CreativeSettingSection) => void;
  readonly section: CreativeSettingSection;
}

interface CreativeSettingCanvasProps {
  readonly agentWorkspace: CreativeBriefAgentWorkspace;
  readonly classification: CreativeClassificationSnapshot | null;
  readonly decisionBusy: boolean;
  readonly decisionError: string | null;
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly overview: NarrativeOverview;
  readonly reviewBusy: boolean;
  readonly section: CreativeSettingSection;
}

export function CreativeSettingOutline({
  agentWorkspace,
  classification,
  onSectionChange,
  section,
}: CreativeSettingOutlineProps) {
  const candidate = agentWorkspace.latestCandidate;
  const pendingDecisionCount = actionableStoryDecisions(agentWorkspace).length;
  const resolvedDecisionCount = agentWorkspace.decisions.length - pendingDecisionCount;
  const revisionCount = agentWorkspace.candidateHistory.length;
  const targetClassification = targetClassificationScope(classification)?.currentClassification;
  const items: readonly {
    readonly id: CreativeSettingSection;
    readonly label: string;
    readonly meta: string;
  }[] = [
    {
      id: 'document',
      label: '作品设定稿',
      meta:
        candidate === null
          ? '等待 AI 创作'
          : hasActionableStoryCandidate(agentWorkspace)
            ? '当前草稿待确认'
            : agentWorkspace.reviewReadiness.state === 'stale'
              ? '历史草稿 · 上游已变化'
              : targetClassification === null || targetClassification === undefined
                ? '草稿已保存'
                : `已确认 v${targetClassification.version}`,
    },
    {
      id: 'research',
      label: '调研依据',
      meta: researchMeta(agentWorkspace),
    },
    {
      id: 'questions',
      label: '创作决策',
      meta:
        pendingDecisionCount === 0
          ? resolvedDecisionCount === 0
            ? '暂无决策'
            : `${resolvedDecisionCount} 项已解决`
          : `${pendingDecisionCount} 项待回答`,
    },
    {
      id: 'history',
      label: '版本历史',
      meta: revisionCount === 0 ? '暂无修改' : `${revisionCount} 个版本`,
    },
  ];

  return (
    <div className="story-outline-list creative-setting-outline-list">
      {items.map((item, index) => (
        <button
          aria-current={section === item.id ? 'page' : undefined}
          className={section === item.id ? 'is-selected' : undefined}
          key={item.id}
          onClick={() => onSectionChange(item.id)}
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

export function CreativeSettingCanvas(props: CreativeSettingCanvasProps) {
  if (props.section === 'research') return <ResearchView workspace={props.agentWorkspace} />;
  if (props.section === 'questions') {
    return (
      <QuestionView
        busy={props.decisionBusy}
        error={props.decisionError}
        onSelect={props.onDecisionSelect}
        workspace={props.agentWorkspace}
      />
    );
  }
  if (props.section === 'history') return <HistoryView workspace={props.agentWorkspace} />;
  return <CreativeSettingDocumentView {...props} />;
}

function CreativeSettingDocumentView({
  agentWorkspace,
  classification,
  onCandidateReview,
  overview,
  reviewBusy,
}: CreativeSettingCanvasProps) {
  const candidate = agentWorkspace.latestCandidate;
  if (candidate === null) {
    return (
      <EmptyView icon={<Sparkles aria-hidden="true" size={20} />} title="从右侧对话开始创作">
        <p>
          告诉 AI 你想做一个怎样的作品，可以只有一句模糊想法。AI
          会把对话整理成完整设定稿；之后你只需要继续说“增加”“改成”或“删除”。
        </p>
      </EmptyView>
    );
  }

  const setting = candidate.content.creativeSetting;
  const analysis = candidate.content.briefAnalysis;
  const classificationLabels =
    classification === null
      ? []
      : classificationSelectionLabels(classification, candidate.content.selection);
  if (setting === undefined) {
    return (
      <article className="creative-setting-live-document">
        <header className="creative-setting-live-document__hero">
          <div>
            <small>历史设定候选</small>
            <h2>{candidate.content.summary}</h2>
            <p>{candidate.content.rationale}</p>
          </div>
          <StatusPill readiness={agentWorkspace.reviewReadiness.state} status={candidate.status} />
        </header>
        <section className="creative-setting-live-section">
          <h3>这份候选来自旧版结构</h3>
          <p>在右侧发送一句修改要求，AI 会基于现有对话生成完整的作品设定稿。</p>
        </section>
        <ReviewActions
          actionable={hasActionableStoryCandidate(agentWorkspace)}
          candidateStatus={candidate.status}
          onCandidateReview={onCandidateReview}
          reviewBusy={reviewBusy}
        />
      </article>
    );
  }

  return (
    <article className="creative-setting-live-document">
      <header className="creative-setting-live-document__hero">
        <div>
          <small>{overview.mode === 'adaptation' ? '目标改编设定' : '原创作品设定'}</small>
          <h2>{setting.workingTitle}</h2>
          <p className="creative-setting-live-document__logline">{setting.logline}</p>
        </div>
        <StatusPill readiness={agentWorkspace.reviewReadiness.state} status={candidate.status} />
      </header>

      <DocumentSection title="作品概述">
        <p>{setting.storyOverview}</p>
      </DocumentSection>

      <DocumentSection title="背景与世界">
        <Definition label="时间与地点" value={setting.backgroundAndWorld.timeAndPlace} />
        <Definition label="世界前提" value={setting.backgroundAndWorld.worldPremise} />
        <BulletDefinition label="运行规则" values={setting.backgroundAndWorld.governingRules} />
      </DocumentSection>

      <DocumentSection title="故事驱动力">
        <Definition label="主角焦点" value={setting.storyEngine.protagonistFocus} />
        <Definition label="核心冲突" value={setting.storyEngine.centralConflict} />
        <Definition label="失败代价" value={setting.storyEngine.stakes} />
        <Definition label="故事方向" value={setting.storyEngine.direction} />
      </DocumentSection>

      <DocumentSection title="主题与观众体验">
        <Definition label="核心主题" value={setting.thematicDesign.centralTheme} />
        <Definition label="戏剧问题" value={setting.thematicDesign.dramaticQuestion} />
        <Definition label="情绪体验" value={setting.thematicDesign.emotionalExperience} />
        <Definition label="目标观众" value={analysis?.audienceDescription ?? '尚未明确'} />
      </DocumentSection>

      <DocumentSection title="表达方式">
        <Definition label="气质与风格" value={setting.creativeExpression.toneAndStyle} />
        <Definition label="节奏" value={setting.creativeExpression.pacing} />
        <Definition label="叙事视角" value={setting.creativeExpression.pointOfView} />
        {classificationLabels.length === 0 ? null : (
          <div className="creative-setting-live-tags" aria-label="AI 识别的故事坐标">
            {classificationLabels.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
        )}
      </DocumentSection>

      <DocumentSection title="创作边界">
        <ListColumn label="必须保留" values={analysis?.mustKeep ?? []} />
        <ListColumn label="明确排除" values={analysis?.avoid ?? []} />
        <ListColumn label="生产约束" values={analysis?.productionConstraints ?? []} />
      </DocumentSection>

      <ReviewActions
        actionable={hasActionableStoryCandidate(agentWorkspace)}
        candidateStatus={candidate.status}
        onCandidateReview={onCandidateReview}
        reviewBusy={reviewBusy}
      />
    </article>
  );
}

function ResearchView({ workspace }: { readonly workspace: CreativeBriefAgentWorkspace }) {
  const dossier = workspace.researchDossier;
  return (
    <article className="creative-setting-side-document">
      <ViewHeading
        icon={<FlaskConical aria-hidden="true" size={18} />}
        title="调研依据"
        description="作品设定生成后自动在后台检索真实来源。研究证据不会直接改写设定或 Story Bible；查不到和执行失败会明确反馈。"
      />
      {dossier === null ? (
        <InlineEmpty text="AI 尚未提出需要外部调研的问题。" />
      ) : (
        <>
          <div className={`creative-research-summary is-${dossier.status}`}>
            <span>{researchStatusIcon(dossier.status)}</span>
            <div>
              <strong>{researchStatusLabel(dossier.status)}</strong>
              <p>
                Bing Web · {dossier.completedTaskCount}/{dossier.totalTaskCount} 项完成
              </p>
            </div>
          </div>
          <ol className="creative-research-task-list">
            {dossier.tasks.map((task, index) => (
              <li key={task.taskId}>
                <header>
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <strong>{task.question}</strong>
                    <p>{task.purpose}</p>
                  </div>
                  <small className={`is-${task.status}`}>{researchTaskLabel(task.status)}</small>
                </header>
                {task.sources.length === 0 ? (
                  <ResearchTaskEmpty errorCode={task.errorCode} status={task.status} />
                ) : (
                  <div className="creative-research-sources">
                    {task.sources.map((source) => (
                      <article key={source.sourceId}>
                        <div>
                          <strong>{source.title}</strong>
                          <span>
                            {source.providerId} · {formatMessageTime(source.retrievedAt)}
                          </span>
                        </div>
                        <p>{source.excerpt}</p>
                        <a href={source.url} rel="noreferrer" target="_blank">
                          查看来源 <ExternalLink aria-hidden="true" size={12} />
                        </a>
                      </article>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </article>
  );
}

function QuestionView({
  busy,
  error,
  onSelect,
  workspace,
}: {
  readonly busy: boolean;
  readonly error: string | null;
  readonly onSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly workspace: CreativeBriefAgentWorkspace;
}) {
  const pending = actionableStoryDecisions(workspace);
  const resolved = workspace.decisions.filter(({ status }) => status === 'resolved');
  return (
    <article className="creative-setting-side-document">
      <ViewHeading
        icon={<ListChecks aria-hidden="true" size={18} />}
        title="创作决策"
        description="AI 已经把会改变作品方向的问题整理成可比较的方案。选择后会生成新的完整设定版本，不会直接写入正式事实。"
      />
      {pending.length === 0 ? (
        <InlineEmpty text="当前设定没有遗留的高影响问题。" />
      ) : (
        <section className="creative-decision-section">
          <h3>等待你的选择</h3>
          <ol className="creative-decision-list">
            {pending.map((decision) => (
              <li key={decision.decisionId}>
                <header>
                  <span>来自 v{decision.introducedRevision}</span>
                  <strong>{decision.question}</strong>
                  {decision.context === null ? null : <p>{decision.context}</p>}
                </header>
                {decision.kind !== 'choice' || decision.options?.length === 0 ? (
                  <p className="creative-decision-clarification">
                    旧版本只保存了问题，没有可验证的方案。请在右侧补充信息，AI
                    会在新版本中生成正式决策选项。
                  </p>
                ) : (
                  <div className="creative-decision-options">
                    {decision.options?.map((option) => {
                      const recommended = option.optionId === decision.recommendedOptionId;
                      return (
                        <button
                          aria-label={`选择方案：${option.label}`}
                          className={recommended ? 'is-recommended' : undefined}
                          disabled={busy}
                          key={option.optionId}
                          onClick={() => void onSelect(decision.decisionId, option.optionId)}
                          type="button"
                        >
                          <span>
                            <strong>{option.label}</strong>
                            {recommended ? <small>AI 推荐</small> : null}
                          </span>
                          <p>{option.description}</p>
                          <em>影响：{option.impact}</em>
                        </button>
                      );
                    })}
                    {decision.recommendationReason === null ? null : (
                      <p className="creative-decision-recommendation">
                        推荐理由：{decision.recommendationReason}
                      </p>
                    )}
                    {decision.allowCustom ? (
                      <small className="creative-decision-custom">
                        这些方向都不合适时，可以在右侧直接告诉 AI 你的自定义方案。
                      </small>
                    ) : null}
                  </div>
                )}
              </li>
            ))}
          </ol>
          {error === null ? null : <p className="creative-decision-error">{error}</p>}
          {busy ? (
            <p aria-live="polite" className="creative-decision-busy">
              AI 正在按所选方案生成新的完整设定…
            </p>
          ) : null}
        </section>
      )}
      {resolved.length === 0 ? null : (
        <section className="creative-decision-section is-resolved">
          <h3>已解决</h3>
          <ol className="creative-decision-resolved-list">
            {resolved.map((decision) => (
              <li key={decision.decisionId}>
                <CheckCircle2 aria-hidden="true" size={15} />
                <div>
                  <strong>{decision.question}</strong>
                  <p>{decision.resolution}</p>
                  <small>在 v{decision.resolvedRevision} 中解决</small>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}

function HistoryView({ workspace }: { readonly workspace: CreativeBriefAgentWorkspace }) {
  const revisions = workspace.candidateHistory;
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(
    revisions[0]?.candidate.candidateId ?? null,
  );
  const effectiveSelectedCandidateId = revisions.some(
    ({ candidate }) => candidate.candidateId === selectedCandidateId,
  )
    ? selectedCandidateId
    : (revisions[0]?.candidate.candidateId ?? null);
  const selected = revisions.find(
    ({ candidate }) => candidate.candidateId === effectiveSelectedCandidateId,
  );
  return (
    <article className="creative-setting-side-document">
      <ViewHeading
        icon={<Clock3 aria-hidden="true" size={18} />}
        title="版本历史"
        description="每次自然语言修改都会创建新的完整候选。历史不会被覆盖；你可以在右侧说“基于 v2 继续”。"
      />
      {revisions.length === 0 ? (
        <InlineEmpty text="还没有由 AI 生成的设定版本。" />
      ) : (
        <div className="creative-history-workspace">
          <ol className="creative-setting-history-list">
            {revisions.map((entry) => (
              <li key={entry.candidate.candidateId}>
                <button
                  className={
                    entry.candidate.candidateId === effectiveSelectedCandidateId
                      ? 'is-selected'
                      : undefined
                  }
                  onClick={() => setSelectedCandidateId(entry.candidate.candidateId)}
                  type="button"
                >
                  <span>v{entry.revision}</span>
                  <div>
                    <time dateTime={entry.candidate.createdAt}>
                      {formatMessageTime(entry.candidate.createdAt)}
                    </time>
                    <strong>
                      {entry.candidate.content.creativeSetting?.workingTitle ??
                        entry.candidate.content.summary}
                    </strong>
                    <small>{historyStatusLabel(entry.candidate.status)}</small>
                  </div>
                </button>
              </li>
            ))}
          </ol>
          {selected === undefined ? null : <HistoryPreview entry={selected} />}
        </div>
      )}
    </article>
  );
}

function HistoryPreview({
  entry,
}: {
  readonly entry: CreativeBriefAgentWorkspace['candidateHistory'][number];
}) {
  const setting = entry.candidate.content.creativeSetting;
  return (
    <article className="creative-history-preview">
      <header>
        <span>v{entry.revision}</span>
        <div>
          <h3>{setting?.workingTitle ?? entry.candidate.content.summary}</h3>
          <p>{entry.instruction}</p>
        </div>
      </header>
      {setting === undefined ? (
        <p>{entry.candidate.content.rationale}</p>
      ) : (
        <>
          <blockquote>{setting.logline}</blockquote>
          <Definition label="作品概述" value={setting.storyOverview} />
          <Definition label="时间与地点" value={setting.backgroundAndWorld.timeAndPlace} />
          <Definition label="世界前提" value={setting.backgroundAndWorld.worldPremise} />
          <Definition label="核心冲突" value={setting.storyEngine.centralConflict} />
          <Definition label="主题" value={setting.thematicDesign.centralTheme} />
          <Definition label="气质与风格" value={setting.creativeExpression.toneAndStyle} />
        </>
      )}
    </article>
  );
}

function ResearchTaskEmpty({
  errorCode,
  status,
}: {
  readonly errorCode: string | null;
  readonly status: 'needs_attention' | 'queued' | 'running' | 'succeeded';
}) {
  if (status === 'queued') return <p className="creative-research-task-empty">等待后台执行…</p>;
  if (status === 'running') return <p className="creative-research-task-empty">正在检索来源…</p>;
  const message =
    errorCode === 'RESEARCH_PRIVACY_BLOCKED'
      ? '项目隐私策略阻止了外部查询。'
      : errorCode === 'RESEARCH_NO_SOURCES'
        ? '没有找到可用的搜索来源，未使用模型记忆替代。'
        : '自动重试后仍未完成，请调整问题或稍后重试。';
  return <p className="creative-research-task-empty is-attention">{message}</p>;
}

function researchMeta(workspace: CreativeBriefAgentWorkspace): string {
  const dossier = workspace.researchDossier;
  const planned = workspace.latestCandidate?.content.briefAnalysis?.researchQuestions.length ?? 0;
  if (dossier === null) return planned === 0 ? '暂无任务' : '正在建立任务';
  if (dossier.status === 'needs_attention') return '有问题需要处理';
  if (dossier.status === 'succeeded') return `${dossier.totalTaskCount} 项已完成`;
  return `${dossier.completedTaskCount}/${dossier.totalTaskCount} 后台调研`;
}

function researchStatusLabel(
  status: 'needs_attention' | 'queued' | 'running' | 'succeeded',
): string {
  const labels = {
    needs_attention: '调研需要处理',
    queued: '调研已排队',
    running: '正在后台调研',
    succeeded: '调研已完成',
  } as const;
  return labels[status];
}

function researchStatusIcon(status: 'needs_attention' | 'queued' | 'running' | 'succeeded') {
  if (status === 'needs_attention') return <AlertCircle aria-hidden="true" size={16} />;
  if (status === 'succeeded') return <CheckCircle2 aria-hidden="true" size={16} />;
  return <LoaderCircle aria-hidden="true" size={16} />;
}

function researchTaskLabel(status: 'needs_attention' | 'queued' | 'running' | 'succeeded'): string {
  const labels = {
    needs_attention: '需要处理',
    queued: '等待中',
    running: '调研中',
    succeeded: '已完成',
  } as const;
  return labels[status];
}

function historyStatusLabel(status: 'adopted' | 'pending' | 'rejected'): string {
  return { adopted: '已确认', pending: '候选', rejected: '已放弃' }[status];
}

function DocumentSection({
  children,
  title,
}: {
  readonly children: ReactNode;
  readonly title: string;
}) {
  return (
    <section className="creative-setting-live-section">
      <h3>{title}</h3>
      <div className="creative-setting-live-section__content">{children}</div>
    </section>
  );
}

function Definition({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="creative-setting-live-definition">
      <strong>{label}</strong>
      <p>{value}</p>
    </div>
  );
}

function BulletDefinition({
  label,
  values,
}: {
  readonly label: string;
  readonly values: readonly string[];
}) {
  return (
    <div className="creative-setting-live-definition">
      <strong>{label}</strong>
      {values.length === 0 ? (
        <p>尚未明确</p>
      ) : (
        <ul>
          {values.map((value) => (
            <li key={value}>{value}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ListColumn({
  label,
  values,
}: {
  readonly label: string;
  readonly values: readonly string[];
}) {
  return (
    <div className="creative-setting-live-list-column">
      <strong>{label}</strong>
      {values.length === 0 ? (
        <p>尚未明确</p>
      ) : (
        <ul>
          {values.map((value) => (
            <li key={value}>{value}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewActions({
  actionable,
  candidateStatus,
  onCandidateReview,
  reviewBusy,
}: {
  readonly actionable: boolean;
  readonly candidateStatus: 'adopted' | 'pending' | 'rejected';
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly reviewBusy: boolean;
}) {
  if (candidateStatus !== 'pending' || !actionable) return null;
  return (
    <footer className="creative-setting-live-review">
      <span>继续在右侧说出修改，或确认当前版本。</span>
      <div>
        <button
          className="secondary-button"
          disabled={reviewBusy}
          onClick={() => void onCandidateReview('reject')}
          type="button"
        >
          放弃这版
        </button>
        <button
          className="primary-button"
          disabled={reviewBusy}
          onClick={() => void onCandidateReview('adopt')}
          type="button"
        >
          确认这版作品设定
        </button>
      </div>
    </footer>
  );
}

function StatusPill({
  readiness,
  status,
}: {
  readonly readiness: CreativeBriefAgentWorkspace['reviewReadiness']['state'];
  readonly status: 'adopted' | 'pending' | 'rejected';
}) {
  const labels = { adopted: '已确认', pending: 'AI 草稿', rejected: '已放弃' } as const;
  return (
    <span className={`creative-setting-live-status is-${status}`}>
      {readiness === 'stale' ? '历史草稿 · 上游已变化' : labels[status]}
    </span>
  );
}

function ViewHeading({
  description,
  icon,
  title,
}: {
  readonly description: string;
  readonly icon: ReactNode;
  readonly title: string;
}) {
  return (
    <header className="creative-setting-side-document__header">
      <span>{icon}</span>
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </header>
  );
}

function EmptyView({
  children,
  icon,
  title,
}: {
  readonly children: ReactNode;
  readonly icon: ReactNode;
  readonly title: string;
}) {
  return (
    <section className="creative-setting-live-empty">
      <span>{icon}</span>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function InlineEmpty({ text }: { readonly text: string }) {
  return (
    <div className="creative-setting-inline-empty">
      <CheckCircle2 aria-hidden="true" size={17} />
      <p>{text}</p>
    </div>
  );
}

function targetClassificationScope(
  snapshot: CreativeClassificationSnapshot | null,
): NarrativeClassificationScopeSnapshot | undefined {
  if (snapshot?.narrative.state !== 'ready') return undefined;
  return snapshot.narrative.scopes.find(({ canonScope }) => canonScope.kind === 'target');
}

function classificationSelectionLabels(
  snapshot: CreativeClassificationSnapshot,
  selection: NonNullable<
    NarrativeClassificationScopeSnapshot['currentClassification']
  >['selection'],
): readonly string[] {
  return [
    selection.storyEraTermId,
    selection.worldModeTermId,
    selection.primaryGenreTermId,
    ...selection.secondaryGenreTermIds,
    ...selection.settingTermIds,
    ...selection.toneTermIds,
  ]
    .filter((termId): termId is string => termId !== null && !termId.endsWith('.unspecified'))
    .map(
      (termId) =>
        snapshot.vocabularyRelease.terms.find((term) => term.termId === termId)?.label ?? termId,
    );
}

function formatMessageTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value));
}
