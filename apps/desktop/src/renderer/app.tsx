import type { WebAccessBridge } from '@narrativeos/contracts';
import type { RuntimeWebResult } from '@narrativeos/runtime-contracts';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { AssistantMarkdown } from '@narrativeos/dsh-webui/conversation/AssistantMarkdown';
import { DshActivityCard } from '@narrativeos/dsh-webui/conversation/DshActivityCard';
import {
  DshChatFlowItem,
  DshChatView,
  DshTurnStatus,
  DshUserBubble,
} from '@narrativeos/dsh-webui/conversation/DshChatView';
import { DshInputBar, DshModelSelect } from '@narrativeos/dsh-webui/conversation/DshInputBar';
import { DshQuestionComposer } from '@narrativeos/dsh-webui/conversation/DshQuestionComposer';
import { MessageIconActions } from '@narrativeos/dsh-webui/conversation/MessageIconActions';
import { DshConversationRoot } from '@narrativeos/dsh-webui/conversation/DshConversationRoot';
import { DshAppFrame } from '@narrativeos/dsh-webui/layout/DshAppFrame';
import { DshSettingsTrigger } from '@narrativeos/dsh-webui/settings/DshSettingsTrigger';
import { ProjectSidebar } from './layout/ProjectSidebar';
import type {
  AiProviderCatalog,
  AiProviderConnectionTestResult,
  AiProviderCredentialStatus,
  AiProviderDiscoverModelsRequest,
  AiProviderDiscoveredModels,
  AutonomousProjectCreationRun,
  MediaGenerationConnection,
  MediaGenerationSaveConnectionIpcPayload,
  MediaGenerationTestConnectionIpcPayload,
  ProjectCreateRequest,
  ProjectCancelAutonomousCreationRequest,
  ProjectDetails,
  ProjectGetAutonomousCreationRequest,
  ProjectResumeAutonomousCreationRequest,
  ProjectStartAutonomousCreationRequest,
  ProjectSummary,
  SystemHealthResult,
  TextModelConfiguration,
  TextModelSettings,
} from '@narrativeos/contracts';
import type {
  DshRuntimeBridge,
  RuntimeEvent,
  RuntimeModelCatalog,
  RuntimeModelSelection,
  RuntimeQuestionAnswer,
  RuntimeQuestionItem,
  RuntimeStoredConversation,
  RuntimeStoredSessionSummary,
  RuntimeStoredTurn,
  RuntimeStatus,
} from '@narrativeos/runtime-contracts';

import { MessageQueue, type QueuedMessage } from './message-queue';
import {
  NarrativeSettingsCenter,
  type SettingsSectionId,
} from './features/settings/NarrativeSettingsCenter';
import { ProjectSpacePanel } from './features/project-space/ProjectSpacePanel';
import {
  ConversationMediaProvider,
  ConversationMediaTask,
  ConversationMediaPending,
  ConversationMediaPresentation,
} from './features/conversation/ConversationMedia';
import {
  conversationMediaPending,
  isConversationMediaTask,
  hasConversationMedia,
  hasConversationMediaPresentation,
} from './features/conversation/conversation-media';
import {
  projectSpaceFocusFromTool,
  projectSpaceToolCallKey,
  type ProjectSpaceFocusRequest,
} from './features/project-space/project-space-focus';
import type { ProjectSpaceBridge } from './features/project-space/project-space-model';
import {
  readComposerSubmitShortcut,
  writeComposerSubmitShortcut,
} from './features/settings/preferences';
import {
  readSessionProjectBinding,
  writeSessionProjectBinding,
} from './features/sidebar/session-project-bindings';

interface AppBridge extends ProjectSpaceBridge {
  readonly webAccess?: WebAccessBridge;
  readonly aiProviders: {
    deleteCredential(profileId: string): Promise<AiProviderCredentialStatus>;
    discoverModels(
      input: AiProviderDiscoverModelsRequest['payload'],
    ): Promise<AiProviderDiscoveredModels>;
    getCatalog(): Promise<AiProviderCatalog>;
    getTextModelSettings(): Promise<TextModelSettings>;
    saveCredential(profileId: string, apiKey: string): Promise<AiProviderCredentialStatus>;
    setTextModelSettings(input: {
      readonly configuration: TextModelConfiguration;
      readonly expectedRevision: number;
      readonly idempotencyKey: string;
    }): Promise<TextModelSettings>;
    testConnection(profileId: string): Promise<AiProviderConnectionTestResult>;
  };
  readonly dsh: DshRuntimeBridge;
  readonly mediaGeneration: ProjectSpaceBridge['mediaGeneration'] & {
    saveConnection(
      input: MediaGenerationSaveConnectionIpcPayload,
    ): Promise<MediaGenerationConnection>;
    testConnection(
      input: MediaGenerationTestConnectionIpcPayload,
    ): Promise<MediaGenerationConnection>;
  };
  readonly projects: ProjectSpaceBridge['projects'] & {
    cancelAutonomousCreation(
      input: ProjectCancelAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun>;
    create(input: ProjectCreateRequest['payload']): Promise<ProjectDetails>;
    getAutonomousCreation(
      input: ProjectGetAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun | null>;
    list(): Promise<readonly ProjectSummary[]>;
    resumeAutonomousCreation(
      input: ProjectResumeAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun>;
    startAutonomousCreation(
      input: ProjectStartAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun>;
  };
  readonly system: {
    getHealth(): Promise<SystemHealthResult>;
  };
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

interface PendingRuntimeQuestion {
  readonly requestId: string;
  readonly runId: string;
  readonly questions: readonly RuntimeQuestionItem[];
}

interface AssistantContentItem {
  readonly id: string;
  readonly kind: 'content';
  readonly contentKind: 'reasoning' | 'text';
  readonly text: string;
}

interface AssistantToolItem {
  readonly web?: RuntimeWebResult | undefined;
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
  readonly projectId: string | null;
  readonly title: string;
  readonly updatedAt: number;
  readonly messages: readonly ConversationMessage[];
}

interface AppProps {
  readonly bridge?: AppBridge;
}

type ProjectListState =
  | { readonly status: 'loading' }
  | { readonly items: readonly ProjectSummary[]; readonly status: 'ready' }
  | { readonly message: string; readonly status: 'error' };

const translator = (key: string, variables?: Readonly<Record<string, number | string>>): string => {
  const labels: Readonly<Record<string, string>> = {
    copied: '已复制',
    copy: '复制',
    'clock.md': `${String(variables?.m ?? '')}月${String(variables?.d ?? '')}日`,
    'clock.ymd': `${String(variables?.y ?? '')}年${String(variables?.m ?? '')}月${String(variables?.d ?? '')}日`,
    'command.done': '已完成',
    'command.failed': '执行失败',
    'command.running': '正在执行',
    'command.title': '操作',
    'duration.minutes': `${String(variables?.minutes ?? '')}分${String(variables?.seconds ?? '')}秒`,
    'duration.seconds': `${String(variables?.seconds ?? '')}秒`,
    'json.truncated': `内容过长（${String(variables?.total ?? '')}）`,
    'message.stopped': '已停止',
    'message.ranFor': `用时 ${String(variables?.duration ?? '')}`,
    'message.unknownBlock': '未知内容',
    'row.failed': '执行失败',
    'row.running': '正在运行',
    'session.new': '新对话',
    'session.new.label': '新建对话',
    'toggle.collapse': '收起侧栏',
    'toggle.open': '展开侧栏',
  };
  return labels[key] ?? key;
};

export function App({ bridge = window.narrativeOS }: AppProps) {
  const isMacOS = navigator.userAgent.includes('Macintosh');
  const [initialSession] = useState<CreativeSession>(() => newSession(null));
  const [sessions, setSessions] = useState<readonly CreativeSession[]>(() => [initialSession]);
  const [selectedSessionId, setSelectedSessionId] = useState(initialSession.id);
  const [projectList, setProjectList] = useState<ProjectListState>({ status: 'loading' });
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [modelCatalog, setModelCatalog] = useState<RuntimeModelCatalog | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [sessionErrors, setSessionErrors] = useState<Readonly<Record<string, string>>>({});
  const [sidebarDestination, setSidebarDestination] = useState<{
    projectId: string;
    moduleId: 'assets' | 'generation';
    requestId: number;
  } | null>(null);
  const [runningSessions, setRunningSessions] = useState<Readonly<Record<string, boolean>>>({});
  const [pendingQuestions, setPendingQuestions] = useState<
    Readonly<Record<string, PendingRuntimeQuestion>>
  >({});
  const [messageQueue] = useState(() => new MessageQueue());
  const queue = useSyncExternalStore(messageQueue.subscribe, messageQueue.getSnapshot);
  const [credentialConfigured, setCredentialConfigured] = useState<boolean | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [projectSpaceFocusRequest, setProjectSpaceFocusRequest] =
    useState<ProjectSpaceFocusRequest | null>(null);
  const [documentRevisions, setDocumentRevisions] = useState<{
    readonly epoch: number;
    readonly projects: Readonly<Record<string, number>>;
  }>({ epoch: 0, projects: {} });
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('general');
  const [submitShortcut, setSubmitShortcut] = useState(() =>
    readComposerSubmitShortcut(window.localStorage),
  );
  const sessionLoadSequence = useRef(0);
  const projectLoadSequence = useRef(0);
  const pendingProjectFocusByToolCall = useRef(new Map<string, ProjectSpaceFocusRequest>());
  const completedProjectFocusByRun = useRef(new Map<string, ProjectSpaceFocusRequest>());
  const projectIdByRun = useRef(new Map<string, string | null>());
  const isolatedSessionBySource = useRef(new Map<string, string>());
  const sessionsRef = useRef(sessions);
  const selectedProjectIdRef = useRef(selectedProjectId);
  const selectedSessionIdRef = useRef(selectedSessionId);
  useEffect(() => {
    selectedSessionIdRef.current = selectedSessionId;
  }, [selectedSessionId]);

  useEffect(() => {
    const versions = new Map<string, number>();
    const resync = () =>
      setDocumentRevisions((current) => ({ ...current, epoch: current.epoch + 1 }));
    const remove = bridge.creativeDocuments?.onChanged?.((notification) => {
      if (notification.type === 'creative-documents.resync') {
        resync();
        return;
      }
      const changedProjects = new Set<string>();
      for (const event of notification.events) {
        const key = `${event.projectId}:${event.documentId}`;
        if ((versions.get(key) ?? 0) >= event.versionNumber) continue;
        versions.set(key, event.versionNumber);
        changedProjects.add(event.projectId);
      }
      if (changedProjects.size > 0)
        setDocumentRevisions((current) => {
          const projects = { ...current.projects };
          for (const projectId of changedProjects)
            projects[projectId] = (projects[projectId] ?? 0) + 1;
          return { ...current, projects };
        });
    });
    // Re-read authoritative heads after suspension or missed process notifications.
    window.addEventListener('focus', resync);
    return () => {
      remove?.();
      window.removeEventListener('focus', resync);
    };
  }, [bridge]);

  const selectedSession =
    sessions.find((session) => session.id === selectedSessionId) ?? sessions[0];
  const selectedSessionRunning =
    selectedSession !== undefined &&
    (queue.activeSessionIds.includes(selectedSession.id) ||
      runningSessions[selectedSession.id] === true);
  const selectedQuestion = selectedSession ? pendingQuestions[selectedSession.id] : undefined;
  const selectedSessionError = selectedSession ? (sessionErrors[selectedSession.id] ?? null) : null;
  const projects = projectList.status === 'ready' ? projectList.items : [];
  const selectedProject = projects.find((project) => project.projectId === selectedProjectId);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    selectedProjectIdRef.current = selectedProjectId;
  }, [selectedProjectId]);

  const loadProjects = useCallback(() => {
    const sequence = ++projectLoadSequence.current;
    void bridge.projects
      .list()
      .then((items) => {
        if (sequence !== projectLoadSequence.current) return;
        setProjectList({ items, status: 'ready' });
        const initialProjectId = items[0]?.projectId ?? null;
        setSelectedProjectId((current) =>
          current !== null && items.some((project) => project.projectId === current)
            ? current
            : initialProjectId,
        );
        if (initialProjectId !== null) {
          void bridge.dsh
            .startSession({ projectId: initialProjectId, sessionId: initialSession.id })
            .then(() => {
              if (sequence !== projectLoadSequence.current) return;
              setSessions((current) =>
                current.map((session) => {
                  if (
                    session.id !== initialSession.id ||
                    !session.blank ||
                    session.projectId !== null
                  ) {
                    return session;
                  }
                  writeSessionProjectBinding(window.localStorage, session.id, initialProjectId);
                  return { ...session, projectId: initialProjectId };
                }),
              );
            })
            .catch((error: unknown) => setRuntimeError(errorMessage(error)));
        }
      })
      .catch((error: unknown) => {
        if (sequence !== projectLoadSequence.current) return;
        setProjectList({ message: errorMessage(error), status: 'error' });
      });
  }, [bridge, initialSession.id]);

  const retryProjects = useCallback(() => {
    setProjectList({ status: 'loading' });
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    loadProjects();
    return () => {
      projectLoadSequence.current += 1;
    };
  }, [loadProjects]);

  useEffect(() => {
    let cancelled = false;
    const restoreLatestSession = async (): Promise<void> => {
      const sequence = ++sessionLoadSequence.current;
      try {
        const catalog = await bridge.dsh.listStoredSessions();
        const latest = catalog.sessions[0];
        if (latest === undefined) {
          await bridge.dsh.startSession({
            projectId: readSessionProjectBinding(window.localStorage, initialSession.id),
            sessionId: initialSession.id,
          });
          const models = await bridge.dsh.listModels({ sessionId: initialSession.id });
          if (!cancelled && sequence === sessionLoadSequence.current) setModelCatalog(models);
          return;
        }
        const latestProjectId = readSessionProjectBinding(window.localStorage, latest.sessionId);
        const [stored] = await Promise.all([
          bridge.dsh.loadStoredSession({ sessionId: latest.sessionId }),
          bridge.dsh.startSession({ projectId: latestProjectId, sessionId: latest.sessionId }),
        ]);
        const models = await bridge.dsh.listModels({ sessionId: latest.sessionId });
        if (cancelled || sequence !== sessionLoadSequence.current) return;
        const restored = restoreConversation(
          stored,
          readSessionProjectBinding(window.localStorage, stored.sessionId),
        );
        setSessions(
          catalog.sessions.map((summary) =>
            summary.sessionId === restored.id
              ? restored
              : sessionFromSummary(
                  summary,
                  readSessionProjectBinding(window.localStorage, summary.sessionId),
                ),
          ),
        );
        setSelectedSessionId(restored.id);
        setSelectedProjectId(restored.projectId);
        setModelCatalog(models);
      } catch (error: unknown) {
        if (cancelled || sequence !== sessionLoadSequence.current) return;
        setRuntimeError(errorMessage(error));
        try {
          await bridge.dsh.startSession({
            projectId: readSessionProjectBinding(window.localStorage, initialSession.id),
            sessionId: initialSession.id,
          });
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
        setCredentialConfigured(
          catalog.profiles.find(({ profile }) => profile.id === catalog.selection.providerId)
            ?.configured ?? false,
        );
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
        if (messageQueue.isStaleEvent(event)) return;
        if (event.type === 'user.question.requested') {
          setPendingQuestions((current) => ({
            ...current,
            [event.sessionId]: {
              requestId: event.requestId,
              runId: event.runId,
              questions: event.questions,
            },
          }));
          messageQueue.observe(event);
          return;
        }
        if (event.type === 'session.isolated') {
          isolatedSessionBySource.current.set(event.sourceSessionId, event.sessionId);
          writeSessionProjectBinding(window.localStorage, event.sessionId, null);
          setSessions((current) => {
            if (current.some((session) => session.id === event.sessionId)) return current;
            const source = current.find((session) => session.id === event.sourceSessionId);
            if (!source) return current;
            const pending = source.messages.slice(-2);
            const history = source.messages.slice(0, -2);
            const next = [
              {
                ...newSession(null),
                id: event.sessionId,
                blank: false,
                messages: pending,
                title: titleFrom(pending[0]?.text ?? ''),
              },
              ...current.map((session) =>
                session.id === source.id
                  ? { ...session, messages: history, blank: history.length === 0 }
                  : session,
              ),
            ];
            sessionsRef.current = next;
            return next;
          });
          setRunningSessions((current) => ({
            ...current,
            [event.sourceSessionId]: false,
            [event.sessionId]: true,
          }));
          if (selectedSessionIdRef.current === event.sourceSessionId) {
            sessionLoadSequence.current += 1;
            selectedSessionIdRef.current = event.sessionId;
            selectedProjectIdRef.current = null;
            setSelectedSessionId(event.sessionId);
            setSelectedProjectId(null);
          }
          messageQueue.observe(event);
          return;
        }
        if ('runId' in event) {
          const runKey = projectSpaceRunKey(event);
          if (!projectIdByRun.current.has(runKey)) {
            projectIdByRun.current.set(
              runKey,
              projectIdForSession(sessionsRef.current, event.sessionId),
            );
          }
        }
        if (event.type === 'project.updated') {
          projectLoadSequence.current += 1;
          setProjectList((current) =>
            current.status !== 'ready'
              ? current
              : {
                  ...current,
                  items: current.items.map((project) =>
                    project.projectId === event.project.projectId ? event.project : project,
                  ),
                },
          );
          setDocumentRevisions((current) => ({
            ...current,
            projects: {
              ...current.projects,
              [event.project.projectId]: (current.projects[event.project.projectId] ?? 0) + 1,
            },
          }));
          return;
        }
        if (event.type === 'project.created') {
          writeSessionProjectBinding(window.localStorage, event.sessionId, event.project.projectId);
          projectLoadSequence.current += 1;
          setProjectList((current) => ({
            status: 'ready',
            items: [
              event.project,
              ...(current.status === 'ready'
                ? current.items.filter((project) => project.projectId !== event.project.projectId)
                : []),
            ],
          }));
          setSessions((current) =>
            current.map((session) =>
              session.id === event.sessionId
                ? { ...session, projectId: event.project.projectId }
                : session,
            ),
          );
          projectIdByRun.current.set(projectSpaceRunKey(event), event.project.projectId);
          if (selectedSessionIdRef.current === event.sessionId) {
            setSelectedProjectId(event.project.projectId);
            selectedProjectIdRef.current = event.project.projectId;
          }
          return;
        }
        if (event.type === 'tool.started') {
          const projectId = projectIdByRun.current.get(projectSpaceRunKey(event)) ?? null;
          if (projectId !== null) {
            const focus = projectSpaceFocusFromTool(projectId, event);
            if (focus !== null) {
              pendingProjectFocusByToolCall.current.set(projectSpaceToolCallKey(event), focus);
            }
          }
        } else if (event.type === 'tool.completed') {
          const toolCallKey = projectSpaceToolCallKey(event);
          const focus = pendingProjectFocusByToolCall.current.get(toolCallKey);
          pendingProjectFocusByToolCall.current.delete(toolCallKey);
          if (!event.failed && focus !== undefined) {
            completedProjectFocusByRun.current.set(projectSpaceRunKey(event), focus);
          }
        } else if (
          event.type === 'run.completed' ||
          event.type === 'run.cancelled' ||
          event.type === 'run.failed'
        ) {
          setPendingQuestions((current) => {
            const pending = current[event.sessionId];
            if (pending?.runId !== event.runId) return current;
            const next = { ...current };
            delete next[event.sessionId];
            return next;
          });
          const runKey = projectSpaceRunKey(event);
          const focus = completedProjectFocusByRun.current.get(runKey);
          completedProjectFocusByRun.current.delete(runKey);
          projectIdByRun.current.delete(runKey);
          clearPendingProjectFocusForRun(pendingProjectFocusByToolCall.current, event);
          if (
            event.type === 'run.completed' &&
            focus !== undefined &&
            focus.projectId === selectedProjectIdRef.current
          ) {
            setProjectSpaceFocusRequest(focus);
          }
        } else if (event.type === 'runtime.closed') {
          setPendingQuestions({});
          pendingProjectFocusByToolCall.current.clear();
          completedProjectFocusByRun.current.clear();
          projectIdByRun.current.clear();
        }
        const intermediateIdle =
          event.type === 'session.status' &&
          event.status !== 'running' &&
          messageQueue.getSnapshot().activeSessionIds.includes(event.sessionId);
        if (!intermediateIdle)
          handleRuntimeEvent(
            event,
            setSessions,
            setRunningSessions,
            setRuntimeError,
            setSessionErrors,
          );
        messageQueue.observe(event);
      }),
    [bridge, messageQueue],
  );

  const createAndSelectSession = useCallback(
    async (projectId: string | null): Promise<boolean> => {
      const sequence = ++sessionLoadSequence.current;
      const session = newSession(projectId);
      const previousProjectId = selectedProjectId;
      const previousSessionId = selectedSessionId;
      setRuntimeError(null);
      setSessions((current) => [session, ...current]);
      setSelectedSessionId(session.id);
      setSelectedProjectId(projectId);
      setDraft('');
      try {
        await bridge.dsh.startSession({ projectId: session.projectId, sessionId: session.id });
      } catch (error: unknown) {
        setSessions((current) => current.filter((item) => item.id !== session.id));
        if (sequence === sessionLoadSequence.current) {
          setSelectedSessionId((current) => (current === session.id ? previousSessionId : current));
          setSelectedProjectId((current) => (current === projectId ? previousProjectId : current));
          setRuntimeError(errorMessage(error));
        }
        return false;
      }
      if (sequence !== sessionLoadSequence.current) {
        setSessions((current) => current.filter((item) => item.id !== session.id));
        return false;
      }

      writeSessionProjectBinding(window.localStorage, session.id, projectId);
      setSessions((current) => current.filter((item) => item.id === session.id || !item.blank));

      try {
        const models = await bridge.dsh.listModels({ sessionId: session.id });
        if (sequence === sessionLoadSequence.current) setModelCatalog(models);
      } catch (error: unknown) {
        if (sequence === sessionLoadSequence.current) setRuntimeError(errorMessage(error));
      }
      return true;
    },
    [bridge, selectedProjectId, selectedSessionId],
  );

  const selectSession = useCallback(
    async (sessionId: string): Promise<void> => {
      const summary = sessions.find((session) => session.id === sessionId);
      if (summary === undefined) return;
      const sequence = ++sessionLoadSequence.current;
      const previousProjectId = selectedProjectId;
      const previousSessionId = selectedSessionId;
      setRuntimeError(null);
      setSelectedSessionId(sessionId);
      setSelectedProjectId(summary.projectId);
      setDraft('');
      const stored = summary.hydrated
        ? Promise.resolve(summary)
        : bridge.dsh
            .loadStoredSession({ sessionId })
            .then((conversation) => restoreConversation(conversation, summary.projectId));
      try {
        const restored = await stored;
        await bridge.dsh.startSession({ projectId: summary.projectId, sessionId });
        if (sequence !== sessionLoadSequence.current) return;
        setSessions((current) =>
          current.map((session) =>
            session.id === restored.id && !session.hydrated ? restored : session,
          ),
        );
        setSelectedSessionId(sessionId);
        setSelectedProjectId(summary.projectId);
        try {
          const models = await bridge.dsh.listModels({ sessionId });
          if (sequence === sessionLoadSequence.current) setModelCatalog(models);
        } catch (error: unknown) {
          if (sequence === sessionLoadSequence.current) setRuntimeError(errorMessage(error));
        }
      } catch (error: unknown) {
        if (sequence === sessionLoadSequence.current) {
          setSelectedSessionId((current) => (current === sessionId ? previousSessionId : current));
          setSelectedProjectId((current) =>
            current === summary.projectId ? previousProjectId : current,
          );
          setRuntimeError(errorMessage(error));
        }
      }
    },
    [bridge, selectedProjectId, selectedSessionId, sessions],
  );

  const openProject = useCallback(
    (projectId: string | null) => {
      setSelectedProjectId(projectId);
      if (projectId === null) return;

      const current = sessions.find((session) => session.id === selectedSessionId);
      if (current?.projectId === projectId) return;

      const projectSession = sessions
        .filter((session) => session.projectId === projectId)
        .toSorted((left, right) => right.updatedAt - left.updatedAt)[0];
      if (projectSession === undefined) {
        void createAndSelectSession(projectId);
        return;
      }

      void selectSession(projectSession.id);
    },
    [createAndSelectSession, selectSession, selectedSessionId, sessions],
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

  const dispatchMessage = useCallback(
    async ({ sessionId, text }: QueuedMessage) => {
      isolatedSessionBySource.current.delete(sessionId);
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
      setRuntimeError(null);
      setSessionErrors((current) => clearRecordKey(current, sessionId));
      setRunningSessions((current) => ({ ...current, [sessionId]: true }));
      setSessions((current) =>
        updateSession(current, sessionId, (session) => ({
          ...session,
          blank: false,
          messages: [...session.messages, userMessage, assistantMessage],
          title: session.messages.length === 0 ? titleFrom(text) : session.title,
          updatedAt: Date.now(),
        })),
      );

      const projectId = projectIdForSession(sessionsRef.current, sessionId);
      const action = bridge.dsh.startSession({ projectId, sessionId }).then(async () => {
        if (text.startsWith('/')) {
          await bridge.dsh.executeCommand({ line: text, sessionId });
          return { kind: 'command' as const };
        }
        return {
          accepted: await bridge.dsh.sendMessage({ sessionId, text }),
          kind: 'runtime' as const,
        };
      });
      return action
        .then((result) => {
          if (result.kind === 'command') {
            setRunningSessions((current) => ({ ...current, [sessionId]: false }));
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
          const actualSessionId =
            result.accepted.sessionId ??
            isolatedSessionBySource.current.get(sessionId) ??
            sessionId;
          const runKey = projectSpaceRunKey({
            runId: result.accepted.runId,
            sessionId: actualSessionId,
          });
          if (!projectIdByRun.current.has(runKey))
            projectIdByRun.current.set(
              runKey,
              actualSessionId === sessionId
                ? projectId
                : projectIdForSession(sessionsRef.current, actualSessionId),
            );
          setSessions((current) =>
            updatePendingAssistant(current, actualSessionId, (message) => ({
              ...message,
              runId: result.accepted.runId,
            })),
          );
          return result.accepted;
        })
        .catch((error: unknown) => {
          const actualSessionId = isolatedSessionBySource.current.get(sessionId) ?? sessionId;
          const message = errorMessage(error);
          setSessionErrors((current) => ({ ...current, [actualSessionId]: message }));
          setRunningSessions((current) => ({ ...current, [actualSessionId]: false }));
          setSessions((current) =>
            updatePendingAssistant(current, actualSessionId, (assistant) => ({
              ...assistant,
              status: 'error',
              items: [contentItem('text', message)],
              text: '',
            })),
          );
          throw error;
        });
    },
    [bridge],
  );

  const sendToAgent = useCallback(
    (requestedText: string, clearDraft = false) => {
      const text = requestedText.trim();
      if (text === '' || selectedSession === undefined || !selectedSession.hydrated) {
        return false;
      }
      if (selectedSession.projectId !== selectedProjectId) {
        setRuntimeError('项目正在切换，请稍后再发送。');
        return false;
      }
      if (credentialConfigured !== true) {
        setSettingsSection('models');
        setSettingsOpen(true);
        return false;
      }
      if (runtimeStatus?.availability !== 'ready') {
        setRuntimeError(runtimeStatus?.detail ?? '本地 DSH Runtime 尚未就绪。');
        return false;
      }

      const message = { id: crypto.randomUUID(), sessionId: selectedSession.id, text };
      if (clearDraft) setDraft('');
      messageQueue.enqueue(message, () => dispatchMessage(message));
      return true;
    },
    [
      dispatchMessage,
      messageQueue,
      credentialConfigured,
      runtimeStatus,
      selectedProjectId,
      selectedSession,
    ],
  );

  const submit = useCallback(() => sendToAgent(draft, true), [draft, sendToAgent]);

  const stop = useCallback(() => {
    if (!selectedSessionRunning || selectedSession === undefined) return;
    messageQueue.pause(selectedSession.id);
    void bridge.dsh.cancel({ sessionId: selectedSession.id }).catch((error: unknown) => {
      setRuntimeError(errorMessage(error));
    });
  }, [bridge, messageQueue, selectedSession, selectedSessionRunning]);

  const answerQuestion = useCallback(
    async (requestId: string, answer: RuntimeQuestionAnswer): Promise<void> => {
      if (selectedSession === undefined || selectedQuestion?.requestId !== requestId)
        throw new Error('这个问题已经结束。');
      await bridge.dsh.answerQuestion({ sessionId: selectedSession.id, requestId, answer });
      setPendingQuestions((current) => {
        if (current[selectedSession.id]?.requestId !== requestId) return current;
        const next = { ...current };
        delete next[selectedSession.id];
        return next;
      });
    },
    [bridge, selectedQuestion, selectedSession],
  );

  const cancelQuestion = useCallback(
    async (requestId: string): Promise<void> => {
      if (selectedSession === undefined || selectedQuestion?.requestId !== requestId) return;
      await bridge.dsh.cancel({ sessionId: selectedSession.id });
      setPendingQuestions((current) => {
        if (current[selectedSession.id]?.requestId !== requestId) return current;
        const next = { ...current };
        delete next[selectedSession.id];
        return next;
      });
    },
    [bridge, selectedQuestion, selectedSession],
  );

  const selectedSessionLoading = selectedSession?.hydrated === false;

  const conversation = useMemo(
    () => (
      <DshConversationRoot
        empty={
          selectedProjectId === null && !selectedSessionLoading && (selectedSession?.blank ?? true)
        }
        headline="把片段或场景交给我"
        previewLabel="AI 原生创作"
        heroBrandMark={<NarrativeMark />}
        heroContext={<p className="hero-context">我会先搭建整体，再一步一步和你完善。</p>}
        conversation={
          <DshChatView
            forceFollowKey={lastUserMessageId(selectedSession)}
            sessionKey={selectedSession?.id ?? null}
          >
            {selectedProjectId !== null && selectedSession?.blank && !selectedSessionLoading && (
              <DshChatFlowItem>
                <div className="workbench-welcome">
                  <strong>从这个项目继续创作</strong>
                  <p>告诉我你想创作或修改什么，右侧可以随时查看故事、剧本与分镜。</p>
                </div>
              </DshChatFlowItem>
            )}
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
          selectedQuestion !== undefined ? (
            <DshQuestionComposer
              requestId={selectedQuestion.requestId}
              questions={selectedQuestion.questions}
              onAnswer={answerQuestion}
              onCancel={cancelQuestion}
            />
          ) : (
            <DshInputBar
              ariaLabel="描述你想创作的内容"
              disabled={
                runtimeStatus?.availability !== 'ready' ||
                selectedSessionLoading ||
                selectedSession?.projectId !== selectedProjectId
              }
              footer={
                <ComposerFooter
                  error={runtimeError ?? selectedSessionError}
                  queue={queue}
                  messageQueue={messageQueue}
                  sessionId={selectedSession?.id ?? null}
                  canResume={runtimeStatus?.availability === 'ready'}
                />
              }
              onChange={setDraft}
              onStop={stop}
              onSubmit={submit}
              placeholder="粘贴小说片段，或描述一个想做的场景…"
              rightItems={
                modelCatalog === null ? null : (
                  <DshModelSelect
                    ariaLabel="选择模型和思考强度"
                    disabled={selectedSessionRunning}
                    models={modelCatalog.models}
                    onChange={selectModel}
                    selection={modelCatalog.selection}
                  />
                )
              }
              running={selectedSessionRunning}
              queueing={
                selectedSession !== undefined &&
                queue.pending.some((message) => message.sessionId === selectedSession.id)
              }
              sessionId={selectedSession?.id ?? null}
              submitShortcut={submitShortcut}
              value={draft}
              variant={
                selectedProjectId === null && (selectedSession?.blank ?? true) ? 'hero' : 'composer'
              }
            />
          )
        }
      />
    ),
    [
      draft,
      answerQuestion,
      cancelQuestion,
      queue,
      messageQueue,
      modelCatalog,
      runtimeError,
      runtimeStatus,
      selectModel,
      selectedProjectId,
      selectedSession,
      selectedSessionLoading,
      selectedSessionRunning,
      selectedSessionError,
      selectedQuestion,
      stop,
      submit,
      submitShortcut,
    ],
  );

  return (
    <main aria-label="NarrativeOS AI 创作工作台" className="ai-workbench">
      {isMacOS && (
        <div aria-hidden="true" className="window-drag-region" data-window-drag-region="" />
      )}
      <DshAppFrame
        layout="workbench"
        detailsAvailable={selectedProject !== undefined}
        detailsOwnerId="project-space"
        detailsOpen={selectedProject !== undefined}
        sessionBlank={selectedSession?.blank ?? true}
        sessionId={selectedSession?.id}
        conversation={
          <section aria-label="当前项目的 Agent 对话" className="workbench-agent">
            <header className="workbench-agent-header" style={{ paddingTop: isMacOS ? 28 : 12 }}>
              <div className="workbench-agent-identity">
                <NarrativeMark compact />
                <div>
                  <strong>{selectedProject?.name ?? '创作助手'}</strong>
                  <span>{selectedSessionRunning ? '正在处理你的要求' : '当前项目的持续对话'}</span>
                </div>
              </div>
            </header>
            <div className="workbench-conversation">
              <ConversationMediaProvider
                bridge={bridge}
                projectId={selectedSession?.projectId ?? null}
                enabled={
                  selectedSession?.messages.some((message) =>
                    hasConversationMedia(message.items ?? []),
                  ) ?? false
                }
              >
                {conversation}
              </ConversationMediaProvider>
            </div>
          </section>
        }
        details={
          selectedProject === undefined ? null : (
            <ProjectSpacePanel
              onRequestAgent={sendToAgent}
              onProjectUpdated={(project) => {
                projectLoadSequence.current += 1;
                setProjectList((current) =>
                  current.status === 'ready'
                    ? {
                        ...current,
                        items: current.items.map((item) =>
                          item.projectId === project.projectId ? project : item,
                        ),
                      }
                    : current,
                );
              }}
              bridge={bridge}
              contentRevision={
                documentRevisions.epoch +
                (documentRevisions.projects[selectedProject.projectId] ?? 0)
              }
              navigationRequest={sidebarDestination}
              focusRequest={projectSpaceFocusRequest}
              onOpenModelSettings={() => {
                setSettingsSection('models');
                setSettingsOpen(true);
              }}
              project={selectedProject}
              topInset={isMacOS ? 20 : 0}
            />
          )
        }
        renderSidebar={() => (
          <ProjectSidebar
            topInset={isMacOS ? 20 : 0}
            settings={
              <DshSettingsTrigger
                wide
                label="设置"
                onClick={() => {
                  setSettingsSection('general');
                  setSettingsOpen(true);
                }}
              />
            }
            projects={projects}
            selectedProjectId={selectedProjectId}
            runningProjectIds={
              new Set(
                sessions
                  .filter(
                    (session) =>
                      runningSessions[session.id] || queue.activeSessionIds.includes(session.id),
                  )
                  .map((session) => session.projectId),
              )
            }
            onOpenProject={openProject}
            projectStatus={projectList.status}
            projectError={projectList.status === 'error' ? projectList.message : null}
            onRetryProjects={retryProjects}
            onOpenDestination={(moduleId) => {
              if (selectedProjectId === null) return;
              setSidebarDestination({
                projectId: selectedProjectId,
                moduleId,
                requestId: Date.now(),
              });
            }}
          />
        )}
      />
      <NarrativeSettingsCenter
        activeSection={settingsSection}
        bridge={bridge}
        onChangeSection={setSettingsSection}
        onClose={() => {
          setSettingsOpen(false);
        }}
        onCredentialConfiguredChange={setCredentialConfigured}
        onSubmitShortcutChange={(shortcut) => {
          setSubmitShortcut(shortcut);
          writeComposerSubmitShortcut(window.localStorage, shortcut);
        }}
        open={settingsOpen}
        projectId={selectedProject?.projectId ?? null}
        sessionId={selectedSession?.id ?? null}
        submitShortcut={submitShortcut}
      />
    </main>
  );
}

function AssistantMessage({ message }: { readonly message: ConversationMessage }) {
  const items =
    message.status === 'running'
      ? (message.items ?? [])
      : finishPendingActivities(message.items ?? []);
  const renderItem = (item: AssistantItem, index: number) => {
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
      if (isConversationMediaTask(item)) return <ConversationMediaTask item={item} key={item.id} />;
      if (hasConversationMediaPresentation([item])) {
        return <ConversationMediaPresentation item={item} key={item.id} />;
      }
      if (conversationMediaPending(item) !== null) {
        return <ConversationMediaPending item={item} key={item.id} />;
      }
      return (
        <DshActivityCard
          details={toolDetails(item)}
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
  };
  return (
    <div className="assistant-message" data-status={message.status} data-time-hover-root>
      {items.map(renderItem)}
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

function ComposerFooter({
  error,
  queue,
  messageQueue,
  sessionId,
  canResume,
}: {
  readonly error: string | null;
  readonly queue: ReturnType<MessageQueue['getSnapshot']>;
  readonly messageQueue: MessageQueue;
  readonly sessionId: string | null;
  readonly canResume: boolean;
}) {
  const pending = queue.pending.filter((message) => message.sessionId === sessionId);
  const paused =
    queue.runtimePaused || (sessionId !== null && queue.pausedSessionIds.includes(sessionId));
  return (
    <>
      {pending.length > 0 && (
        <section aria-label="待发送消息" className="composer-footer composer-queue">
          <div className="composer-queue-heading" aria-live="polite">
            <span>
              {paused ? '队列已暂停' : '按顺序等待发送'} · {pending.length} 条
            </span>
            {paused && sessionId !== null && (
              <button
                type="button"
                disabled={!canResume}
                onClick={() => messageQueue.resume(sessionId)}
              >
                继续队列
              </button>
            )}
          </div>
          {pending.length > 0 && (
            <ol>
              {pending.map((message) => (
                <li key={message.id}>
                  <span>{message.text}</span>
                  <button
                    type="button"
                    aria-label={`移除待发消息：${message.text}`}
                    onClick={() => messageQueue.remove(message.id)}
                  >
                    移除
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
      {error !== null && <div className="composer-footer composer-footer-error">{error}</div>}
    </>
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

function newSession(projectId: string | null): CreativeSession {
  return {
    blank: true,
    hydrated: true,
    id: `story-${crypto.randomUUID().replaceAll('-', '')}`,
    messages: [],
    projectId,
    title: '新对话',
    updatedAt: Date.now(),
  };
}

function sessionFromSummary(
  summary: RuntimeStoredSessionSummary,
  projectId: string | null,
): CreativeSession {
  return {
    blank: summary.blank,
    hydrated: false,
    id: summary.sessionId,
    messages: [],
    projectId,
    title: summary.title,
    updatedAt: summary.updatedAt,
  };
}

function restoreConversation(
  stored: RuntimeStoredConversation,
  projectId: string | null,
): CreativeSession {
  return {
    blank: stored.turns.length === 0,
    hydrated: true,
    id: stored.sessionId,
    messages: stored.turns.flatMap(restoreTurn),
    projectId,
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

function projectIdForSession(
  sessions: readonly CreativeSession[],
  sessionId: string,
): string | null {
  return (
    sessions.find((session) => session.id === sessionId)?.projectId ??
    readSessionProjectBinding(window.localStorage, sessionId)
  );
}

function projectSpaceRunKey(event: { readonly runId: string; readonly sessionId: string }): string {
  return `${event.sessionId}:${event.runId}`;
}

function clearPendingProjectFocusForRun(
  pending: Map<string, ProjectSpaceFocusRequest>,
  event: { readonly runId: string; readonly sessionId: string },
): void {
  for (const [key, focus] of pending) {
    if (focus.runId === event.runId && focus.sessionId === event.sessionId) pending.delete(key);
  }
}

function clearRecordKey(
  current: Readonly<Record<string, string>>,
  key: string,
): Readonly<Record<string, string>> {
  if (!(key in current)) return current;
  const next = { ...current };
  delete next[key];
  return next;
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

function appendAssistantItemOnce(
  items: readonly AssistantItem[] | undefined,
  item: AssistantItem,
): readonly AssistantItem[] {
  const current = items ?? [];
  return current.some((candidate) => candidate.id === item.id) ? current : [...current, item];
}

function handleRuntimeEvent(
  event: RuntimeEvent,
  setSessions: React.Dispatch<React.SetStateAction<readonly CreativeSession[]>>,
  setRunningSessions: React.Dispatch<React.SetStateAction<Readonly<Record<string, boolean>>>>,
  setRuntimeError: React.Dispatch<React.SetStateAction<string | null>>,
  setSessionErrors: React.Dispatch<React.SetStateAction<Readonly<Record<string, string>>>>,
): void {
  if (event.type === 'runtime.closed') {
    setRuntimeError(event.message);
    setRunningSessions({});
    return;
  }
  if (event.type === 'session.status') {
    setRunningSessions((current) => ({
      ...current,
      [event.sessionId]: event.status === 'running',
    }));
    return;
  }
  if (event.type === 'message.updated') {
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) =>
        updateMessageText(message, event),
      ),
    );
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
        items: appendAssistantItemOnce(message.items, {
          callId: event.callId,
          id: `tool-${event.callId}`,
          ...(event.input === undefined ? {} : { input: event.input }),
          kind: 'tool',
          name: event.toolName,
          status: 'running',
        }),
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
                ...(event.type === 'tool.completed' && event.web ? { web: event.web } : {}),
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
        items: appendAssistantItemOnce(message.items, {
          agents: [],
          id: `workflow-${event.workflowRunId}`,
          kind: 'workflow',
          name: event.name,
          status: 'running',
          workflowRunId: event.workflowRunId,
        }),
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
        items: appendAssistantItemOnce(message.items, {
          childSessionId: event.childSessionId,
          id: `subagent-${event.childSessionId}`,
          kind: 'subagent',
          status: 'running',
        }),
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
    const message = presentConversationFailure(event.message);
    setSessionErrors((current) => ({ ...current, [event.sessionId]: message }));
    setRunningSessions((current) => ({ ...current, [event.sessionId]: false }));
    setSessions((current) =>
      updatePendingAssistant(current, event.sessionId, (message) => ({
        ...message,
        items: appendFailureExplanation(
          finishPendingActivities(message.items ?? []),
          presentConversationFailure(event.message),
        ),
        runId: event.runId,
        status: 'error',
        text: '',
      })),
    );
    return;
  }
  setRunningSessions((current) => ({ ...current, [event.sessionId]: false }));
  setSessions((current) =>
    updatePendingAssistant(current, event.sessionId, (message) => ({
      ...message,
      completedAt: Date.now(),
      items: finishPendingActivities(message.items ?? []),
      runId: event.runId,
      status: 'complete',
      text: '',
    })),
  );
}

function updateMessageText(
  message: ConversationMessage,
  event: Extract<RuntimeEvent, { type: 'message.updated' }>,
): ConversationMessage {
  const id = `message-${event.messageId}`;
  const items = [...(message.items ?? [])];
  const index = items.findIndex((item) => item.id === id);
  const item: AssistantContentItem = { id, kind: 'content', contentKind: 'text', text: event.text };
  if (index < 0) items.push(item);
  else items[index] = item;
  return { ...message, items, runId: event.runId };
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
  if (event.type === 'message.updated') return updateMessageText(message, event);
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
      items: appendAssistantItemOnce(message.items, {
        callId: event.callId,
        id: `tool-${event.callId}`,
        ...(event.input === undefined ? {} : { input: event.input }),
        kind: 'tool',
        name: event.toolName,
        status: 'running',
      }),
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
              ...(event.type === 'tool.completed' && event.web ? { web: event.web } : {}),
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
      items: appendAssistantItemOnce(message.items, {
        agents: [],
        id: `workflow-${event.workflowRunId}`,
        kind: 'workflow',
        name: event.name,
        status: 'running',
        workflowRunId: event.workflowRunId,
      }),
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
      items: appendAssistantItemOnce(message.items, {
        childSessionId: event.childSessionId,
        id: `subagent-${event.childSessionId}`,
        kind: 'subagent',
        status: 'running',
      }),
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
      items: appendFailureExplanation(
        finishPendingActivities(message.items ?? []),
        presentConversationFailure(event.message),
      ),
      runId: event.runId,
      status: 'error',
      text: '',
    };
  }
  if (event.type === 'run.completed' || event.type === 'run.cancelled') {
    return {
      ...message,
      items: finishPendingActivities(message.items ?? []),
      runId: event.runId,
      status: 'complete',
      text: '',
    };
  }
  return message;
}

function contentItem(
  contentKind: AssistantContentItem['contentKind'],
  text: string,
): AssistantContentItem {
  return { contentKind, id: crypto.randomUUID(), kind: 'content', text };
}

function finishPendingActivities(items: readonly AssistantItem[]): readonly AssistantItem[] {
  return items.map((item) =>
    'status' in item && item.status === 'running' ? { ...item, status: 'error' as const } : item,
  );
}

function appendFailureExplanation(
  items: readonly AssistantItem[],
  explanation: string,
): readonly AssistantItem[] {
  return items.some(
    (item) => item.kind === 'content' && item.contentKind === 'text' && item.text === explanation,
  )
    ? items
    : [...items, contentItem('text', explanation)];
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
  if (name === 'ask_user_question') return '确认剧情方向';
  const mediaLabels = {
    story_develop: '创作故事',
    characters_develop: '完善人物',
    storyline_develop_episode: '编写本集故事线',
    screenplay_develop: '编写并检查剧本',
    directing_start_scene_design: '设计本场导演方案',
    directing_get_scene: '查看导演方案候选',
    directing_review_scene_candidate: '处理导演方案选择',
    storyboard_start_scene_shots: '生成并检查文字分镜',
    storyboard_get_shot_candidate: '查看文字分镜候选',
    storyboard_review_scene_shot_candidate: '处理文字分镜选择',
    storyboard_start_scene_board: '设计分镜关键画面',
    storyboard_get_panel_candidate: '查看关键画面候选',
    storyboard_review_scene_board_candidate: '处理关键画面选择',
    storyboard_get_scene: '读取正式分镜',
    storyboard_get_scene_task: '查看本场制作进度',
    storyboard_autonomously_remake_scene: '完成本场文字制作',
    character_visual_prepare_prompt: '准备人物图片提示词',
    director_prepare_shot_prompt: '准备镜头视频提示词',
    media_generation_inspect_image: '查看图片',
    media_generation_crop_reference_image: '裁切参考画面',
    media_generation_get_workspace: '查看生成进度与素材',
    media_generation_save_preset: '准备生成方案',
    production_design_develop: '完善制作设计',
    character_visual_develop: '完善人物视觉',
    media_generation_prepare_image_prompt: '准备图片提示词',
    media_generation_create_job: '提交图片或视频生成',
    media_generation_retry_job: '重试生成',
    media_generation_adopt_candidate: '采用生成结果',
    media_generation_present_candidates: '展示生成候选',
    director_get_workspace: '查看导演方案',
    generation_prepare_scene: '整理场景生成规格',
    generation_read_scene_specifications: '读取镜头生成规格',
  };
  const normalized = name.replaceAll('.', '_');
  for (const [operation, label] of Object.entries(mediaLabels)) {
    const wirePrefix = `mcp__narrativeos__${operation}`.slice(0, 51);
    if (
      normalized === operation ||
      (normalized.startsWith(`${wirePrefix}_`) &&
        /^[a-f0-9]{12}$/u.test(normalized.slice(wirePrefix.length + 1)))
    )
      return label;
  }
  if (name === 'web_search') return '联网搜索';
  if (name === 'web_fetch') return '读取网页';
  if (
    /(?:story|cast|storyline|screenplay)[._](?:begin|read|discard|commit)_draft|(?:story|cast|storyline|screenplay)[._](?:set|remove|move)_/u.test(
      name,
    )
  ) {
    if (name.includes('commit_draft'))
      return name.includes('screenplay')
        ? '保存正式剧本'
        : name.includes('storyline')
          ? '保存正式故事线'
          : name.includes('cast')
            ? '保存人物与关系'
            : '保存完整故事';
    if (name.includes('begin_draft')) return '准备创作草稿';
    if (name.includes('read_draft')) return '查看创作草稿';
    if (name.includes('discard_draft')) return '丢弃创作草稿';
    return '填写创作草稿';
  }
  if (name === 'tool.load' || name.includes('tool_load')) return '准备创作工具';
  if (name === 'tool.describe' || name.includes('tool_describe')) return '查看操作参数';
  if (name === 'project.get_settings' || name.includes('project_get_settings'))
    return '读取项目资料';
  if (name === 'project.update_settings' || name.includes('project_update_settings'))
    return '修改项目资料';
  if (name === 'project.create' || name.includes('project_create')) return '创建项目';
  if (name === 'skill') return '加载创作技能';
  if (name === 'subagent') return '子 Agent 工具';
  if (name === 'workflow') return '工作流工具';
  if (name.startsWith('characters.') || name.includes('characters_')) {
    if (name.includes('add_character')) return '新增人物与关系';
    if (name.includes('remove_')) return '删除人物或关系';
    if (
      name.includes('update_') ||
      name.includes('set_relationship_change') ||
      name.includes('add_relationship')
    )
      return '修改正式人物设计';
  }
  if (isNarrativeProjectTool(name)) {
    if (name === 'story.write' || name.includes('story_write')) return '保存完整故事';
    if (name === 'story.patch' || name.includes('story_patch')) return '修改完整故事';
    if (name === 'characters.write' || name.includes('characters_write')) {
      return '保存人物与关系';
    }
    if (name === 'story.save_design' || name.includes('story_save_design')) return '保存完整故事';
    if (name === 'story.revise_design' || name.includes('story_revise_design')) {
      return '修改完整故事';
    }
    if (name === 'characters.revise_design' || name.includes('characters_revise_design')) {
      return '修改正式人物设计';
    }
    if (name === 'characters.save_design' || name.includes('characters_save_design')) {
      return '保存完整人物设计';
    }
    if (name === 'character_visual.get_context' || name.includes('character_visual_get_context')) {
      return '读取人物视觉设定';
    }
    if (name === 'character_visual.save_design' || name.includes('character_visual_save_design')) {
      return '保存人物视觉设定';
    }
    if (
      name === 'character_visual.revise_prompt' ||
      name.includes('character_visual_revise_prompt')
    ) {
      return '修改人物图片提示词';
    }
    if (name === 'storyline.save_design' || name.includes('storyline_save_design')) {
      return '保存正式故事线';
    }
    if (name === 'storyline.revise_design' || name.includes('storyline_revise_design')) {
      return '修改正式故事线';
    }
    if (name === 'screenplay.save_episode' || name.includes('screenplay_save_episode')) {
      return '保存正式剧本';
    }
    if (name === 'screenplay.revise_episode' || name.includes('screenplay_revise_episode')) {
      return '修改正式剧本';
    }
    if (/(?:get|list|read|status)/u.test(name)) return '读取项目内容';
    if (/(?:adopt|confirm|publish|update)/u.test(name)) return '更新正式作品';
    return '处理项目内容';
  }
  return name;
}

function toolDetails(
  item: AssistantToolItem,
): readonly { readonly label: string; readonly value: string }[] {
  if (item.status === 'error' && item.output)
    return [
      {
        label: '失败原因',
        value: isNarrativeProjectTool(item.name)
          ? presentNarrativeToolFailure(item.output)
          : item.output,
      },
    ];
  if (item.name === 'skill') {
    const skillName = item.input?.name;
    return typeof skillName === 'string' ? [{ label: '技能', value: skillName }] : [];
  }
  if (isNarrativeProjectTool(item.name) || item.name === 'web_search' || item.name === 'web_fetch')
    return [];
  return [
    { label: 'Input', value: formatValue(item.input) },
    { label: 'Output', value: item.output ?? '' },
  ];
}

function presentNarrativeToolFailure(output: string): string {
  try {
    const parsed = JSON.parse(output.replace(/^Error:\s*/u, '').trim()) as {
      readonly code?: unknown;
      readonly message?: unknown;
    };
    const code = typeof parsed.code === 'string' ? parsed.code : '';
    const message = typeof parsed.message === 'string' ? parsed.message : '';
    if (code === 'QUALITY_NOT_ACCEPTED')
      return /(?:返修|修复).*(?:停止|上限|仍未)/u.test(message)
        ? `内容经过两轮自动修复后仍有一致性问题，候选已经保留${presentQualityFailureDetail(message)}`
        : '系统正在修正内容中的一致性问题。';
    if (code === 'INTERNAL_FORMAT_RETRY_EXHAUSTED')
      return '模型连续两次没有按要求返回可检查的数据。系统已停止格式校正以避免重复消耗，候选内容已经保留。';
    if (code === 'TIMEOUT') return '模型在本轮时限内没有完成。系统已停止本次任务。';
    if (
      ['AGENT_MODEL_STEP_BUDGET_EXCEEDED', 'AGENT_OUTPUT_REJECTED', 'AGENT_OUTPUT_LIMIT'].includes(
        code,
      )
    )
      return '模型没有按要求返回可检查的数据，系统已保留候选。';
    if (code === 'NOT_FOUND' && message.includes('本集尚无故事线'))
      return '本集故事线还没有正式保存。直接说“继续”即可从上次保留的候选接着处理。';
    if (code === 'SCOPE_REQUIRED' || code === 'SCOPE_CONFLICT')
      return '系统没有正确理解这次修改范围，请用日常语言再说一次想改什么。';
    return message.length <= 120 ? message : `${message.slice(0, 117)}…`;
  } catch {
    return '这次操作没有完成，请重试。';
  }
}

function presentConversationFailure(message: string): string {
  if (
    /QUALITY_NOT_ACCEPTED|action\[c\d+\]|outcome\[c\d+\]|事件[“"]?[a-z][a-z0-9_]+/iu.test(message)
  )
    return '内容经过自动修复后仍有一致性问题，候选已经保留。';
  if (/INTERNAL_FORMAT_RETRY_EXHAUSTED/u.test(message))
    return '模型连续两次没有按要求返回可检查的数据。系统已停止格式校正以避免重复消耗，候选内容已经保留。';
  if (/\bTIMEOUT\b/u.test(message)) return '模型在本轮时限内没有完成。系统已停止本次任务。';
  if (/AGENT_MODEL_STEP_BUDGET_EXCEEDED|AGENT_OUTPUT_REJECTED|AGENT_OUTPUT_LIMIT/u.test(message))
    return '模型没有按要求返回可检查的数据，系统已保留候选。';
  if (/本集尚无故事线|未唯一匹配/u.test(message))
    return '本集故事线还没有正式保存。直接说“继续”即可从上次保留的候选接着处理。';
  return message;
}

function presentQualityFailureDetail(message: string): string {
  const separator = message.indexOf('：');
  if (separator < 0 || separator >= message.length - 1) return '。';
  const detail = message
    .slice(separator + 1)
    .replaceAll(/事件[“"]?[a-z][a-z0-9_]*[”"]?的?/giu, '故事事件中的')
    .replaceAll(/action\[c\d+\]/giu, '行动')
    .replaceAll(/outcome\[c\d+\]/giu, '结果')
    .replaceAll(/\[c\d+\]/giu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim();
  if (detail === '') return '。';
  return `。具体问题：${detail.length <= 180 ? detail : `${detail.slice(0, 177)}…`}。`;
}

function isNarrativeProjectTool(name: string): boolean {
  return (
    name.startsWith('mcp__narrativeos__') ||
    /^(?:character_visual|characters|director|directing|generation|media_generation|narrative|plot|production|project|screenplay|shot|story|storyboard|storyline)\./u.test(
      name,
    )
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
