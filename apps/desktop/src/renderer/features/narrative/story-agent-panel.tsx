import { Bot, Check, LoaderCircle, Square, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

import type { NarrativeOverview, StoryAgentWorkspace } from '@narrativeos/contracts';

interface StoryAgentPanelProps {
  readonly onAdopted: () => Promise<void>;
  readonly overview: NarrativeOverview;
  readonly projectId: string;
}

export function StoryAgentPanel({ onAdopted, overview, projectId }: StoryAgentPanelProps) {
  const [workspace, setWorkspace] = useState<StoryAgentWorkspace>({
    activeRun: null,
    latestCandidate: null,
  });
  const [endpoint, setEndpoint] = useState('http://127.0.0.1:11434/v1');
  const [modelId, setModelId] = useState('qwen2.5:14b');
  const [instruction, setInstruction] = useState('强化故事核心冲突，并保留当前已确认的世界事实。');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const workspaceRequestSequence = useRef(0);

  const refresh = useCallback(async () => {
    const requestSequence = ++workspaceRequestSequence.current;
    const next = await window.narrativeOS.narrative.getStoryAgentWorkspace(projectId);
    if (requestSequence === workspaceRequestSequence.current) setWorkspace(next);
    return next;
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    const requestSequence = ++workspaceRequestSequence.current;
    void window.narrativeOS.narrative
      .getStoryAgentWorkspace(projectId)
      .then((next) => {
        if (!cancelled && requestSequence === workspaceRequestSequence.current) setWorkspace(next);
      })
      .catch(() => {
        if (!cancelled) setError('无法读取故事 Agent 状态。');
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    if (!['prepared', 'running'].includes(workspace.activeRun?.status ?? '')) return;
    const timer = window.setInterval(() => {
      void refresh().catch(() => setError('故事 Agent 状态刷新失败。'));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [refresh, workspace.activeRun?.status]);

  async function start(event: FormEvent): Promise<void> {
    event.preventDefault();
    ++workspaceRequestSequence.current;
    setBusy(true);
    setError(null);
    try {
      const next = await window.narrativeOS.narrative.startStoryAgentRun({
        idempotencyKey: crypto.randomUUID(),
        instruction,
        projectId,
        provider: { baseUrl: endpoint, modelId },
      });
      setWorkspace(next);
    } catch {
      setError('启动失败。请确认本机模型服务、Endpoint 和 Model ID。');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(): Promise<void> {
    const runId = workspace.activeRun?.runId;
    if (runId === undefined) return;
    setBusy(true);
    try {
      setWorkspace(await window.narrativeOS.narrative.cancelStoryAgentRun({ projectId, runId }));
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
        const result = await window.narrativeOS.narrative.adoptStoryAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
        });
        setWorkspace(result.workspace);
        await onAdopted();
      } else {
        setWorkspace(
          await window.narrativeOS.narrative.rejectStoryAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
          }),
        );
      }
    } catch {
      setError(action === 'adopt' ? '采用失败：故事基线可能已变化。' : '拒绝候选失败。');
    } finally {
      setBusy(false);
    }
  }

  const running = ['prepared', 'running'].includes(workspace.activeRun?.status ?? '');
  const candidate = workspace.latestCandidate;
  return (
    <div className="story-agent-panel">
      <header>
        <span className="story-assistant-state__icon">
          <Bot aria-hidden="true" size={18} />
        </span>
        <div>
          <strong>Story Architect</strong>
          <small>只生成候选，由你决定是否进入正式故事版本</small>
        </div>
      </header>

      {candidate?.status === 'pending' ? (
        <section className="story-agent-candidate">
          <small>待评审候选</small>
          <h3>{candidate.content.title}</h3>
          <dl>
            <div>
              <dt>一句话故事</dt>
              <dd>{candidate.content.logline}</dd>
            </div>
            <div>
              <dt>主题方向</dt>
              <dd>{candidate.content.themeDirection}</dd>
            </div>
            <div>
              <dt>修改理由</dt>
              <dd>{candidate.content.rationale}</dd>
            </div>
          </dl>
          <p className="story-agent-candidate__from">
            当前：{overview.currentStoryDesign.title} · v{overview.currentStoryDesign.version}
          </p>
          <div className="story-agent-panel__actions">
            <button disabled={busy} onClick={() => void review('adopt')} type="button">
              <Check size={14} />
              采用为新版本
            </button>
            <button disabled={busy} onClick={() => void review('reject')} type="button">
              <X size={14} />
              拒绝
            </button>
          </div>
        </section>
      ) : (
        <form onSubmit={(event) => void start(event)}>
          <label>
            <span>这次希望 Agent 做什么</span>
            <textarea
              disabled={running || busy}
              onChange={(event) => setInstruction(event.target.value)}
              required
              rows={4}
              value={instruction}
            />
          </label>
          <label>
            <span>本机 Endpoint</span>
            <input
              disabled={running || busy}
              onChange={(event) => setEndpoint(event.target.value)}
              required
              type="url"
              value={endpoint}
            />
          </label>
          <label>
            <span>Model ID</span>
            <input
              disabled={running || busy}
              onChange={(event) => setModelId(event.target.value)}
              required
              value={modelId}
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
            <button disabled={busy} type="submit">
              {busy ? (
                <LoaderCircle className="story-agent-panel__spinner" size={14} />
              ) : (
                <Bot size={14} />
              )}
              生成故事核心候选
            </button>
          )}
        </form>
      )}
      {workspace.activeRun === null ? null : (
        <p className="story-agent-panel__status">
          Run · {statusLabel(workspace.activeRun.status)} · {workspace.activeRun.modelId}
        </p>
      )}
      {error === null ? null : <p className="story-agent-panel__error">{error}</p>}
    </div>
  );
}

function statusLabel(status: NonNullable<StoryAgentWorkspace['activeRun']>['status']): string {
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
