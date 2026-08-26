import { CheckCircle2, Clock3, ListChecks, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import type { NarrativeOverview, StoryAgentWorkspace } from '@narrativeos/contracts';

import type { StoryCoreSection } from './story-core-workbench-model';
import {
  actionableStoryDecisions,
  hasActionableStoryCandidate,
  staleStoryCandidateMessage,
} from './story-workbench-model';

interface StoryCoreOutlineProps {
  readonly onSectionChange: (section: StoryCoreSection) => void;
  readonly overview: NarrativeOverview;
  readonly section: StoryCoreSection;
  readonly workspace: StoryAgentWorkspace;
}

interface StoryCoreCanvasProps extends StoryCoreOutlineProps {
  readonly blockedReason: string | null;
  readonly decisionBusy: boolean;
  readonly decisionError: string | null;
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onGenerate: () => Promise<void>;
  readonly reviewBusy: boolean;
}

export function StoryCoreOutline({
  onSectionChange,
  overview,
  section,
  workspace,
}: StoryCoreOutlineProps) {
  const pending = actionableStoryDecisions(workspace).length;
  const documentStatus = hasActionableStoryCandidate(workspace)
    ? '当前候选待确认'
    : overview.currentStoryDesign.storyCore === null
      ? '等待 AI 生成'
      : `已确认 v${overview.currentStoryDesign.version}`;
  const items: readonly {
    readonly id: StoryCoreSection;
    readonly label: string;
    readonly meta: string;
  }[] = [
    { id: 'document', label: '故事核心稿', meta: documentStatus },
    {
      id: 'decisions',
      label: '创作决策',
      meta: pending === 0 ? '暂无待选' : `${pending} 项待选择`,
    },
    {
      id: 'history',
      label: '版本历史',
      meta:
        workspace.candidateHistory.length === 0
          ? '暂无版本'
          : `${workspace.candidateHistory.length} 个版本`,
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

export function StoryCoreCanvas(props: StoryCoreCanvasProps) {
  if (props.section === 'decisions') return <DecisionView {...props} />;
  if (props.section === 'history') return <HistoryView workspace={props.workspace} />;
  return <DocumentView {...props} />;
}

function DocumentView({
  blockedReason,
  decisionBusy,
  onCandidateReview,
  onGenerate,
  overview,
  reviewBusy,
  workspace,
}: StoryCoreCanvasProps) {
  const candidate = workspace.latestCandidate;
  const core = candidate?.content.storyCore ?? overview.currentStoryDesign.storyCore;
  if (core === null || core === undefined) {
    return (
      <div className="creative-setting-live-empty">
        <span>
          <Sparkles aria-hidden="true" size={20} />
        </span>
        <h2>{blockedReason === null ? '让 AI 生成完整故事核心' : '故事核心尚未进入创作阶段'}</h2>
        <p>
          {blockedReason ??
            'AI 会读取已确认的作品设定、分类和调研证据，一次形成完整候选稿，并把真正会改变方向的问题整理成可直接选择的方案。'}
        </p>
        {blockedReason === null ? (
          <button
            className="primary-button"
            disabled={decisionBusy}
            onClick={() => void onGenerate()}
            type="button"
          >
            {decisionBusy ? '正在生成' : '生成第一版故事核心'}
          </button>
        ) : null}
      </div>
    );
  }
  const title = candidate?.content.title ?? overview.currentStoryDesign.title;
  const logline = candidate?.content.logline ?? overview.currentStoryDesign.logline;
  const staleMessage = staleStoryCandidateMessage(workspace.reviewReadiness);
  return (
    <article className="creative-setting-live-document story-core-document">
      <header className="creative-setting-live-document__hero">
        <div>
          <small>STORY CORE</small>
          <h2>{title}</h2>
          <p className="creative-setting-live-document__logline">{logline}</p>
        </div>
        <StatusPill status={candidate?.status ?? 'adopted'} />
      </header>

      {staleMessage === null ? null : (
        <div className="creative-setting-live-review">
          <span>{staleMessage}</span>
        </div>
      )}

      <DocumentSection title="故事前提">
        <p>{core.premise}</p>
        <Definition label="核心戏剧问题" value={core.dramaticQuestion} />
      </DocumentSection>
      <DocumentSection title="主角驱动力">
        <Definition label="主角角色" value={core.protagonistDrive.role} />
        <Definition label="外在目标" value={core.protagonistDrive.externalGoal} />
        <Definition label="内在需要" value={core.protagonistDrive.innerNeed} />
      </DocumentSection>
      <DocumentSection title="核心冲突">
        <Definition label="对抗力量" value={core.centralConflict.opposition} />
        <Definition label="不可两全" value={core.centralConflict.dilemma} />
      </DocumentSection>
      <DocumentSection title="失败代价">
        <Definition label="个人代价" value={core.stakes.personal} />
        <Definition label="关系代价" value={core.stakes.relational} />
        <Definition label="更大范围" value={core.stakes.wider} />
      </DocumentSection>
      <DocumentSection title="主题论证">
        <Definition label="故事立场" value={core.thematicArgument.position} />
        <Definition label="反方立场" value={core.thematicArgument.counterPosition} />
        <Definition label="人物转变" value={core.thematicArgument.transformation} />
      </DocumentSection>
      <DocumentSection title="故事引擎">
        <Definition label="持续运转机制" value={core.storyEngine.recurringMechanism} />
        <Definition label="升级方式" value={core.storyEngine.escalationPattern} />
      </DocumentSection>
      <DocumentSection title="情感承诺">
        <Definition label="观众体验" value={core.emotionalPromise.audienceExperience} />
        <Definition label="结局方向" value={core.emotionalPromise.endingDirection} />
      </DocumentSection>

      {hasActionableStoryCandidate(workspace) ? (
        <div className="creative-setting-live-review">
          <span>采用后创建新的正式 StoryDesignVersion；不会自动写入人物、事件或场景。</span>
          <div>
            <button
              className="secondary-button"
              disabled={reviewBusy}
              onClick={() => void onCandidateReview('reject')}
              type="button"
            >
              放弃候选
            </button>
            <button
              className="primary-button"
              disabled={reviewBusy}
              onClick={() => void onCandidateReview('adopt')}
              type="button"
            >
              {reviewBusy ? '处理中' : '采用为正式故事核心'}
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function DecisionView(props: StoryCoreCanvasProps) {
  const pending = actionableStoryDecisions(props.workspace);
  const resolved = props.workspace.decisions.filter(({ status }) => status === 'resolved');
  return (
    <article className="creative-setting-side-document">
      <ViewHeading
        icon={<ListChecks aria-hidden="true" size={18} />}
        title="创作决策"
        description="AI 默认给出互斥方案、推荐项和具体影响。点击一个选项后，AI 会据此重写完整故事核心稿。"
      />
      {pending.length === 0 ? (
        <InlineEmpty text="当前故事核心没有遗留的高影响决策。" />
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
                {decision.kind === 'choice' ? (
                  <div className="creative-decision-options">
                    {decision.options.map((option) => {
                      const recommended = option.optionId === decision.recommendedOptionId;
                      return (
                        <button
                          className={recommended ? 'is-recommended' : undefined}
                          disabled={props.decisionBusy}
                          key={option.optionId}
                          onClick={() =>
                            void props.onDecisionSelect(decision.decisionId, option.optionId)
                          }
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
                  </div>
                ) : (
                  <p className="creative-decision-clarification">请在右侧对话中补充这一信息。</p>
                )}
              </li>
            ))}
          </ol>
          {props.decisionError === null ? null : (
            <p className="creative-decision-error">{props.decisionError}</p>
          )}
          {props.decisionBusy ? (
            <p className="creative-decision-busy">AI 正在按所选方案重写完整故事核心稿…</p>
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

function HistoryView({ workspace }: { readonly workspace: StoryAgentWorkspace }) {
  const revisions = workspace.candidateHistory;
  const [selectedId, setSelectedId] = useState<string | null>(
    revisions[0]?.candidate.candidateId ?? null,
  );
  const selected =
    revisions.find(({ candidate }) => candidate.candidateId === selectedId) ?? revisions[0];
  return (
    <article className="creative-setting-side-document">
      <ViewHeading
        icon={<Clock3 aria-hidden="true" size={18} />}
        title="版本历史"
        description="每次生成或自然语言修改都会留下完整候选，旧版本不会被覆盖。"
      />
      {revisions.length === 0 ? (
        <InlineEmpty text="还没有由 AI 生成的故事核心版本。" />
      ) : (
        <div className="creative-history-workspace">
          <ol className="creative-setting-history-list">
            {revisions.map((entry) => (
              <li key={entry.candidate.candidateId}>
                <button
                  className={
                    entry.candidate.candidateId === selected?.candidate.candidateId
                      ? 'is-selected'
                      : undefined
                  }
                  onClick={() => setSelectedId(entry.candidate.candidateId)}
                  type="button"
                >
                  <span>v{entry.revision}</span>
                  <div>
                    <time dateTime={entry.candidate.createdAt}>
                      {formatTime(entry.candidate.createdAt)}
                    </time>
                    <strong>{entry.candidate.content.title}</strong>
                    <small>{statusLabel(entry.candidate.status)}</small>
                  </div>
                </button>
              </li>
            ))}
          </ol>
          {selected === undefined ? null : (
            <article className="creative-history-preview">
              <header>
                <span>v{selected.revision}</span>
                <div>
                  <h3>{selected.candidate.content.title}</h3>
                  <p>{selected.instruction}</p>
                </div>
              </header>
              <blockquote>{selected.candidate.content.logline}</blockquote>
              <Definition
                label="故事前提"
                value={selected.candidate.content.storyCore?.premise ?? '旧版候选未包含完整结构。'}
              />
              <Definition label="主题方向" value={selected.candidate.content.themeDirection} />
            </article>
          )}
        </div>
      )}
    </article>
  );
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

function InlineEmpty({ text }: { readonly text: string }) {
  return (
    <div className="creative-setting-inline-empty">
      <CheckCircle2 aria-hidden="true" size={15} />
      <p>{text}</p>
    </div>
  );
}

function StatusPill({ status }: { readonly status: 'adopted' | 'pending' | 'rejected' }) {
  return (
    <span className={`creative-setting-live-status is-${status}`}>
      {{ adopted: '已确认', pending: '候选待确认', rejected: '已放弃' }[status]}
    </span>
  );
}

function statusLabel(status: 'adopted' | 'pending' | 'rejected'): string {
  return { adopted: '已确认', pending: '候选', rejected: '已放弃' }[status];
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
  }).format(new Date(value));
}
