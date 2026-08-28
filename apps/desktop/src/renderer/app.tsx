import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AssistantMarkdown } from '@narrativeos/dsh-webui/conversation/AssistantMarkdown';
import { DshActivityCard } from '@narrativeos/dsh-webui/conversation/DshActivityCard';
import {
  DshChatFlowItem,
  DshChatView,
  DshTurnStatus,
  DshUserBubble,
} from '@narrativeos/dsh-webui/conversation/DshChatView';
import { DshInputBar, DshModelSelect } from '@narrativeos/dsh-webui/conversation/DshInputBar';
import { MessageIconActions } from '@narrativeos/dsh-webui/conversation/MessageIconActions';
import { DshConversationRoot } from '@narrativeos/dsh-webui/conversation/DshConversationRoot';
import { DshAppFrame } from '@narrativeos/dsh-webui/layout/DshAppFrame';
import { Button, Input, Modal, StateDot } from '@narrativeos/dsh-webui/primitives';
import { DshSettingsTrigger } from '@narrativeos/dsh-webui/settings/DshSettingsTrigger';
import { SidebarRoot } from '@narrativeos/dsh-webui/sidebar/SidebarRoot';
import { DshFlatSessionList } from '@narrativeos/dsh-webui/workspace/DshFlatSessionList';
import type { AiProviderCatalog } from '@narrativeos/contracts';
import type {
  DshRuntimeBridge,
  RuntimeEvent,
  RuntimeModelCatalog,
  RuntimeModelSelection,
  RuntimeStoredConversation,
  RuntimeStoredSessionSummary,
  RuntimeStoredTurn,
  RuntimeStatus,
} from '@narrativeos/runtime-contracts';

interface AppBridge {
  readonly aiProviders: {
    getCatalog(): Promise<AiProviderCatalog>;
    saveDeepSeekCredential(apiKey: string): Promise<AiProviderCatalog>;
  };
  readonly dsh: DshRuntimeBridge;
}

interface ConversationMessage {
  readonly completedAt?: number | undefined;
  readonly id: string;
  readonly role: 'assistant' | 'user';
  readonly runId?: string | undefined;
  readonly status?: 'complete' | 'error' | 'running' | undefined;
  readonly startedAt?: number | undefined;
  readonly text: string;
  readonly items?: readonly AssistantItem[] | undefined;
}

interface AssistantContentItem {
  readonly id: string;
  readonly kind: 'content';
  readonly contentKind: 'reasoning' | 'text';
  readonly text: string;
}

interface AssistantToolItem {
  readonly id: string;
  readonly kind: 'tool';
  readonly callId: string;
  readonly name: string;
  readonly input?: Readonly<Record<string, unknown>> | undefined;
  readonly output?: string | undefined;
  readonly status: 'complete' | 'error' | 'running';
}

interface WorkflowAgentItem {
  readonly childSessionId: string;
  readonly label: string;
  readonly outcome?: string | undefined;
  readonly phase?: string | undefined;
  readonly sequence: number;
}

interface AssistantWorkflowItem {
  readonly id: string;
  readonly kind: 'workflow';
  readonly name: string;
  readonly workflowRunId: string;
  readonly agents: readonly WorkflowAgentItem[];
  readonly status: 'complete' | 'error' | 'running';
  readonly stopReason?: string | undefined;
}

interface AssistantSubagentItem {
  readonly id: string;
  readonly kind: 'subagent';
  readonly childSessionId: string;
  readonly output?: string | undefined;
  readonly status: 'complete' | 'error' | 'running';
  readonly stopReason?: string | undefined;
}

type AssistantItem =
  AssistantContentItem | AssistantSubagentItem | AssistantToolItem | AssistantWorkflowItem;

interface CreativeSession {
  readonly blank: boolean;
  readonly hydrated: boolean;
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly messages: readonly ConversationMessage[];
}

interface AppProps {
  readonly bridge?: AppBridge;
}

const MACOS_TITLEBAR_INSET = navigator.userAgent.includes('Macintosh') ? 20 : 0;

const translator = (key: string, variables?: Readonly<Record<string, number | string>>): string => {
  const labels: Readonly<Record<string, string>> = {
    copied: '已复制',
    copy: '复制',
    'clock.md': `${String(variables?.m ?? '')}月${String(variables?.d ?? '')}日`,
    'clock.ymd': `${String(variables?.y ?? '')}年${String(variables?.m ?? '')}月${String(variables?.d ?? '')}日`,
    'duration.minutes': `${String(variables?.minutes ?? '')}分${String(variables?.seconds ?? '')}秒`,
    'duration.seconds': `${String(variables?.seconds ?? '')}秒`,
    'json.truncated': `内容过长（${String(variables?.total ?? '')}）`,
    'message.stopped': '已停止',
    'message.ranFor': `用时 ${String(variables?.duration ?? '')}`,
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
  const [modelCatalog, setModelCatalog] = useState<RuntimeModelCatalog | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [runningSessionId, setRunningSessionId] = useState<string | null>(null);
  const [credentialConfigured, setCredentialConfigured] = useState<boolean | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [savingCredential, setSavingCredential] = useState(false);
  const [credentialError, setCredentialError] = useState<string | null>(null);
  const sessionLoadSequence = useRef(0);

  const selectedSession =
    sessions.find((session) => session.id === selectedSessionId) ?? sessions[0];

  useEffect(() => {
    let cancelled = false;
    const restoreLatestSession = async (): Promise<void> => {
      const sequence = ++sessionLoadSequence.current;
      try {
        const catalog = await bridge.dsh.listStoredSessions();
        const latest = catalog.sessions[0];
        if (latest === undefined) {
          await bridge.dsh.startSession({ sessionId: initialSession.id });
          const models = await bridge.dsh.listModels({ sessionId: initialSession.id });
          if (!cancelled && sequence === sessionLoadSequence.current) setModelCatalog(models);
          return;
        }
        const [stored] = await Promise.all([
          bridge.dsh.loadStoredSession({ sessionId: latest.sessionId }),
          bridge.dsh.startSession({ sessionId: latest.sessionId }),
        ]);
        const models = await bridge.dsh.listModels({ sessionId: latest.sessionId });
        if (cancelled || sequence !== sessionLoadSequence.current) return;
        const restored = restoreConversation(stored);
        setSessions(
          catalog.sessions.map((summary) =>
            summary.sessionId === restored.id ? restored : sessionFromSummary(summary),
          ),
        );
        setSelectedSessionId(restored.id);
        setModelCatalog(models);
      } catch (error: unknown) {
        if (cancelled || sequence !== sessionLoadSequence.current) return;
        setRuntimeError(errorMessage(error));
        try {
          await bridge.dsh.startSession({ sessionId: initialSession.id });
          const models = await bridge.dsh.listModels({ sessionId: initialSession.id });
          if (!cancelled && sequence === sessionLoadSequence.current) setModelCatalog(models);
        } catch (fallbackError: unknown) {
          if (!cancelled) setRuntimeError(errorMessage(fallbackError));
        }
      }
    };
    void restoreLatestSession();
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
    return () => {
      cancelled = true;
    };
  }, [bridge, initialSession.id]);

  useEffect(
    () =>
      bridge.dsh.onEvent((event) => {
        handleRuntimeEvent(event, setSessions, setRunningSessionId, setRuntimeError);
      }),
    [bridge],
  );

  const startSession = useCallback(() => {
    sessionLoadSequence.current += 1;
    const session = newSession();
    setSessions((current) => [session, ...current.filter((item) => !item.blank)]);
    setSelectedSessionId(session.id);
    setDraft('');
    setRuntimeError(null);
    void bridge.dsh
      .startSession({ sessionId: session.id })
      .then(() => bridge.dsh.listModels({ sessionId: session.id }))
      .then(setModelCatalog)
      .catch((error: unknown) => {
        setRuntimeError(errorMessage(error));
      });
  }, [bridge]);

  const selectSession = useCallback(
    (sessionId: string) => {
      const summary = sessions.find((session) => session.id === sessionId);
      if (summary === undefined) return;
      const sequence = ++sessionLoadSequence.current;
      setSelectedSessionId(sessionId);
      setRuntimeError(null);
      const stored = summary.hydrated
        ? Promise.resolve(summary)
        : bridge.dsh
            .loadStoredSession({ sessionId })
            .then(restoreConversation)
            .then((restored) => {
              if (sequence !== sessionLoadSequence.current) return restored;
              setSessions((current) =>
                current.map((session) => (session.id === restored.id ? restored : session)),
              );
              return restored;
            });
      void Promise.all([bridge.dsh.startSession({ sessionId }), stored])
        .then(() => bridge.dsh.listModels({ sessionId }))
        .then((models) => {
          if (sequence === sessionLoadSequence.current) setModelCatalog(models);
        })
        .catch((error: unknown) => {
          if (sequence === sessionLoadSequence.current) setRuntimeError(errorMessage(error));
        });
    },
    [bridge, sessions],
  );

  const selectModel = useCallback(
    (selection: RuntimeModelSelection) => {
      if (selectedSession === undefined) return;
      const sessionId = selectedSession.id;
      setRuntimeError(null);
      setModelCatalog((current) => (current === null ? current : { ...current, selection }));
      void bridge.dsh
        .selectModel({ ...selection, sessionId })
        .then((next) => {
          setModelCatalog((current) =>
            current === null ? current : { ...current, selection: next },
          );
        })
        .catch((error: unknown) => {
          setRuntimeError(errorMessage(error));
          void bridge.dsh
            .listModels({ sessionId })
            .then(setModelCatalog)
            .catch(() => {});
        });
    },
    [bridge, selectedSession],
  );

  const submit = useCallback(() => {
    const text = draft.trim();
    if (
      text === '' ||
      selectedSession === undefined ||
      !selectedSession.hydrated ||
      runningSessionId !== null
    ) {
      return;
    }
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
      items: [],
      role: 'assistant',
      status: 'running',
      startedAt: Date.now(),
      text: '',
    };
    setDraft('');
    setRuntimeError(null);
    setRunningSessionId(sessionId);
    setSessions((current) =>
      updateSession(current, sessionId, (session) => ({
        ...session,
        blank: false,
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
              completedAt: Date.now(),
              status: 'complete',
              items: [contentItem('text', '命令已执行。')],
              text: '',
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
            items: [contentItem('text', message)],
            text: '',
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

  const selectedSessionLoading = selectedSession?.hydrated === false;

  const conversation = useMemo(
    () => (
      <DshConversationRoot
        empty={!selectedSessionLoading && (selectedSession?.blank ?? true)}
        headline="把片段或场景交给我"
        previewLabel="AI 原生创作"
        heroBrandMark={<NarrativeMark />}
        heroContext={<p className="hero-context">我会先搭建整体，再一步一步和你完善。</p>}
        conversation={
          <DshChatView
            forceFollowKey={lastUserMessageId(selectedSession)}
            sessionKey={selectedSession?.id ?? null}
          >
            {selectedSessionLoading ? (
              <DshTurnStatus>正在恢复会话…</DshTurnStatus>
            ) : (
              selectedSession?.messages.map((message) => (
                <DshChatFlowItem key={message.id}>
                  {message.role === 'user' ? (
                    <DshUserBubble text={message.text} />
                  ) : (
                    <AssistantMessage message={message} />
                  )}
                </DshChatFlowItem>
              ))
            )}
          </DshChatView>
        }
        composer={
          <DshInputBar
            ariaLabel="描述你想创作的内容"
            disabled={runtimeStatus?.availability !== 'ready' || selectedSessionLoading}
            footer={<ComposerFooter status={runtimeStatus} error={runtimeError} />}
            onChange={setDraft}
            onStop={stop}
            onSubmit={submit}
            placeholder="粘贴小说片段，或描述一个想做的场景…"
            rightItems={
              modelCatalog === null ? null : (
                <DshModelSelect
                  ariaLabel="选择模型和思考强度"
                  disabled={runningSessionId !== null}
                  models={modelCatalog.models}
                  onChange={selectModel}
                  selection={modelCatalog.selection}
                />
              )
            }
            running={runningSessionId === selectedSession?.id}
            sessionId={selectedSession?.id ?? null}
            value={draft}
            variant={(selectedSession?.blank ?? true) ? 'hero' : 'composer'}
          />
        }
      />
    ),
    [
      draft,
      modelCatalog,
      runtimeError,
      runtimeStatus,
      runningSessionId,
      selectModel,
      selectedSession,
      selectedSessionLoading,
      stop,
      submit,
    ],
  );

  return (
    <main aria-label="NarrativeOS AI 创作工作台" className="ai-workbench">
      <DshAppFrame
        detailsOpen={false}
        sessionBlank={selectedSession?.blank ?? true}
        sessionId={selectedSession?.id}
        conversation={conversation}
        renderSidebar={({ collapsed, toggleSidebar, width }) => (
          <SidebarRoot
            collapsed={collapsed}
            width={width}
            topInset={MACOS_TITLEBAR_INSET}
            startSession={startSession}
            toggleSidebar={toggleSidebar}
            t={translator}
            renderSlot={(key, ownerProps, options) => {
              if (key === 'sidebar.brand.mark') return <NarrativeMark compact />;
              if (key === 'sidebar.brand.name') return <span>NarrativeOS</span>;
              if (key === 'sidebar.workspaces') {
                return (
                  <DshFlatSessionList
                    expandSidebar={
                      typeof ownerProps.expandSidebar === 'function'
                        ? (ownerProps.expandSidebar as () => void)
                        : () => {}
                    }
                    onOpenSession={selectSession}
                    runningSessionId={runningSessionId}
                    selectedSessionId={selectedSession?.id ?? null}
                    sessions={sessions.map((session) => ({
                      blank: session.blank,
                      sessionId: session.id,
                      title: session.title,
                      updatedAt: session.updatedAt,
                    }))}
                    wide={ownerProps.wide === true}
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
  const items = message.items ?? [];
  return (
    <div className="assistant-message" data-status={message.status} data-time-hover-root>
      {items.map((item, index) => {
        if (item.kind === 'content') {
          return (
            <AssistantMarkdown
              blocks={[{ kind: item.contentKind, text: item.text }]}
              key={item.id}
              renderMessageImages={() => null}
              streaming={message.status === 'running' && index === items.length - 1}
              t={translator}
            />
          );
        }
        if (item.kind === 'tool') {
          return (
            <DshActivityCard
              details={[
                { label: 'Input', value: formatValue(item.input) },
                { label: 'Output', value: item.output ?? '' },
              ]}
              key={item.id}
              status={item.status}
              summary={activitySummary(item.status, '正在调用工具')}
              title={toolLabel(item.name)}
            />
          );
        }
        if (item.kind === 'workflow') {
          const settled = item.agents.filter((agent) => agent.outcome !== undefined).length;
          return (
            <DshActivityCard
              details={[
                {
                  label: 'Agents',
                  value: item.agents
                    .map(
                      (agent) =>
                        `${agent.sequence}. ${agent.phase === undefined ? '' : `${agent.phase} · `}${agent.label} · ${agent.outcome ?? '运行中'}`,
                    )
                    .join('\n'),
                },
              ]}
              key={item.id}
              status={item.status}
              summary={
                item.status === 'running'
                  ? `${settled}/${item.agents.length} 个 Agent 已完成`
                  : activitySummary(item.status, '正在运行工作流')
              }
              title={`工作流 · ${item.name}`}
            />
          );
        }
        return (
          <DshActivityCard
            details={[{ label: 'Result', value: item.output ?? '' }]}
            key={item.id}
            status={item.status}
            summary={activitySummary(item.status, '正在委派任务')}
            title="子 Agent"
          />
        );
      })}
      {message.status === 'running' && items.length === 0 && (
        <DshTurnStatus>正在组织创作路径…</DshTurnStatus>
      )}
      {message.status === 'complete' && message.completedAt !== undefined && (
        <MessageIconActions
          className="assistant-message-actions"
          clock="end"
          runMs={
            message.startedAt === undefined ? undefined : message.completedAt - message.startedAt
          }
          t={translator}
          text={assistantText(items)}
          time={message.completedAt}
        />
      )}
    </div>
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
    blank: true,
    hydrated: true,
    id: `story-${crypto.randomUUID().replaceAll('-', '')}`,
    messages: [],
    title: '新创作',
    updatedAt: Date.now(),
  };
}

function sessionFromSummary(summary: RuntimeStoredSessionSummary): CreativeSession {
  return {
    blank: summary.blank,
    hydrated: false,
    id: summary.sessionId,
    messages: [],
    title: summary.title,
    updatedAt: summary.updatedAt,
  };
}

function restoreConversation(stored: RuntimeStoredConversation): CreativeSession {
  return {
    blank: stored.turns.length === 0,
    hydrated: true,
    id: stored.sessionId,
    messages: stored.turns.flatMap(restoreTurn),
    title: stored.title,
    updatedAt: stored.updatedAt,
  };
}

function restoreTurn(turn: RuntimeStoredTurn): readonly ConversationMessage[] {
  let assistant: ConversationMessage = {
    id: `assistant-${turn.runId}`,
    items: [],
    role: 'assistant',
    runId: turn.runId,
    startedAt: turn.startedAt,
    status: 'running',
    text: '',
  };
  for (const event of turn.events) assistant = projectAssistantEvent(assistant, event);
  if (assistant.status === 'running') {
    assistant = { ...assistant, status: turn.completedAt === undefined ? 'error' : 'complete' };
  }
  if (turn.completedAt !== undefined) assistant = { ...assistant, completedAt: turn.completedAt };
  return [
    ...(turn.prompt === ''
      ? []
      : [{ id: `user-${turn.runId}`, role: 'user' as const, text: turn.prompt }]),
    assistant,
  ];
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
  if (event.type === 'reasoning.delta' || event.type === 'message.delta') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) =>
        appendContent(message, event.type === 'reasoning.delta' ? 'reasoning' : 'text', event.text),
      ),
    );
    return;
  }
  if (event.type === 'message.completed') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => {
        const hasStreamedText = (message.items ?? []).some(
          (item) => item.kind === 'content' && item.contentKind === 'text',
        );
        return hasStreamedText
          ? { ...message, runId: event.runId }
          : appendContent(message, 'text', event.text);
      }),
    );
    return;
  }
  if (event.type === 'tool.started') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => ({
        ...message,
        items: [
          ...(message.items ?? []),
          {
            callId: event.callId,
            id: `tool-${event.callId}`,
            ...(event.input === undefined ? {} : { input: event.input }),
            kind: 'tool',
            name: event.toolName,
            status: 'running',
          },
        ],
        runId: event.runId,
      })),
    );
    return;
  }
  if (event.type === 'tool.completed') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => ({
        ...message,
        items: (message.items ?? []).map((item) =>
          item.kind === 'tool' && item.callId === event.callId
            ? {
                ...item,
                ...(event.output === undefined ? {} : { output: event.output }),
                status: event.failed ? 'error' : 'complete',
              }
            : item,
        ),
        runId: event.runId,
      })),
    );
    return;
  }
  if (event.type === 'workflow.started') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => ({
        ...message,
        items: [
          ...(message.items ?? []),
          {
            agents: [],
            id: `workflow-${event.workflowRunId}`,
            kind: 'workflow',
            name: event.name,
            status: 'running',
            workflowRunId: event.workflowRunId,
          },
        ],
        runId: event.runId,
      })),
    );
    return;
  }
  if (event.type === 'workflow.agent.started' || event.type === 'workflow.agent.completed') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => ({
        ...message,
        items: (message.items ?? []).map((item) => {
          if (item.kind !== 'workflow' || item.workflowRunId !== event.workflowRunId) return item;
          if (event.type === 'workflow.agent.started') {
            return {
              ...item,
              agents: [
                ...item.agents.filter((agent) => agent.sequence !== event.sequence),
                {
                  childSessionId: event.childSessionId,
                  label: event.label,
                  ...(event.phase === undefined ? {} : { phase: event.phase }),
                  sequence: event.sequence,
                },
              ].sort((left, right) => left.sequence - right.sequence),
            };
          }
          return {
            ...item,
            agents: item.agents.map((agent) =>
              agent.sequence === event.sequence ? { ...agent, outcome: event.outcome } : agent,
            ),
          };
        }),
        runId: event.runId,
      })),
    );
    return;
  }
  if (event.type === 'workflow.completed') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => ({
        ...message,
        items: (message.items ?? []).map((item) =>
          item.kind === 'workflow' && item.workflowRunId === event.workflowRunId
            ? {
                ...item,
                status: event.stopReason === 'completed' ? 'complete' : 'error',
                stopReason: event.stopReason,
              }
            : item,
        ),
        runId: event.runId,
      })),
    );
    return;
  }
  if (event.type === 'subagent.started') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => ({
        ...message,
        items: [
          ...(message.items ?? []),
          {
            childSessionId: event.childSessionId,
            id: `subagent-${event.childSessionId}`,
            kind: 'subagent',
            status: 'running',
          },
        ],
        runId: event.runId,
      })),
    );
    return;
  }
  if (event.type === 'subagent.completed') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => ({
        ...message,
        items: (message.items ?? []).map((item) =>
          item.kind === 'subagent' && item.childSessionId === event.childSessionId
            ? {
                ...item,
                ...(event.output === undefined ? {} : { output: event.output }),
                status: event.failed ? 'error' : 'complete',
                stopReason: event.stopReason,
              }
            : item,
        ),
        runId: event.runId,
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
        items:
          (message.items ?? []).length === 0 ? [contentItem('text', event.message)] : message.items,
        runId: event.runId,
        status: 'error',
        text: '',
      })),
    );
    return;
  }
  setRunningSessionId(null);
  setSessions((current) =>
    updatePendingAssistant(current, event.sessionId, (message) => ({
      ...message,
      completedAt: Date.now(),
      runId: event.runId,
      status: 'complete',
      text: '',
    })),
  );
}

function appendContent(
  message: ConversationMessage,
  contentKind: AssistantContentItem['contentKind'],
  text: string,
): ConversationMessage {
  const items = [...(message.items ?? [])];
  const last = items.at(-1);
  if (last?.kind === 'content' && last.contentKind === contentKind) {
    items[items.length - 1] = { ...last, text: last.text + text };
  } else {
    items.push(contentItem(contentKind, text));
  }
  return { ...message, items };
}

function projectAssistantEvent(
  message: ConversationMessage,
  event: RuntimeEvent,
): ConversationMessage {
  if (event.type === 'reasoning.delta' || event.type === 'message.delta') {
    return appendContent(
      message,
      event.type === 'reasoning.delta' ? 'reasoning' : 'text',
      event.text,
    );
  }
  if (event.type === 'message.completed') {
    const hasText = (message.items ?? []).some(
      (item) => item.kind === 'content' && item.contentKind === 'text',
    );
    return hasText
      ? { ...message, runId: event.runId }
      : appendContent(message, 'text', event.text);
  }
  if (event.type === 'tool.started') {
    return {
      ...message,
      items: [
        ...(message.items ?? []),
        {
          callId: event.callId,
          id: `tool-${event.callId}`,
          ...(event.input === undefined ? {} : { input: event.input }),
          kind: 'tool',
          name: event.toolName,
          status: 'running',
        },
      ],
      runId: event.runId,
    };
  }
  if (event.type === 'tool.completed') {
    return {
      ...message,
      items: (message.items ?? []).map((item) =>
        item.kind === 'tool' && item.callId === event.callId
          ? {
              ...item,
              ...(event.output === undefined ? {} : { output: event.output }),
              status: event.failed ? 'error' : 'complete',
            }
          : item,
      ),
      runId: event.runId,
    };
  }
  if (event.type === 'workflow.started') {
    return {
      ...message,
      items: [
        ...(message.items ?? []),
        {
          agents: [],
          id: `workflow-${event.workflowRunId}`,
          kind: 'workflow',
          name: event.name,
          status: 'running',
          workflowRunId: event.workflowRunId,
        },
      ],
      runId: event.runId,
    };
  }
  if (event.type === 'workflow.agent.started' || event.type === 'workflow.agent.completed') {
    return {
      ...message,
      items: (message.items ?? []).map((item) => {
        if (item.kind !== 'workflow' || item.workflowRunId !== event.workflowRunId) return item;
        if (event.type === 'workflow.agent.started') {
          return {
            ...item,
            agents: [
              ...item.agents.filter((agent) => agent.sequence !== event.sequence),
              {
                childSessionId: event.childSessionId,
                label: event.label,
                ...(event.phase === undefined ? {} : { phase: event.phase }),
                sequence: event.sequence,
              },
            ].sort((left, right) => left.sequence - right.sequence),
          };
        }
        return {
          ...item,
          agents: item.agents.map((agent) =>
            agent.sequence === event.sequence ? { ...agent, outcome: event.outcome } : agent,
          ),
        };
      }),
      runId: event.runId,
    };
  }
  if (event.type === 'workflow.completed') {
    return {
      ...message,
      items: (message.items ?? []).map((item) =>
        item.kind === 'workflow' && item.workflowRunId === event.workflowRunId
          ? {
              ...item,
              status: event.stopReason === 'completed' ? 'complete' : 'error',
              stopReason: event.stopReason,
            }
          : item,
      ),
      runId: event.runId,
    };
  }
  if (event.type === 'subagent.started') {
    return {
      ...message,
      items: [
        ...(message.items ?? []),
        {
          childSessionId: event.childSessionId,
          id: `subagent-${event.childSessionId}`,
          kind: 'subagent',
          status: 'running',
        },
      ],
      runId: event.runId,
    };
  }
  if (event.type === 'subagent.completed') {
    return {
      ...message,
      items: (message.items ?? []).map((item) =>
        item.kind === 'subagent' && item.childSessionId === event.childSessionId
          ? {
              ...item,
              ...(event.output === undefined ? {} : { output: event.output }),
              status: event.failed ? 'error' : 'complete',
              stopReason: event.stopReason,
            }
          : item,
      ),
      runId: event.runId,
    };
  }
  if (event.type === 'run.failed') {
    return {
      ...message,
      items:
        (message.items ?? []).length === 0 ? [contentItem('text', event.message)] : message.items,
      runId: event.runId,
      status: 'error',
      text: '',
    };
  }
  if (event.type === 'run.completed' || event.type === 'run.cancelled') {
    return { ...message, runId: event.runId, status: 'complete', text: '' };
  }
  return message;
}

function contentItem(
  contentKind: AssistantContentItem['contentKind'],
  text: string,
): AssistantContentItem {
  return { contentKind, id: crypto.randomUUID(), kind: 'content', text };
}

function formatValue(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function assistantText(items: readonly AssistantItem[]): string {
  return items
    .flatMap((item) => (item.kind === 'content' && item.contentKind === 'text' ? [item.text] : []))
    .join('');
}

function activitySummary(
  status: 'complete' | 'error' | 'running',
  runningLabel: string,
): string | undefined {
  if (status === 'running') return runningLabel;
  return status === 'error' ? '执行失败' : undefined;
}

function toolLabel(name: string): string {
  if (name === 'subagent') return '子 Agent 工具';
  if (name === 'workflow') return '工作流工具';
  return name;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
