import { LoaderCircle, Send, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import type { StoryStageAgentWorkspace } from '@narrativeos/contracts';

interface WorldAgentPanelProps {
  readonly disabledReason: string | null;
  readonly error: string | null;
  readonly onSendInstruction: (instruction: string) => Promise<boolean>;
  readonly onWorkspaceChange: (workspace: StoryStageAgentWorkspace) => void;
  readonly projectId: string;
  readonly sendBusy: boolean;
  readonly workspace: StoryStageAgentWorkspace;
}

export function WorldAgentPanel({
  disabledReason,
  error: sendError,
  onSendInstruction,
  onWorkspaceChange,
  projectId,
  sendBusy,
  workspace,
}: WorldAgentPanelProps) {
  const [draft, setDraft] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const running = ['prepared', 'running'].includes(workspace.activeRun?.status ?? '');

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getStoryStageAgentWorkspace(projectId, 'world_building')
        .then(onWorkspaceChange)
        .catch(() => setLocalError('AI 状态刷新失败，请稍后重试。'));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [onWorkspaceChange, projectId, running]);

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
        await window.narrativeOS.narrative.cancelStoryStageAgentRun({
          projectId,
          runId,
          stageId: 'world_building',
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
    <div className="creative-brief-chat world-agent-chat">
      <div aria-live="polite" className="creative-brief-chat__messages">
        {workspace.messages.length === 0 && disabledReason === null ? (
          <article className="creative-brief-chat__message is-assistant">
            <p>
              我会读取已确认的故事核心和当前本体，生成完整的人物与世界候选。你可以直接让我生成第一版，也可以继续描述人物、关系或世界规则；所有正式变化都要由你在中间工作区采用。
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
          <p className="creative-brief-chat__notice">这次没有生成人物与世界候选，请重新发送。</p>
        ) : null}
        {disabledReason !== null || (localError === null && sendError === null) ? null : (
          <p className="creative-brief-chat__error">{localError ?? sendError}</p>
        )}
        <div ref={messageEndRef} />
      </div>
      <form className="creative-brief-chat__composer" onSubmit={(event) => void send(event)}>
        <textarea
          aria-label="给人物与世界 AI 发送消息"
          disabled={sendBusy || cancelBusy || disabledReason !== null}
          maxLength={4_000}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={disabledReason === null ? '输入你对人物或世界的想法…' : '当前为只读'}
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
