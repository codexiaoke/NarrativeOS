import {
  BookOpenCheck,
  CheckCircle2,
  CircleAlert,
  FileText,
  FlaskConical,
  ShieldCheck,
  Tags,
} from 'lucide-react';
import type { ReactNode } from 'react';

import type {
  CreativeBriefAgentWorkspace,
  CreativeClassificationSnapshot,
  NarrativeClassificationScopeSnapshot,
  NarrativeOntologySnapshot,
  NarrativeOverview,
} from '@narrativeos/contracts';

import { CreativeBriefClassificationEditor } from './creative-brief-classification-editor';
import type { CreativeSettingSection } from './creative-setting-workbench-model';

interface CreativeSettingSharedProps {
  readonly agentWorkspace: CreativeBriefAgentWorkspace;
  readonly classification: CreativeClassificationSnapshot | null;
  readonly ontology: NarrativeOntologySnapshot | null;
  readonly overview: NarrativeOverview;
}

interface CreativeSettingOutlineProps {
  readonly agentWorkspace: CreativeBriefAgentWorkspace;
  readonly classification: CreativeClassificationSnapshot | null;
  readonly onSectionChange: (section: CreativeSettingSection) => void;
  readonly overview: NarrativeOverview;
  readonly section: CreativeSettingSection;
}

interface CreativeSettingCanvasProps extends CreativeSettingSharedProps {
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onClassificationSaved: () => Promise<void>;
  readonly projectId: string;
  readonly reviewBusy: boolean;
  readonly section: CreativeSettingSection;
}

export function CreativeSettingOutline({
  agentWorkspace,
  classification,
  onSectionChange,
  overview,
  section,
}: CreativeSettingOutlineProps) {
  const candidate = agentWorkspace.latestCandidate;
  const targetClassification = targetClassificationScope(classification)?.currentClassification;
  const researchCount = candidate?.content.briefAnalysis?.researchQuestions.length ?? 0;
  const openQuestionCount = candidate?.content.openQuestions.length ?? 0;
  const items: readonly {
    readonly id: CreativeSettingSection;
    readonly label: string;
    readonly meta: string;
  }[] = [
    {
      id: 'brief',
      label: '创作简报',
      meta:
        candidate === null
          ? '等待 AI 分析'
          : candidate.status === 'pending'
            ? '候选待确认'
            : candidate.status === 'adopted'
              ? '候选已采用'
              : '最近候选已拒绝',
    },
    {
      id: 'delivery',
      label: '交付目标',
      meta: classification === null ? '读取中' : deliveryFormLabel(classification),
    },
    {
      id: 'research',
      label: '调研与澄清',
      meta:
        researchCount + openQuestionCount === 0
          ? '暂无计划'
          : `${researchCount} 项待调研 · ${openQuestionCount} 项待决定`,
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
      id: 'boundaries',
      label: '事实边界',
      meta: overview.mode === 'adaptation' ? '来源 / 目标隔离' : '目标正典',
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
  if (props.section === 'delivery')
    return <DeliveryTargetPanel classification={props.classification} />;
  if (props.section === 'research') return <ResearchAndClarificationPanel {...props} />;
  if (props.section === 'classification') return <ClassificationPanel {...props} />;
  if (props.section === 'boundaries') return <FactBoundariesPanel {...props} />;
  return <CreativeBriefOverview {...props} />;
}

function CreativeBriefOverview(props: CreativeSettingCanvasProps) {
  const candidate = props.agentWorkspace.latestCandidate;
  const analysis = candidate?.content.briefAnalysis;
  const firstUserMessage =
    props.agentWorkspace.messages.find(({ role }) => role === 'user') ?? null;
  const targetSelection =
    candidate?.content.selection ??
    targetClassificationScope(props.classification)?.currentClassification?.selection ??
    null;
  const classificationTerms =
    props.classification === null || targetSelection === null
      ? []
      : classificationSelectionLabels(props.classification, targetSelection);
  const hasDescription = firstUserMessage !== null;
  const hasAnalysis = candidate !== null;
  const hasResearchPlan = (analysis?.researchQuestions.length ?? 0) > 0;
  const currentClassification = targetClassificationScope(
    props.classification,
  )?.currentClassification;
  const isConfirmed = currentClassification !== null && currentClassification !== undefined;

  return (
    <article className="creative-setting-document">
      <header className="creative-setting-document__header">
        <div>
          <small>创作设定</small>
          <h2>从你的原始想法形成可追溯的创作简报</h2>
          <p>AI 先分析、列出待调研问题和高影响决定；所有候选都要经过你确认。</p>
        </div>
        <span className={candidate?.status === 'pending' ? 'is-warning' : 'is-neutral'}>
          {candidate === null
            ? '等待分析'
            : candidate.status === 'pending'
              ? '候选待确认'
              : candidate.status === 'adopted'
                ? '候选已采用'
                : '最近候选已拒绝'}
        </span>
      </header>

      <section className="creative-setting-path" aria-label="创作设定内部流程">
        <ProgressItem complete={hasDescription} index="01" label="描述想法" />
        <ProgressItem complete={hasAnalysis} index="02" label="AI 分析" />
        <ProgressItem complete={hasResearchPlan} index="03" label="列出调研计划" />
        <ProgressItem complete={isConfirmed} index="04" label="确认设定" />
      </section>

      <SectionHeading meta="保留最初表达，不被 AI 回复覆盖" title="原始创作描述" />
      {firstUserMessage === null ? (
        <EmptySection
          icon={<FileText aria-hidden="true" size={18} />}
          text="在右侧告诉 AI 你想创作什么，第一条消息会保留为原始创作描述。"
        />
      ) : (
        <section className="creative-setting-original">
          <small>{formatMessageTime(firstUserMessage.createdAt)}</small>
          <p>{firstUserMessage.content}</p>
        </section>
      )}

      <SectionHeading meta="来自最近一次结构化候选" title="AI 理解形成的创作简报" />
      {candidate === null ? (
        <EmptySection
          icon={<BookOpenCheck aria-hidden="true" size={18} />}
          text="继续在右侧描述你的意图。AI 完成分析后，这里会显示核心体验、受众、优先级与约束。"
        />
      ) : (
        <>
          <section className="creative-setting-summary">
            <div>
              <small>希望创造的核心体验</small>
              <h3>{analysis?.desiredExperience ?? candidate.content.summary}</h3>
              <p>{candidate.content.rationale}</p>
              {classificationTerms.length === 0 ? null : (
                <div className="creative-setting-tags" aria-label="识别到的故事分类线索">
                  {classificationTerms.map((label) => (
                    <span key={label}>{label}</span>
                  ))}
                </div>
              )}
            </div>
            <dl>
              <div>
                <dt>创作方式</dt>
                <dd>{props.overview.mode === 'adaptation' ? '改编' : '原创'}</dd>
              </div>
              <div>
                <dt>目标交付</dt>
                <dd>{deliveryFormLabel(props.classification)}</dd>
              </div>
              <div>
                <dt>目标受众</dt>
                <dd>{analysis?.audienceDescription ?? '尚未明确'}</dd>
              </div>
              <div>
                <dt>创作优先级</dt>
                <dd>{joinValues(analysis?.creativePriorities)}</dd>
              </div>
            </dl>
          </section>

          <SectionHeading meta="约束后续 Agent，不会自动写入 Story Bible" title="创作约束" />
          <section className="creative-setting-constraint-grid">
            <ConstraintGroup label="必须保留" values={analysis?.mustKeep} />
            <ConstraintGroup label="明确排除" values={analysis?.avoid} />
            <ConstraintGroup label="生产边界" values={analysis?.productionConstraints} />
          </section>

          <CandidateReviewActions
            candidateStatus={candidate.status}
            onCandidateReview={props.onCandidateReview}
            reviewBusy={props.reviewBusy}
          />
        </>
      )}

      <section className="creative-setting-handoff">
        <div>
          <strong>交给后续阶段的只是已确认线索</strong>
          <p>时代、地点、世界规则、人物和事件仍需在各自阶段建立，创作设定不会提前写入故事事实。</p>
        </div>
        <ShieldCheck aria-hidden="true" size={19} />
      </section>
    </article>
  );
}

function DeliveryTargetPanel({
  classification,
}: {
  readonly classification: CreativeClassificationSnapshot | null;
}) {
  if (classification === null) {
    return <EmptySection icon={<CircleAlert size={18} />} text="项目交付分类尚未加载。" />;
  }
  const delivery = classification.delivery;
  const facts = [
    ['交付形态', deliveryFormLabel(classification)],
    ['项目结构', formatDeliveryStructure(delivery.structure)],
    ['主要平台', platformLabel(delivery.primaryPlatform)],
    ['画面比例', delivery.aspectRatio],
    ['语言', languageLabel(delivery.language)],
    ['隐私边界', privacyLabel(delivery.privacy)],
    ['质量目标', qualityLabel(delivery.quality)],
    ['权利状态', rightsLabel(delivery.rights)],
  ] as const;
  return (
    <article className="creative-setting-document">
      <header className="creative-setting-document__header">
        <div>
          <small>交付目标</small>
          <h2>{deliveryFormLabel(classification)}</h2>
          <p>这里引用项目正式 Delivery Classification，不在故事阶段复制或重新定义。</p>
        </div>
        <span className="is-confirmed">正式 v{delivery.version}</span>
      </header>
      <section className="creative-setting-fact-table">
        {facts.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </section>
      <section className="creative-setting-boundary-note">
        <ShieldCheck aria-hidden="true" size={18} />
        <div>
          <strong>交付形态不等于故事分类</strong>
          <p>短剧、动态漫画或电影不会自动推导故事时代、题材、世界类型、叙事场域或视觉风格。</p>
        </div>
      </section>
    </article>
  );
}

function ResearchAndClarificationPanel(props: CreativeSettingCanvasProps) {
  const candidate = props.agentWorkspace.latestCandidate;
  const researchQuestions = candidate?.content.briefAnalysis?.researchQuestions ?? [];
  const openQuestions = candidate?.content.openQuestions ?? [];
  return (
    <article className="creative-setting-document">
      <header className="creative-setting-document__header">
        <div>
          <small>调研与澄清</small>
          <h2>把需要查证的问题和需要你决定的问题分开</h2>
          <p>研究问题不能靠模型记忆冒充结论；用户选择也不能由 Agent 静默代替。</p>
        </div>
        <span className={researchQuestions.length + openQuestions.length > 0 ? 'is-warning' : ''}>
          {researchQuestions.length + openQuestions.length} 项待处理
        </span>
      </header>

      <SectionHeading meta="当前只形成计划，尚未执行外部检索" title="待调研问题" />
      {researchQuestions.length === 0 ? (
        <EmptySection
          icon={<FlaskConical aria-hidden="true" size={18} />}
          text="还没有结构化调研计划。继续描述故事方向后，AI 会提出需要查证的事实与比较问题。"
        />
      ) : (
        <section className="creative-setting-research-list">
          {researchQuestions.map((item, index) => (
            <article key={`${item.question}-${index}`}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              <div>
                <strong>{item.question}</strong>
                <p>{item.purpose}</p>
              </div>
              <small>待调研</small>
            </article>
          ))}
        </section>
      )}

      <section className="creative-setting-research-warning" role="note">
        <CircleAlert aria-hidden="true" size={17} />
        <p>
          当前切片不包含网页搜索、来源快照和 Research Dossier。没有来源的内容不会显示为“已调研”。
        </p>
      </section>

      <SectionHeading meta="这些选择会改变后续结构" title="待你确认的问题" />
      {openQuestions.length === 0 ? (
        <EmptySection icon={<CheckCircle2 size={18} />} text="最近候选没有遗留高影响决定。" />
      ) : (
        <section className="creative-setting-question-list">
          {openQuestions.map((question, index) => (
            <article key={question}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              <p>{question}</p>
            </article>
          ))}
        </section>
      )}
    </article>
  );
}

function ClassificationPanel(props: CreativeSettingCanvasProps) {
  const targetScope = targetClassificationScope(props.classification);
  const candidate = props.agentWorkspace.latestCandidate;
  if (props.classification === null || targetScope === undefined) {
    return (
      <EmptySection icon={<Tags size={18} />} text="目标正典或分类词汇尚未就绪，请重新加载项目。" />
    );
  }
  return (
    <div className="creative-setting-classification-stack">
      {candidate?.status === 'pending' ? (
        <CandidateDiff
          candidate={candidate.content}
          classification={props.classification}
          current={targetScope.currentClassification?.selection ?? null}
          onCandidateReview={props.onCandidateReview}
          reviewBusy={props.reviewBusy}
        />
      ) : null}
      <CreativeBriefClassificationEditor
        key={
          targetScope.currentClassification?.narrativeClassificationVersionId ??
          'classification-new'
        }
        onSaved={props.onClassificationSaved}
        projectId={props.projectId}
        snapshot={props.classification}
        targetScope={targetScope}
      />
    </div>
  );
}

function FactBoundariesPanel({ ontology, overview }: CreativeSettingCanvasProps) {
  return (
    <article className="creative-setting-document">
      <header className="creative-setting-document__header">
        <div>
          <small>事实边界</small>
          <h2>模式、正典与本体共同约束 Agent</h2>
          <p>这些是系统边界，不是要求创作者填写的故事内容。</p>
        </div>
        <span className="is-confirmed">已建立</span>
      </header>
      <section className="creative-setting-boundary-grid">
        <article>
          <small>创作模式</small>
          <h3>{overview.mode === 'adaptation' ? '改编项目' : '原创项目'}</h3>
          <p>
            {overview.mode === 'adaptation'
              ? '原作信息与目标改编信息分别归属 Source Canon 和 Target Canon。'
              : '所有正式故事事实从 Target Canon 开始建立。'}
          </p>
        </article>
        <article>
          <small>目标正典</small>
          <h3>{overview.targetCanon.label}</h3>
          <p>当前故事工作流唯一允许写入的正典范围；Agent 输出仍需显式采用。</p>
        </article>
        <article>
          <small>本体绑定</small>
          <h3>{overview.currentStoryBaseline.ontologyVersionKey}</h3>
          <p>
            {ontology?.state === 'ready'
              ? `${ontology.release.types.length} 类实体 · ${ontology.release.relations.length} 类关系 · 项目绑定 v${ontology.binding.version}`
              : '本体尚未就绪。'}
          </p>
        </article>
      </section>
      {overview.sourceCanons.length === 0 ? null : (
        <>
          <SectionHeading meta="不会被目标改编覆盖" title="来源正典" />
          <section className="creative-setting-source-canons">
            {overview.sourceCanons.map((canon) => (
              <div key={canon.canonScopeId}>
                <strong>{canon.label}</strong>
                <small>只保存原作来源事实和抽取结果</small>
              </div>
            ))}
          </section>
        </>
      )}
      <section className="creative-setting-boundary-note">
        <ShieldCheck aria-hidden="true" size={18} />
        <div>
          <strong>创作设定不会提前建立故事事实</strong>
          <p>人物、地点、事件、关系和世界规则要到后续阶段提出并采用。</p>
        </div>
      </section>
    </article>
  );
}

function CandidateDiff({
  candidate,
  classification,
  current,
  onCandidateReview,
  reviewBusy,
}: {
  readonly candidate: NonNullable<CreativeBriefAgentWorkspace['latestCandidate']>['content'];
  readonly classification: CreativeClassificationSnapshot;
  readonly current:
    NonNullable<NarrativeClassificationScopeSnapshot['currentClassification']>['selection'] | null;
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly reviewBusy: boolean;
}) {
  const next = candidate.selection;
  const rows = [
    [
      '故事时代',
      current === null ? '未配置' : termLabel(classification, current.storyEraTermId),
      termLabel(classification, next.storyEraTermId),
    ],
    [
      '世界类型',
      current === null ? '未配置' : termLabel(classification, current.worldModeTermId),
      termLabel(classification, next.worldModeTermId),
    ],
    [
      '主题材',
      current?.primaryGenreTermId === null || current === null
        ? '未指定'
        : termLabel(classification, current.primaryGenreTermId),
      next.primaryGenreTermId === null
        ? '未指定'
        : termLabel(classification, next.primaryGenreTermId),
    ],
    [
      '叙事场域',
      current === null ? '未配置' : termLabels(classification, current.settingTermIds),
      termLabels(classification, next.settingTermIds),
    ],
    [
      '叙事基调',
      current === null ? '未配置' : termLabels(classification, current.toneTermIds),
      termLabels(classification, next.toneTermIds),
    ],
  ] as const;
  return (
    <article className="creative-setting-candidate-diff">
      <header>
        <div>
          <small>AI 分类候选 · 待评审</small>
          <h2>{candidate.summary}</h2>
          <p>{candidate.rationale}</p>
        </div>
      </header>
      <section>
        <div className="is-heading">
          <span>维度</span>
          <span>当前正式版本</span>
          <span>候选</span>
        </div>
        {rows.map(([label, currentValue, nextValue]) => (
          <div key={label}>
            <strong>{label}</strong>
            <span>{currentValue}</span>
            <span>{nextValue}</span>
          </div>
        ))}
      </section>
      <CandidateReviewActions
        candidateStatus="pending"
        onCandidateReview={onCandidateReview}
        reviewBusy={reviewBusy}
      />
    </article>
  );
}

function CandidateReviewActions({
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
    <footer className="creative-setting-review-actions">
      <span>采用后创建正式 Target Narrative Classification Version。</span>
      <div>
        <button
          className="secondary-button"
          disabled={reviewBusy}
          onClick={() => void onCandidateReview('reject')}
          type="button"
        >
          拒绝候选
        </button>
        <button
          className="primary-button"
          disabled={reviewBusy}
          onClick={() => void onCandidateReview('adopt')}
          type="button"
        >
          采用候选
        </button>
      </div>
    </footer>
  );
}

function ProgressItem({
  complete,
  index,
  label,
}: {
  readonly complete: boolean;
  readonly index: string;
  readonly label: string;
}) {
  return (
    <div className={complete ? 'is-complete' : 'is-pending'}>
      <span>{complete ? <CheckCircle2 aria-hidden="true" size={13} /> : index}</span>
      <strong>{label}</strong>
      <small>{complete ? '已具备' : '待完成'}</small>
    </div>
  );
}

function SectionHeading({ meta, title }: { readonly meta: string; readonly title: string }) {
  return (
    <header className="creative-setting-section-heading">
      <h3>{title}</h3>
      <span>{meta}</span>
    </header>
  );
}

function EmptySection({ icon, text }: { readonly icon: ReactNode; readonly text: string }) {
  return (
    <section className="creative-setting-empty">
      {icon}
      <p>{text}</p>
    </section>
  );
}

function ConstraintGroup({
  label,
  values,
}: {
  readonly label: string;
  readonly values: readonly string[] | undefined;
}) {
  return (
    <article>
      <strong>{label}</strong>
      {values === undefined || values.length === 0 ? (
        <p>尚未明确</p>
      ) : (
        <ul>
          {values.map((value) => (
            <li key={value}>{value}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

function targetClassificationScope(
  snapshot: CreativeClassificationSnapshot | null,
): NarrativeClassificationScopeSnapshot | undefined {
  if (snapshot?.narrative.state !== 'ready') return undefined;
  return snapshot.narrative.scopes.find(({ canonScope }) => canonScope.kind === 'target');
}

function termLabel(snapshot: CreativeClassificationSnapshot, termId: string): string {
  return snapshot.vocabularyRelease.terms.find((term) => term.termId === termId)?.label ?? termId;
}

function termLabels(snapshot: CreativeClassificationSnapshot, termIds: readonly string[]): string {
  return termIds.length === 0
    ? '未指定'
    : termIds.map((termId) => termLabel(snapshot, termId)).join('、');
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
    .map((termId) => termLabel(snapshot, termId));
}

function deliveryFormLabel(snapshot: CreativeClassificationSnapshot | null): string {
  if (snapshot === null) return '尚未加载';
  return termLabel(snapshot, snapshot.delivery.contentFormTermId);
}

function formatDeliveryStructure(
  structure: CreativeClassificationSnapshot['delivery']['structure'],
): string {
  return structure.kind === 'single'
    ? `单篇 · 约 ${formatDuration(structure.targetDurationSeconds)}`
    : `系列 · ${structure.targetEpisodeCount} 集 · 每集约 ${formatDuration(structure.targetEpisodeDurationSeconds)}`;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds % 60 === 0) return `${seconds / 60} 分钟`;
  return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

function platformLabel(
  value: CreativeClassificationSnapshot['delivery']['primaryPlatform'],
): string {
  const labels: Readonly<Record<typeof value, string>> = {
    bilibili: '哔哩哔哩',
    douyin: '抖音',
    kuaishou: '快手',
    other: '其他',
    tiktok: 'TikTok',
    undecided: '待确定',
    'wechat-channels': '微信视频号',
    xiaohongshu: '小红书',
    youtube: 'YouTube',
  };
  return labels[value];
}

function languageLabel(value: CreativeClassificationSnapshot['delivery']['language']): string {
  const labels: Readonly<Record<typeof value, string>> = {
    en: '英语',
    ja: '日语',
    ko: '韩语',
    other: '其他',
    'zh-CN': '简体中文',
    'zh-TW': '繁体中文',
  };
  return labels[value];
}

function privacyLabel(value: CreativeClassificationSnapshot['delivery']['privacy']): string {
  const labels: Readonly<Record<typeof value, string>> = {
    'cloud-allowed': '允许云端处理',
    hybrid: '混合处理',
    'local-only': '仅本地',
  };
  return labels[value];
}

function qualityLabel(value: CreativeClassificationSnapshot['delivery']['quality']): string {
  const labels: Readonly<Record<typeof value, string>> = {
    draft: '草稿',
    premium: '精品',
    standard: '标准',
  };
  return labels[value];
}

function rightsLabel(value: CreativeClassificationSnapshot['delivery']['rights']): string {
  const labels: Readonly<Record<typeof value, string>> = {
    authorized: '已授权',
    original: '原创',
    pending: '待确认',
    unknown: '未知',
  };
  return labels[value];
}

function joinValues(values: readonly string[] | undefined): string {
  return values === undefined || values.length === 0 ? '尚未明确' : values.join(' ＞ ');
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
