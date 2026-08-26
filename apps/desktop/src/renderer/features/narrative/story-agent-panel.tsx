import { LoaderCircle, Send, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import type { StoryAgentWorkspace } from '@narrativeos/contracts';

interface StoryAgentPanelProps {
  readonly disabledReason: string | null;
  readonly error: string | null;
  readonly onSendInstruction: (instruction: string) => Promise<boolean>;
  readonly onWorkspaceChange: (workspace: StoryAgentWorkspace) => void;
  readonly projectId: string;
  readonly sendBusy: boolean;
  readonly workspace: StoryAgentWorkspace;
}

export function StoryAgentPanel({
  disabledReason,
  error: sendError,
  onSendInstruction,
  onWorkspaceChange,
  projectId,
  sendBusy,
  workspace,
}: StoryAgentPanelProps) {
  const [draft, setDraft] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const running = ['prepared', 'running'].includes(workspace.activeRun?.status ?? '');

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getStoryAgentWorkspace(projectId)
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
        await window.narrativeOS.narrative.cancelStoryAgentRun({ projectId, runId }),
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

  const messages = workspace.messages ?? [];
  return (
    <div className="creative-brief-chat story-core-chat">
      <div aria-live="polite" className="creative-brief-chat__messages">
        {messages.length === 0 && disabledReason === null ? (
          <article className="creative-brief-chat__message is-assistant">
            <p>
              我会根据已确认的作品设定生成完整故事核心稿。你可以直接说“生成第一版”，也可以描述希望强化的主角目标、冲突、赌注或主题；之后继续用自然语言修改即可。
            </p>
          </article>
        ) : null}
        {disabledReason === null ? null : (
          <article className="creative-brief-chat__message is-assistant">
            <p>{disabledReason}</p>
          </article>
        )}
        {messages.map((message) => (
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
          <p className="creative-brief-chat__notice">这次没有生成故事核心，请重新发送。</p>
        ) : null}
        {disabledReason !== null || (localError === null && sendError === null) ? null : (
          <p className="creative-brief-chat__error">{localError ?? sendError}</p>
        )}
        <div ref={messageEndRef} />
      </div>

      <form className="creative-brief-chat__composer" onSubmit={(event) => void send(event)}>
        <textarea
          aria-label="给故事核心 AI 发送消息"
          disabled={sendBusy || cancelBusy || disabledReason !== null}
          maxLength={4_000}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={disabledReason === null ? '输入你对故事核心的想法…' : '当前为只读'}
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
