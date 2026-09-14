// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  AiProviderCatalog,
  CreativeDocumentNotification,
  SeriesCreativeDocumentContext,
  AiProviderProfile,
  AutonomousProjectCreationRun,
  ProjectCreateRequest,
  ProjectDetails,
  ProjectGetAutonomousCreationRequest,
  ProjectResumeAutonomousCreationRequest,
  ProjectStartAutonomousCreationRequest,
  ProjectSummary,
  TextModelSettings,
} from '@narrativeos/contracts';
import { PROTOCOL_VERSION } from '@narrativeos/contracts';
import type {
  RuntimeEvent,
  RuntimeSendMessageInput,
  RuntimeStartSessionInput,
  RuntimeStoredConversation,
} from '@narrativeos/runtime-contracts';

import { App } from './app';
import {
  readSessionProjectBinding,
  writeSessionProjectBinding,
} from './features/sidebar/session-project-bindings';

class ResizeObserverStub {
  observe(): void {}
  disconnect(): void {}
}

const deepSeekProfile: AiProviderProfile = {
  authentication: {
    credentialRef: 'nos.credential.ai-provider.deepseek',
    kind: 'api-key',
  },
  baseUrl: 'https://api.deepseek.com',
  catalogProviderId: 'deepseek',
  displayName: 'DeepSeek',
  id: 'deepseek',
  maxImageBytes: 20 * 1_024 * 1_024,
  models: [
    {
      contextWindow: 131_072,
      description: '速度优先',
      id: 'deepseek-v4-flash',
      input: ['text'],
      maxOutputTokens: 8_192,
      name: 'DeepSeek V4 Flash',
      reasoningEfforts: ['off', 'low', 'high', 'max'],
    },
  ],
  protocol: 'dsh-catalog',
  requestTimeoutMs: 120_000,
  source: 'dsh-catalog',
};

const textModelSettings: TextModelSettings = {
  profiles: [deepSeekProfile],
  revision: 1,
  selection: {
    modelId: 'deepseek-v4-flash',
    providerId: 'deepseek',
    reasoningEffort: 'high',
  },
  updatedAt: '2026-08-29T00:00:00.000Z',
};

const catalog: AiProviderCatalog = {
  presets: [
    {
      api: 'openai-completions',
      baseUrl: deepSeekProfile.baseUrl,
      catalogProviderId: 'deepseek',
      displayName: deepSeekProfile.displayName,
      models: deepSeekProfile.models,
      requiresApiKey: true,
    },
  ],
  profiles: [{ configured: true, profile: deepSeekProfile, secureStorageAvailable: true }],
  revision: textModelSettings.revision,
  selection: textModelSettings.selection,
  updatedAt: textModelSettings.updatedAt,
};

const unconfiguredCatalog: AiProviderCatalog = {
  ...catalog,
  profiles: catalog.profiles.map((profile) => ({ ...profile, configured: false })),
};

const unavailableCredentialCatalog: AiProviderCatalog = {
  ...unconfiguredCatalog,
  profiles: unconfiguredCatalog.profiles.map((profile) => ({
    ...profile,
    secureStorageAvailable: false,
  })),
};

const modelCatalog = {
  models: [
    {
      description: '速度优先',
      id: 'deepseek-v4-flash',
      name: 'DeepSeek V4 Flash',
      provider: 'deepseek-official' as const,
      providerName: 'DeepSeek',
      reasoningEfforts: ['off', 'low', 'high', 'max'] as const,
    },
    {
      description: '质量优先',
      id: 'deepseek-v4-pro',
      name: 'DeepSeek V4 Pro',
      provider: 'deepseek-official' as const,
      providerName: 'DeepSeek',
      reasoningEfforts: ['off', 'low', 'high', 'max'] as const,
    },
  ],
  selection: {
    modelId: 'deepseek-v4-flash',
    provider: 'deepseek-official' as const,
    reasoningEffort: 'high' as const,
  },
};

const projects: readonly ProjectSummary[] = [
  {
    createdAt: '2026-08-28T12:00:00.000Z',
    formatVersion: 1,
    name: '雾灯',
    structure: { kind: 'series', targetEpisodeCount: 24, targetEpisodeDurationSeconds: 90 },
    projectId: 'b899d28e-e9e5-4cb8-b45e-458944fa12f2',
    status: 'active',
  },
  {
    createdAt: '2026-08-27T12:00:00.000Z',
    formatVersion: 1,
    name: '雨夜车站',
    projectId: '7687ac19-87bd-49e8-b35f-07ce71aef655',
    status: 'active',
  },
];

const createdProject: ProjectDetails = {
  createdAt: '2026-08-31T12:00:00.000Z',
  creationSource: 'blank',
  deliveryClassification: {
    aspectRatio: '9:16',
    contentFormTermId: 'nos.delivery.form.dynamic_comic',
    createdAt: '2026-08-31T12:00:00.000Z',
    createdBy: 'user',
    deliveryClassificationVersionId: '9257c839-ce96-4b77-8bd7-f3eb140168a4',
    language: 'zh-CN',
    primaryPlatform: 'douyin',
    privacy: 'cloud-allowed',
    projectId: '16269d68-024a-4af5-822a-f6fb365895ff',
    provenance: 'user-confirmed',
    quality: 'standard',
    reason: '创建项目时确认的生产基线。',
    reviewStatus: 'accepted',
    rights: 'original',
    structure: {
      kind: 'series',
      targetEpisodeCount: 3,
      targetEpisodeDurationSeconds: 90,
    },
    version: 1,
    vocabularyReleaseId: 'nos.core.creative:v1',
  },
  formatVersion: 1,
  name: 'C 端验收项目',
  projectId: '16269d68-024a-4af5-822a-f6fb365895ff',
  status: 'active',
};

function fakeBridge(stored?: RuntimeStoredConversation) {
  let listener: ((event: RuntimeEvent) => void) | undefined;
  return {
    bridge: {
      aiProviders: {
        deleteCredential: vi.fn(async (profileId: string) => ({
          configured: false,
          profileId,
          secureStorageAvailable: true,
        })),
        discoverModels: vi.fn(async (input: { readonly profile: AiProviderProfile }) => ({
          models: input.profile.models.map((model) => ({ id: model.id, name: model.name })),
          profileId: input.profile.id,
        })),
        getCatalog: vi.fn(async () => catalog),
        getTextModelSettings: vi.fn(async () => textModelSettings),
        saveCredential: vi.fn(async (profileId: string) => ({
          configured: true,
          profileId,
          secureStorageAvailable: true,
        })),
        setTextModelSettings: vi.fn(async (input) => ({
          ...input.configuration,
          revision: input.expectedRevision + 1,
          updatedAt: '2026-08-29T00:01:00.000Z',
        })),
        testConnection: vi.fn(async (profileId: string) => ({
          checkedAt: '2026-08-29T00:02:00.000Z',
          endpoint: 'https://api.deepseek.com' as const,
          profileId,
          status: 'ready' as const,
        })),
      },
      artifacts: {
        list: vi.fn(async () => []),
      },
      mediaGeneration: {
        adoptCandidate: vi.fn(async () => {
          throw new Error('Unexpected media candidate adoption');
        }),
        cancelJob: vi.fn(async () => {
          throw new Error('Unexpected media generation cancellation');
        }),
        createJob: vi.fn(async () => {
          throw new Error('Unexpected media generation creation');
        }),
        getWorkspace: vi.fn(async (projectId: string) => ({
          assets: [],
          bindings: [],
          connections: [],
          jobs: [],
          presets: [],
          projectId,
          promptTemplates: [],
        })),
        retryJob: vi.fn(async () => {
          throw new Error('Unexpected media generation retry');
        }),
        savePreset: vi.fn(async () => {
          throw new Error('Unexpected media generation preset save');
        }),
        savePromptTemplate: vi.fn(async () => {
          throw new Error('Unexpected media prompt template save');
        }),
        saveConnection: vi.fn(async () => {
          throw new Error('Unexpected media generation connection save');
        }),
        testConnection: vi.fn(async () => {
          throw new Error('Unexpected media generation connection test');
        }),
      },
      dsh: {
        answerQuestion: vi.fn(async () => {}),
        cancel: vi.fn(async () => {}),
        executeCommand: vi.fn(async () => {}),
        listCommands: vi.fn(async () => [
          { description: '查看可用命令', name: 'help' },
          { description: '清空当前对话', name: 'clear' },
        ]),
        listModels: vi.fn(async () => modelCatalog),
        listStoredSessions: vi.fn(async () => ({
          sessions:
            stored === undefined
              ? []
              : [
                  {
                    blank: stored.turns.length === 0,
                    createdAt: stored.createdAt,
                    sessionId: stored.sessionId,
                    title: stored.title,
                    updatedAt: stored.updatedAt,
                  },
                ],
        })),
        loadStoredSession: vi.fn(async (input: { readonly sessionId: string }) => {
          if (stored?.sessionId === input.sessionId) return stored;
          throw new Error('未找到指定的 DSH 会话。');
        }),
        onEvent: vi.fn((next: (event: RuntimeEvent) => void) => {
          listener = next;
          return () => {
            listener = undefined;
          };
        }),
        sendMessage: vi.fn(async (input: RuntimeSendMessageInput) => {
          void input;
          return {
            messageId: 'message-1',
            runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
          };
        }),
        selectModel: vi.fn(async (input) => ({
          modelId: input.modelId,
          provider: input.provider,
          reasoningEffort: input.reasoningEffort,
        })),
        startSession: vi.fn(async (input?: RuntimeStartSessionInput) => ({
          sessionId: input?.sessionId ?? 'story-test',
        })),
        status: vi.fn(async () => ({
          availability: 'ready' as const,
          descriptor: {
            displayName: 'DeepSeek Harness' as const,
            id: 'dsh' as const,
            transport: 'headless-json-rpc' as const,
          },
          detail: '本地 DSH Runtime 已就绪。',
        })),
      },
      narrative: {
        getOverview: vi.fn(async () => null),
        getPlotPlan: vi.fn(async (input: { readonly projectId: string }) => ({
          currentVersion: null,
          projectId: input.projectId,
          state: 'not_initialized' as const,
        })),
        getScreenplayAgentWorkspace: vi.fn(async () => {
          throw new Error('Unexpected generation query');
        }),
        getStoryWorkflow: vi.fn(async () => {
          throw new Error('Unexpected workflow query');
        }),
        getStructuredScript: vi.fn(async (input: { readonly projectId: string }) => ({
          items: [],
          projectId: input.projectId,
          state: 'empty' as const,
        })),
        getWorldState: vi.fn(async () => {
          throw new Error('Unexpected world query');
        }),
      },
      production: {
        cancelAutonomousSceneCreation: vi.fn(async () => {
          throw new Error('Unexpected autonomous production command');
        }),
        getAutonomousSceneCreation: vi.fn(async () => null),
        getSceneMediaGenerationHandoff: vi.fn(async () => {
          throw new Error('Unexpected media generation query');
        }),
        getShotWorkspace: vi.fn(async () => {
          throw new Error('Unexpected shot query');
        }),
        getStoryboardReleaseWorkspace: vi.fn(async () => {
          throw new Error('Unexpected storyboard release query');
        }),
        getStoryboardWorkspace: vi.fn(async () => {
          throw new Error('Unexpected storyboard query');
        }),
        startAutonomousSceneCreation: vi.fn(async () => {
          throw new Error('Unexpected autonomous production command');
        }),
      },
      projects: {
        open: vi.fn(async () => createdProject),
        setCreativeBrief: vi.fn(async () => {
          throw new Error('Unexpected brief update');
        }),
        cancelAutonomousCreation: vi.fn(async () => {
          throw new Error('Unexpected autonomous project command');
        }),
        create: vi.fn(async (input: ProjectCreateRequest['payload']) => {
          void input;
          return createdProject;
        }),
        getAutonomousCreation: vi.fn<
          (
            input: ProjectGetAutonomousCreationRequest['payload'],
          ) => Promise<AutonomousProjectCreationRun | null>
        >(async () => null),
        list: vi.fn(async () => projects),
        resumeAutonomousCreation: vi.fn<
          (
            input: ProjectResumeAutonomousCreationRequest['payload'],
          ) => Promise<AutonomousProjectCreationRun>
        >(async () => {
          throw new Error('Unexpected autonomous project command');
        }),
        startAutonomousCreation: vi.fn<
          (
            input: ProjectStartAutonomousCreationRequest['payload'],
          ) => Promise<AutonomousProjectCreationRun>
        >(async () => {
          throw new Error('Unexpected autonomous project command');
        }),
      },
      storyKnowledge: {
        commitChangeSet: vi.fn(async () => {
          throw new Error('Unexpected Story Knowledge write');
        }),
        getSnapshot: vi.fn(
          async (input: {
            readonly branchId: string;
            readonly projectId: string;
            readonly worldOrdinal: number;
          }) => ({
            events: [],
            facts: [],
            nodes: [],
            relationships: [],
            revision: {
              branchId: input.branchId,
              createdAt: '2026-08-29T00:00:00.000Z',
              ontologyPackageId: 'nos.story-knowledge.core@1' as const,
              parentRevisionId: null,
              projectId: input.projectId,
              revisionId: '5e513641-4cca-4e5b-baba-865908046714',
              sequence: 1,
              status: 'draft' as const,
            },
            worldOrdinal: input.worldOrdinal,
          }),
        ),
        initializeProject: vi.fn(async (projectId: string) => ({
          branchId: '2bfd24c9-7ef8-4865-9a25-41959c614077',
          currentRevision: {
            branchId: '2bfd24c9-7ef8-4865-9a25-41959c614077',
            createdAt: '2026-08-29T00:00:00.000Z',
            ontologyPackageId: 'nos.story-knowledge.core@1' as const,
            parentRevisionId: null,
            projectId,
            revisionId: '5e513641-4cca-4e5b-baba-865908046714',
            sequence: 1,
            status: 'draft' as const,
          },
        })),
      },
      system: {
        getHealth: vi.fn(async () => ({
          protocolVersion: PROTOCOL_VERSION,
          service: 'production-kernel' as const,
          startedAt: '2026-08-29T00:00:00.000Z',
          status: 'ready' as const,
        })),
      },
    },
    emit(event: RuntimeEvent) {
      listener?.(event);
    },
  };
}

async function boundSessionId(
  runtime: ReturnType<typeof fakeBridge>,
  projectId: string | undefined,
): Promise<string> {
  if (projectId === undefined) throw new Error('Expected a project fixture.');
  await waitFor(() => {
    expect(runtime.bridge.dsh.startSession).toHaveBeenCalledWith(
      expect.objectContaining({ projectId }),
    );
  });
  const sessionId = runtime.bridge.dsh.startSession.mock.calls.find(
    ([input]) => input?.projectId === projectId,
  )?.[0]?.sessionId;
  if (sessionId === undefined) throw new Error('Expected a project-bound DSH session.');
  return sessionId;
}

function emitProjectToolRun(
  runtime: ReturnType<typeof fakeBridge>,
  input: {
    readonly failed?: boolean;
    readonly input?: Readonly<Record<string, unknown>> | undefined;
    readonly runId?: string;
    readonly sessionId: string;
    readonly toolName: string;
  },
): void {
  const runId = input.runId ?? '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
  act(() => {
    runtime.emit({
      callId: 'project-tool-call',
      ...(input.input === undefined ? {} : { input: input.input }),
      runId,
      sessionId: input.sessionId,
      toolName: input.toolName,
      type: 'tool.started',
    });
    runtime.emit({
      callId: 'project-tool-call',
      failed: input.failed ?? false,
      output: '{}',
      runId,
      sessionId: input.sessionId,
      type: 'tool.completed',
    });
    runtime.emit({ runId, sessionId: input.sessionId, type: 'run.completed' });
  });
}

beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1_600 });
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
  );
  document.body.setAttribute('data-ds-dark-theme', '');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('shows only searchable projects and continues the current project conversation', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    await boundSessionId(runtime, projects[0]?.projectId);
    expect(screen.getByRole('navigation', { name: '项目列表' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '新建对话' })).toBeNull();
    expect(screen.queryByRole('button', { name: '新建项目' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: /新建项目/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /打开对话/ })).toBeNull();
    expect(screen.getAllByLabelText('待生成封面')).toHaveLength(2);
    expect(screen.getByText('计划 24 集')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: '打开项目：雾灯' }).getAttribute('aria-current'),
    ).toBe('page');
    const before = runtime.bridge.dsh.startSession.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: '打开项目：雨夜车站' }));
    await boundSessionId(runtime, projects[1]?.projectId);
    expect(runtime.bridge.dsh.startSession).toHaveBeenCalledTimes(before + 1);
    fireEvent.click(screen.getByRole('button', { name: '打开项目：雨夜车站' }));
    expect(runtime.bridge.dsh.startSession).toHaveBeenCalledTimes(before + 1);
    fireEvent.change(screen.getByRole('textbox', { name: '搜索项目' }), {
      target: { value: '雨夜' },
    });
    expect(screen.queryByRole('button', { name: '打开项目：雾灯' })).toBeNull();
    expect(screen.getByRole('button', { name: '打开项目：雨夜车站' })).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: '搜索项目' }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '素材库' }));
    expect(await screen.findByRole('heading', { name: '全部' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '工作流' }));
    expect(await screen.findByRole('heading', { name: '工作台' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect(screen.getByRole('dialog', { name: '设置' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));
    expect(screen.queryByRole('button', { name: '收起侧栏' })).toBeNull();
    expect(document.querySelector('.workbench-statusbar')).toBeNull();
    expect(screen.queryByLabelText('切换项目空间模块')).toBeNull();
  });

  it('renders each message snapshot immediately and reconciles it without duplicating tool-separated prose', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const sessionId = await boundSessionId(runtime, projects[0]?.projectId);
    fireEvent.change(screen.getByRole('textbox', { name: '描述你想创作的内容' }), {
      target: { value: '你好' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    const runId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
    const update = (messageId: string, text: string) =>
      act(() => runtime.emit({ type: 'message.updated', sessionId, runId, messageId, text }));
    update('intro', '我先看看');
    expect(screen.getByText('我先看看')).toBeTruthy();
    act(() =>
      runtime.emit({
        type: 'tool.started',
        sessionId,
        runId,
        callId: 'read',
        toolName: 'project.get_settings',
      }),
    );
    update('reply', '欢迎');
    expect(screen.getByText('欢迎')).toBeTruthy();
    expect(screen.getByRole('button', { name: '停止回答' })).toBeTruthy();
    update('reply', '欢迎回来！当前项目已建立。');
    expect(screen.queryByText('欢迎')).toBeNull();
    expect(screen.getAllByText('欢迎回来！当前项目已建立。')).toHaveLength(1);
    update('reply', '欢迎回来！');
    expect(screen.queryByText('欢迎回来！当前项目已建立。')).toBeNull();
    act(() => {
      runtime.emit({ type: 'message.completed', sessionId, runId, text: '欢迎回来！' });
      runtime.emit({ type: 'run.completed', sessionId, runId });
    });
    expect(screen.getAllByText('我先看看')).toHaveLength(1);
    expect(screen.getAllByText('欢迎回来！')).toHaveLength(1);
  });

  it('shows a native DSH story choice and resumes the same task after the user answers', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const sessionId = await boundSessionId(runtime, projects[0]?.projectId);
    fireEvent.change(screen.getByRole('textbox', { name: '描述你想创作的内容' }), {
      target: { value: '帮我写一个父女重逢的短剧' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    const runId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
    const requestId = '492c5c73-b10c-4492-94b6-6b0b0b3704c6';
    act(() => {
      runtime.emit({
        type: 'tool.started',
        sessionId,
        runId,
        callId: 'question',
        toolName: 'ask_user_question',
      });
      runtime.emit({
        type: 'user.question.requested',
        sessionId,
        runId,
        requestId,
        questions: [
          {
            id: 'ending',
            header: '结局方向',
            question: '你希望父女最后怎样？',
            options: [
              { label: '克制和解 (Recommended)', description: '保留现实代价，也给关系出口。' },
              { label: '彻底决裂', description: '冲突更强，结尾更冷。' },
            ],
          },
        ],
      });
    });
    expect(screen.getByRole('heading', { name: '你希望父女最后怎样？' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: '描述你想创作的内容' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /克制和解/u }));
    fireEvent.click(screen.getByRole('button', { name: '提交' }));
    await waitFor(() =>
      expect(runtime.bridge.dsh.answerQuestion).toHaveBeenCalledWith({
        sessionId,
        requestId,
        answer: {
          answers: [{ id: 'ending', selected: ['克制和解 (Recommended)'] }],
        },
      }),
    );
    expect(screen.getByRole('textbox', { name: '描述你想创作的内容' })).toBeTruthy();
  });

  it('isolates a new project from existing messages and preserves the old project conversation', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const sourceSessionId = await boundSessionId(runtime, projects[0]?.projectId);
    const runId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
    fireEvent.change(screen.getByRole('textbox', { name: '描述你想创作的内容' }), {
      target: { value: '旧项目的专属设定' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    act(() => {
      runtime.emit({
        type: 'message.completed',
        sessionId: sourceSessionId,
        runId,
        text: '仅属于旧项目的答复',
      });
      runtime.emit({ type: 'run.completed', sessionId: sourceSessionId, runId });
    });
    await screen.findByText('仅属于旧项目的答复');
    fireEvent.change(screen.getByRole('textbox', { name: '描述你想创作的内容' }), {
      target: { value: '创建一个独立新项目' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledTimes(2));
    const targetSessionId = 'story-isolated';
    const project = {
      createdAt: createdProject.createdAt,
      formatVersion: 1 as const,
      name: '独立新项目',
      projectId: createdProject.projectId,
      status: 'active' as const,
    };
    act(() => {
      runtime.emit({
        type: 'session.isolated',
        sourceSessionId,
        sessionId: targetSessionId,
        runId,
      });
      runtime.emit({
        type: 'session.isolated',
        sourceSessionId,
        sessionId: targetSessionId,
        runId,
      });
      runtime.emit({ type: 'project.created', sessionId: targetSessionId, runId, project });
      runtime.emit({
        type: 'message.completed',
        sessionId: targetSessionId,
        runId,
        text: '新项目已创建',
      });
      runtime.emit({ type: 'run.completed', sessionId: targetSessionId, runId });
    });
    expect(await screen.findByText('新项目已创建')).toBeTruthy();
    expect(screen.getAllByText('创建一个独立新项目')).toHaveLength(1);
    expect(screen.queryByText('旧项目的专属设定')).toBeNull();
    expect(screen.queryByText('仅属于旧项目的答复')).toBeNull();
    expect(readSessionProjectBinding(window.localStorage, sourceSessionId)).toBe(
      projects[0]?.projectId,
    );
    expect(readSessionProjectBinding(window.localStorage, targetSessionId)).toBe(project.projectId);
    fireEvent.click(screen.getByRole('button', { name: '打开项目：雾灯' }));
    expect(await screen.findByText('旧项目的专属设定')).toBeTruthy();
    expect(screen.getByText('仅属于旧项目的答复')).toBeTruthy();
    expect(screen.queryByText('创建一个独立新项目')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '打开项目：独立新项目' }));
    expect(await screen.findByText('新项目已创建')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: '描述你想创作的内容' }), {
      target: { value: '继续新项目' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledTimes(3));
    expect(runtime.bridge.dsh.sendMessage.mock.calls[2]?.[0].sessionId).toBe(targetSessionId);
  });

  it('binds an Agent-created project to its creation conversation', async () => {
    const runtime = fakeBridge();
    runtime.bridge.projects.list.mockResolvedValue([]);
    render(<App bridge={runtime.bridge} />);
    await screen.findByText('暂无项目');
    fireEvent.change(screen.getByRole('textbox', { name: '描述你想创作的内容' }), {
      target: { value: '创建一个雾城项目，6集，每集120秒' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    const sessionId = runtime.bridge.dsh.sendMessage.mock.calls[0]?.[0].sessionId;
    if (sessionId === undefined) throw new Error('Missing current session');
    const project = {
      createdAt: createdProject.createdAt,
      formatVersion: 1 as const,
      name: '雾城新项目',
      projectId: createdProject.projectId,
      status: 'active' as const,
    };
    const runId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
    act(() => {
      runtime.emit({ type: 'project.created', sessionId, runId, project });
      runtime.emit({ type: 'project.created', sessionId, runId, project });
      runtime.emit({ type: 'message.completed', sessionId, runId, text: '已创建雾城新项目。' });
      runtime.emit({ type: 'run.completed', sessionId, runId });
    });
    expect(await screen.findByRole('button', { name: '打开项目：雾城新项目' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: '打开项目：雾城新项目' })).toHaveLength(1);
    expect(screen.getAllByText('创建一个雾城项目，6集，每集120秒')).toHaveLength(1);
    expect(screen.getByText('已创建雾城新项目。')).toBeTruthy();
    expect(readSessionProjectBinding(window.localStorage, sessionId)).toBe(project.projectId);
    expect(runtime.bridge.projects.create).not.toHaveBeenCalled();
    act(() =>
      runtime.emit({
        type: 'project.updated',
        sessionId,
        runId,
        project: { ...project, name: '雾城更新名称' },
      }),
    );
    expect(await screen.findByRole('button', { name: '打开项目：雾城更新名称' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '打开项目：雾城新项目' })).toBeNull();
    expect(readSessionProjectBinding(window.localStorage, sessionId)).toBe(project.projectId);

    fireEvent.change(screen.getByRole('textbox', { name: '描述你想创作的内容' }), {
      target: { value: '继续看看项目要求' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledTimes(2));
    expect(runtime.bridge.dsh.sendMessage.mock.calls[1]?.[0].sessionId).toBe(sessionId);
  });

  it('keeps the prior project conversation when switching projects cannot start a session', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    await boundSessionId(runtime, projects[0]?.projectId);
    const originalConversation = screen.getByRole('button', { name: '打开项目：雾灯' });

    runtime.bridge.dsh.startSession.mockRejectedValueOnce(new Error('切换会话失败'));
    fireEvent.click(screen.getByRole('button', { name: '打开项目：雨夜车站' }));

    await waitFor(() => {
      expect(screen.getByText('切换会话失败')).toBeTruthy();
    });
    expect(originalConversation.getAttribute('aria-current')).toBe('page');
    expect(
      screen.getByRole('button', { name: '打开项目：雨夜车站' }).getAttribute('aria-current'),
    ).toBeNull();
    const failedSessionId = runtime.bridge.dsh.startSession.mock.calls.at(-1)?.[0]?.sessionId;
    expect(failedSessionId).toBeDefined();
    expect(
      readSessionProjectBinding(window.localStorage, failedSessionId ?? 'missing-session'),
    ).toBeNull();
  });

  it('allows retrying the real project list after a load failure', async () => {
    const runtime = fakeBridge();
    runtime.bridge.projects.list.mockRejectedValueOnce(new Error('Kernel 暂时不可用'));
    render(<App bridge={runtime.bridge} />);

    expect((await screen.findByRole('alert')).textContent).toContain('项目加载失败');
    expect(screen.getByRole('alert').textContent).toContain('Kernel 暂时不可用');

    fireEvent.click(screen.getByRole('button', { name: '重试' }));

    expect(await screen.findByRole('button', { name: '打开项目：雾灯' })).toBeTruthy();
    expect(runtime.bridge.projects.list).toHaveBeenCalledTimes(2);
  });

  it.each(['failed', 'cancelled'] as const)(
    'refreshes committed documents before an AI run is %s, without moving a manually selected view',
    async (terminal) => {
      const runtime = fakeBridge();
      let notify: ((event: CreativeDocumentNotification) => void) | undefined;
      const getSeriesContext = vi.fn(
        async (projectId: string): Promise<SeriesCreativeDocumentContext> => ({
          project: { ...createdProject.deliveryClassification, projectId, name: '雾灯' },
          story: null,
          characters: null,
          characterRelationships: null,
          storylines: [],
          screenplays: [],
          screenplayVersions: [],
          screenplayQuality: {
            coverage: { completedEpisodes: 0, targetEpisodes: 3 },
            episodeReports: [],
            findingCounts: { P0: 0, P1: 0, P2: 0 },
            findings: [],
            ledgers: [],
            status: 'empty',
          },
        }),
      );
      const bridge = {
        ...runtime.bridge,
        creativeDocuments: {
          getSeriesContext,
          onChanged: (listener: (event: CreativeDocumentNotification) => void) => {
            notify = listener;
            return () => {
              notify = undefined;
            };
          },
        },
      };
      render(<App bridge={bridge} />);
      await waitFor(() => expect(getSeriesContext).toHaveBeenCalled());
      fireEvent.click(screen.getByRole('button', { name: '故事' }));
      const initialReads = getSeriesContext.mock.calls.length;
      const event = {
        documentId: crypto.randomUUID(),
        documentKey: 'main',
        documentType: 'character_design' as const,
        eventId: crypto.randomUUID(),
        eventType: 'creative-document.committed' as const,
        occurredAt: new Date().toISOString(),
        projectId: projects[0]!.projectId,
        versionId: crypto.randomUUID(),
        versionNumber: 1,
      };
      act(() => notify?.({ type: 'creative-documents.committed', events: [event] }));
      await waitFor(() => expect(getSeriesContext).toHaveBeenCalledTimes(initialReads + 1));
      expect(screen.getByText('手动浏览')).toBeTruthy();
      const sessionId = await boundSessionId(runtime, event.projectId);
      act(() => {
        if (terminal === 'failed')
          runtime.emit({
            type: 'run.failed',
            sessionId,
            runId: crypto.randomUUID(),
            message: '保存后的步骤失败',
          });
        else runtime.emit({ type: 'run.cancelled', sessionId, runId: crypto.randomUUID() });
        notify?.({ type: 'creative-documents.committed', events: [event] });
        notify?.({
          type: 'creative-documents.committed',
          events: [{ ...event, projectId: crypto.randomUUID() }],
        });
      });
      await act(async () => Promise.resolve());
      expect(getSeriesContext).toHaveBeenCalledTimes(initialReads + 1);
      act(() => notify?.({ type: 'creative-documents.resync' }));
      await waitFor(() => expect(getSeriesContext).toHaveBeenCalledTimes(initialReads + 2));
    },
  );

  it('opens a project-bound space and navigates it without sending an AI message', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);

    const projectSpace = await screen.findByRole('complementary', { name: '项目空间：雾灯' });
    const detailsColumn = projectSpace.parentElement;
    expect(detailsColumn?.hasAttribute('inert')).toBe(false);
    await waitFor(() => {
      expect(runtime.bridge.narrative.getOverview).toHaveBeenCalledWith(projects[0]?.projectId);
    });
    const dshCallsBeforeNavigation = {
      cancel: runtime.bridge.dsh.cancel.mock.calls.length,
      executeCommand: runtime.bridge.dsh.executeCommand.mock.calls.length,
      sendMessage: runtime.bridge.dsh.sendMessage.mock.calls.length,
      startSession: runtime.bridge.dsh.startSession.mock.calls.length,
    };

    fireEvent.click(screen.getByRole('button', { name: '查看剧本' }));
    fireEvent.click(screen.getByRole('button', { name: '分集' }));
    expect(screen.getByRole('heading', { name: '分集' })).toBeTruthy();
    expect(screen.getByText('手动浏览')).toBeTruthy();
    await waitFor(() => {
      expect(runtime.bridge.narrative.getPlotPlan).toHaveBeenCalledWith({
        plotPlanVersionId: null,
        projectId: projects[0]?.projectId,
      });
    });
    expect({
      cancel: runtime.bridge.dsh.cancel.mock.calls.length,
      executeCommand: runtime.bridge.dsh.executeCommand.mock.calls.length,
      sendMessage: runtime.bridge.dsh.sendMessage.mock.calls.length,
      startSession: runtime.bridge.dsh.startSession.mock.calls.length,
    }).toEqual(dshCallsBeforeNavigation);

    for (const name of [
      '跟随 AI',
      '固定当前视图',
      '刷新当前内容',
      '打开专注模式',
      '关闭项目空间',
      '打开项目空间',
      '查看作品',
    ]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.getByRole('complementary', { name: '项目空间：雾灯' })).toBeTruthy();
    expect(detailsColumn?.hasAttribute('inert')).toBe(false);
  });

  it('uses a completed project tool run to focus the matching project-space view', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);

    expect(await screen.findByRole('complementary', { name: '项目空间：雾灯' })).toBeTruthy();
    const sessionId = await boundSessionId(runtime, projects[0]?.projectId);
    emitProjectToolRun(runtime, {
      sessionId,
      toolName: 'mcp__narrativeos__narrative_list_characters_2ebbf1d6f66a',
    });

    expect(await screen.findByRole('heading', { name: '人物' })).toBeTruthy();
    expect(screen.getByText('AI 正在查看 人物列表')).toBeTruthy();
    expect(runtime.bridge.dsh.sendMessage).not.toHaveBeenCalled();
  });

  it('keeps a manually selected project-space view stable until the user resumes AI follow', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);

    expect(await screen.findByRole('complementary', { name: '项目空间：雾灯' })).toBeTruthy();
    const sessionId = await boundSessionId(runtime, projects[0]?.projectId);
    fireEvent.click(screen.getByRole('button', { name: '故事' }));
    emitProjectToolRun(runtime, {
      input: { episodeNumber: 2 },
      sessionId,
      toolName: 'plot.get_plan',
    });

    expect(screen.getByRole('heading', { name: '总览' })).toBeTruthy();
    expect(screen.getByText('AI 已定位到 第 2 集')).toBeTruthy();
    expect(runtime.bridge.narrative.getPlotPlan).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '查看' }));
    expect(await screen.findByRole('heading', { name: '分集' })).toBeTruthy();
    await waitFor(() => expect(runtime.bridge.narrative.getPlotPlan).toHaveBeenCalledOnce());
  });

  it('does not replay an old project focus after switching away and back', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);

    expect(await screen.findByRole('complementary', { name: '项目空间：雾灯' })).toBeTruthy();
    const sessionId = await boundSessionId(runtime, projects[0]?.projectId);
    emitProjectToolRun(runtime, {
      input: { episodeNumber: 2 },
      sessionId,
      toolName: 'plot.get_plan',
    });
    expect(await screen.findByRole('heading', { name: '分集' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '打开项目：雨夜车站' }));
    expect(await screen.findByRole('complementary', { name: '项目空间：雨夜车站' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '总览' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '打开项目：雾灯' }));
    expect(await screen.findByRole('complementary', { name: '项目空间：雾灯' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '总览' })).toBeTruthy();
    expect(screen.queryByText(/AI (?:正在查看|已定位到)/u)).toBeNull();
  });

  it('ignores failed tools and completed tool runs bound to another project', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);

    expect(await screen.findByRole('complementary', { name: '项目空间：雾灯' })).toBeTruthy();
    const sessionId = await boundSessionId(runtime, projects[0]?.projectId);
    emitProjectToolRun(runtime, {
      failed: true,
      input: { episodeNumber: 3 },
      runId: '9d99d352-3c64-47dd-adf3-ad4705adbd67',
      sessionId,
      toolName: 'plot.get_plan',
    });

    const otherSessionId = 'story-other-project';
    writeSessionProjectBinding(window.localStorage, otherSessionId, projects[1]?.projectId ?? null);
    emitProjectToolRun(runtime, {
      input: { episodeNumber: 4 },
      runId: '0f320639-dd81-44bb-906d-870d39912cc3',
      sessionId: otherSessionId,
      toolName: 'plot.get_plan',
    });

    expect(screen.getByRole('heading', { name: '总览' })).toBeTruthy();
    expect(screen.queryByText(/AI (?:正在查看|已定位到)/u)).toBeNull();
    expect(runtime.bridge.narrative.getPlotPlan).not.toHaveBeenCalled();
  });

  it('keeps a run bound to the project it started with when the session binding changes', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);

    expect(await screen.findByRole('complementary', { name: '项目空间：雾灯' })).toBeTruthy();
    const sessionId = 'story-rebound-during-run';
    const runId = '6f66c7c2-c35e-4e2d-ad02-778e61947016';
    writeSessionProjectBinding(window.localStorage, sessionId, projects[0]?.projectId ?? null);
    act(() => {
      runtime.emit({ runId, sessionId, text: '正在读取项目', type: 'reasoning.delta' });
    });
    writeSessionProjectBinding(window.localStorage, sessionId, projects[1]?.projectId ?? null);

    emitProjectToolRun(runtime, {
      runId,
      sessionId,
      toolName: 'narrative.list_characters',
    });

    expect(await screen.findByRole('heading', { name: '人物' })).toBeTruthy();
    expect(screen.getByText('AI 正在查看 人物列表')).toBeTruthy();
  });

  it('keeps the project space open when switching projects', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);

    expect(await screen.findByRole('complementary', { name: '项目空间：雾灯' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '打开项目：雨夜车站' }));

    expect(await screen.findByRole('complementary', { name: '项目空间：雨夜车站' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '打开项目空间' })).toBeNull();
  });

  it('opens the network settings from the settings navigation', async () => {
    const runtime = fakeBridge();
    const status = {
      settings: { enabled: true, proxyMode: 'system' as const, proxyUrl: '' },
      state: 'ready' as const,
      message: '本机联网服务已就绪',
      sourceAvailable: true,
    };
    const webAccess = {
      getStatus: vi.fn().mockResolvedValue(status),
      setSettings: vi.fn().mockResolvedValue(status),
      testConnection: vi.fn(),
      openSources: vi.fn(),
    };
    render(<App bridge={{ ...runtime.bridge, webAccess }} />);
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('button', { name: '联网搜索' }));
    expect(await screen.findByText('本机联网服务已就绪')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: '允许搜索和读取网页' })).toBeTruthy();
  });

  it('provides real settings for models, Agent tools, and system health without a privacy page', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect(screen.getByRole('heading', { name: '通用' })).toBeTruthy();
    expect(screen.queryByText('数据与隐私')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '模型' }));
    const apiKeyInput = await screen.findByLabelText(/API Key/u);
    expect(screen.getByText('可用')).toBeTruthy();
    expect(screen.getByText(/1 个 Provider/u)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));
    expect(await screen.findByText(/连接正常/u)).toBeTruthy();
    expect(runtime.bridge.aiProviders.testConnection).toHaveBeenCalledWith('deepseek');

    fireEvent.change(apiKeyInput, { target: { value: 'sk-replacement-key' } });
    fireEvent.click(screen.getByRole('button', { name: '保存凭据' }));
    await waitFor(() => {
      expect(runtime.bridge.aiProviders.saveCredential).toHaveBeenCalledWith(
        'deepseek',
        'sk-replacement-key',
      );
    });
    expect(await screen.findByText('DeepSeek 凭据已保存。')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '设为默认模型' }));
    await waitFor(() => {
      expect(runtime.bridge.aiProviders.setTextModelSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          expectedRevision: 1,
          configuration: expect.objectContaining({
            selection: {
              modelId: 'deepseek-v4-flash',
              providerId: 'deepseek',
              reasoningEffort: 'high',
            },
          }),
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: '删除凭据' }));
    expect(runtime.bridge.aiProviders.deleteCredential).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认删除凭据' }));
    await waitFor(() => {
      expect(runtime.bridge.aiProviders.deleteCredential).toHaveBeenCalledWith('deepseek');
    });
    expect(await screen.findByText('DeepSeek 凭据已删除。')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Agent 与工具' }));
    expect(screen.getByText('并行工作流')).toBeTruthy();
    expect(screen.getByText('/help')).toBeTruthy();
    expect(screen.getByText('查看可用命令')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '关于' }));
    expect(screen.getByRole('heading', { name: '关于 NarrativeOS' })).toBeTruthy();
    expect(screen.getByText('Production Kernel')).toBeTruthy();
    expect(screen.getByText(`v${PROTOCOL_VERSION}`)).toBeTruthy();

    fireEvent.keyDown(screen.getByRole('dialog', { name: '设置' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull();
  });

  it('adds another Provider Profile from the pinned DSH model catalog', async () => {
    const runtime = fakeBridge();
    const openAiProfile: AiProviderProfile = {
      authentication: {
        credentialRef: 'nos.credential.ai-provider.openai',
        kind: 'api-key',
      },
      baseUrl: 'https://api.openai.com/v1',
      catalogProviderId: 'openai',
      displayName: 'OpenAI',
      id: 'openai',
      maxImageBytes: 20 * 1_024 * 1_024,
      models: [
        {
          contextWindow: 400_000,
          description: 'OpenAI model',
          id: 'gpt-5.4',
          input: ['text', 'image'],
          maxOutputTokens: 128_000,
          name: 'GPT-5.4',
          reasoningEfforts: ['off', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      protocol: 'dsh-catalog',
      requestTimeoutMs: 120_000,
      source: 'dsh-catalog',
    };
    runtime.bridge.aiProviders.getCatalog.mockResolvedValue({
      ...catalog,
      presets: [
        ...catalog.presets,
        {
          api: 'openai-responses',
          baseUrl: openAiProfile.baseUrl,
          catalogProviderId: 'openai',
          displayName: openAiProfile.displayName,
          models: openAiProfile.models,
          requiresApiKey: true,
        },
      ],
    });
    render(<App bridge={runtime.bridge} />);

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('button', { name: '模型' }));
    fireEvent.change(await screen.findByLabelText('从 DSH 目录添加'), {
      target: { value: 'openai' },
    });
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '设置' })).getByRole('button', { name: '添加' }),
    );

    await waitFor(() => {
      expect(runtime.bridge.aiProviders.setTextModelSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          expectedRevision: 1,
          configuration: expect.objectContaining({
            profiles: expect.arrayContaining([
              expect.objectContaining({
                catalogProviderId: 'openai',
                id: 'openai',
                protocol: 'dsh-catalog',
              }),
            ]),
          }),
        }),
      );
    });
  });

  it('persists the selected send shortcut and applies it to the composer', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const input = screen.getByRole('textbox', { name: '描述你想创作的内容' });
    await waitFor(() => {
      expect(input).not.toHaveProperty('disabled', true);
    });

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('radio', { name: /Ctrl \+ Enter 发送/u }));
    expect(window.localStorage.getItem('narrativeos.ui.composer-preferences')).toContain(
      'mod-enter',
    );
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.change(input, { target: { value: '用快捷键发送这一段' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(runtime.bridge.dsh.sendMessage).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { ctrlKey: true, key: 'Enter' });
    await waitFor(() => {
      expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ text: '用快捷键发送这一段' }),
      );
    });
  });

  it('keeps an explicit project-wide request in the visible main-agent conversation', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const input = await screen.findByRole('textbox', { name: '描述你想创作的内容' });
    const instruction = '请一键完成当前项目的正式故事、人物关系和全部分集剧本，不要逐步确认。';

    fireEvent.change(input, { target: { value: instruction } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => {
      expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ text: instruction }),
      );
    });
    expect(runtime.bridge.projects.getAutonomousCreation).not.toHaveBeenCalled();
    expect(runtime.bridge.projects.startAutonomousCreation).not.toHaveBeenCalled();
    expect(runtime.bridge.projects.resumeAutonomousCreation).not.toHaveBeenCalled();
  });

  it('keeps a localized AI storyboard revision in the conversational tool workflow', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const input = await screen.findByRole('textbox', { name: '描述你想创作的内容' });
    const instruction =
      '第1场第14镜的新镜头已经采用。只从分镜板开始自动完成这次改版，然后自动检查连续性并发布，不要修改故事、剧本、导演和镜头，也不要逐步让我确认。';

    fireEvent.change(input, { target: { value: instruction } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => {
      expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ text: instruction }),
      );
    });
    expect(runtime.bridge.projects.startAutonomousCreation).not.toHaveBeenCalled();
    expect(runtime.bridge.projects.resumeAutonomousCreation).not.toHaveBeenCalled();
  });

  it('opens the model settings directly when a message needs missing credentials', async () => {
    const runtime = fakeBridge();
    runtime.bridge.aiProviders.getCatalog.mockResolvedValue(unconfiguredCatalog);
    render(<App bridge={runtime.bridge} />);
    const input = screen.getByRole('textbox', { name: '描述你想创作的内容' });
    await waitFor(() => {
      expect(input).not.toHaveProperty('disabled', true);
    });
    await waitFor(() => {
      expect(runtime.bridge.aiProviders.getCatalog).toHaveBeenCalled();
    });

    fireEvent.change(input, { target: { value: '从这个片段开始创作' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    expect(screen.getByRole('dialog', { name: '设置' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '模型' }).getAttribute('aria-current')).toBe('page');
    expect(runtime.bridge.dsh.sendMessage).not.toHaveBeenCalled();
  });

  it('keeps model settings usable when the DSH runtime does not expose command listing', async () => {
    const runtime = fakeBridge();
    runtime.bridge.dsh.listCommands.mockRejectedValue(
      new Error('unknown DeepSeek Harness SDK runtime method: session/commands/list'),
    );
    render(<App bridge={runtime.bridge} />);

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('button', { name: '模型' }));
    expect(await screen.findByLabelText(/API Key/u)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Agent 与工具' }));
    expect(await screen.findByText('当前 DSH Runtime 未开放会话命令列表。')).toBeTruthy();
    expect(screen.getByText('并行工作流')).toBeTruthy();
  });

  it('explains unavailable system credential storage in user-facing language', async () => {
    const runtime = fakeBridge();
    runtime.bridge.aiProviders.getCatalog.mockResolvedValue(unavailableCredentialCatalog);
    render(<App bridge={runtime.bridge} />);

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('button', { name: '模型' }));

    expect(await screen.findByText('安全存储不可用')).toBeTruthy();
    expect(
      screen.getByText('系统钥匙串当前不可用。请使用已正确签名的应用，并检查钥匙串授权后重试。'),
    ).toBeTruthy();
  });

  it('localizes credential storage failures returned by the desktop bridge', async () => {
    const runtime = fakeBridge();
    runtime.bridge.aiProviders.getCatalog.mockResolvedValue(unconfiguredCatalog);
    runtime.bridge.aiProviders.saveCredential.mockRejectedValue(
      new Error('DEPENDENCY_ERROR: Secure credential storage is unavailable.'),
    );
    render(<App bridge={runtime.bridge} />);

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('button', { name: '模型' }));
    fireEvent.change(await screen.findByLabelText(/API Key/u), {
      target: { value: 'sk-replacement-key' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存凭据' }));

    expect(
      await screen.findByText(
        '系统钥匙串当前不可用。请使用已正确签名的应用，并检查钥匙串授权后重试。',
      ),
    ).toBeTruthy();
  });

  it('hides NarrativeOS tool names and payloads from creator-facing activity cards', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);

    const input = await screen.findByRole('textbox', { name: '描述你想创作的内容' });
    fireEvent.change(input, { target: { value: '继续完成第二集第一场。' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    const sessionId = runtime.bridge.dsh.sendMessage.mock.calls[0]?.[0].sessionId;
    if (sessionId === undefined) throw new Error('Expected a session ID.');

    act(() => {
      runtime.emit({
        callId: 'internal-tool-call',
        input: { episodeNumber: 2 },
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId,
        toolName: 'mcp__narrativeos__screenplay_get_context_a9b2d9b20c63',
        type: 'tool.started',
      });
      runtime.emit({
        callId: 'internal-tool-call',
        failed: false,
        output: '{"episodeNumber":2}',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId,
        type: 'tool.completed',
      });
      runtime.emit({
        callId: 'screenplay-revision-tool-call',
        input: {
          elementChanges: [
            {
              elementId: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
              kind: 'performance',
              updates: { note: '她把手按在汇款单上。' },
            },
          ],
          episodeNumber: 2,
        },
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId,
        toolName: 'mcp__narrativeos__screenplay_revise_episode_a9b2d9b20c63',
        type: 'tool.started',
      });
      runtime.emit({
        callId: 'screenplay-revision-tool-call',
        failed: false,
        output: '{"version":4}',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId,
        type: 'tool.completed',
      });
      runtime.emit({
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId,
        type: 'run.completed',
      });
    });

    const card = screen.getByText('读取项目内容').closest('[data-dsh-activity]');
    expect(card).toBeTruthy();
    expect(card?.textContent).not.toContain('mcp__narrativeos__');
    expect(card?.textContent).not.toContain('elementId');
    expect(card?.textContent).not.toContain('1c2d3e4f');
    expect(card?.textContent).not.toContain('runId');
    expect(screen.getByText('修改正式剧本')).toBeTruthy();
  });

  it('keeps a candidate failure explanation visible after completed tool activity', async () => {
    const runtime = fakeBridge();
    const view = render(<App bridge={runtime.bridge} />);
    const input = await screen.findByRole('textbox', { name: '描述你想创作的内容' });
    fireEvent.change(input, { target: { value: '生成本场文字分镜。' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    const sessionId = runtime.bridge.dsh.sendMessage.mock.calls[0]![0].sessionId;
    const runId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
    const explanation = '第2镜动作与正式调度冲突，本次未交付新候选。';
    act(() => {
      runtime.emit({
        type: 'tool.started',
        callId: 'generate',
        toolName: 'mcp__narrativeos__storyboard_start_scene_shots_ceced613ae9f',
        input: {},
        runId,
        sessionId,
      });
      runtime.emit({
        type: 'tool.completed',
        callId: 'generate',
        failed: false,
        output: '{"status":"failed","candidate":null}',
        runId,
        sessionId,
      });
      runtime.emit({
        type: 'tool.started',
        callId: 'unfinished-review',
        toolName: 'screenplay.check_quality',
        input: {},
        runId,
        sessionId,
      });
      runtime.emit({ type: 'run.failed', message: explanation, runId, sessionId });
    });
    const message = view.container.querySelector('.assistant-message[data-status="error"]')!;
    expect(message.textContent).toContain(explanation);
    expect(message.textContent).toContain('生成并检查文字分镜');
    expect(message.textContent).not.toContain('mcp__narrativeos__');
    expect(message.textContent).not.toContain('candidate');
    expect(message.textContent).not.toContain('正在调用工具');
    expect(screen.queryByRole('button', { name: '停止回答' })).toBeNull();
  });

  it('presents internal storyline review failures in plain user language', async () => {
    const runtime = fakeBridge();
    const view = render(<App bridge={runtime.bridge} />);
    const input = await screen.findByRole('textbox', { name: '描述你想创作的内容' });
    fireEvent.change(input, { target: { value: '继续把故事做完' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    const sessionId = runtime.bridge.dsh.sendMessage.mock.calls[0]![0].sessionId;
    const runId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
    const raw =
      'Error: {"code":"QUALITY_NOT_ACCEPTED","message":"事件impersonate_luxun的action[c52]和outcome[c76]重复。","retryable":false}';
    act(() => {
      runtime.emit({
        type: 'tool.started',
        callId: 'storyline',
        toolName: 'mcp__narrativeos__storyline_develop_episode_abc',
        input: { episodeNumber: 1 },
        runId,
        sessionId,
      });
      runtime.emit({
        type: 'tool.completed',
        callId: 'storyline',
        failed: true,
        output: raw,
        runId,
        sessionId,
      });
      runtime.emit({ type: 'run.failed', message: raw, runId, sessionId });
    });
    await waitFor(() => expect(view.container.textContent).toContain('一致性问题'));
    expect(view.container.textContent).not.toContain('impersonate_luxun');
    expect(view.container.textContent).not.toContain('action[c52]');
    expect(view.container.textContent).not.toContain('QUALITY_NOT_ACCEPTED');
  });

  it('hides internal structured-agent budget codes from creation failures', async () => {
    const runtime = fakeBridge();
    const view = render(<App bridge={runtime.bridge} />);
    const input = await screen.findByRole('textbox', { name: '描述你想创作的内容' });
    fireEvent.change(input, { target: { value: '继续把故事做完' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    const sessionId = runtime.bridge.dsh.sendMessage.mock.calls[0]![0].sessionId;
    const runId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
    const raw =
      'Error: {"code":"AGENT_MODEL_STEP_BUDGET_EXCEEDED","message":"内部文字任务失败：AGENT_MODEL_STEP_BUDGET_EXCEEDED。","retryable":false}';
    act(() => {
      runtime.emit({ type: 'run.failed', message: raw, runId, sessionId });
    });
    expect(await screen.findAllByText(/没有按要求返回可检查的数据/)).toHaveLength(2);
    expect(view.container.textContent).not.toContain('AGENT_MODEL_STEP_BUDGET_EXCEEDED');
  });

  it('restores the latest durable DSH conversation on startup', async () => {
    const sessionId = 'story-restored';
    const runId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
    writeSessionProjectBinding(
      window.localStorage,
      sessionId,
      '7687ac19-87bd-49e8-b35f-07ce71aef655',
    );
    const runtime = fakeBridge({
      createdAt: 100,
      sessionId,
      title: '雨夜车站',
      turns: [
        {
          completedAt: 180,
          events: [
            {
              runId,
              sessionId,
              text: '先确认人物冲突。',
              type: 'reasoning.delta',
            },
            {
              callId: 'call-1',
              input: { focus: '冲突' },
              runId,
              sessionId,
              toolName: 'subagent',
              type: 'tool.started',
            },
            {
              callId: 'call-1',
              input: { focus: '冲突' },
              runId,
              sessionId,
              toolName: 'subagent',
              type: 'tool.started',
            },
            {
              callId: 'call-1',
              failed: false,
              output: '冲突已确认',
              runId,
              sessionId,
              type: 'tool.completed',
            },
            {
              name: '双版本冲突',
              runId,
              sessionId,
              type: 'workflow.started',
              workflowRunId: 'workflow-1',
            },
            {
              name: '双版本冲突',
              runId,
              sessionId,
              type: 'workflow.started',
              workflowRunId: 'workflow-1',
            },
            {
              childSessionId: 'child-1',
              label: '悬疑版',
              runId,
              sequence: 1,
              sessionId,
              type: 'workflow.agent.started',
              workflowRunId: 'workflow-1',
            },
            {
              outcome: 'completed',
              runId,
              sequence: 1,
              sessionId,
              type: 'workflow.agent.completed',
              workflowRunId: 'workflow-1',
            },
            {
              runId,
              sessionId,
              stopReason: 'completed',
              type: 'workflow.completed',
              workflowRunId: 'workflow-1',
            },
            {
              runId,
              sessionId,
              text: '两人在最后一班车前错身。',
              type: 'message.delta',
            },
            {
              runId,
              sessionId,
              text: '两人在最后一班车前错身。',
              type: 'message.completed',
            },
            { runId, sessionId, type: 'run.completed' },
          ],
          prompt: '写一个雨夜车站重逢场景',
          runId,
          startedAt: 120,
        },
      ],
      updatedAt: 180,
    });

    render(<App bridge={runtime.bridge} />);

    await waitFor(() =>
      expect(runtime.bridge.dsh.loadStoredSession).toHaveBeenCalledWith({ sessionId }),
    );
    await screen.findByText('两人在最后一班车前错身。');
    expect(screen.getByText('写一个雨夜车站重逢场景')).toBeTruthy();
    expect(screen.queryByText('先确认人物冲突。')).toBeNull();
    expect(screen.getAllByText('子 Agent 工具')).toHaveLength(1);
    expect(screen.getAllByText('工作流 · 双版本冲突')).toHaveLength(1);
    expect(screen.getByText('两人在最后一班车前错身。')).toBeTruthy();
    expect(runtime.bridge.dsh.startSession).toHaveBeenCalledWith({
      projectId: projects[1]?.projectId,
      sessionId,
    });
    expect(runtime.bridge.dsh.loadStoredSession).toHaveBeenCalledWith({ sessionId });

    const input = screen.getByRole('textbox', { name: '描述你想创作的内容' });
    fireEvent.change(input, { target: { value: '继续完善这个场景' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => {
      expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledWith({
        sessionId,
        text: '继续完善这个场景',
      });
    });
  });

  it('preserves legacy conversations without exposing an Other group', async () => {
    const sessionId = 'story-legacy';
    const runtime = fakeBridge({
      createdAt: 100,
      sessionId,
      title: '雾灯',
      turns: [],
      updatedAt: 180,
    });

    render(<App bridge={runtime.bridge} />);

    await waitFor(() =>
      expect(runtime.bridge.dsh.loadStoredSession).toHaveBeenCalledWith({ sessionId }),
    );
    expect(screen.queryByRole('region', { name: '其他' })).toBeNull();
    expect(screen.queryByRole('button', { name: /打开对话/ })).toBeNull();
  });

  it('keeps typing available and sends queued messages in order only after the full run completes', async () => {
    const runtime = fakeBridge();
    runtime.bridge.dsh.sendMessage.mockImplementation(async () => ({
      messageId: crypto.randomUUID(),
      runId: `run-${runtime.bridge.dsh.sendMessage.mock.calls.length}`,
    }));
    render(<App bridge={runtime.bridge} />);
    const input = screen.getByRole('textbox', { name: '描述你想创作的内容' });
    await waitFor(() => expect(input).not.toHaveProperty('disabled', true));
    fireEvent.change(input, { target: { value: '第一条' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    const sessionId = runtime.bridge.dsh.sendMessage.mock.calls[0]![0].sessionId;
    expect(input).not.toHaveProperty('disabled', true);
    for (const text of ['第二条', '删除这条', '第三条']) {
      fireEvent.change(input, { target: { value: text } });
      expect(screen.getByRole('button', { name: '停止回答' })).toBeTruthy();
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    expect(input).toHaveProperty('value', '');
    fireEvent.click(screen.getByRole('button', { name: '移除待发消息：删除这条' }));
    expect(
      within(screen.getByRole('region', { name: '待发送消息' })).getAllByRole('listitem'),
    ).toHaveLength(2);
    act(() => runtime.emit({ type: 'session.status', sessionId, status: 'idle' }));
    expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '停止回答' })).toBeTruthy();
    act(() => runtime.emit({ type: 'run.completed', sessionId, runId: 'run-1' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledTimes(2));
    expect(runtime.bridge.dsh.sendMessage.mock.calls[1]![0]).toEqual({ sessionId, text: '第二条' });
    act(() => {
      runtime.emit({ type: 'run.completed', sessionId, runId: 'run-1' });
      runtime.emit({ type: 'message.delta', sessionId, runId: 'run-2', text: '第二条正常回复' });
    });
    expect(screen.getByText('第二条正常回复')).toBeTruthy();
    fireEvent.change(input, { target: { value: '尚未发送的草稿' } });
    fireEvent.click(screen.getByRole('button', { name: '停止回答' }));
    act(() => runtime.emit({ type: 'run.cancelled', sessionId, runId: 'run-2' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '继续队列' })).toBeTruthy());
    expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledTimes(2);
    expect(input).toHaveProperty('value', '尚未发送的草稿');
    fireEvent.click(screen.getByRole('button', { name: '继续队列' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledTimes(3));
    expect(runtime.bridge.dsh.sendMessage.mock.calls[2]![0]).toEqual({ sessionId, text: '第三条' });
  });

  it('dispatches a message in another conversation without waiting for the first one', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const input = screen.getByRole('textbox', { name: '描述你想创作的内容' });
    await waitFor(() => expect(input).not.toHaveProperty('disabled', true));
    fireEvent.change(input, { target: { value: '对话A第一条' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    const sessionA = runtime.bridge.dsh.sendMessage.mock.calls[0]![0].sessionId;
    fireEvent.click(screen.getByRole('button', { name: '打开项目：雨夜车站' }));
    await waitFor(() =>
      expect(runtime.bridge.dsh.startSession.mock.calls.at(-1)?.[0]?.sessionId).not.toBe(sessionA),
    );
    const sessionB = runtime.bridge.dsh.startSession.mock.calls.at(-1)![0]!.sessionId!;
    expect(screen.queryByText(/另一个对话正在运行/u)).toBeNull();
    expect(screen.getByRole('button', { name: '选择模型和思考强度' })).not.toHaveProperty(
      'disabled',
      true,
    );
    fireEvent.change(input, { target: { value: '对话B立即发送' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledTimes(2));
    expect(runtime.bridge.dsh.sendMessage.mock.calls[1]![0]).toEqual({
      sessionId: sessionB,
      text: '对话B立即发送',
    });
    fireEvent.click(screen.getByRole('button', { name: '打开项目：雾灯' }));
    expect(screen.getByRole('button', { name: '打开项目：雾灯' })).toBeTruthy();
  });

  it.each(['idle', 'failed', 'cancelled'] as const)(
    'keeps session A running when session B becomes %s',
    async (status) => {
      const runtime = fakeBridge();
      render(<App bridge={runtime.bridge} />);
      const input = screen.getByRole('textbox', { name: '描述你想创作的内容' });
      await waitFor(() => expect(input).not.toHaveProperty('disabled', true));
      fireEvent.change(input, { target: { value: '任务A' } });
      fireEvent.click(screen.getByRole('button', { name: '发送' }));
      await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
      const sessionA = runtime.bridge.dsh.sendMessage.mock.calls[0]![0].sessionId;
      fireEvent.click(screen.getByRole('button', { name: '打开项目：雨夜车站' }));
      await waitFor(() =>
        expect(runtime.bridge.dsh.startSession.mock.calls.at(-1)?.[0]?.sessionId).not.toBe(
          sessionA,
        ),
      );
      const sessionB = runtime.bridge.dsh.startSession.mock.calls.at(-1)![0]!.sessionId!;
      act(() => {
        runtime.emit({ type: 'session.status', sessionId: sessionB, status: 'running' });
        if (status === 'idle')
          runtime.emit({ type: 'session.status', sessionId: sessionB, status: 'idle' });
        else if (status === 'failed')
          runtime.emit({
            type: 'run.failed',
            sessionId: sessionB,
            runId: crypto.randomUUID(),
            message: 'B 已失败',
          });
        else
          runtime.emit({ type: 'run.cancelled', sessionId: sessionB, runId: crypto.randomUUID() });
      });
      fireEvent.click(screen.getByRole('button', { name: '打开项目：雾灯' }));
      await waitFor(() => expect(screen.getByRole('button', { name: '停止回答' })).toBeTruthy());
      if (status === 'failed') expect(screen.queryByText('B 已失败')).toBeNull();
      expect(screen.getByRole('button', { name: '选择模型和思考强度' })).toHaveProperty(
        'disabled',
        true,
      );
      fireEvent.click(screen.getByRole('button', { name: '停止回答' }));
      expect(runtime.bridge.dsh.cancel).toHaveBeenCalledWith({ sessionId: sessionA });
      act(() =>
        runtime.emit({
          type: 'run.cancelled',
          sessionId: sessionA,
          runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        }),
      );
      await waitFor(() => expect(screen.queryByRole('button', { name: '停止回答' })).toBeNull());
    },
  );

  it('shows both running sessions and stops only the selected session with a pending draft', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const input = screen.getByRole('textbox', { name: '描述你想创作的内容' });
    await waitFor(() => expect(input).not.toHaveProperty('disabled', true));
    fireEvent.change(input, { target: { value: '任务A' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce());
    const sessionA = runtime.bridge.dsh.sendMessage.mock.calls[0]![0].sessionId;
    fireEvent.click(screen.getByRole('button', { name: '打开项目：雨夜车站' }));
    await waitFor(() =>
      expect(runtime.bridge.dsh.startSession.mock.calls.at(-1)?.[0]?.sessionId).not.toBe(sessionA),
    );
    const sessionB = runtime.bridge.dsh.startSession.mock.calls.at(-1)![0]!.sessionId!;
    expect(input).not.toHaveProperty('disabled', true);
    expect(screen.queryByText(/另一个对话正在运行/u)).toBeNull();
    expect(screen.getByRole('button', { name: '选择模型和思考强度' })).not.toHaveProperty(
      'disabled',
      true,
    );
    // A restored draft must not hide the stop action when the selected session starts running.
    fireEvent.change(input, { target: { value: '待发送的草稿' } });
    act(() => runtime.emit({ type: 'session.status', sessionId: sessionB, status: 'running' }));
    expect(
      screen
        .getByRole('button', { name: '打开项目：雾灯' })
        .querySelector('[data-state="ongoing"]'),
    ).not.toBeNull();
    expect(
      screen
        .getByRole('button', { name: '打开项目：雨夜车站' })
        .querySelector('[data-state="ongoing"]'),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '停止回答' }));
    expect(runtime.bridge.dsh.cancel).toHaveBeenLastCalledWith({ sessionId: sessionB });
    act(() => runtime.emit({ type: 'session.status', sessionId: sessionB, status: 'idle' }));
    expect(screen.queryByRole('button', { name: '停止回答' })).toBeNull();
    expect(
      screen
        .getByRole('button', { name: '打开项目：雾灯' })
        .querySelector('[data-state="ongoing"]'),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '打开项目：雾灯' }));
    fireEvent.click(screen.getByRole('button', { name: '停止回答' }));
    expect(runtime.bridge.dsh.cancel).toHaveBeenLastCalledWith({ sessionId: sessionA });
  });

  it('switches models and renders tools, subagents, and workflows without private reasoning', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const input = screen.getByRole('textbox', { name: '描述你想创作的内容' });
    await waitFor(() => {
      expect(input).not.toHaveProperty('disabled', true);
    });

    const modelTrigger = screen.getByRole('button', { name: '选择模型和思考强度' });
    const composerCard = modelTrigger.closest<HTMLElement>('[data-composer-card]');
    expect(composerCard).not.toBeNull();
    if (composerCard === null) return;
    composerCard.style.overflowX = 'hidden';
    const testRect = (left: number, right: number): DOMRect => ({
      bottom: 100,
      height: 100,
      left,
      right,
      top: 0,
      width: right - left,
      x: left,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this === composerCard) return testRect(250, 850);
      if (
        this instanceof HTMLElement &&
        this.getAttribute('aria-label') === '选择模型和思考强度' &&
        this.getAttribute('role') === 'menu'
      )
        return testRect(500, 768);
      return testRect(0, 0);
    });

    fireEvent.click(modelTrigger);
    const modelMenuItem = screen.getByRole('menuitem', {
      name: '模型：DeepSeek V4 Flash',
    });
    modelMenuItem.focus();
    fireEvent.keyDown(modelMenuItem, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(screen.getByRole('menu', { name: '选择模型' }).dataset.side).toBe('left');
    });
    fireEvent.keyDown(screen.getByRole('menuitemradio', { name: /DeepSeek V4 Flash/u }), {
      key: 'ArrowLeft',
    });
    expect(screen.queryByRole('menu', { name: '选择模型' })).toBeNull();
    fireEvent.mouseEnter(modelMenuItem);
    expect(screen.getByRole('menu', { name: '选择模型' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /DeepSeek V4 Pro/u }));
    await waitFor(() => {
      expect(runtime.bridge.dsh.selectModel).toHaveBeenCalledWith(
        expect.objectContaining({ modelId: 'deepseek-v4-pro' }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: '选择模型和思考强度' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '推理强度：深度思考' }));
    expect(screen.getByRole('menu', { name: '选择推理强度' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitemradio', { name: '最强思考' }));
    await waitFor(() => {
      expect(runtime.bridge.dsh.selectModel).toHaveBeenLastCalledWith(
        expect.objectContaining({ modelId: 'deepseek-v4-pro', reasoningEffort: 'max' }),
      );
    });

    fireEvent.change(input, { target: { value: '一名女孩在雨夜车站等待失踪的哥哥。' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => {
      expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce();
    });
    const sessionId = runtime.bridge.dsh.sendMessage.mock.calls[0]?.[0].sessionId;
    expect(sessionId).toBeTruthy();

    act(() => {
      runtime.emit({
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        text: '先检查人物动机与冲突是否成立。',
        type: 'reasoning.delta',
      });
      runtime.emit({
        callId: 'call-1',
        input: { description: '分析核心冲突' },
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        toolName: 'subagent',
        type: 'tool.started',
      });
      runtime.emit({
        callId: 'call-1',
        input: { description: '分析核心冲突' },
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        toolName: 'subagent',
        type: 'tool.started',
      });
      runtime.emit({
        childSessionId: 'child-1',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        type: 'subagent.started',
      });
      runtime.emit({
        childSessionId: 'child-1',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        type: 'subagent.started',
      });
      runtime.emit({
        name: '雨夜车站双版本',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        type: 'workflow.started',
        workflowRunId: 'workflow-1',
      });
      runtime.emit({
        name: '雨夜车站双版本',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        type: 'workflow.started',
        workflowRunId: 'workflow-1',
      });
      runtime.emit({
        childSessionId: 'child-2',
        label: '悬疑版冲突',
        phase: '并行创作',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sequence: 1,
        sessionId: sessionId ?? 'story-test',
        type: 'workflow.agent.started',
        workflowRunId: 'workflow-1',
      });
      runtime.emit({
        outcome: 'completed',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sequence: 1,
        sessionId: sessionId ?? 'story-test',
        type: 'workflow.agent.completed',
        workflowRunId: 'workflow-1',
      });
      runtime.emit({
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        stopReason: 'completed',
        type: 'workflow.completed',
        workflowRunId: 'workflow-1',
      });
      runtime.emit({
        childSessionId: 'child-1',
        failed: false,
        output: '兄妹因误认而彼此回避。',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        stopReason: 'completed',
        type: 'subagent.completed',
      });
      runtime.emit({
        callId: 'call-1',
        failed: false,
        output: '核心冲突已返回',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        type: 'tool.completed',
      });
      runtime.emit({
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        text: '我们先确定这场等待会改变什么。',
        type: 'message.completed',
      });
      runtime.emit({
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        type: 'run.completed',
      });
    });

    expect(screen.getAllByText('一名女孩在雨夜车站等待失踪的哥哥。')).toHaveLength(1);
    expect(screen.getByText('我们先确定这场等待会改变什么。')).toBeTruthy();
    expect(screen.queryByText('Think')).toBeNull();
    expect(screen.queryByText('先检查人物动机与冲突是否成立。')).toBeNull();
    expect(screen.getAllByText('子 Agent 工具')).toHaveLength(1);
    expect(screen.getAllByText('子 Agent')).toHaveLength(1);
    const workflowTitle = screen.getByText('工作流 · 雨夜车站双版本');
    expect(workflowTitle).toBeTruthy();
    expect(workflowTitle.closest('[data-dsh-activity]')?.textContent).not.toContain('已完成');
    expect(
      workflowTitle.closest('[data-dsh-activity]')?.querySelector('[data-activity-separator]'),
    ).toBeNull();
    expect(
      screen.getByText('子 Agent 工具').closest('[data-dsh-activity]')?.textContent,
    ).not.toContain('已完成');
    expect(screen.queryByText('已完成')).toBeNull();
    expect(screen.getByRole('button', { name: '复制' })).toBeTruthy();
    expect(screen.getByText(/用时 \d+秒/u)).toBeTruthy();
  });
});
