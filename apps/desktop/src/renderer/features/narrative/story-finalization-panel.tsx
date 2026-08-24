import { CheckCircle2, FileCheck2, LoaderCircle, ShieldAlert, Workflow } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import type {
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryFinalizationWorkspace,
} from '@narrativeos/contracts';

interface StoryFinalizationPanelProps {
  readonly onChanged: () => Promise<void>;
  readonly overview: NarrativeOverview;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly projectId: string;
  readonly stageId: 'script_handoff' | 'validation';
}

export function StoryFinalizationPanel({
  onChanged,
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
      <div className="story-agent-panel story-finalization-panel">
        <header>
          <span className="story-assistant-state__icon">
            <ShieldAlert aria-hidden="true" size={18} />
          </span>
          <div>
            <strong>Continuity Auditor</strong>
            <small>确定性检查 · 不自动修改正式故事</small>
          </div>
        </header>
        {report === null ? (
          <p>检查故事图冲突、剧情诊断、场景与节拍覆盖，并锁定本次检查的明确版本。</p>
        ) : (
          <section className="story-agent-candidate">
            <small>{workspace.reportIsCurrent ? '当前验证报告' : '历史报告 · 输入已变化'}</small>
            <h3>{report.status === 'passing' ? '验证通过' : '存在硬阻塞'}</h3>
            <p>
              StoryBaseline v{overview.currentStoryBaseline.version} · PlotPlan v
              {currentPlot?.version ?? '—'} · {report.findings.length} 条 Finding
            </p>
            {report.findings.length === 0 ? (
              <div className="story-agent-policy">
                <span>
                  <CheckCircle2 aria-hidden="true" size={13} />
                  未发现硬冲突或软诊断
                </span>
              </div>
            ) : (
              <ul className="story-stage-agent-candidate-list">
                {report.findings.map((finding, index) => (
                  <li key={`${finding.code}:${finding.ownerId ?? index}`}>
                    <strong>{finding.severity === 'hard' ? '硬阻塞' : '软诊断'}</strong>
                    <small>{finding.message}</small>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <button
          disabled={busy || currentPlot === null}
          onClick={() => void runValidation()}
          type="button"
        >
          {busy ? (
            <LoaderCircle className="story-agent-panel__spinner" size={14} />
          ) : (
            <FileCheck2 size={14} />
          )}
          {report === null ? '运行验证并锁定' : '重新验证当前版本'}
        </button>
        <small>报告采用 Kernel 规则生成；AI 修复建议后续仍必须形成候选并由你采用。</small>
        {error === null ? null : <p className="story-agent-panel__error">{error}</p>}
      </div>
    );
  }

  const handoff = workspace.currentHandoff;
  const canHandoff =
    currentPlot !== null &&
    workspace.reportIsCurrent &&
    workspace.currentReport?.status === 'passing';
  return (
    <div className="story-agent-panel story-finalization-panel">
      <header>
        <span className="story-assistant-state__icon">
          <Workflow aria-hidden="true" size={18} />
        </span>
        <div>
          <strong>Handoff Compiler</strong>
          <small>冻结明确版本 · 剧本只消费交接快照</small>
        </div>
      </header>
      {handoff === null ? (
        <p>创建不可变交接版本，锁定 Target Canon、Ontology、StoryBaseline、PlotPlan 与验证报告。</p>
      ) : (
        <section className="story-agent-candidate">
          <small>{workspace.handoffIsCurrent ? '当前交接已就绪' : '历史交接 · 输入已变化'}</small>
          <h3>Script Handoff v{handoff.version}</h3>
          <ul className="story-stage-agent-candidate-list">
            <li>
              <strong>Story Baseline</strong>
              <small>{shortId(handoff.storyBaselineId)}</small>
            </li>
            <li>
              <strong>Plot Plan</strong>
              <small>{shortId(handoff.plotPlanVersionId)}</small>
            </li>
            <li>
              <strong>Validation</strong>
              <small>{shortId(handoff.validationReportVersionId)}</small>
            </li>
          </ul>
        </section>
      )}
      <button disabled={busy || !canHandoff} onClick={() => void createHandoff()} type="button">
        {busy ? (
          <LoaderCircle className="story-agent-panel__spinner" size={14} />
        ) : (
          <Workflow size={14} />
        )}
        {handoff === null ? '创建剧本交接' : '为当前版本重新交接'}
      </button>
      {!canHandoff ? <small>请先在“验证锁定”阶段生成当前且通过的报告。</small> : null}
      {error === null ? null : <p className="story-agent-panel__error">{error}</p>}
    </div>
  );
}

function shortId(value: string): string {
  return `${value.slice(0, 8)}…${value.slice(-4)}`;
}
