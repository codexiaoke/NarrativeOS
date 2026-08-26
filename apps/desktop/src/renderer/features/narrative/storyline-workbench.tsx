import { Check, GitBranch, Sparkles, X } from 'lucide-react';

import type {
  StoryEntityVersion,
  StoryEventVersion,
  StoryStageAgentWorkspace,
  StorylineProposal,
} from '@narrativeos/contracts';
import {
  actionableStoryDecisions,
  hasActionableStoryCandidate,
  staleStoryCandidateMessage,
} from './story-workbench-model';

interface StorylineWorkbenchProps {
  readonly blockedReason: string | null;
  readonly decisionBusy: boolean;
  readonly decisionError: string | null;
  readonly entities: readonly StoryEntityVersion[];
  readonly events: readonly StoryEventVersion[];
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onGenerate: () => Promise<void>;
  readonly predicateLabels: Readonly<Record<string, string>>;
  readonly reviewBusy: boolean;
  readonly workspace: StoryStageAgentWorkspace;
}

export function StorylineWorkbench({
  blockedReason,
  decisionBusy,
  decisionError,
  entities,
  events,
  onCandidateReview,
  onDecisionSelect,
  onGenerate,
  predicateLabels,
  reviewBusy,
  workspace,
}: StorylineWorkbenchProps) {
  const candidate =
    hasActionableStoryCandidate(workspace) &&
    workspace.latestCandidate?.content.stageId === 'storyline'
      ? workspace.latestCandidate.content
      : null;
  const pending = hasActionableStoryCandidate(workspace) && candidate !== null;
  const staleMessage = staleStoryCandidateMessage(workspace.reviewReadiness);
  if (events.length === 0 && candidate === null) {
    return (
      <section className="storyline-empty">
        <GitBranch aria-hidden="true" size={22} />
        <h2>{blockedReason === null ? '从事件链开始写故事' : '故事线尚未进入创作阶段'}</h2>
        <p>
          {blockedReason ??
            'AI 会读取正式人物、世界和本体，先形成可审阅的事件、因果与状态变化，不会直接写入正典。'}
        </p>
        {blockedReason === null ? (
          <button className="primary-button" onClick={() => void onGenerate()} type="button">
            <Sparkles aria-hidden="true" size={14} />
            生成第一版故事线
          </button>
        ) : null}
      </section>
    );
  }

  return (
    <section className="storyline-workbench">
      <header className="storyline-workbench__header">
        <div>
          <small>STORY EVENT CHANGESET</small>
          <h2>{candidate?.summary ?? '正式故事事件'}</h2>
          <p>{candidate?.rationale ?? `${events.length} 个事件已写入当前 Story Baseline。`}</p>
        </div>
        {pending ? (
          <div className="storyline-workbench__actions">
            <button
              className="primary-button"
              disabled={reviewBusy || blockedReason !== null}
              onClick={() => void onCandidateReview('adopt')}
              type="button"
            >
              <Check aria-hidden="true" size={14} />
              采用整批变更
            </button>
            <button
              className="secondary-button"
              disabled={reviewBusy || blockedReason !== null}
              onClick={() => void onCandidateReview('reject')}
              type="button"
            >
              <X aria-hidden="true" size={14} />
              放弃
            </button>
          </div>
        ) : null}
      </header>

      {staleMessage === null ? null : (
        <div className="creative-setting-live-review">
          <span>{staleMessage}</span>
        </div>
      )}

      {candidate === null ? null : (
        <div className="storyline-change-summary">
          <span>{candidate.events.length} 个新增事件</span>
          <span>{candidate.eventRevisions.length} 个事件修订</span>
          <span>{countCausalLinks(candidate)} 条直接因果</span>
          <span>{countStateDeltas(candidate)} 个状态变化</span>
        </div>
      )}

      <div className="storyline-event-list">
        {candidate === null
          ? [...events]
              .sort((left, right) => left.worldRange.startOrdinal - right.worldRange.startOrdinal)
              .map((event, index) => (
                <FormalEventRow
                  entities={entities}
                  event={event}
                  events={events}
                  index={index}
                  key={event.storyEventId}
                />
              ))
          : [
              ...candidate.events.map((event) => ({ event, kind: 'new' as const })),
              ...candidate.eventRevisions.map((event) => ({ event, kind: 'revision' as const })),
            ]
              .sort(
                (left, right) =>
                  left.event.worldRange.startOrdinal - right.event.worldRange.startOrdinal,
              )
              .map((item, index) => (
                <CandidateEventRow
                  candidate={candidate}
                  entities={entities}
                  event={item.event}
                  formalEvents={events}
                  index={index}
                  key={
                    'proposedEventKey' in item.event
                      ? item.event.proposedEventKey
                      : item.event.storyEventId
                  }
                  kind={item.kind}
                  predicateLabels={predicateLabels}
                />
              ))}
      </div>

      {(actionableStoryDecisions(workspace).length > 0 ||
        (pending ? (candidate?.openQuestions.length ?? 0) : 0) > 0) && (
        <section className="storyline-decisions">
          <header>
            <h3>需要你决定的方向</h3>
            <span>选择后 AI 生成最小范围 Revision，不会自动采用</span>
          </header>
          {actionableStoryDecisions(workspace).map((decision) => (
            <article key={decision.decisionId}>
              <h4>{decision.question}</h4>
              <p>{decision.context}</p>
              <div>
                {decision.options.map((option) => (
                  <button
                    disabled={decisionBusy || blockedReason !== null}
                    key={option.optionId}
                    onClick={() => void onDecisionSelect(decision.decisionId, option.optionId)}
                    type="button"
                  >
                    <strong>
                      {option.label}
                      {option.optionId === decision.recommendedOptionId ? ' · 推荐' : ''}
                    </strong>
                    <span>{option.description}</span>
                    <small>{option.impact}</small>
                  </button>
                ))}
              </div>
            </article>
          ))}
          {(pending ? (candidate?.openQuestions ?? []) : []).map((question) => (
            <p className="storyline-open-question" key={question}>
              {question}
            </p>
          ))}
          {decisionError === null ? null : <p className="storyline-error">{decisionError}</p>}
        </section>
      )}

      {workspace.candidateHistory.length > 0 ? (
        <footer className="storyline-history-note">
          {workspace.candidateHistory.length} 个候选版本可追溯 · 当前正式事件不会被候选覆盖
        </footer>
      ) : null}
    </section>
  );
}

function FormalEventRow({
  entities,
  event,
  events,
  index,
}: {
  readonly entities: readonly StoryEntityVersion[];
  readonly event: StoryEventVersion;
  readonly events: readonly StoryEventVersion[];
  readonly index: number;
}) {
  return (
    <article className="storyline-event is-formal">
      <EventIndex index={index} worldOrdinal={event.worldRange.startOrdinal} />
      <div className="storyline-event__content">
        <header>
          <span>正式 · v{event.version}</span>
          <h3>{event.title}</h3>
        </header>
        <EventNarrativeDetails event={event} />
        <EventRelations
          causalLabels={event.causalPredecessorEventIds.map(
            (id) => events.find((item) => item.storyEventId === id)?.title ?? '未知事件',
          )}
          deltaLabels={event.stateDeltas.map((delta) =>
            delta.kind === 'assert_fact'
              ? `建立事实 ${delta.assertionId.slice(0, 8)}`
              : `结束事实 ${delta.assertionId.slice(0, 8)} @ ${delta.endWorldOrdinal}`,
          )}
          participantLabels={event.participants.map(({ role, storyEntityId }) =>
            entityLabel(storyEntityId, entities, role),
          )}
        />
      </div>
    </article>
  );
}

function CandidateEventRow({
  candidate,
  entities,
  event,
  formalEvents,
  index,
  kind,
  predicateLabels,
}: {
  readonly candidate: StorylineProposal;
  readonly entities: readonly StoryEntityVersion[];
  readonly event: StorylineProposal['events'][number] | StorylineProposal['eventRevisions'][number];
  readonly formalEvents: readonly StoryEventVersion[];
  readonly index: number;
  readonly kind: 'new' | 'revision';
  readonly predicateLabels: Readonly<Record<string, string>>;
}) {
  const previous =
    'storyEventId' in event
      ? formalEvents.find((item) => item.storyEventId === event.storyEventId)
      : undefined;
  return (
    <article className={`storyline-event is-candidate is-${kind}`}>
      <EventIndex index={index} worldOrdinal={event.worldRange.startOrdinal} />
      <div className="storyline-event__content">
        <header>
          <span>{kind === 'new' ? '候选新增' : `候选修订 · 原 v${previous?.version ?? '?'}`}</span>
          <h3>{event.title}</h3>
          {previous === undefined || previous.title === event.title ? null : (
            <small>原：{previous.title}</small>
          )}
        </header>
        <EventNarrativeDetails event={event} />
        <EventRelations
          causalLabels={event.causalPredecessors.map((ref) =>
            ref.kind === 'existing'
              ? (formalEvents.find((item) => item.storyEventId === ref.storyEventId)?.title ??
                '未知正式事件')
              : (candidate.events.find((item) => item.proposedEventKey === ref.proposedEventKey)
                  ?.title ?? '未知候选事件'),
          )}
          deltaLabels={event.stateDeltas.map((delta) =>
            delta.kind === 'end_fact'
              ? `结束事实 ${delta.assertionId.slice(0, 8)} @ ${delta.endWorldOrdinal}`
              : `${predicateLabels[delta.predicateDefinitionId] ?? delta.predicateDefinitionId} · ${delta.predicateKind === 'relation' ? '关系变化' : '字段变化'}`,
          )}
          participantLabels={event.participants.map(({ role, storyEntityId }) =>
            entityLabel(storyEntityId, entities, role),
          )}
        />
      </div>
    </article>
  );
}

function EventIndex({
  index,
  worldOrdinal,
}: {
  readonly index: number;
  readonly worldOrdinal: number;
}) {
  return (
    <div className="storyline-event__index">
      <strong>{String(index + 1).padStart(2, '0')}</strong>
      <span>世界序 {worldOrdinal}</span>
      <i />
    </div>
  );
}

function EventNarrativeDetails({
  event,
}: {
  readonly event: Pick<
    StoryEventVersion,
    'action' | 'objective' | 'outcome' | 'trigger' | 'turn' | 'worldRange' | 'discourseRange'
  >;
}) {
  const details = [
    ['目标', event.objective],
    ['触发', event.trigger],
    ['行动 / 选择', event.action],
    ['转折', event.turn],
    ['结果', event.outcome],
  ] as const;
  return (
    <div className="storyline-event__details">
      {details.map(([label, value]) => (
        <p key={label}>
          <strong>{label}</strong>
          <span>{value ?? '旧事件尚无这项结构化描述'}</span>
        </p>
      ))}
      <p>
        <strong>双时间</strong>
        <span>
          世界 {event.worldRange.startOrdinal} → {event.worldRange.endOrdinal ?? '持续'} · 观众{' '}
          {event.discourseRange?.startOrdinal ?? '未指定'} →{' '}
          {event.discourseRange?.endOrdinal ?? '持续'}
        </span>
      </p>
    </div>
  );
}

function EventRelations({
  causalLabels,
  deltaLabels,
  participantLabels,
}: {
  readonly causalLabels: readonly string[];
  readonly deltaLabels: readonly string[];
  readonly participantLabels: readonly string[];
}) {
  return (
    <div className="storyline-event__relations">
      <p>
        <strong>参与</strong>
        <span>{participantLabels.join('、') || '无指定参与者'}</span>
      </p>
      <p>
        <strong>直接前因</strong>
        <span>
          {causalLabels.length === 0 ? '无（不把普通接续当成因果）' : causalLabels.join(' → ')}
        </span>
      </p>
      <p>
        <strong>状态变化</strong>
        <span>{deltaLabels.join('；') || '无正式世界状态变化'}</span>
      </p>
    </div>
  );
}

function entityLabel(
  storyEntityId: string,
  entities: readonly StoryEntityVersion[],
  role: string,
): string {
  return `${entities.find((item) => item.storyEntityId === storyEntityId)?.displayName ?? '未知实体'} · ${role}`;
}

function countCausalLinks(proposal: StorylineProposal): number {
  return [...proposal.events, ...proposal.eventRevisions].reduce(
    (total, event) => total + event.causalPredecessors.length,
    0,
  );
}

function countStateDeltas(proposal: StorylineProposal): number {
  return [...proposal.events, ...proposal.eventRevisions].reduce(
    (total, event) => total + event.stateDeltas.length,
    0,
  );
}
