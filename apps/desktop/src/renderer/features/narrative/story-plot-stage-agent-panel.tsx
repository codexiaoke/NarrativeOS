import { Bot, Check, LoaderCircle, Square, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

import type {
  ExecutableStoryPlotStageId,
  StoryPlotStageAgentWorkspace,
} from '@narrativeos/contracts';
import { hasActionableStoryCandidate, staleStoryCandidateMessage } from './story-workbench-model';

import {
  globalTextModelFailureMessage,
  resolveGlobalTextModel,
  useGlobalTextModel,
} from './global-text-model';

interface StoryPlotStageAgentPanelProps {
  readonly cloudAllowed: boolean;
  readonly onAdopted: () => Promise<void>;
  readonly projectId: string;
  readonly stageId: ExecutableStoryPlotStageId;
}

const stageCopy = {
  plot_structure: {
    instruction:
      '基于已确认的故事线，设计完整的主线、戏剧义务、人物弧与高潮契约，并提供可追溯的完整剧情计划。',
    label: 'Plot Architect',
    submit: '生成剧情结构候选',
  },
  scene_planning: {
    instruction:
      '在不改变已确认剧情结构语义的前提下，细化场景契约和节拍，确保因果、信息披露与状态变化连续。',
    label: 'Scene Planner',
    submit: '生成场景规划候选',
  },
} as const;

export function StoryPlotStageAgentPanel({
  cloudAllowed,
  onAdopted,
  projectId,
  stageId,
}: StoryPlotStageAgentPanelProps) {
  const [workspace, setWorkspace] = useState<StoryPlotStageAgentWorkspace>({
    activeRun: null,
    latestCandidate: null,
    reviewReadiness: { state: 'none' },
    stageId,
  });
  const { configuration, loadError } = useGlobalTextModel();
  const [instruction, setInstruction] = useState<string>(stageCopy[stageId].instruction);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    const next = await window.narrativeOS.narrative.getStoryPlotStageAgentWorkspace(
      projectId,
      stageId,
    );
    if (sequence === requestSequence.current) setWorkspace(next);
    return next;
  }, [projectId, stageId]);

  useEffect(() => {
    void refresh().catch(() => setError('无法读取当前阶段 Agent 状态。'));
  }, [refresh]);

  useEffect(() => {
    if (!['prepared', 'running'].includes(workspace.activeRun?.status ?? '')) return;
    const timer = window.setInterval(() => {
      void refresh().catch(() => setError('阶段 Agent 状态刷新失败。'));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [refresh, workspace.activeRun?.status]);

  async function start(event: FormEvent): Promise<void> {
    event.preventDefault();
    const resolution = resolveGlobalTextModel(configuration, cloudAllowed);
    if (!resolution.ok) {
      setError(resolution.message);
      return;
    }
    ++requestSequence.current;
    setBusy(true);
    setError(null);
    try {
      setWorkspace(
        await window.narrativeOS.narrative.startStoryPlotStageAgentRun({
          idempotencyKey: crypto.randomUUID(),
          instruction,
          projectId,
          provider: resolution.provider,
          stageId,
        }),
      );
    } catch {
      setError(globalTextModelFailureMessage(configuration?.settings));
    } finally {
      setBusy(false);
    }
  }

  async function cancel(): Promise<void> {
    const runId = workspace.activeRun?.runId;
    if (runId === undefined) return;
    setBusy(true);
    try {
      setWorkspace(
        await window.narrativeOS.narrative.cancelStoryPlotStageAgentRun({
          projectId,
          runId,
          stageId,
        }),
      );
    } catch {
      setError('取消运行失败，状态可能已经变化。');
    } finally {
      setBusy(false);
    }
  }

  async function review(action: 'adopt' | 'reject'): Promise<void> {
    const candidate = workspace.latestCandidate;
    if (candidate === null) return;
    setBusy(true);
    setError(null);
    try {
      if (action === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptStoryPlotStageAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          stageId,
        });
        setWorkspace(result.workspace);
        await onAdopted();
      } else {
        setWorkspace(
          await window.narrativeOS.narrative.rejectStoryPlotStageAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
            stageId,
          }),
        );
      }
    } catch {
      setError(
        action === 'adopt'
          ? '采用失败：上游基线可能已变化，或场景候选改动了已锁定的剧情结构。'
          : '拒绝候选失败。',
      );
    } finally {
      setBusy(false);
    }
  }

  const running = ['prepared', 'running'].includes(workspace.activeRun?.status ?? '');
  const candidate = workspace.latestCandidate;
  const copy = stageCopy[stageId];
  return (
    <div className="story-agent-panel story-stage-agent-panel">
      <header>
        <span className="story-assistant-state__icon">
          <Bot aria-hidden="true" size={18} />
        </span>
        <div>
          <strong>{copy.label}</strong>
          <small>完整计划候选 · 指纹校验 · 用户采用</small>
        </div>
      </header>

      {candidate !== null && hasActionableStoryCandidate(workspace) ? (
        <section className="story-agent-candidate">
          <small>待评审候选</small>
          <h3>{candidate.content.summary}</h3>
          <p>{candidate.content.rationale}</p>
          <PlotCandidateMetrics workspace={workspace} />
          <div className="story-agent-panel__actions">
            <button disabled={busy} onClick={() => void review('adopt')} type="button">
              <Check size={14} />
              采用并发布计划
            </button>
            <button disabled={busy} onClick={() => void review('reject')} type="button">
              <X size={14} />
              拒绝
            </button>
          </div>
          <small>采用不会自动完成阶段；你仍需检查门禁并手动确认。</small>
        </section>
      ) : (
        <>
          {staleStoryCandidateMessage(workspace.reviewReadiness) === null ? null : (
            <p className="story-agent-panel__error">
              {staleStoryCandidateMessage(workspace.reviewReadiness)}
            </p>
          )}
          <form onSubmit={(event) => void start(event)}>
            <label>
              <span>当前步骤希望 Agent 完成什么</span>
              <textarea
                disabled={running || busy}
                onChange={(event) => setInstruction(event.target.value)}
                required
                rows={5}
                value={instruction}
              />
            </label>
            {running ? (
              <button
                className="story-agent-panel__cancel"
                disabled={busy}
                onClick={() => void cancel()}
                type="button"
              >
                <Square size={12} />
                停止运行
              </button>
            ) : (
              <button disabled={busy || configuration === null} type="submit">
                {busy ? (
                  <LoaderCircle className="story-agent-panel__spinner" size={14} />
                ) : (
                  <Bot size={14} />
                )}
                {copy.submit}
              </button>
            )}
          </form>
        </>
      )}
      {loadError === null ? null : <p className="story-agent-panel__error">{loadError}</p>}
      {workspace.activeRun === null ? null : (
        <p className="story-agent-panel__status">
          Run · {statusLabel(workspace.activeRun.status)} · {workspace.activeRun.modelId}
        </p>
      )}
      {error === null ? null : <p className="story-agent-panel__error">{error}</p>}
    </div>
  );
}

function PlotCandidateMetrics({ workspace }: { readonly workspace: StoryPlotStageAgentWorkspace }) {
  const plan = workspace.latestCandidate?.content.plan;
  if (plan === undefined) return null;
  const metrics = [
    ['故事线', plan.plotThreads.length],
    ['戏剧义务', plan.dramaticObligations.length],
    ['人物弧', plan.arcContracts.length],
    ['场景', plan.sceneContracts.length],
    ['节拍', plan.beatContracts.length],
  ] as const;
  return (
    <ul className="story-stage-agent-candidate-list">
      {metrics.map(([label, value]) => (
        <li key={label}>
          <strong>{label}</strong>
          <small>{value} 项</small>
        </li>
      ))}
    </ul>
  );
}

function statusLabel(status: NonNullable<StoryPlotStageAgentWorkspace['activeRun']>['status']) {
  const labels = {
    cancelled: '已取消',
    failed: '运行失败',
    interrupted: '上次运行已中断',
    prepared: '正在准备',
    reviewable: '等待评审',
    running: '正在生成',
  } as const;
  return labels[status];
}
