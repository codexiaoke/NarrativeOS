import { LoaderCircle, Send, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import type { CreativeBriefAgentWorkspace } from '@narrativeos/contracts';

import {
  globalTextModelFailureMessage,
  resolveGlobalTextModel,
  useGlobalTextModel,
} from './global-text-model';

interface CreativeBriefAgentPanelProps {
  readonly cloudAllowed: boolean;
  readonly onWorkspaceChange: (workspace: CreativeBriefAgentWorkspace) => void;
  readonly projectId: string;
  readonly workspace: CreativeBriefAgentWorkspace;
}

export function CreativeBriefAgentPanel({
  cloudAllowed,
  onWorkspaceChange,
  projectId,
  workspace,
}: CreativeBriefAgentPanelProps) {
  const { configuration, loadError } = useGlobalTextModel();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const agentRunning = ['prepared', 'running'].includes(workspace.activeRun?.status ?? '');
    const researchRunning = ['queued', 'running'].includes(workspace.researchDossier?.status ?? '');
    if (!agentRunning && !researchRunning) return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getCreativeBriefAgentWorkspace(projectId)
        .then(onWorkspaceChange)
        .catch(() => setError('AI 状态刷新失败，请稍后重试。'));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [
    onWorkspaceChange,
    projectId,
    workspace.activeRun?.status,
    workspace.researchDossier?.status,
  ]);

  useEffect(() => {
    if (typeof messageEndRef.current?.scrollIntoView === 'function') {
      messageEndRef.current.scrollIntoView({ block: 'end' });
    }
  }, [workspace.messages, workspace.activeRun?.status, error]);

  async function send(event: FormEvent): Promise<void> {
    event.preventDefault();
    const instruction = draft.trim();
    if (instruction.length === 0) return;
    const resolution = resolveGlobalTextModel(configuration, cloudAllowed);
    if (!resolution.ok) {
      setError(resolution.message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await window.narrativeOS.narrative.startCreativeBriefAgentRun({
        idempotencyKey: crypto.randomUUID(),
        instruction,
        projectId,
        provider: resolution.provider,
      });
      setDraft('');
      onWorkspaceChange(next);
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
    setError(null);
    try {
      onWorkspaceChange(
        await window.narrativeOS.narrative.cancelCreativeBriefAgentRun({ projectId, runId }),
      );
    } catch {
      setError('停止失败，当前回复可能已经完成。');
    } finally {
      setBusy(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  const running = ['prepared', 'running'].includes(workspace.activeRun?.status ?? '');
  const messages = workspace.messages ?? [];
  return (
    <div className="creative-brief-chat">
      <div aria-live="polite" className="creative-brief-chat__messages">
        {messages.length === 0 ? (
          <article className="creative-brief-chat__message is-assistant">
            <p>
              告诉我你想做一个怎样的作品，哪怕只有一句模糊想法也可以。我会自动整理成完整设定稿；之后直接说增加、修改或删除什么即可。
            </p>
          </article>
        ) : null}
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
        {error === null && loadError === null ? null : (
          <p className="creative-brief-chat__error">{error ?? loadError}</p>
        )}
        <div ref={messageEndRef} />
      </div>

      <form className="creative-brief-chat__composer" onSubmit={(event) => void send(event)}>
        <textarea
          aria-label="给 AI 发送消息"
          disabled={busy}
          maxLength={4_000}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入你的想法…"
          rows={1}
          value={draft}
        />
        {running ? (
          <button aria-label="停止生成" disabled={busy} onClick={() => void cancel()} type="button">
            <Square aria-hidden="true" size={14} />
          </button>
        ) : (
          <button aria-label="发送消息" disabled={busy || draft.trim().length === 0} type="submit">
            {busy ? (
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
