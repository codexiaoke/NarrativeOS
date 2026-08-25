import { LoaderCircle, Send, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  type CreativeBriefAgentWorkspace,
} from '@narrativeos/contracts';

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
  const [deepSeekConfigured, setDeepSeekConfigured] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    void window.narrativeOS.aiProviders
      .getCatalog()
      .then((catalog) => {
        if (!cancelled) setDeepSeekConfigured(catalog.providers[0].configured);
      })
      .catch(() => {
        if (!cancelled) setError('AI 配置暂时不可用，请到设置中检查。');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!['prepared', 'running'].includes(workspace.activeRun?.status ?? '')) return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getCreativeBriefAgentWorkspace(projectId)
        .then(onWorkspaceChange)
        .catch(() => setError('AI 状态刷新失败，请稍后重试。'));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [onWorkspaceChange, projectId, workspace.activeRun?.status]);

  useEffect(() => {
    if (typeof messageEndRef.current?.scrollIntoView === 'function') {
      messageEndRef.current.scrollIntoView({ block: 'end' });
    }
  }, [workspace.messages, workspace.activeRun?.status, error]);

  async function send(event: FormEvent): Promise<void> {
    event.preventDefault();
    const instruction = draft.trim();
    if (instruction.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const provider =
        deepSeekConfigured && cloudAllowed
          ? {
              baseUrl: DEEPSEEK_API_BASE_URL,
              credentialRef: DEEPSEEK_CREDENTIAL_REF,
              dataOutboundApproved: true as const,
              modelId: 'deepseek-chat',
              providerId: 'deepseek' as const,
            }
          : {
              baseUrl: 'http://127.0.0.1:11434/v1',
              modelId: 'qwen2.5:14b',
              providerId: 'loopback_openai' as const,
            };
      const next = await window.narrativeOS.narrative.startCreativeBriefAgentRun({
        idempotencyKey: crypto.randomUUID(),
        instruction,
        projectId,
        provider,
      });
      setDraft('');
      onWorkspaceChange(next);
    } catch {
      setError(
        deepSeekConfigured && cloudAllowed
          ? '消息发送失败，请检查项目云端权限或 DeepSeek 配置。'
          : '消息发送失败，请在设置中配置 DeepSeek，或启动本机模型服务。',
      );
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
              先和我说说你想创作一个怎样的故事。我们可以从时代、世界、题材、场域或整体感觉中的任何一点开始。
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
        {error === null ? null : <p className="creative-brief-chat__error">{error}</p>}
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
