import { Check, CircleAlert, History, Sparkles, X } from 'lucide-react';

import type {
  CreativeDecision,
  PlotPlanSnapshot,
  StoryEntityVersion,
  StoryPlotStageAgentWorkspace,
} from '@narrativeos/contracts';

import { hasActionableStoryCandidate, staleStoryCandidateMessage } from './story-workbench-model';
import { composeScenePlanningPreview } from './scene-planning-workbench-model';

interface ScenePlanningWorkbenchProps {
  readonly blockedReason: string | null;
  readonly decisionBusy: boolean;
  readonly decisionError: string | null;
  readonly entities: readonly StoryEntityVersion[];
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onGenerate: () => Promise<void>;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly reviewBusy: boolean;
  readonly workspace: StoryPlotStageAgentWorkspace;
}

export function ScenePlanningWorkbench({
  blockedReason,
  decisionBusy,
  decisionError,
  entities,
  onCandidateReview,
  onDecisionSelect,
  onGenerate,
  plotPlan,
  reviewBusy,
  workspace,
}: ScenePlanningWorkbenchProps) {
  const formal = plotPlan?.currentVersion ?? null;
  if (formal === null) {
    return (
      <section className="scene-planning-workbench scene-planning-workbench--empty">
        <Sparkles aria-hidden="true" size={20} />
        <h2>需要先确认剧情结构</h2>
        <p>场景规划只细化已锁定的剧情结构，不会替你改写主题、主线或高潮。</p>
      </section>
    );
  }

  const latest = workspace.latestCandidate;
  const candidate =
    hasActionableStoryCandidate(workspace) && latest !== null && isScenePlanningCandidate(latest)
      ? latest
      : null;
  const proposal = candidate?.content ?? null;
  const preview = composeScenePlanningPreview(formal, proposal);
  const entityNames = new Map(entities.map((entity) => [entity.storyEntityId, entity.displayName]));
  const decisions = workspace.decisions.filter(
    (decision) =>
      decision.status === 'pending' &&
      candidate !== null &&
      decision.introducedCandidateId === candidate.candidateId,
  );
  const staleMessage = staleStoryCandidateMessage(workspace.reviewReadiness);

  return (
    <article className="scene-planning-workbench">
      <header className="scene-planning-workbench__header">
        <div>
          <small>
            {candidate === null ? `正式版本 · v${formal.version}` : 'AI 变更候选 · 待确认'}
          </small>
          <h2>场景规划</h2>
          <p>
            {preview.scenes.length} 场 · {preview.treatments.length} 场可读剧情 ·{' '}
            {preview.beats.length} 个结构节拍
            {proposal === null ? ' · 当前正式计划' : ` · ${proposal.coverage.scope}`}
          </p>
        </div>
        <div className="scene-planning-workbench__actions">
          {candidate === null ? (
            <button
              disabled={decisionBusy || blockedReason !== null}
              onClick={() => void onGenerate()}
              type="button"
            >
              让 AI 规划下一批
            </button>
          ) : (
            <>
              <button
                disabled={reviewBusy}
                onClick={() => void onCandidateReview('adopt')}
                type="button"
              >
                <Check aria-hidden="true" size={14} /> 采用这批变更
              </button>
              <button
                disabled={reviewBusy}
                onClick={() => void onCandidateReview('reject')}
                type="button"
              >
                <X aria-hidden="true" size={14} /> 放弃候选
              </button>
            </>
          )}
        </div>
      </header>

      {staleMessage === null ? null : (
        <p className="scene-planning-workbench__notice">{staleMessage}</p>
      )}
      {blockedReason === null ? null : (
        <p className="scene-planning-workbench__notice">{blockedReason}</p>
      )}

      {proposal === null ? null : (
        <section className="scene-planning-workbench__change-summary">
          <div>
            <strong>{proposal.summary}</strong>
            <p>{proposal.rationale}</p>
          </div>
          <dl>
            <div>
              <dt>场景新增/修改</dt>
              <dd>{proposal.changeSet.sceneContractUpserts.length}</dd>
            </div>
            <div>
              <dt>场景剧情稿</dt>
              <dd>{proposal.changeSet.sceneTreatmentUpserts.length}</dd>
            </div>
            <div>
              <dt>节拍新增/修改</dt>
              <dd>{proposal.changeSet.beatContractUpserts.length}</dd>
            </div>
            <div>
              <dt>撤回</dt>
              <dd>
                {proposal.changeSet.removedSceneContractIds.length +
                  proposal.changeSet.removedBeatContractIds.length +
                  proposal.changeSet.removedSceneTreatmentIds.length}
              </dd>
            </div>
            <div>
              <dt>规划状态</dt>
              <dd>{proposal.coverage.status === 'complete' ? '本轮后完整' : '仍需下一批'}</dd>
            </div>
          </dl>
          {proposal.coverage.nextScope === null ? null : (
            <p>下一批：{proposal.coverage.nextScope}</p>
          )}
        </section>
      )}

      {decisions.length === 0 ? null : (
        <section className="scene-planning-workbench__decisions">
          <SectionHeading count={`${decisions.length} 项`} title="需要你决定的场景方向" />
          {decisions.map((decision) => (
            <SceneDecision
              busy={decisionBusy}
              decision={decision}
              key={decision.decisionId}
              onSelect={onDecisionSelect}
            />
          ))}
          {decisionError === null ? null : (
            <p className="scene-planning-workbench__error">{decisionError}</p>
          )}
        </section>
      )}

      <section className="scene-planning-workbench__sequence">
        <SectionHeading count={`${preview.scenes.length} 场`} title="叙事场景序列" />
        <ol>
          {preview.scenes.map((scene, index) => {
            const sceneBeats = preview.beats.filter(
              (beat) => beat.sceneContractId === scene.sceneContractId,
            );
            const treatment = preview.treatments.find(
              (item) => item.sceneContractId === scene.sceneContractId,
            );
            const changed = preview.changedSceneIds.has(scene.sceneContractId);
            const existed = formal.sceneContracts.some(
              (item) => item.sceneContractId === scene.sceneContractId,
            );
            return (
              <li className={changed ? 'is-candidate' : undefined} key={scene.sceneContractId}>
                <header>
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <small>
                      话语序位 {scene.discourseRange.startOrdinal}
                      {changed ? ` · ${existed ? '修改' : '新增'}` : ' · 正式'}
                    </small>
                    <h3>{scene.title}</h3>
                    <p>{scene.hook}</p>
                  </div>
                  <em>{sceneBeats.length} 节拍</em>
                </header>
                <div className="scene-planning-workbench__contract">
                  <dl>
                    <div>
                      <dt>目标</dt>
                      <dd>{scene.goal}</dd>
                    </div>
                    <div>
                      <dt>阻力</dt>
                      <dd>{scene.obstacle}</dd>
                    </div>
                    <div>
                      <dt>转折</dt>
                      <dd>{scene.turn}</dd>
                    </div>
                    <div>
                      <dt>出口状态</dt>
                      <dd>{scene.exitState}</dd>
                    </div>
                  </dl>
                  <div className="scene-planning-workbench__bindings">
                    <span>视点 · {entityNames.get(scene.povCharacterId) ?? '未知人物'}</span>
                    <span>
                      地点 ·{' '}
                      {scene.locationStoryEntityId === null
                        ? '未指定'
                        : (entityNames.get(scene.locationStoryEntityId) ?? '未知地点')}
                    </span>
                    <span>
                      在场 ·{' '}
                      {scene.presentCharacterIds
                        .map((id) => entityNames.get(id) ?? '未知人物')
                        .join('、')}
                    </span>
                    <span>
                      义务推进 ·{' '}
                      {scene.advancesObligationIds.length + scene.closesObligationIds.length}
                    </span>
                    <span>信息披露 · {scene.disclosureContract.allowedReveals.length}</span>
                    <span>状态变化 · {scene.stateDeltaRequirements.length}</span>
                  </div>
                </div>
                {treatment === undefined ? (
                  <p className="scene-planning-workbench__treatment-empty">
                    这一场目前只有结构约束，还没有可阅读的动作与对白。让 AI 继续规划时会补全。
                  </p>
                ) : (
                  <section
                    className={`scene-planning-workbench__treatment${
                      preview.changedTreatmentIds.has(treatment.sceneTreatmentId)
                        ? ' is-candidate'
                        : ''
                    }`}
                  >
                    <header>
                      <div>
                        <small>{treatment.atmosphere}</small>
                        <h4>{treatment.heading}</h4>
                        <p>{treatment.dramaticAction}</p>
                      </div>
                      <em>
                        {preview.changedTreatmentIds.has(treatment.sceneTreatmentId)
                          ? 'AI 候选'
                          : '正式剧情'}
                      </em>
                    </header>
                    <div className="scene-planning-workbench__participants">
                      {treatment.participants.map((participant) => (
                        <article key={participant.characterId}>
                          <strong>{entityNames.get(participant.characterId) ?? '未知人物'}</strong>
                          <p>想要：{participant.visibleGoal}</p>
                          <p>真正想要：{participant.hiddenGoal}</p>
                          <small>
                            策略：{participant.tactic} · 离场变化：{participant.exitChange}
                          </small>
                        </article>
                      ))}
                    </div>
                    <ol className="scene-planning-workbench__treatment-flow">
                      {treatment.elements.map((element) =>
                        element.kind === 'action' ? (
                          <li className="is-action" key={element.sceneTreatmentElementId}>
                            <span>动作</span>
                            <p>{element.text}</p>
                          </li>
                        ) : (
                          <li className="is-dialogue" key={element.sceneTreatmentElementId}>
                            <header>
                              <strong>
                                {entityNames.get(element.speakerCharacterId) ?? '未知人物'}
                              </strong>
                              <span>{dialoguePurposeLabel(element.purpose)}</span>
                              {element.preservation === 'preserve_exact' ? <em>关键台词</em> : null}
                            </header>
                            <blockquote>{element.text}</blockquote>
                            {element.subtext.length === 0 ? null : (
                              <small>潜台词：{element.subtext}</small>
                            )}
                          </li>
                        ),
                      )}
                    </ol>
                    <footer>
                      <p>
                        <strong>场景转折</strong>
                        {treatment.turn}
                      </p>
                      <p>
                        <strong>离场钩子</strong>
                        {treatment.exitHook}
                      </p>
                    </footer>
                  </section>
                )}
                <ol className="scene-planning-workbench__beats">
                  {sceneBeats.map((beat) => (
                    <li
                      className={
                        preview.changedBeatIds.has(beat.beatContractId) ? 'is-candidate' : undefined
                      }
                      key={beat.beatContractId}
                    >
                      <span>{beat.order + 1}</span>
                      <div>
                        <strong>{beat.action}</strong>
                        <p>{beat.reaction}</p>
                        <small>信息变化：{beat.informationChange}</small>
                      </div>
                    </li>
                  ))}
                </ol>
              </li>
            );
          })}
        </ol>
      </section>

      {proposal === null ||
      (proposal.changeSet.removedSceneContractIds.length === 0 &&
        proposal.changeSet.removedBeatContractIds.length === 0 &&
        proposal.changeSet.removedSceneTreatmentIds.length === 0) ? null : (
        <section className="scene-planning-workbench__removed">
          <SectionHeading
            count={`${proposal.changeSet.removedSceneContractIds.length + proposal.changeSet.removedBeatContractIds.length + proposal.changeSet.removedSceneTreatmentIds.length} 项`}
            title="本轮撤回"
          />
          <p>
            撤回 {proposal.changeSet.removedSceneContractIds.length} 个场景、
            {proposal.changeSet.removedBeatContractIds.length} 个节拍、
            {proposal.changeSet.removedSceneTreatmentIds.length} 份场景剧情；采用前 Kernel
            会检查结构和引用。
          </p>
        </section>
      )}

      {proposal === null || proposal.openQuestions.length === 0 ? null : (
        <section className="scene-planning-workbench__questions">
          <SectionHeading title="仍缺少的信息" />
          {proposal.openQuestions.map((question) => (
            <p key={question}>
              <CircleAlert size={14} />
              {question}
            </p>
          ))}
        </section>
      )}

      <section className="scene-planning-workbench__history">
        <SectionHeading count={<History size={15} />} title="候选历史" />
        {workspace.candidateHistory.length === 0 ? (
          <p>还没有场景规划候选。</p>
        ) : (
          <ol>
            {workspace.candidateHistory.map((entry) => (
              <li key={entry.candidate.candidateId}>
                <span>v{entry.revision}</span>
                <div>
                  <strong>{entry.candidate.content.summary}</strong>
                  <small>{entry.instruction ?? '未保存原始指令'}</small>
                </div>
                <em>{statusLabel(entry.candidate.status)}</em>
              </li>
            ))}
          </ol>
        )}
      </section>
    </article>
  );
}

function isScenePlanningCandidate(
  candidate: NonNullable<StoryPlotStageAgentWorkspace['latestCandidate']>,
): candidate is NonNullable<StoryPlotStageAgentWorkspace['latestCandidate']> & {
  readonly content: Extract<
    NonNullable<StoryPlotStageAgentWorkspace['latestCandidate']>['content'],
    { readonly stageId: 'scene_planning' }
  >;
} {
  return candidate.content.stageId === 'scene_planning';
}

function SceneDecision({
  busy,
  decision,
  onSelect,
}: {
  readonly busy: boolean;
  readonly decision: CreativeDecision;
  readonly onSelect: (decisionId: string, optionId: string) => Promise<void>;
}) {
  return (
    <article className="plot-decision">
      <h4>{decision.question}</h4>
      <p>{decision.context}</p>
      <div>
        {decision.options.map((option) => (
          <button
            disabled={busy}
            key={option.optionId}
            onClick={() => void onSelect(decision.decisionId, option.optionId)}
            type="button"
          >
            <span>
              {option.label}
              {option.optionId === decision.recommendedOptionId ? <em>推荐</em> : null}
            </span>
            <small>{option.description}</small>
            <i>{option.impact}</i>
          </button>
        ))}
      </div>
      <footer>推荐理由：{decision.recommendationReason}</footer>
    </article>
  );
}

function SectionHeading({
  count,
  title,
}: {
  readonly count?: React.ReactNode;
  readonly title: string;
}) {
  return (
    <div className="plot-structure-section-heading">
      <h3>{title}</h3>
      {count === undefined ? null : <span>{count}</span>}
    </div>
  );
}

function statusLabel(value: 'adopted' | 'pending' | 'rejected'): string {
  return ({ adopted: '已采用', pending: '待确认', rejected: '已放弃' } as const)[value];
}

function dialoguePurposeLabel(
  value:
    | 'conceal'
    | 'confront'
    | 'coordinate'
    | 'deflect'
    | 'persuade'
    | 'probe'
    | 'reassure'
    | 'reveal'
    | 'threaten',
): string {
  return {
    conceal: '隐瞒',
    confront: '对峙',
    coordinate: '协作',
    deflect: '回避',
    persuade: '说服',
    probe: '试探',
    reassure: '安抚',
    reveal: '揭示',
    threaten: '威胁',
  }[value];
}
