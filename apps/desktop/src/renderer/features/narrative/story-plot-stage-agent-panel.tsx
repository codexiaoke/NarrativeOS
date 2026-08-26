import { LoaderCircle, Send, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import type {
  ExecutableStoryPlotStageId,
  StoryPlotStageAgentWorkspace,
} from '@narrativeos/contracts';

import { plotStageRunFailureMessage } from './story-plot-stage-agent-presentation';

interface StoryPlotStageAgentPanelProps {
  readonly disabledReason: string | null;
  readonly error: string | null;
  readonly onSendInstruction: (instruction: string) => Promise<boolean>;
  readonly onWorkspaceChange: (workspace: StoryPlotStageAgentWorkspace) => void;
  readonly projectId: string;
  readonly sendBusy: boolean;
  readonly stageId: ExecutableStoryPlotStageId;
  readonly workspace: StoryPlotStageAgentWorkspace;
}

export function StoryPlotStageAgentPanel({
  disabledReason,
  error: sendError,
  onSendInstruction,
  onWorkspaceChange,
  projectId,
  sendBusy,
  stageId,
  workspace,
}: StoryPlotStageAgentPanelProps) {
  const [draft, setDraft] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const running = ['prepared', 'running'].includes(workspace.activeRun?.status ?? '');

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getStoryPlotStageAgentWorkspace(projectId, stageId)
        .then(onWorkspaceChange)
        .catch(() => setLocalError('AI 状态刷新失败，请稍后重试。'));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [onWorkspaceChange, projectId, running, stageId]);

  useEffect(() => {
    if (typeof messageEndRef.current?.scrollIntoView === 'function') {
      messageEndRef.current.scrollIntoView({ block: 'end' });
    }
  }, [workspace.messages, workspace.activeRun?.status, localError, sendError]);

  async function send(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (disabledReason !== null) return;
    const instruction = draft.trim();
    if (instruction.length === 0) return;
    setLocalError(null);
    if (await onSendInstruction(instruction)) setDraft('');
  }

  async function cancel(): Promise<void> {
    const runId = workspace.activeRun?.runId;
    if (runId === undefined) return;
    setCancelBusy(true);
    setLocalError(null);
    try {
      onWorkspaceChange(
        await window.narrativeOS.narrative.cancelStoryPlotStageAgentRun({
          projectId,
          runId,
          stageId,
        }),
      );
    } catch {
      setLocalError('停止失败，当前回复可能已经完成。');
    } finally {
      setCancelBusy(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  return (
    <div className="creative-brief-chat plot-stage-agent-chat">
      <div aria-live="polite" className="creative-brief-chat__messages">
        {workspace.messages.length === 0 && disabledReason === null ? (
          <article className="creative-brief-chat__message is-assistant">
            <p>
              {stageId === 'plot_structure'
                ? '告诉我你希望故事怎样推进。我会读取正式故事线、人物世界、本体和现有剧情版本，给出完整剧情结构候选；需要你决定的方向会出现在中间画布。'
                : '告诉我希望怎样规划场景与节拍。我会保持已锁定剧情结构，按小批次提出可评审的新增、修改或撤回。'}
            </p>
          </article>
        ) : null}
        {disabledReason === null ? null : (
          <article className="creative-brief-chat__message is-assistant">
            <p>{disabledReason}</p>
          </article>
        )}
        {workspace.messages.map((message) => (
          <article
            className={`creative-brief-chat__message is-${message.role}`}
            key={message.messageId}
          >
            <p>{message.content}</p>
          </article>
        ))}
        {running ? (
          <div className="creative-brief-chat__thinking" role="status">
            <span />
            <span />
            <span />
          </div>
        ) : null}
        {workspace.activeRun?.status === 'cancelled' ? (
          <p className="creative-brief-chat__notice">已停止本次回复。</p>
        ) : null}
        {workspace.activeRun?.status === 'failed' ||
        workspace.activeRun?.status === 'interrupted' ? (
          <p className="creative-brief-chat__notice">
            {plotStageRunFailureMessage(workspace.activeRun.errorCode)}
          </p>
        ) : null}
        {disabledReason !== null || (localError === null && sendError === null) ? null : (
          <p className="creative-brief-chat__error">{localError ?? sendError}</p>
        )}
        <div ref={messageEndRef} />
      </div>
      <form className="creative-brief-chat__composer" onSubmit={(event) => void send(event)}>
        <textarea
          aria-label={
            stageId === 'plot_structure' ? '给剧情结构 AI 发送消息' : '给场景规划 AI 发送消息'
          }
          disabled={sendBusy || cancelBusy || disabledReason !== null}
          maxLength={4_000}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            disabledReason === null
              ? stageId === 'plot_structure'
                ? '描述要生成或调整的剧情方向…'
                : '描述下一批场景或要调整的部分…'
              : '当前为只读'
          }
          rows={1}
          value={draft}
        />
        {running ? (
          <button
            aria-label="停止生成"
            disabled={sendBusy || cancelBusy}
            onClick={() => void cancel()}
            type="button"
          >
            <Square aria-hidden="true" size={14} />
          </button>
        ) : (
          <button
            aria-label="发送消息"
            disabled={
              sendBusy || cancelBusy || disabledReason !== null || draft.trim().length === 0
            }
            type="submit"
          >
            {sendBusy ? (
              <LoaderCircle className="story-agent-panel__spinner" size={15} />
            ) : (
              <Send aria-hidden="true" size={15} />
            )}
          </button>
        )}
      </form>
    </div>
  );
}
