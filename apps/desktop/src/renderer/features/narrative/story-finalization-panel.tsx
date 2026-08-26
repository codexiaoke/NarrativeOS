import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  LoaderCircle,
  Sparkles,
  Workflow,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import type {
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryFinalizationWorkspace,
  StoryValidationFinding,
} from '@narrativeos/contracts';

interface StoryFinalizationPanelProps {
  readonly isActive: boolean;
  readonly onChanged: () => Promise<void>;
  readonly onRequestRepair: (finding: StoryValidationFinding) => Promise<boolean>;
  readonly overview: NarrativeOverview;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly projectId: string;
  readonly stageId: 'script_handoff' | 'validation';
}

export function StoryFinalizationPanel({
  isActive,
  onChanged,
  onRequestRepair,
  overview,
  plotPlan,
  projectId,
  stageId,
}: StoryFinalizationPanelProps) {
  const [workspace, setWorkspace] = useState<StoryFinalizationWorkspace>({
    currentHandoff: null,
    currentReport: null,
    handoffIsCurrent: false,
    projectId,
    reportIsCurrent: false,
  });
  const [busy, setBusy] = useState(false);
  const [repairingKey, setRepairingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const next = await window.narrativeOS.narrative.getStoryFinalizationWorkspace(projectId);
    setWorkspace(next);
    return next;
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    void window.narrativeOS.narrative
      .getStoryFinalizationWorkspace(projectId)
      .then((next) => {
        if (!cancelled) setWorkspace(next);
      })
      .catch(() => {
        if (!cancelled) setError('无法读取验证与交接状态。');
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const currentPlot = plotPlan?.currentVersion ?? null;

  async function runValidation(): Promise<void> {
    if (currentPlot === null) return;
    setBusy(true);
    setError(null);
    try {
      await window.narrativeOS.narrative.runStoryValidation({
        expectedCurrentValidationReportVersionId:
          workspace.currentReport?.validationReportVersionId ?? null,
        expectedPlotPlanVersionId: currentPlot.plotPlanVersionId,
        expectedStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '用户在故事工作台运行确定性验证并锁定当前输入。',
      });
      await refresh();
      await onChanged();
    } catch {
      setError('验证失败：故事或剧情版本可能已变化，请刷新后重试。');
    } finally {
      setBusy(false);
    }
  }

  async function requestRepair(finding: StoryValidationFinding, key: string): Promise<void> {
    if (!workspace.reportIsCurrent) return;
    setRepairingKey(key);
    setError(null);
    try {
      const started = await onRequestRepair(finding);
      if (!started) setError('没有启动修复，请检查全局文本模型配置后重试。');
    } catch {
      setError('无法进入对应修复阶段，请刷新工作流后重试。');
    } finally {
      setRepairingKey(null);
    }
  }

  async function createHandoff(): Promise<void> {
    const report = workspace.currentReport;
    if (currentPlot === null || report === null) return;
    setBusy(true);
    setError(null);
    try {
      await window.narrativeOS.narrative.createScriptHandoff({
        expectedCurrentScriptHandoffVersionId:
          workspace.currentHandoff?.scriptHandoffVersionId ?? null,
        expectedPlotPlanVersionId: currentPlot.plotPlanVersionId,
        expectedStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '用户确认冻结故事输入并交给剧本工作台。',
        validationReportVersionId: report.validationReportVersionId,
      });
      await refresh();
      await onChanged();
    } catch {
      setError('交接失败：需要当前且已通过的验证报告。');
    } finally {
      setBusy(false);
    }
  }

  if (stageId === 'validation') {
    const report = workspace.currentReport;
    return (
      <article className="story-finalization-workbench">
        <header className="story-finalization-workbench__header">
          <div>
            <small>验证锁定</small>
            <h2>检查正式故事，逐项处理问题</h2>
            <p>规则负责发现问题；AI 只提出对应模块的修复候选，采用权仍在你。</p>
          </div>
          <button
            className="secondary-button"
            disabled={!isActive || busy || currentPlot === null}
            onClick={() => void runValidation()}
            type="button"
          >
            {busy ? (
              <LoaderCircle className="story-agent-panel__spinner" size={14} />
            ) : (
              <FileCheck2 size={14} />
            )}
            {report === null ? '运行验证' : '重新验证当前版本'}
          </button>
        </header>

        {report === null ? (
          <section className="story-finalization-workbench__empty">
            <FileCheck2 aria-hidden="true" size={20} />
            <h3>还没有验证报告</h3>
            <p>
              {isActive
                ? '将检查故事图冲突、剧情诊断、场景与节拍覆盖，并锁定明确版本。'
                : '先点击顶部“在此继续创作”进入验证阶段，再运行确定性检查。'}
            </p>
          </section>
        ) : (
          <>
            <section className="story-finalization-summary">
              <span className={report.status === 'passing' ? 'is-passing' : 'is-blocked'}>
                {report.status === 'passing' ? (
                  <CheckCircle2 size={16} />
                ) : (
                  <AlertTriangle size={16} />
                )}
                {report.status === 'passing' ? '验证通过' : '存在硬阻塞'}
              </span>
              <dl>
                <div>
                  <dt>报告版本</dt>
                  <dd>v{report.version}</dd>
                </div>
                <div>
                  <dt>故事基线</dt>
                  <dd>v{overview.currentStoryBaseline.version}</dd>
                </div>
                <div>
                  <dt>剧情计划</dt>
                  <dd>v{currentPlot?.version ?? '—'}</dd>
                </div>
                <div>
                  <dt>状态</dt>
                  <dd>{workspace.reportIsCurrent ? '当前' : '已过期'}</dd>
                </div>
              </dl>
            </section>

            {report.findings.length === 0 ? (
              <section className="story-finalization-workbench__empty is-passing">
                <CheckCircle2 aria-hidden="true" size={20} />
                <h3>没有发现需要处理的问题</h3>
                <p>当前报告可以用于确认验证阶段并创建剧本交接。</p>
              </section>
            ) : (
              <section
                className="story-validation-findings"
                aria-labelledby="story-validation-findings-title"
              >
                <header>
                  <div>
                    <h3 id="story-validation-findings-title">检查结果</h3>
                    <p>
                      {report.findings.length} 条 Finding · 先处理硬阻塞，软诊断可由你判断是否修订。
                    </p>
                  </div>
                </header>
                <div>
                  {report.findings.map((finding, index) => {
                    const key = `${finding.code}:${finding.ownerId ?? index}`;
                    return (
                      <article key={key}>
                        <span
                          className={`story-validation-finding__severity is-${finding.severity}`}
                        >
                          {finding.severity === 'hard' ? '硬阻塞' : '软诊断'}
                        </span>
                        <div>
                          <strong>{finding.message}</strong>
                          <small>
                            {ownerLabel(finding.ownerKind)} · 修复位置：
                            {repairStageLabel(finding.remediation.stageId)}
                          </small>
                        </div>
                        <button
                          disabled={!workspace.reportIsCurrent || repairingKey !== null}
                          onClick={() => void requestRepair(finding, key)}
                          type="button"
                        >
                          {repairingKey === key ? (
                            <LoaderCircle className="story-agent-panel__spinner" size={14} />
                          ) : (
                            <Sparkles size={14} />
                          )}
                          交给 AI 修复
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
        {!workspace.reportIsCurrent && report !== null ? (
          <p className="story-finalization-workbench__notice">
            正式故事或剧情已经变化，这份报告仅保留为历史；请重新验证当前版本。
          </p>
        ) : null}
        {error === null ? null : <p className="story-agent-panel__error">{error}</p>}
      </article>
    );
  }

  const handoff = workspace.currentHandoff;
  const canHandoff =
    currentPlot !== null &&
    workspace.reportIsCurrent &&
    workspace.currentReport?.status === 'passing';
  return (
    <article className="story-finalization-workbench">
      <header className="story-finalization-workbench__header">
        <div>
          <small>剧本交接</small>
          <h2>冻结故事输入，交给剧本工作台</h2>
          <p>剧本只读取这份交接锁定的正典、本体、故事基线、剧情计划与验证报告。</p>
        </div>
        <button
          className="primary-button"
          disabled={!isActive || busy || !canHandoff}
          onClick={() => void createHandoff()}
          type="button"
        >
          {busy ? (
            <LoaderCircle className="story-agent-panel__spinner" size={14} />
          ) : (
            <Workflow size={14} />
          )}
          {handoff === null ? '创建剧本交接' : '重新交接当前版本'}
        </button>
      </header>
      {handoff === null ? (
        <section className="story-finalization-workbench__empty">
          <Workflow aria-hidden="true" size={20} />
          <h3>尚未创建交接</h3>
          <p>
            {canHandoff
              ? '当前验证已通过，可以创建不可变交接版本。'
              : '请先生成当前且通过的验证报告。'}
          </p>
        </section>
      ) : (
        <section className="story-finalization-summary">
          <span className={workspace.handoffIsCurrent ? 'is-passing' : 'is-blocked'}>
            <Workflow size={16} /> Script Handoff v{handoff.version}
          </span>
          <dl>
            <div>
              <dt>Story Baseline</dt>
              <dd>{shortId(handoff.storyBaselineId)}</dd>
            </div>
            <div>
              <dt>Plot Plan</dt>
              <dd>{shortId(handoff.plotPlanVersionId)}</dd>
            </div>
            <div>
              <dt>Validation</dt>
              <dd>{shortId(handoff.validationReportVersionId)}</dd>
            </div>
            <div>
              <dt>状态</dt>
              <dd>{workspace.handoffIsCurrent ? '当前' : '已过期'}</dd>
            </div>
          </dl>
        </section>
      )}
      {error === null ? null : <p className="story-agent-panel__error">{error}</p>}
    </article>
  );
}

export function StoryFinalizationAssistantState({
  stageId,
}: {
  readonly stageId: 'script_handoff' | 'validation';
}) {
  return (
    <div className="story-assistant-state story-stage-agent-state">
      <span className="story-assistant-state__icon">
        {stageId === 'validation' ? (
          <FileCheck2 aria-hidden="true" size={18} />
        ) : (
          <Workflow aria-hidden="true" size={18} />
        )}
      </span>
      <strong>{stageId === 'validation' ? '验证由规则执行' : '交接由 Kernel 锁定'}</strong>
      <p>
        {stageId === 'validation'
          ? '在中间画布运行检查。遇到 Finding 时，可以把它交给对应专业 Agent 形成受控候选。'
          : '在中间画布确认明确版本；创建交接不会自动生成剧本正文。'}
      </p>
    </div>
  );
}

function ownerLabel(ownerKind: StoryValidationFinding['ownerKind']): string {
  return {
    plot_plan: '剧情计划',
    project: '项目',
    scene_contract: '场景契约',
    story_graph: '故事图事实',
  }[ownerKind];
}

function repairStageLabel(stageId: StoryValidationFinding['remediation']['stageId']): string {
  return {
    plot_structure: '剧情结构',
    scene_planning: '场景规划',
    world_building: '人物与世界',
  }[stageId];
}

function shortId(value: string): string {
  return `${value.slice(0, 8)}…${value.slice(-4)}`;
}
