import { LoaderCircle, Send, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import type { CreativeBriefAgentWorkspace } from '@narrativeos/contracts';

import { hasPendingResearchTasks } from './creative-setting-workbench-model';

interface CreativeBriefAgentPanelProps {
  readonly disabledReason: string | null;
  readonly error: string | null;
  readonly onSendInstruction: (instruction: string) => Promise<boolean>;
  readonly onWorkspaceChange: (workspace: CreativeBriefAgentWorkspace) => void;
  readonly projectId: string;
  readonly sendBusy: boolean;
  readonly workspace: CreativeBriefAgentWorkspace;
}

export function CreativeBriefAgentPanel({
  disabledReason,
  error: sendError,
  onSendInstruction,
  onWorkspaceChange,
  projectId,
  sendBusy,
  workspace,
}: CreativeBriefAgentPanelProps) {
  const [draft, setDraft] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const agentRunning = ['prepared', 'running'].includes(workspace.activeRun?.status ?? '');
  const researchRunning = hasPendingResearchTasks(workspace.researchDossier?.tasks ?? []);

  useEffect(() => {
    if (!agentRunning && !researchRunning) return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getCreativeBriefAgentWorkspace(projectId)
        .then(onWorkspaceChange)
        .catch(() => setLocalError('AI 状态刷新失败，请稍后重试。'));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [agentRunning, onWorkspaceChange, projectId, researchRunning]);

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
        await window.narrativeOS.narrative.cancelCreativeBriefAgentRun({ projectId, runId }),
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

  const running = agentRunning;
  const messages = workspace.messages ?? [];
  return (
    <div className="creative-brief-chat">
      <div aria-live="polite" className="creative-brief-chat__messages">
        {messages.length === 0 && disabledReason === null ? (
          <article className="creative-brief-chat__message is-assistant">
            <p>
              告诉我你想做一个怎样的作品，哪怕只有一句模糊想法也可以。我会自动整理成完整设定稿；之后直接说增加、修改或删除什么即可。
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
          <p className="creative-brief-chat__notice">这次没有生成回复，请重新发送。</p>
        ) : null}
        {workspace.researchDossier?.status === 'needs_attention' ? (
          <article className="creative-brief-chat__message is-assistant">
            <p>{researchAttentionMessage(workspace)}</p>
          </article>
        ) : null}
        {workspace.researchDossier?.status === 'succeeded' ? (
          <article className="creative-brief-chat__message is-assistant is-research-update">
            <p>
              后台调研已完成，共整理 {workspace.researchDossier.totalTaskCount} 项任务、
              {workspace.researchDossier.tasks.reduce(
                (count, task) => count + task.sources.length,
                0,
              )}{' '}
              条真实来源。你可以在“调研依据”查看，也可以继续让我据此修改作品设定。
            </p>
          </article>
        ) : null}
        {disabledReason !== null || (localError === null && sendError === null) ? null : (
          <p className="creative-brief-chat__error">{localError ?? sendError}</p>
        )}
        <div ref={messageEndRef} />
      </div>

      <form className="creative-brief-chat__composer" onSubmit={(event) => void send(event)}>
        <textarea
          aria-label="给 AI 发送消息"
          disabled={sendBusy || cancelBusy || disabledReason !== null}
          maxLength={4_000}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={disabledReason === null ? '输入你的想法…' : '当前为只读'}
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

function researchAttentionMessage(workspace: CreativeBriefAgentWorkspace): string {
  const tasks = workspace.researchDossier?.tasks.filter(
    ({ status }) => status === 'needs_attention',
  );
  const first = tasks?.[0];
  if (first?.errorCode === 'RESEARCH_PRIVACY_BLOCKED') {
    return '后台调研未执行：当前项目隐私策略不允许把调研问题发送到外部来源。';
  }
  if (first?.errorCode === 'RESEARCH_NO_SOURCES') {
    return `后台调研需要你留意：“${first.question}”没有找到可用的搜索来源。我没有用模型记忆替代证据。`;
  }
  return `后台调研遇到问题，${tasks?.length ?? 0} 项任务在自动重试后仍未完成。请到“调研依据”查看。`;
}
