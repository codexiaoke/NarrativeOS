import { Check, CircleAlert, GitCompare, History, Sparkles, X } from 'lucide-react';

import type {
  CreativeDecision,
  PlotPlanSnapshot,
  StoryPlotStageAgentWorkspace,
} from '@narrativeos/contracts';

import { hasActionableStoryCandidate, staleStoryCandidateMessage } from './story-workbench-model';
import { summarizePlotStructureDiff } from './plot-structure-workbench-model';

interface PlotStructureWorkbenchProps {
  readonly blockedReason: string | null;
  readonly decisionBusy: boolean;
  readonly decisionError: string | null;
  readonly onCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onGenerate: () => Promise<void>;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly reviewBusy: boolean;
  readonly workspace: StoryPlotStageAgentWorkspace;
}

export function PlotStructureWorkbench({
  blockedReason,
  decisionBusy,
  decisionError,
  onCandidateReview,
  onDecisionSelect,
  onGenerate,
  plotPlan,
  reviewBusy,
  workspace,
}: PlotStructureWorkbenchProps) {
  const formal = plotPlan?.currentVersion ?? null;
  const actionable = hasActionableStoryCandidate(workspace);
  const candidate =
    actionable &&
    workspace.latestCandidate !== null &&
    isPlotStructureCandidate(workspace.latestCandidate)
      ? workspace.latestCandidate
      : null;
  const visiblePlan = candidate?.content.plan ?? formal;
  const pendingDecisions = workspace.decisions.filter(
    (decision) =>
      decision.status === 'pending' &&
      candidate !== null &&
      decision.introducedCandidateId === candidate.candidateId,
  );

  if (visiblePlan === null) {
    return (
      <section className="plot-structure-workbench plot-structure-workbench--empty">
        <Sparkles aria-hidden="true" size={20} />
        <h2>{blockedReason === null ? '从故事事实生成剧情结构' : '剧情结构尚未进入创作阶段'}</h2>
        <p>
          {blockedReason ?? 'AI 会组织主题、主副线、戏剧义务、人物弧与高潮，并先形成可评审候选。'}
        </p>
        {blockedReason === null ? (
          <button disabled={decisionBusy} onClick={() => void onGenerate()} type="button">
            生成第一版剧情结构
          </button>
        ) : null}
      </section>
    );
  }

  const staleMessage = staleStoryCandidateMessage(workspace.reviewReadiness);
  const diff =
    candidate === null ? null : summarizePlotStructureDiff(formal, candidate.content.plan);
  return (
    <article className="plot-structure-workbench">
      <header className="plot-structure-workbench__header">
        <div>
          <small>
            {candidate === null ? `正式版本 · v${formal?.version ?? 0}` : 'AI 候选 · 待确认'}
          </small>
          <h2>{visiblePlan.themeStatement}</h2>
          <p>
            {candidate?.content.summary ?? '当前正式剧情结构'} · {visiblePlan.plotThreads.length}{' '}
            条故事线 · {visiblePlan.sceneContracts.length} 个场景骨架
          </p>
        </div>
        {candidate === null ? null : (
          <div className="plot-structure-workbench__review-actions">
            <button
              disabled={reviewBusy}
              onClick={() => void onCandidateReview('adopt')}
              type="button"
            >
              <Check aria-hidden="true" size={14} /> 采用为正式版本
            </button>
            <button
              disabled={reviewBusy}
              onClick={() => void onCandidateReview('reject')}
              type="button"
            >
              <X aria-hidden="true" size={14} /> 放弃候选
            </button>
          </div>
        )}
      </header>

      {staleMessage === null ? null : (
        <p className="plot-structure-workbench__notice">{staleMessage}</p>
      )}
      {candidate === null ? null : (
        <section className="plot-structure-workbench__candidate-summary">
          <strong>{candidate.content.rationale}</strong>
          {diff === null ? null : (
            <div className="plot-structure-diff" aria-label="候选与正式版本差异摘要">
              <GitCompare aria-hidden="true" size={15} />
              <span>{diff.themeChanged ? '主题有调整' : '主题保持'}</span>
              <span>故事线 {signed(diff.threads)}</span>
              <span>义务 {signed(diff.obligations)}</span>
              <span>弧光 {signed(diff.arcs)}</span>
              <span>场景 {signed(diff.scenes)}</span>
              <span>节拍 {signed(diff.beats)}</span>
            </div>
          )}
        </section>
      )}

      {pendingDecisions.length === 0 ? null : (
        <section className="plot-structure-workbench__decisions">
          <div className="plot-structure-section-heading">
            <div>
              <small>CREATIVE DECISIONS</small>
              <h3>需要你决定的剧情方向</h3>
            </div>
            <span>{pendingDecisions.length} 项</span>
          </div>
          {pendingDecisions.map((decision) => (
            <PlotDecision
              busy={decisionBusy}
              decision={decision}
              key={decision.decisionId}
              onSelect={onDecisionSelect}
            />
          ))}
          {decisionError === null ? null : (
            <p className="plot-structure-workbench__error">{decisionError}</p>
          )}
        </section>
      )}

      <section>
        <div className="plot-structure-section-heading">
          <div>
            <small>PLOT THREADS</small>
            <h3>主线与支线</h3>
          </div>
          <span>{visiblePlan.plotThreads.length} 条</span>
        </div>
        <div className="plot-thread-grid">
          {visiblePlan.plotThreads.map((thread) => (
            <article key={thread.plotThreadId}>
              <small>
                {thread.kind === 'primary' ? '主线' : '支线'} · {phaseLabel(thread.phase)}
              </small>
              <h4>{thread.title}</h4>
              <dl>
                <div>
                  <dt>目标</dt>
                  <dd>{thread.goal}</dd>
                </div>
                <div>
                  <dt>冲突</dt>
                  <dd>{thread.conflict}</dd>
                </div>
                <div>
                  <dt>结束要求</dt>
                  <dd>{thread.endingRequirement}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      </section>

      <section>
        <div className="plot-structure-section-heading">
          <div>
            <small>DRAMATIC OBLIGATIONS</small>
            <h3>戏剧义务</h3>
          </div>
          <span>{visiblePlan.dramaticObligations.length} 项</span>
        </div>
        <div className="plot-obligation-list">
          {visiblePlan.dramaticObligations.map((obligation) => (
            <article key={obligation.dramaticObligationId}>
              <span>{obligation.importance}</span>
              <div>
                <small>
                  {obligation.kind} · {obligation.lifecycleState}
                </small>
                <h4>{obligation.title}</h4>
                <p>{obligation.expectedPayoff}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section>
        <div className="plot-structure-section-heading">
          <div>
            <small>CHARACTER ARCS</small>
            <h3>人物与线索弧光</h3>
          </div>
          <span>{visiblePlan.arcContracts.length} 条</span>
        </div>
        <div className="plot-arc-list">
          {visiblePlan.arcContracts.map((arc) => (
            <article key={arc.arcContractId}>
              <h4>
                {arc.startState} → {arc.endState}
              </h4>
              <p>
                <strong>欲望</strong>
                {arc.desire}
              </p>
              <p>
                <strong>需要</strong>
                {arc.need}
              </p>
              <p>
                <strong>关键选择</strong>
                {arc.criticalChoice}
              </p>
              <p>
                <strong>代价</strong>
                {arc.cost}
              </p>
              <ol>
                {arc.turningPoints.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ol>
            </article>
          ))}
        </div>
      </section>

      <section className="plot-climax">
        <div className="plot-structure-section-heading">
          <div>
            <small>CLIMAX</small>
            <h3>高潮契约</h3>
          </div>
        </div>
        <dl>
          <div>
            <dt>主题问题</dt>
            <dd>{visiblePlan.climaxContract.themeQuestion}</dd>
          </div>
          <div>
            <dt>主动选择</dt>
            <dd>{visiblePlan.climaxContract.activeChoice}</dd>
          </div>
          <div>
            <dt>对抗力量</dt>
            <dd>{visiblePlan.climaxContract.opposingForce}</dd>
          </div>
          <div>
            <dt>失败风险</dt>
            <dd>{visiblePlan.climaxContract.failureRisk}</dd>
          </div>
          <div>
            <dt>代价</dt>
            <dd>{visiblePlan.climaxContract.cost}</dd>
          </div>
          <div>
            <dt>余波</dt>
            <dd>{visiblePlan.climaxContract.aftermath}</dd>
          </div>
        </dl>
      </section>

      <section>
        <div className="plot-structure-section-heading">
          <div>
            <small>SCENE / BEAT SKELETON</small>
            <h3>场景与节拍骨架</h3>
          </div>
          <span>
            {visiblePlan.sceneContracts.length} 场 · {visiblePlan.beatContracts.length} 节拍
          </span>
        </div>
        <ol className="plot-scene-skeleton">
          {visiblePlan.sceneContracts.map((scene) => (
            <li key={scene.sceneContractId}>
              <span>{scene.discourseRange.startOrdinal}</span>
              <div>
                <h4>{scene.title}</h4>
                <p>{scene.goal}</p>
                <small>{scene.turn}</small>
              </div>
              <em>
                {
                  visiblePlan.beatContracts.filter(
                    (beat) => beat.sceneContractId === scene.sceneContractId,
                  ).length
                }{' '}
                节拍
              </em>
            </li>
          ))}
        </ol>
      </section>

      {candidate === null || (candidate.content.openQuestions ?? []).length === 0 ? null : (
        <section className="plot-structure-workbench__questions">
          <div className="plot-structure-section-heading">
            <div>
              <small>OPEN QUESTIONS</small>
              <h3>仍缺少的信息</h3>
            </div>
          </div>
          {(candidate.content.openQuestions ?? []).map((question) => (
            <p key={question}>
              <CircleAlert size={14} />
              {question}
            </p>
          ))}
        </section>
      )}

      <section className="plot-structure-workbench__history">
        <div className="plot-structure-section-heading">
          <div>
            <small>REVISION HISTORY</small>
            <h3>候选历史</h3>
          </div>
          <History size={15} />
        </div>
        {workspace.candidateHistory.length === 0 ? (
          <p>还没有候选版本。</p>
        ) : (
          <ol>
            {workspace.candidateHistory.map((entry) => (
              <li key={entry.candidate.candidateId}>
                <span>v{entry.revision}</span>
                <div>
                  <strong>{entry.candidate.content.summary}</strong>
                  <small>{entry.instruction ?? '迁移前候选，原始指令未保存'}</small>
                </div>
                <em>{candidateStatusLabel(entry.candidate.status)}</em>
              </li>
            ))}
          </ol>
        )}
      </section>
    </article>
  );
}

function isPlotStructureCandidate(
  candidate: NonNullable<StoryPlotStageAgentWorkspace['latestCandidate']>,
): candidate is NonNullable<StoryPlotStageAgentWorkspace['latestCandidate']> & {
  readonly content: Extract<
    NonNullable<StoryPlotStageAgentWorkspace['latestCandidate']>['content'],
    { readonly plan: unknown }
  >;
} {
  return candidate.content.stageId === 'plot_structure' && 'plan' in candidate.content;
}

function PlotDecision({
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

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}
function phaseLabel(value: string): string {
  return (
    (
      {
        climax: '高潮',
        escalation: '升级',
        resolution: '收束',
        rising: '发展',
        setup: '建立',
      } as Record<string, string>
    )[value] ?? value
  );
}
function candidateStatusLabel(value: 'adopted' | 'pending' | 'rejected'): string {
  return ({ adopted: '已采用', pending: '待确认', rejected: '已放弃' } as const)[value];
}
