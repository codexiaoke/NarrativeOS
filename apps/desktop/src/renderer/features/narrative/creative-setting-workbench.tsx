import { CheckCircle2, Clock3, FlaskConical, ListChecks, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';

import type {
  CreativeBriefAgentWorkspace,
  CreativeClassificationSnapshot,
  NarrativeClassificationScopeSnapshot,
  NarrativeOverview,
} from '@narrativeos/contracts';

import type { CreativeSettingSection } from './creative-setting-workbench-model';

interface CreativeSettingOutlineProps {
  readonly agentWorkspace: CreativeBriefAgentWorkspace;
  readonly classification: CreativeClassificationSnapshot | null;
  readonly onSectionChange: (section: CreativeSettingSection) => void;
  readonly section: CreativeSettingSection;
}

interface CreativeSettingCanvasProps {
  readonly agentWorkspace: CreativeBriefAgentWorkspace;
  readonly classification: CreativeClassificationSnapshot | null;
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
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
  const researchCount = candidate?.content.briefAnalysis?.researchQuestions.length ?? 0;
  const questionCount = candidate?.content.openQuestions.length ?? 0;
  const revisionCount = agentWorkspace.messages.filter(
    ({ candidateId, role }) => role === 'assistant' && candidateId !== null,
  ).length;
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
          : candidate.status === 'pending'
            ? '当前草稿待确认'
            : targetClassification === null || targetClassification === undefined
              ? '草稿已保存'
              : `已确认 v${targetClassification.version}`,
    },
    {
      id: 'research',
      label: '调研依据',
      meta: researchCount === 0 ? '暂无计划' : `${researchCount} 项待调研`,
    },
    {
      id: 'questions',
      label: '待确认问题',
      meta: questionCount === 0 ? '暂无问题' : `${questionCount} 项待决定`,
    },
    {
      id: 'history',
      label: '修改记录',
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
  if (props.section === 'questions') return <QuestionView workspace={props.agentWorkspace} />;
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
          <StatusPill status={candidate.status} />
        </header>
        <section className="creative-setting-live-section">
          <h3>这份候选来自旧版结构</h3>
          <p>在右侧发送一句修改要求，AI 会基于现有对话生成完整的作品设定稿。</p>
        </section>
        <ReviewActions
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
        <StatusPill status={candidate.status} />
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
        candidateStatus={candidate.status}
        onCandidateReview={onCandidateReview}
        reviewBusy={reviewBusy}
      />
    </article>
  );
}

function ResearchView({ workspace }: { readonly workspace: CreativeBriefAgentWorkspace }) {
  const researchQuestions =
    workspace.latestCandidate?.content.briefAnalysis?.researchQuestions ?? [];
  return (
    <article className="creative-setting-side-document">
      <ViewHeading
        icon={<FlaskConical aria-hidden="true" size={18} />}
        title="调研依据"
        description="这里区分需要外部查证的问题和已经验证的依据。当前只生成调研计划，不会把模型记忆伪装成来源。"
      />
      {researchQuestions.length === 0 ? (
        <InlineEmpty text="AI 尚未提出需要外部调研的问题。" />
      ) : (
        <ol className="creative-setting-numbered-list">
          {researchQuestions.map((item) => (
            <li key={item.question}>
              <strong>{item.question}</strong>
              <p>{item.purpose}</p>
              <small>待调研</small>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

function QuestionView({ workspace }: { readonly workspace: CreativeBriefAgentWorkspace }) {
  const questions = workspace.latestCandidate?.content.openQuestions ?? [];
  return (
    <article className="creative-setting-side-document">
      <ViewHeading
        icon={<ListChecks aria-hidden="true" size={18} />}
        title="待确认问题"
        description="只保留会明显改变作品方向、且不能由 AI 擅自决定的问题。直接在右侧回答即可更新设定稿。"
      />
      {questions.length === 0 ? (
        <InlineEmpty text="当前设定没有遗留的高影响问题。" />
      ) : (
        <ol className="creative-setting-numbered-list is-questions">
          {questions.map((question) => (
            <li key={question}>
              <p>{question}</p>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

function HistoryView({ workspace }: { readonly workspace: CreativeBriefAgentWorkspace }) {
  const revisions = [...workspace.messages]
    .filter(({ candidateId, role }) => role === 'assistant' && candidateId !== null)
    .reverse();
  return (
    <article className="creative-setting-side-document">
      <ViewHeading
        icon={<Clock3 aria-hidden="true" size={18} />}
        title="修改记录"
        description="每次自然语言修改都会产生新的 Agent Run 和候选，不会覆盖数据库中的历史运行。"
      />
      {revisions.length === 0 ? (
        <InlineEmpty text="还没有由 AI 生成的设定版本。" />
      ) : (
        <ol className="creative-setting-history-list">
          {revisions.map((message, index) => (
            <li key={message.messageId}>
              <span>v{revisions.length - index}</span>
              <div>
                <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
                <p>{message.content}</p>
              </div>
            </li>
          ))}
        </ol>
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
  candidateStatus,
  onCandidateReview,
  reviewBusy,
}: {
  readonly candidateStatus: 'adopted' | 'pending' | 'rejected';
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly reviewBusy: boolean;
}) {
  if (candidateStatus !== 'pending') return null;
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

function StatusPill({ status }: { readonly status: 'adopted' | 'pending' | 'rejected' }) {
  const labels = { adopted: '已确认', pending: 'AI 草稿', rejected: '已放弃' } as const;
  return <span className={`creative-setting-live-status is-${status}`}>{labels[status]}</span>;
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
