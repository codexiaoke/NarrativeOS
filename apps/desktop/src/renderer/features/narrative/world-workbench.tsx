import { CheckCircle2, Clock3, ListChecks, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import type {
  StoryAssertion,
  StoryEntityNarrativeProfile,
  StoryEntityVersion,
  StoryStageAgentWorkspace,
  WorldBuildingProposal,
} from '@narrativeos/contracts';

import {
  projectWorldWorkbench,
  type WorldWorkbenchAssertion,
  type WorldWorkbenchEntity,
  type WorldWorkbenchSection,
} from './world-workbench-model';
import {
  actionableStoryDecisions,
  hasActionableStoryCandidate,
  staleStoryCandidateMessage,
} from './story-workbench-model';

const entityTypeLabels: Readonly<Record<StoryEntityVersion['entityTypeId'], string>> = {
  'nos.core.character': '人物',
  'nos.core.concept': '概念',
  'nos.core.location': '地点',
  'nos.core.organization': '组织',
  'nos.core.prop': '道具',
  'nos.core.world_rule': '世界规则',
};

interface WorldOutlineProps {
  readonly assertions: readonly StoryAssertion[];
  readonly entities: readonly StoryEntityVersion[];
  readonly onSectionChange: (section: WorldWorkbenchSection) => void;
  readonly section: WorldWorkbenchSection;
  readonly workspace: StoryStageAgentWorkspace;
}

interface WorldCanvasProps extends WorldOutlineProps {
  readonly assertions: readonly StoryAssertion[];
  readonly blockedReason: string | null;
  readonly decisionBusy: boolean;
  readonly decisionError: string | null;
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onGenerate: () => Promise<void>;
  readonly predicateLabels: Readonly<Record<string, string>>;
  readonly reviewBusy: boolean;
}

export function WorldWorkbenchOutline({
  assertions,
  entities,
  onSectionChange,
  section,
  workspace,
}: WorldOutlineProps) {
  const projection = projectWorldWorkbench(entities, assertions, workspace);
  const candidate = projection.candidate;
  const pending = actionableStoryDecisions(workspace).length;
  const counts = countEntityTypes(projection.entities);
  const items: readonly {
    readonly id: WorldWorkbenchSection;
    readonly label: string;
    readonly meta: string;
  }[] = [
    {
      id: 'overview',
      label: '世界总览',
      meta:
        candidate === null
          ? entities.length === 0
            ? '等待 AI 生成'
            : `${entities.length} 个正式实体`
          : '当前候选待确认',
    },
    { id: 'characters', label: '人物', meta: `${counts.characters} 人` },
    { id: 'places', label: '地点与组织', meta: `${counts.places} 项` },
    {
      id: 'relations',
      label: '关系与规则',
      meta: `${projection.assertions.length} 条关系 · ${counts.rules} 项规则`,
    },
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

export function WorldWorkbenchCanvas(props: WorldCanvasProps) {
  if (props.section === 'decisions') return <DecisionView {...props} />;
  if (props.section === 'history') return <HistoryView workspace={props.workspace} />;
  return <WorldDocumentView {...props} />;
}

function WorldDocumentView(props: WorldCanvasProps) {
  const projection = projectWorldWorkbench(props.entities, props.assertions, props.workspace);
  const candidate = projection.candidate;
  const proposal = candidate?.content ?? null;
  const staleMessage = staleStoryCandidateMessage(props.workspace.reviewReadiness);
  if (proposal === null && props.entities.length === 0) {
    return (
      <div className="creative-setting-live-empty">
        <span>
          <Sparkles aria-hidden="true" size={20} />
        </span>
        <h2>
          {props.blockedReason === null ? '让 AI 建立人物与世界' : '人物与世界尚未进入创作阶段'}
        </h2>
        <p>
          {props.blockedReason ??
            'AI 会读取正式故事核心和锁定本体，一次生成可审阅的人物、地点、组织、规则与关系；之后可以继续用自然语言修改。'}
        </p>
        {props.blockedReason === null ? (
          <button
            className="primary-button"
            disabled={props.decisionBusy}
            onClick={() => void props.onGenerate()}
            type="button"
          >
            {props.decisionBusy ? '正在生成' : '生成第一版人物与世界'}
          </button>
        ) : null}
      </div>
    );
  }
  const candidateEntities = proposal?.entities ?? [];
  const currentEntities = projection.entities;
  const visibleEntities = filterEntities(currentEntities, props.section);
  return (
    <article className="creative-setting-live-document world-live-document">
      <header className="creative-setting-live-document__hero">
        <div>
          <small>{proposal === null ? '正式人物与世界' : '待审人物与世界候选'}</small>
          <h2>{proposal?.summary ?? `当前 Story Graph 包含 ${props.entities.length} 个实体`}</h2>
          <p className="creative-setting-live-document__logline">
            {proposal?.rationale ?? '这里展示当前正式 Story Baseline 的人物与世界投影。'}
          </p>
        </div>
        <span className={`creative-setting-live-status is-${candidate?.status ?? 'adopted'}`}>
          {candidate?.status === 'pending'
            ? '待确认'
            : candidate?.status === 'rejected'
              ? '已放弃'
              : '正式版本'}
        </span>
      </header>

      {staleMessage === null ? null : (
        <div className="creative-setting-live-review">
          <span>{staleMessage}</span>
        </div>
      )}

      {props.section === 'overview' ? (
        <WorldOverview
          assertions={projection.assertions}
          entities={currentEntities}
          openQuestions={proposal?.openQuestions ?? []}
        />
      ) : (
        <EntitySections entities={visibleEntities} />
      )}
      {props.section === 'relations' ? (
        <AssertionList
          assertions={projection.assertions}
          candidateEntities={candidateEntities}
          formalEntities={props.entities}
          predicateLabels={props.predicateLabels}
        />
      ) : null}

      {hasActionableStoryCandidate(props.workspace) ? (
        <div className="creative-setting-live-review">
          <span>采用后通过正式领域命令创建实体与事实，并形成新的 Story Baseline。</span>
          <div>
            <button
              className="secondary-button"
              disabled={props.reviewBusy}
              onClick={() => void props.onCandidateReview('reject')}
              type="button"
            >
              放弃候选
            </button>
            <button
              className="primary-button"
              disabled={props.reviewBusy}
              onClick={() => void props.onCandidateReview('adopt')}
              type="button"
            >
              {props.reviewBusy ? '处理中' : '采用为正式人物与世界'}
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function WorldOverview({
  assertions,
  entities,
  openQuestions,
}: {
  readonly assertions: readonly WorldWorkbenchAssertion[];
  readonly entities: readonly WorldWorkbenchEntity[];
  readonly openQuestions: readonly string[];
}) {
  const counts = countEntityTypes(entities);
  return (
    <>
      <section className="world-summary-strip">
        <span>
          <strong>{counts.characters}</strong>人物
        </span>
        <span>
          <strong>{counts.places}</strong>地点与组织
        </span>
        <span>
          <strong>{counts.rules}</strong>规则与其他
        </span>
        <span>
          <strong>{assertions.length}</strong>关系与事实
        </span>
      </section>
      <EntitySections entities={entities} />
      {openQuestions.length === 0 ? null : (
        <section className="creative-setting-live-section">
          <h3>仍需在对话中补充</h3>
          <div className="creative-setting-live-section__content">
            <ul>
              {openQuestions.map((question) => (
                <li key={question}>{question}</li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </>
  );
}

function EntitySections({ entities }: { readonly entities: readonly WorldWorkbenchEntity[] }) {
  if (entities.length === 0) return <InlineEmpty text="当前部分没有内容。" />;
  return (
    <section className="world-entity-list">
      {entities.map((entity) => (
        <article key={entity.storyEntityId ?? entity.proposedEntityKey ?? entity.displayName}>
          <small>
            {entityTypeLabels[entity.entityTypeId]}
            {entity.changeKind === 'created'
              ? ' · 新建'
              : entity.changeKind === 'revised'
                ? ' · 有修改'
                : ''}
          </small>
          <div>
            <h3>{entity.displayName}</h3>
            <p>{entity.description || '尚未补充说明。'}</p>
            {entity.aliases.length === 0 ? null : <span>别名：{entity.aliases.join('、')}</span>}
            {entity.previousVersion === undefined ? null : <RevisionDiff entity={entity} />}
            <NarrativeProfile profile={entity.narrativeProfile} />
          </div>
        </article>
      ))}
    </section>
  );
}

function RevisionDiff({ entity }: { readonly entity: WorldWorkbenchEntity }) {
  const previous = entity.previousVersion;
  if (previous === undefined) return null;
  const changed = [
    previous.displayName === entity.displayName ? null : '名称',
    previous.description === entity.description ? null : '简介',
    JSON.stringify(previous.aliases) === JSON.stringify(entity.aliases) ? null : '别名',
    JSON.stringify(previous.narrativeProfile) === JSON.stringify(entity.narrativeProfile)
      ? null
      : entity.entityTypeId === 'nos.core.character'
        ? '人物核心与文字形象妆造'
        : '类型化文字档案',
  ].filter((label): label is string => label !== null);
  return (
    <div className="world-profile-diff">
      <strong>本次修改</strong>
      <span>{changed.length === 0 ? '仅刷新版本' : changed.join('、')}</span>
      {previous.description === entity.description ? null : (
        <p>
          <del>{previous.description}</del>
          <ins>{entity.description}</ins>
        </p>
      )}
    </div>
  );
}

function NarrativeProfile({ profile }: { readonly profile: StoryEntityNarrativeProfile | null }) {
  if (profile === null) {
    return (
      <p className="world-profile-empty">该正式实体尚未建立类型化文字档案，可在右侧让 AI 补全。</p>
    );
  }
  if (profile.profileKind === 'character') {
    return (
      <div className="world-profile">
        <div className="world-profile__grid">
          <ProfileField label="故事功能" value={profile.storyFunction} />
          <ProfileField label="外在目标" value={profile.externalGoal} />
          <ProfileField label="内在需要" value={profile.internalNeed} />
          <ProfileField label="核心矛盾" value={profile.centralConflict} />
          <ProfileField label="人物弧光" value={profile.arcDirection} />
          <ProfileField label="说话方式" value={profile.speechStyle} />
          <ProfileField label="性格" value={profile.personalityTraits} />
          <ProfileField label="秘密" value={profile.secrets} />
        </div>
        <section className="world-profile__appearance">
          <h4>文字形象与妆造</h4>
          <div className="world-profile__grid">
            <ProfileField label="稳定外貌" value={profile.appearance.stablePhysicalTraits} />
            <ProfileField label="日常衣着" value={profile.appearance.everydayStyle} />
            <ProfileField label="发型与妆容" value={profile.appearance.hairAndMakeup} />
            <ProfileField label="身份标志" value={profile.appearance.identityMarkers} />
          </div>
          {profile.appearance.states.length === 0 ? null : (
            <div className="world-profile__states">
              {profile.appearance.states.map((state) => (
                <article key={state.stateKey}>
                  <strong>{state.label}</strong>
                  <p>{state.description}</p>
                  <small>触发：{state.trigger}</small>
                  {state.continuityRequirements.length === 0 ? null : (
                    <small>连续性：{state.continuityRequirements.join('；')}</small>
                  )}
                  {state.forbiddenElements.length === 0 ? null : (
                    <small>禁用：{state.forbiddenElements.join('；')}</small>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }
  const fields = profileFields(profile);
  return (
    <div className="world-profile world-profile__grid">
      {fields.map(({ label, value }) => (
        <ProfileField key={label} label={label} value={value} />
      ))}
    </div>
  );
}

function ProfileField({
  label,
  value,
}: {
  readonly label: string;
  readonly value: readonly string[] | string;
}) {
  return (
    <div className="world-profile__field">
      <small>{label}</small>
      <p>{Array.isArray(value) ? value.join('、') || '暂无' : value}</p>
    </div>
  );
}

function profileFields(
  profile: Exclude<StoryEntityNarrativeProfile, { readonly profileKind: 'character' }>,
): readonly { readonly label: string; readonly value: readonly string[] | string }[] {
  switch (profile.profileKind) {
    case 'location':
      return [
        { label: '戏剧功能', value: profile.dramaticFunction },
        { label: '氛围', value: profile.atmosphere },
        { label: '社会含义', value: profile.socialMeaning },
        { label: '空间规则', value: profile.spatialRules },
      ];
    case 'organization':
      return [
        { label: '戏剧功能', value: profile.dramaticFunction },
        { label: '公开目标', value: profile.publicGoal },
        { label: '隐藏目标', value: profile.hiddenGoal },
        { label: '价值观', value: profile.values },
        { label: '成员规则', value: profile.membershipRules },
      ];
    case 'prop':
      return [
        { label: '戏剧功能', value: profile.dramaticFunction },
        { label: '意义', value: profile.significance },
        { label: '连续性要求', value: profile.continuityRequirements },
      ];
    case 'concept':
      return [
        { label: '定义', value: profile.definition },
        { label: '戏剧功能', value: profile.dramaticFunction },
      ];
    case 'world_rule':
      return [
        { label: '约束', value: profile.constraint },
        { label: '后果', value: profile.consequences },
        { label: '例外', value: profile.exceptions },
      ];
  }
}

function AssertionList({
  assertions,
  candidateEntities,
  formalEntities,
  predicateLabels,
}: {
  readonly assertions: readonly WorldWorkbenchAssertion[];
  readonly candidateEntities: WorldBuildingProposal['entities'];
  readonly formalEntities: readonly StoryEntityVersion[];
  readonly predicateLabels: Readonly<Record<string, string>>;
}) {
  if (assertions.length === 0) return <InlineEmpty text="当前还没有关系或类型化事实。" />;
  return (
    <section className="world-assertion-list">
      <h3>关系与类型化事实</h3>
      {assertions.map((assertion, index) => (
        <p
          key={
            'assertionId' in assertion
              ? assertion.assertionId
              : `${assertion.predicateDefinitionId}:${index}`
          }
        >
          <strong>{referenceLabel(assertion.subject, candidateEntities, formalEntities)}</strong>
          <span>
            {predicateLabels[assertion.predicateDefinitionId] ??
              predicateLabel(assertion.predicateDefinitionId)}
          </span>
          <em>
            {assertion.predicateKind === 'relation'
              ? referenceLabel(assertion.object, candidateEntities, formalEntities)
              : assertionValueLabel(assertion)}
          </em>
        </p>
      ))}
    </section>
  );
}

function DecisionView(props: WorldCanvasProps) {
  const pending = actionableStoryDecisions(props.workspace);
  const resolved = props.workspace.decisions.filter(({ status }) => status === 'resolved');
  return (
    <article className="creative-setting-side-document">
      <ViewHeading
        description="AI 默认给出互斥方案、推荐项和具体影响。点击一个选项后，AI 会重写完整人物与世界候选。"
        icon={<ListChecks aria-hidden="true" size={18} />}
        title="创作决策"
      />
      {pending.length === 0 ? (
        <InlineEmpty text="当前人物与世界没有遗留的高影响决策。" />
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
              </li>
            ))}
          </ol>
          {props.decisionError === null ? null : (
            <p className="creative-decision-error">{props.decisionError}</p>
          )}
          {props.decisionBusy ? (
            <p className="creative-decision-busy">AI 正在按所选方案重写完整候选…</p>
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

function HistoryView({ workspace }: { readonly workspace: StoryStageAgentWorkspace }) {
  const revisions = workspace.candidateHistory;
  const [selectedId, setSelectedId] = useState<string | null>(
    revisions[0]?.candidate.candidateId ?? null,
  );
  const selected =
    revisions.find(({ candidate }) => candidate.candidateId === selectedId) ?? revisions[0];
  return (
    <article className="creative-setting-side-document">
      <ViewHeading
        description="每次生成或自然语言修改都会留下完整候选，旧版本不会被覆盖。"
        icon={<Clock3 aria-hidden="true" size={18} />}
        title="版本历史"
      />
      {revisions.length === 0 ? (
        <InlineEmpty text="还没有由 AI 生成的人物与世界版本。" />
      ) : (
        <div className="creative-history-workspace">
          <ol className="creative-setting-history-list">
            {revisions.map((entry) => (
              <li key={entry.candidate.candidateId}>
                <button
                  className={
                    selected?.candidate.candidateId === entry.candidate.candidateId
                      ? 'is-selected'
                      : undefined
                  }
                  onClick={() => setSelectedId(entry.candidate.candidateId)}
                  type="button"
                >
                  <span>v{entry.revision}</span>
                  <div>
                    <strong>{entry.candidate.content.summary}</strong>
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
                  <h3>{selected.candidate.content.summary}</h3>
                  <p>{selected.instruction ?? '旧版本未保存原始指令'}</p>
                </div>
              </header>
              <blockquote>{selected.candidate.content.rationale}</blockquote>
              {selected.candidate.content.stageId === 'world_building' ? (
                <dl className="creative-history-preview__changes">
                  <div>
                    <dt>新建档案</dt>
                    <dd>{selected.candidate.content.entities.length}</dd>
                  </div>
                  <div>
                    <dt>修改档案</dt>
                    <dd>{selected.candidate.content.entityRevisions.length}</dd>
                  </div>
                  <div>
                    <dt>新增事实</dt>
                    <dd>{selected.candidate.content.assertions.length}</dd>
                  </div>
                  <div>
                    <dt>终止事实</dt>
                    <dd>{selected.candidate.content.assertionEnds.length}</dd>
                  </div>
                </dl>
              ) : null}
            </article>
          )}
        </div>
      )}
    </article>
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

function countEntityTypes(entities: readonly WorldWorkbenchEntity[]) {
  return {
    characters: entities.filter(({ entityTypeId }) => entityTypeId === 'nos.core.character').length,
    places: entities.filter(({ entityTypeId }) =>
      ['nos.core.location', 'nos.core.organization'].includes(entityTypeId),
    ).length,
    rules: entities.filter(
      ({ entityTypeId }) =>
        !['nos.core.character', 'nos.core.location', 'nos.core.organization'].includes(
          entityTypeId,
        ),
    ).length,
  };
}

function filterEntities(
  entities: readonly WorldWorkbenchEntity[],
  section: WorldWorkbenchSection,
): readonly WorldWorkbenchEntity[] {
  if (section === 'characters')
    return entities.filter(({ entityTypeId }) => entityTypeId === 'nos.core.character');
  if (section === 'places')
    return entities.filter(({ entityTypeId }) =>
      ['nos.core.location', 'nos.core.organization'].includes(entityTypeId),
    );
  if (section === 'relations')
    return entities.filter(({ entityTypeId }) =>
      ['nos.core.world_rule', 'nos.core.concept', 'nos.core.prop'].includes(entityTypeId),
    );
  return entities;
}

function referenceLabel(
  ref:
    | WorldBuildingProposal['assertions'][number]['subject']
    | StoryAssertion['subject']
    | Extract<WorldBuildingProposal['assertions'][number], { predicateKind: 'relation' }>['object']
    | Extract<StoryAssertion, { predicateKind: 'relation' }>['object'],
  candidates: WorldBuildingProposal['entities'],
  formal: readonly StoryEntityVersion[],
): string {
  if ('proposedEntityKey' in ref)
    return (
      candidates.find(({ proposedEntityKey }) => proposedEntityKey === ref.proposedEntityKey)
        ?.displayName ?? ref.proposedEntityKey
    );
  if ('storyEntityId' in ref)
    return (
      formal.find(({ storyEntityId }) => storyEntityId === ref.storyEntityId)?.displayName ??
      '已有实体'
    );
  return '故事事件';
}

function scalarLabel(value: unknown): string {
  if (typeof value !== 'object' || value === null || !('value' in value)) return '类型化值';
  return String(value.value);
}

function assertionValueLabel(
  assertion: Extract<
    WorldBuildingProposal['assertions'][number] | StoryAssertion,
    { predicateKind: 'field' }
  >,
): string {
  return scalarLabel('value' in assertion ? assertion.value : assertion.scalarValue);
}

function predicateLabel(predicateId: string): string {
  return predicateId.replace(/^nos\.(?:field|rel)\./u, '').replaceAll('_', ' ');
}

function statusLabel(status: 'adopted' | 'pending' | 'rejected'): string {
  return { adopted: '已采用', pending: '待确认', rejected: '已放弃' }[status];
}
