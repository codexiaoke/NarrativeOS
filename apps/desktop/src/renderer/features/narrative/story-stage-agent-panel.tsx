import { Bot, Check, LoaderCircle, Square, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

import type {
  ExecutableStoryStageAgentStageId,
  StoryStageAgentWorkspace,
} from '@narrativeos/contracts';
import { hasActionableStoryCandidate, staleStoryCandidateMessage } from './story-workbench-model';

import {
  resolveGlobalTextModel,
  storyAgentRunFailureMessage,
  useGlobalTextModel,
} from './global-text-model';

interface StoryStageAgentPanelProps {
  readonly cloudAllowed: boolean;
  readonly onAdopted: () => Promise<void>;
  readonly projectId: string;
  readonly stageId: ExecutableStoryStageAgentStageId;
}

const stageCopy = {
  storyline: {
    instruction: '基于已确认的人物与世界，创建一组有明确因果、参与者和时序的故事事件。',
    label: 'Storyline Agent',
    submit: '生成故事线候选',
  },
  world_building: {
    instruction: '基于故事核心创建主要角色、地点和必要关系，只使用当前本体允许的类型与谓词。',
    label: 'World Architect',
    submit: '生成人物与世界候选',
  },
} as const;

export function StoryStageAgentPanel({
  cloudAllowed,
  onAdopted,
  projectId,
  stageId,
}: StoryStageAgentPanelProps) {
  const [workspace, setWorkspace] = useState<StoryStageAgentWorkspace>({
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: null,
    messages: [],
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
    const next = await window.narrativeOS.narrative.getStoryStageAgentWorkspace(projectId, stageId);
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
        await window.narrativeOS.narrative.startStoryStageAgentRun({
          idempotencyKey: crypto.randomUUID(),
          instruction,
          projectId,
          provider: resolution.provider,
          stageId,
        }),
      );
    } catch (error) {
      setError(storyAgentRunFailureMessage(error, configuration?.settings));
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
        await window.narrativeOS.narrative.cancelStoryStageAgentRun({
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
        const result = await window.narrativeOS.narrative.adoptStoryStageAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          stageId,
        });
        setWorkspace(result.workspace);
        await onAdopted();
      } else {
        setWorkspace(
          await window.narrativeOS.narrative.rejectStoryStageAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
            stageId,
          }),
        );
      }
    } catch {
      setError(action === 'adopt' ? '采用失败：故事基线可能已经变化。' : '拒绝候选失败。');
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
          <small>读取锁定基线和本体，只提交可审阅候选</small>
        </div>
      </header>

      {candidate !== null && hasActionableStoryCandidate(workspace) ? (
        <section className="story-agent-candidate">
          <small>待评审候选</small>
          <h3>{candidate.content.summary}</h3>
          <p>{candidate.content.rationale}</p>
          <StageCandidateItems workspace={workspace} />
          <div className="story-agent-panel__actions">
            <button disabled={busy} onClick={() => void review('adopt')} type="button">
              <Check size={14} />
              采用正式数据
            </button>
            <button disabled={busy} onClick={() => void review('reject')} type="button">
              <X size={14} />
              拒绝
            </button>
          </div>
          <small>采用后仍需你单独确认完成当前阶段。</small>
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

function StageCandidateItems({ workspace }: { readonly workspace: StoryStageAgentWorkspace }) {
  const content = workspace.latestCandidate?.content;
  if (content === undefined) return null;
  const items =
    content.stageId === 'world_building'
      ? content.entities.map((entity) => ({
          label: entity.displayName,
          meta: entity.entityTypeId.replace('nos.core.', ''),
        }))
      : content.events.map((event) => ({ label: event.title, meta: event.eventType }));
  return (
    <ul className="story-stage-agent-candidate-list">
      {items.map((item) => (
        <li key={`${item.meta}:${item.label}`}>
          <strong>{item.label}</strong>
          <small>{item.meta}</small>
        </li>
      ))}
    </ul>
  );
}

function statusLabel(status: NonNullable<StoryStageAgentWorkspace['activeRun']>['status']): string {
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
