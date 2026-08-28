import { useCallback, useEffect, useMemo, useState } from 'react';

import { AssistantMarkdown } from '@narrativeos/dsh-webui/conversation/AssistantMarkdown';
import {
  DshChatFlowItem,
  DshChatView,
  DshTurnStatus,
  DshTurnTailStatus,
  DshUserBubble,
} from '@narrativeos/dsh-webui/conversation/DshChatView';
import { DshInputBar } from '@narrativeos/dsh-webui/conversation/DshInputBar';
import { DshConversationRoot } from '@narrativeos/dsh-webui/conversation/DshConversationRoot';
import { DshAppFrame } from '@narrativeos/dsh-webui/layout/DshAppFrame';
import { Button, Input, Modal, StateDot } from '@narrativeos/dsh-webui/primitives';
import { DshSettingsTrigger } from '@narrativeos/dsh-webui/settings/DshSettingsTrigger';
import { SidebarRoot } from '@narrativeos/dsh-webui/sidebar/SidebarRoot';
import type { AiProviderCatalog } from '@narrativeos/contracts';
import type { DshRuntimeBridge, RuntimeEvent, RuntimeStatus } from '@narrativeos/runtime-contracts';

interface AppBridge {
  readonly aiProviders: {
    getCatalog(): Promise<AiProviderCatalog>;
    saveDeepSeekCredential(apiKey: string): Promise<AiProviderCatalog>;
  };
  readonly dsh: DshRuntimeBridge;
}

interface ConversationMessage {
  readonly id: string;
  readonly role: 'assistant' | 'user';
  readonly runId?: string | undefined;
  readonly status?: 'complete' | 'error' | 'running' | undefined;
  readonly text: string;
}

interface CreativeSession {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly messages: readonly ConversationMessage[];
}

interface AppProps {
  readonly bridge?: AppBridge;
}

const translator = (key: string, variables?: Readonly<Record<string, number | string>>): string => {
  const labels: Readonly<Record<string, string>> = {
    copied: '已复制',
    copy: '复制',
    'json.truncated': `内容过长（${String(variables?.total ?? '')}）`,
    'message.stopped': '已停止',
    'message.unknownBlock': '未知内容',
    'session.new': '新创作',
    'session.new.label': '开始新创作',
    'toggle.collapse': '收起侧栏',
    'toggle.open': '展开侧栏',
  };
  return labels[key] ?? key;
};

export function App({ bridge = window.narrativeOS }: AppProps) {
  const [initialSession] = useState<CreativeSession>(newSession);
  const [sessions, setSessions] = useState<readonly CreativeSession[]>(() => [initialSession]);
  const [selectedSessionId, setSelectedSessionId] = useState(initialSession.id);
  const [draft, setDraft] = useState('');
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [runningSessionId, setRunningSessionId] = useState<string | null>(null);
  const [credentialConfigured, setCredentialConfigured] = useState<boolean | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [savingCredential, setSavingCredential] = useState(false);
  const [credentialError, setCredentialError] = useState<string | null>(null);

  const selectedSession =
    sessions.find((session) => session.id === selectedSessionId) ?? sessions[0];

  useEffect(() => {
    void bridge.dsh.startSession({ sessionId: initialSession.id }).catch((error: unknown) => {
      setRuntimeError(errorMessage(error));
    });
    void bridge.dsh
      .status()
      .then((status) => {
        setRuntimeStatus(status);
        setRuntimeError(status.availability === 'ready' ? null : status.detail);
      })
      .catch((error: unknown) => {
        setRuntimeError(errorMessage(error));
      });
    void bridge.aiProviders
      .getCatalog()
      .then((catalog) => {
        setCredentialConfigured(catalog.providers[0].configured);
      })
      .catch((error: unknown) => {
        setRuntimeError(errorMessage(error));
      });
  }, [bridge, initialSession.id]);

  useEffect(
    () =>
      bridge.dsh.onEvent((event) => {
        handleRuntimeEvent(event, setSessions, setRunningSessionId, setRuntimeError);
      }),
    [bridge],
  );

  const startSession = useCallback(() => {
    const session = newSession();
    setSessions((current) => [session, ...current]);
    setSelectedSessionId(session.id);
    setDraft('');
    setRuntimeError(null);
    void bridge.dsh.startSession({ sessionId: session.id }).catch((error: unknown) => {
      setRuntimeError(errorMessage(error));
    });
  }, [bridge]);

  const submit = useCallback(() => {
    const text = draft.trim();
    if (text === '' || selectedSession === undefined || runningSessionId !== null) return;
    if (credentialConfigured !== true) {
      setSettingsOpen(true);
      return;
    }
    if (runtimeStatus?.availability !== 'ready') {
      setRuntimeError(runtimeStatus?.detail ?? '本地 DSH Runtime 尚未就绪。');
      return;
    }

    const sessionId = selectedSession.id;
    const userMessage: ConversationMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text,
    };
    const assistantMessage: ConversationMessage = {
      id: crypto.randomUUID(),
      role: 'assistant',
      status: 'running',
      text: '',
    };
    setDraft('');
    setRuntimeError(null);
    setRunningSessionId(sessionId);
    setSessions((current) =>
      updateSession(current, sessionId, (session) => ({
        ...session,
        messages: [...session.messages, userMessage, assistantMessage],
        title: session.messages.length === 0 ? titleFrom(text) : session.title,
        updatedAt: Date.now(),
      })),
    );

    const action = text.startsWith('/')
      ? bridge.dsh.executeCommand({ line: text, sessionId }).then(() => null)
      : bridge.dsh.sendMessage({ sessionId, text });
    void action
      .then((accepted) => {
        if (accepted === null) {
          setRunningSessionId(null);
          setSessions((current) =>
            updatePendingAssistant(current, sessionId, (message) => ({
              ...message,
              status: 'complete',
              text: '命令已执行。',
            })),
          );
          return;
        }
        setSessions((current) =>
          updatePendingAssistant(current, sessionId, (message) => ({
            ...message,
            runId: accepted.runId,
          })),
        );
      })
      .catch((error: unknown) => {
        const message = errorMessage(error);
        setRuntimeError(message);
        setRunningSessionId(null);
        setSessions((current) =>
          updatePendingAssistant(current, sessionId, (assistant) => ({
            ...assistant,
            status: 'error',
            text: message,
          })),
        );
      });
  }, [bridge, credentialConfigured, draft, runningSessionId, runtimeStatus, selectedSession]);

  const stop = useCallback(() => {
    if (runningSessionId === null) return;
    void bridge.dsh.cancel({ sessionId: runningSessionId }).catch((error: unknown) => {
      setRuntimeError(errorMessage(error));
    });
  }, [bridge, runningSessionId]);

  const saveCredential = useCallback(() => {
    const secret = apiKey.trim();
    if (secret === '' || savingCredential) return;
    setSavingCredential(true);
    setCredentialError(null);
    void bridge.aiProviders
      .saveDeepSeekCredential(secret)
      .then((catalog) => {
        setCredentialConfigured(catalog.providers[0].configured);
        setApiKey('');
        setSettingsOpen(false);
      })
      .catch((error: unknown) => {
        setCredentialError(errorMessage(error));
      })
      .finally(() => {
        setSavingCredential(false);
      });
  }, [apiKey, bridge, savingCredential]);

  const conversation = useMemo(
    () => (
      <DshConversationRoot
        empty={(selectedSession?.messages.length ?? 0) === 0}
        headline="把片段或场景交给我"
        previewLabel="AI 原生创作"
        heroBrandMark={<NarrativeMark />}
        heroContext={<p className="hero-context">我会先搭建整体，再一步一步和你完善。</p>}
        conversation={
          <DshChatView
            forceFollowKey={lastUserMessageId(selectedSession)}
            sessionKey={selectedSession?.id ?? null}
          >
            {selectedSession?.messages.map((message) => (
              <DshChatFlowItem key={message.id}>
                {message.role === 'user' ? (
                  <DshUserBubble text={message.text} />
                ) : (
                  <AssistantMessage message={message} />
                )}
              </DshChatFlowItem>
            ))}
          </DshChatView>
        }
        composer={
          <DshInputBar
            ariaLabel="描述你想创作的内容"
            disabled={runtimeStatus?.availability !== 'ready'}
            footer={<ComposerFooter status={runtimeStatus} error={runtimeError} />}
            onChange={setDraft}
            onStop={stop}
            onSubmit={submit}
            placeholder="粘贴小说片段，或描述一个想做的场景…"
            running={runningSessionId === selectedSession?.id}
            sessionId={selectedSession?.id ?? null}
            value={draft}
            variant={(selectedSession?.messages.length ?? 0) === 0 ? 'hero' : 'composer'}
          />
        }
      />
    ),
    [draft, runtimeError, runtimeStatus, runningSessionId, selectedSession, stop, submit],
  );

  return (
    <main aria-label="NarrativeOS AI 创作工作台" className="ai-workbench">
      <DshAppFrame
        detailsOpen={false}
        sessionBlank={(selectedSession?.messages.length ?? 0) === 0}
        sessionId={selectedSession?.id}
        conversation={conversation}
        renderSidebar={({ collapsed, toggleSidebar, width }) => (
          <SidebarRoot
            collapsed={collapsed}
            width={width}
            startSession={startSession}
            toggleSidebar={toggleSidebar}
            t={translator}
            renderSlot={(key, ownerProps, options) => {
              if (key === 'sidebar.brand.mark') return <NarrativeMark compact />;
              if (key === 'sidebar.brand.name') return <span>NarrativeOS</span>;
              if (key === 'sidebar.workspaces') {
                return (
                  <SessionList
                    sessions={sessions}
                    selectedSessionId={selectedSession?.id ?? null}
                    wide={ownerProps.wide === true}
                    onSelect={setSelectedSessionId}
                  />
                );
              }
              if (key === 'sidebar.footer.action') {
                return (
                  <RuntimeBadge
                    status={runtimeStatus}
                    wide={ownerProps.wide === true}
                    configured={credentialConfigured}
                  />
                );
              }
              if (key === 'sidebar.settings') {
                return (
                  <DshSettingsTrigger
                    wide={ownerProps.wide === true}
                    label="模型设置"
                    onClick={() => {
                      setSettingsOpen(true);
                    }}
                  />
                );
              }
              return options?.fallback;
            }}
          />
        )}
      />
      <Modal
        closeLabel="关闭设置"
        description="凭据只保存在系统安全存储中，DSH 直接连接 DeepSeek，不经过中央代理。"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setSettingsOpen(false);
              }}
            >
              取消
            </Button>
            <Button
              disabled={apiKey.trim() === '' || savingCredential}
              variant="primary"
              onClick={saveCredential}
            >
              {savingCredential ? '保存中…' : '保存并启用'}
            </Button>
          </>
        }
        onClose={() => {
          if (!savingCredential) setSettingsOpen(false);
        }}
        open={settingsOpen}
        title="连接 DeepSeek"
      >
        <div className="credential-form">
          <label htmlFor="deepseek-api-key">API Key</label>
          <Input
            id="deepseek-api-key"
            autoComplete="off"
            onChange={(event) => {
              setApiKey(event.target.value);
              setCredentialError(null);
            }}
            placeholder="sk-…"
            type="password"
            value={apiKey}
          />
          {credentialError !== null && <p role="alert">{credentialError}</p>}
        </div>
      </Modal>
    </main>
  );
}

function AssistantMessage({ message }: { readonly message: ConversationMessage }) {
  return (
    <div className="assistant-message" data-status={message.status}>
      {message.text !== '' && (
        <AssistantMarkdown
          blocks={[{ kind: 'text', text: message.text }]}
          renderMessageImages={() => null}
          streaming={message.status === 'running'}
          t={translator}
        />
      )}
      {message.status === 'running' && message.text === '' && (
        <DshTurnStatus>正在组织创作路径…</DshTurnStatus>
      )}
      {message.status === 'complete' && <DshTurnTailStatus>已完成</DshTurnTailStatus>}
    </div>
  );
}

function SessionList({
  sessions,
  selectedSessionId,
  wide,
  onSelect,
}: {
  readonly sessions: readonly CreativeSession[];
  readonly selectedSessionId: string | null;
  readonly wide: boolean;
  readonly onSelect: (sessionId: string) => void;
}) {
  return (
    <nav aria-label="创作会话" className={`session-list ${wide ? '' : 'session-list-rail'}`}>
      {wide && <div className="session-list-label">最近创作</div>}
      {sessions.map((session) => (
        <button
          aria-current={session.id === selectedSessionId ? 'page' : undefined}
          aria-label={session.title}
          className="session-row"
          key={session.id}
          onClick={() => {
            onSelect(session.id);
          }}
          type="button"
        >
          <span className="session-row-mark" aria-hidden="true">
            {session.messages.length === 0 ? '+' : session.title.slice(0, 1)}
          </span>
          {wide && <span className="session-row-title">{session.title}</span>}
        </button>
      ))}
    </nav>
  );
}

function RuntimeBadge({
  configured,
  status,
  wide,
}: {
  readonly configured: boolean | null;
  readonly status: RuntimeStatus | null;
  readonly wide: boolean;
}) {
  const state = status?.availability === 'ready' && configured === true ? 'done' : 'warning';
  return (
    <div className="runtime-badge" title={status?.detail ?? '正在检查本地 DSH'}>
      <StateDot state={state} />
      {wide && <span>{state === 'done' ? '本地 DSH' : '需要配置'}</span>}
    </div>
  );
}

function ComposerFooter({
  error,
  status,
}: {
  readonly error: string | null;
  readonly status: RuntimeStatus | null;
}) {
  return (
    <div className={`composer-footer ${error === null ? '' : 'composer-footer-error'}`}>
      {error ??
        (status?.availability === 'ready' ? '本地 DSH · 直连 DeepSeek' : '正在检查本地 DSH…')}
    </div>
  );
}

function NarrativeMark({ compact = false }: { readonly compact?: boolean }) {
  return (
    <span
      className={`narrative-mark ${compact ? 'narrative-mark-compact' : ''}`}
      aria-hidden="true"
    >
      N
    </span>
  );
}

function newSession(): CreativeSession {
  return {
    id: `story-${crypto.randomUUID().replaceAll('-', '')}`,
    messages: [],
    title: '新创作',
    updatedAt: Date.now(),
  };
}

function titleFrom(text: string): string {
  const oneLine = text.replace(/\s+/gu, ' ').trim();
  return oneLine.length <= 18 ? oneLine : `${oneLine.slice(0, 18)}…`;
}

function lastUserMessageId(session: CreativeSession | undefined): string | null {
  if (session === undefined) return null;
  return [...session.messages].reverse().find((message) => message.role === 'user')?.id ?? null;
}

function updateSession(
  sessions: readonly CreativeSession[],
  sessionId: string,
  update: (session: CreativeSession) => CreativeSession,
): readonly CreativeSession[] {
  return sessions.map((session) => (session.id === sessionId ? update(session) : session));
}

function updatePendingAssistant(
  sessions: readonly CreativeSession[],
  sessionId: string,
  update: (message: ConversationMessage) => ConversationMessage,
): readonly CreativeSession[] {
  return updateSession(sessions, sessionId, (session) => {
    const index = session.messages.findLastIndex(
      (message) => message.role === 'assistant' && message.status === 'running',
    );
    if (index < 0) return session;
    return {
      ...session,
      messages: session.messages.map((message, messageIndex) =>
        messageIndex === index ? update(message) : message,
      ),
      updatedAt: Date.now(),
    };
  });
}

function handleRuntimeEvent(
  event: RuntimeEvent,
  setSessions: React.Dispatch<React.SetStateAction<readonly CreativeSession[]>>,
  setRunningSessionId: React.Dispatch<React.SetStateAction<string | null>>,
  setRuntimeError: React.Dispatch<React.SetStateAction<string | null>>,
): void {
  if (event.type === 'runtime.closed') {
    setRuntimeError(event.message);
    setRunningSessionId(null);
    return;
  }
  if (event.type === 'session.status') {
    setRunningSessionId(event.status === 'running' ? event.sessionId : null);
    return;
  }
  if (event.type === 'reasoning.delta') return;
  if (event.type === 'message.delta' || event.type === 'message.completed') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => ({
        ...message,
        runId: event.runId,
        text: event.type === 'message.completed' ? event.text : message.text + event.text,
      })),
    );
    return;
  }
  if (event.type === 'run.failed') {
    setRuntimeError(event.message);
    setRunningSessionId(null);
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => ({
        ...message,
        runId: event.runId,
        status: 'error',
        text: event.message,
      })),
    );
    return;
  }
  setRunningSessionId(null);
  setSessions((current) =>
    updatePendingAssistant(current, event.sessionId, (message) => ({
      ...message,
      runId: event.runId,
      status: 'complete',
      text: message.text === '' ? '已完成。' : message.text,
    })),
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
