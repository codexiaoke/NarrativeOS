import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import type { AiProviderProfile, TextModelSettings } from '@narrativeos/contracts';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';
import type { AgentRuntimeExecuteRequest } from '@narrativeos/contracts/internal';

import { compilePiAiProviders, DshRuntimeAdapter, MAIN_AGENT_SYSTEM_PROMPT } from '../src/index.ts';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const TEST_SETTINGS: TextModelSettings = {
  profiles: [
    {
      authentication: {
        credentialRef: 'nos.credential.ai-provider.deepseek-official',
        kind: 'api-key',
      },
      baseUrl: 'https://api.deepseek.com',
      catalogProviderId: 'deepseek',
      displayName: 'DeepSeek',
      id: 'deepseek-official',
      maxImageBytes: 20 * 1_024 * 1_024,
      models: [
        {
          contextWindow: 131_072,
          description: '快速模型',
          id: 'deepseek-v4-flash',
          input: ['text'],
          maxOutputTokens: 8_192,
          name: 'DeepSeek V4 Flash',
          reasoningEfforts: ['off', 'low', 'high', 'max'],
        },
        {
          contextWindow: 262_144,
          description: '深度模型',
          id: 'deepseek-v4-pro',
          input: ['text'],
          maxOutputTokens: 16_384,
          name: 'DeepSeek V4 Pro',
          reasoningEfforts: ['off', 'low', 'high', 'max'],
        },
      ],
      protocol: 'dsh-catalog',
      requestTimeoutMs: 120_000,
      source: 'dsh-catalog',
    },
    {
      authentication: {
        credentialRef: 'nos.credential.ai-provider.openai-main',
        kind: 'api-key',
      },
      baseUrl: 'https://api.openai.com/v1',
      catalogProviderId: 'openai',
      displayName: 'OpenAI 主账户',
      id: 'openai-main',
      maxImageBytes: 20 * 1_024 * 1_024,
      models: [
        {
          contextWindow: 272_000,
          description: '通用推理模型',
          id: 'gpt-test',
          input: ['text', 'image'],
          maxOutputTokens: 32_000,
          name: 'GPT Test',
          reasoningEfforts: ['off', 'minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      protocol: 'dsh-catalog',
      requestTimeoutMs: 90_000,
      source: 'dsh-catalog',
    },
  ],
  revision: 1,
  selection: {
    modelId: 'deepseek-v4-flash',
    providerId: 'deepseek-official',
    reasoningEffort: 'high',
  },
  updatedAt: '2026-08-29T00:00:00.000Z',
};
const OPENAI_SETTINGS: TextModelSettings = {
  ...TEST_SETTINGS,
  revision: 2,
  selection: { modelId: 'gpt-test', providerId: 'openai-main', reasoningEffort: 'xhigh' },
};
const LOOPBACK_SETTINGS: TextModelSettings = {
  profiles: [
    {
      authentication: { kind: 'none' },
      baseUrl: 'http://127.0.0.1:11434/v1',
      displayName: '本地模型',
      id: 'loopback-openai',
      maxImageBytes: 20 * 1_024 * 1_024,
      models: [
        {
          contextWindow: 32_768,
          description: '本地测试模型',
          id: 'qwen-test',
          input: ['text'],
          maxOutputTokens: 8_192,
          name: 'Qwen Test',
          reasoningEfforts: ['off'],
        },
      ],
      protocol: 'openai-completions',
      requestTimeoutMs: 120_000,
      source: 'custom',
    },
  ],
  revision: 1,
  selection: { modelId: 'qwen-test', providerId: 'loopback-openai', reasoningEffort: 'off' },
  updatedAt: '2026-08-29T00:00:00.000Z',
};

test('routes ordinary creator language without teaching users internal tools', () => {
  const shotRequest = '第一集第一场别切太碎，先用一个长镜头跟着他进档案室。';
  const boardRequest = '开门、发现档案被动过、看沈叔反应，这三个时刻各留一张关键画面。';
  const continuityRequest = '这版可以，再帮我看看人物走位、视线和船票的位置有没有跳。';
  const generationRequest = '第一场现在能出关键画面和视频了吗？还缺什么就直接告诉我。';
  const forbiddenUserTestLanguage =
    /workflow|必须调用|请调用|JSON|UUID|工具|运行验证|验收|安全边界/iu;

  expect(shotRequest).not.toMatch(forbiddenUserTestLanguage);
  expect(boardRequest).not.toMatch(forbiddenUserTestLanguage);
  expect(continuityRequest).not.toMatch(forbiddenUserTestLanguage);
  expect(generationRequest).not.toMatch(forbiddenUserTestLanguage);
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('镜头数量、景别、机位、运动、时长或剪辑节奏');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('分镜草图、关键画面、动作转折画面或画板密度');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不得把它错路由成镜头顺序设计');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain(
    '人物装造、动作、视线、道具、光线、画面方向或声音是否跳变',
  );
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('只检查已采用的正式分镜');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('能否出图、出视频、还缺什么');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不擅自调用外部图片或视频服务');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('由你把自然表达路由到合适能力');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不得以“我先读取”');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('必须在同一回合真正发出匹配的项目工具调用');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('没有真实工具调用与返回时，不得声称任务已启动');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不得复述任何 UUID、内部 ID 字段、工具名');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('必须先调用 skill 并加载 story-design');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('再调用 project.get_overview');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('必须调用 story.revise_design');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('只提交 updates 中的变化部分');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不得把 completeStory 或数组序列化成字符串');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('调用 story.save_design 一次原子保存');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('最终回复也不得复述用户排除的元素');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('完整因果真相、明确结局和逐集故事大纲');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('同一会话内完成');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不创建子 Agent');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('停止在故事设计边界');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('必须先调用 skill 并加载 character-design');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('调用 narrative.list_characters 读取现有人物设计');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('调用 characters.save_design');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('必须调用 characters.revise_design');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('绝不能提交 summary');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('只提交变化部分');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不得把房间、遗物等道具泛化成遗产');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('停止在人物设计边界');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('必须先调用 skill 加载 storyline-design');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('只调用一次 storyline.get_context');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不得再拆成多次读取');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('故事线必须是可供剧本直接使用的单向因果脊柱');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('调用 storyline.revise_design');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain(
    '用户没有明确要求修改故事线总纲或总结时绝不能提交 summary',
  );
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('当前字段与用户新要求不冲突时必须逐字保留');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('停止在正式故事线边界');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('必须先调用 skill 加载 screenplay-writing');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('只调用一次 screenplay.get_context');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('必须调用 screenplay.revise_episode');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不得再调用 script.get_episode、script.get_scene');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('只有首次创建、增删或重排场景/元素');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('至少一个 elements.kind 恰好是 dialogue');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('currentEpisode.revisionTargets');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('elementId');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('elementChanges');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不得自行计数');
  expect(MAIN_AGENT_SYSTEM_PROMPT).not.toContain('elementNumber');
  expect(MAIN_AGENT_SYSTEM_PROMPT).not.toContain('expectedText');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('绝不提交 title、展示标题或 version');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不继续下一集、导演、镜头或分镜');
  for (const removedTool of [
    'script.start_episode_draft',
    'script.start_remaining_drafts',
    'script.review_episode_candidate',
    'workflow.start_story_creation',
    'workflow.get_story_creation_status',
    'workflow.get_status',
    'workflow.start_autonomous_creation',
    'workflow.get_autonomous_creation_status',
    'workflow.resume_autonomous_creation',
    'workflow.cancel_autonomous_creation',
    'workflow.start_current_stage',
    'workflow.plan_episode_scene',
    'workflow.confirm_current_stage',
    'workflow.validate_story',
    'workflow.prepare_script_handoff',
  ]) {
    expect(MAIN_AGENT_SYSTEM_PROMPT).not.toContain(removedTool);
  }
  expect(MAIN_AGENT_SYSTEM_PROMPT).not.toContain('复杂分析任务可拆给子 Agent');
});

function modelConfigurationProvider(settings: TextModelSettings = TEST_SETTINGS) {
  return { get: vi.fn(async () => settings) };
}

test('compiles one catalog Provider route without putting the API key in configuration JSON', () => {
  const profile = OPENAI_SETTINGS.profiles[1];
  if (profile === undefined) throw new Error('OpenAI fixture is missing.');
  const providers = compilePiAiProviders(profile, {
    modelId: 'gpt-test',
    provider: 'openai-main',
    reasoningEffort: 'xhigh',
  });
  const serialized = JSON.stringify(providers);

  expect(providers).toHaveProperty('openai');
  expect(providers).not.toHaveProperty('openai-main');
  expect(serialized).toContain('NARRATIVEOS_DSH_PROVIDER_API_KEY');
  expect(serialized).not.toContain('sk-test-only');
  expect(serialized).not.toContain('nos.credential');
});

test('compiles an explicit custom Anthropic protocol and non-reasoning model', () => {
  const base = TEST_SETTINGS.profiles[0];
  if (base === undefined) throw new Error('Provider fixture is missing.');
  const profile: AiProviderProfile = {
    authentication: {
      credentialRef: 'nos.credential.ai-provider.acme-claude',
      kind: 'api-key',
    },
    baseUrl: 'https://gateway.example.test/v1',
    displayName: 'Acme Claude',
    id: 'acme-claude',
    maxImageBytes: base.maxImageBytes,
    models: [
      {
        contextWindow: 64_000,
        description: 'Custom model',
        id: 'claude-local-route',
        input: ['text'],
        maxOutputTokens: 8_192,
        name: 'Claude Gateway',
        reasoningEfforts: ['off'],
      },
    ],
    protocol: 'anthropic-messages',
    requestTimeoutMs: base.requestTimeoutMs,
    source: 'custom',
  };
  const providers = compilePiAiProviders(profile, {
    modelId: 'claude-local-route',
    provider: 'acme-claude',
    reasoningEffort: 'off',
  });

  expect(providers['acme-claude']).toMatchObject({
    api: 'anthropic-messages',
    models: [{ id: 'claude-local-route', reasoningEfforts: false }],
  });
});

function toolBindingProvider(
  release = () => {},
  agentOutput:
    | Readonly<Record<string, unknown>>
    | (() => Readonly<Record<string, unknown>> | undefined)
    | null = { title: 'off' },
) {
  const beginTurn = vi.fn();
  const binding = () => ({
    authorization: 'Bearer test_capability_token_12345678901234567890',
    beginTurn,
    expiresAt: Date.now() + 60_000,
    release,
    url: 'http://127.0.0.1:43199/mcp',
  });
  return {
    beginTurn,
    issue: vi.fn(binding),
    issueAgent: vi.fn(() => ({
      ...binding(),
      readAgentOutput: () =>
        typeof agentOutput === 'function' ? agentOutput() : (agentOutput ?? undefined),
    })),
  };
}

test('reports a source-only DSH checkout as needing a local build', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-status-'));
  try {
    const resources = join(root, 'resources');
    const source = join(root, 'source');
    const sessions = join(root, 'sessions');
    await mkdir(resources, { recursive: true });
    await mkdir(source, { recursive: true });
    await writeFile(join(resources, 'cordis.yml'), '[]\n');
    await writeFile(join(source, 'package.json'), '{}\n');

    const runtime = new DshRuntimeAdapter({
      credentialResolver: { resolve: async () => 'sk-test-only' },
      dataRoot: sessions,
      environment: { PATH: process.env.PATH },
      modelConfigurationProvider: modelConfigurationProvider(),
      resourceRoot: resources,
      sourceRoot: source,
      toolBindingProvider: toolBindingProvider(),
      workspaceRoot: root,
    });

    expect((await runtime.status()).availability).toBe('needs-build');
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('creates stable sessions and rejects invalid external session ids', () => {
  const root = join(tmpdir(), 'narrativeos-dsh-session-contract');
  const runtime = new DshRuntimeAdapter({
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: join(root, 'resources'),
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });

  expect(runtime.startSession('story-1', PROJECT_ID)).toBe('story-1');
  expect(runtime.startSession('story-1', PROJECT_ID)).toBe('story-1');
  expect(runtime.startSession('story-1', null)).toBe('story-1');
  expect(() => runtime.startSession('../escape')).toThrow(/sessionId/u);
  expect(() => runtime.startSession('story-invalid-project', 'not-a-project')).toThrow(
    /projectId/u,
  );
});

test('reports a redacted phase diagnostic when a structured Agent cannot start', async () => {
  const root = join(tmpdir(), 'narrativeos-dsh-agent-diagnostic');
  const onAgentRuntimeFailure = vi.fn();
  const runtime = new DshRuntimeAdapter({
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    modelConfigurationProvider: {
      get: async () => Promise.reject(new Error('settings failed apiKey=secret-value')),
    },
    onAgentRuntimeFailure,
    resourceRoot: join(root, 'resources'),
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });

  const response = await runtime.handleAgentRuntimeRequest(
    structuredAgentRequest(
      '50000000-0000-4000-8000-000000000020',
      '50000000-0000-4000-8000-000000000021',
    ),
  );

  expect(response).toMatchObject({ error: { code: 'AGENT_RUNTIME_FAILED' }, ok: false });
  expect(onAgentRuntimeFailure).toHaveBeenCalledWith({
    message: 'settings failed apiKey=[redacted]',
    phase: 'model-settings',
    runId: '50000000-0000-4000-8000-000000000020',
  });
});

test('switches to a non-DeepSeek Provider and projects DSH reasoning, tool, subagent, and workflow events', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-events-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    fakeRuntimeSource,
  );
  const releaseToolBinding = vi.fn();
  const projectTools = toolBindingProvider(releaseToolBinding);
  const runtime = new DshRuntimeAdapter({
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    environment: {
      NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable,
      PATH: process.env.PATH,
    },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: projectTools,
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('story-events', PROJECT_ID);
    expect((await runtime.listModels(sessionId)).selection).toMatchObject({
      modelId: 'deepseek-v4-flash',
      reasoningEffort: 'high',
    });
    await runtime.selectModel(sessionId, {
      modelId: 'gpt-test',
      provider: 'openai-main',
      reasoningEffort: 'xhigh',
    });
    expect(await runtime.listCommands(sessionId)).toEqual([]);

    const events: RuntimeEvent[] = [];
    const completed = new Promise<void>((resolve) => {
      runtime.onEvent((event) => {
        events.push(event);
        if (event.type === 'run.completed') resolve();
      });
    });
    await runtime.sendMessage(sessionId, '开始');
    await completed;

    expect(projectTools.beginTurn).toHaveBeenCalledOnce();

    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: '内部推演', type: 'reasoning.delta' }),
        expect.objectContaining({ text: 'openai/gpt-test:xhigh:scoped', type: 'message.delta' }),
        expect.objectContaining({ callId: 'call-1', toolName: 'subagent', type: 'tool.started' }),
        expect.objectContaining({ callId: 'call-1', failed: false, type: 'tool.completed' }),
        expect.objectContaining({ childSessionId: 'child-1', type: 'subagent.started' }),
        expect.objectContaining({ childSessionId: 'child-1', type: 'subagent.completed' }),
        expect.objectContaining({ name: '双版本创作', type: 'workflow.started' }),
        expect.objectContaining({ label: '悬疑版', type: 'workflow.agent.started' }),
        expect.objectContaining({ outcome: 'completed', type: 'workflow.agent.completed' }),
        expect.objectContaining({ stopReason: 'completed', type: 'workflow.completed' }),
      ]),
    );
    expect(() =>
      runtime.startSession('story-events', '22222222-2222-4222-8222-222222222222'),
    ).toThrow(/不能切换/u);
    expect(projectTools.issue).toHaveBeenCalledTimes(2);
    expect(projectTools.issue).toHaveBeenCalledWith(
      PROJECT_ID,
      expect.objectContaining({
        modelId: 'gpt-test',
        provider: 'openai-main',
        reasoningEffort: 'xhigh',
      }),
    );
  } finally {
    await runtime.close();
    expect(releaseToolBinding).toHaveBeenCalledTimes(2);
    await rm(root, { force: true, recursive: true });
  }
});

test('completes a visible chat from turn/end when the runtime omits idle status', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-turn-end-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    turnEndWithoutIdleRuntimeSource,
  );
  const runtime = new DshRuntimeAdapter({
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    environment: {
      NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable,
      PATH: process.env.PATH,
    },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('story-turn-end', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));

    const first = await runtime.sendMessage(sessionId, '第一轮');
    await vi.waitFor(() => {
      expect(events).toContainEqual(
        expect.objectContaining({ runId: first.runId, type: 'run.completed' }),
      );
    });
    expect(events).toContainEqual(
      expect.objectContaining({ text: '保存完成。', type: 'message.completed' }),
    );

    const second = await runtime.sendMessage(sessionId, '第二轮');
    await vi.waitFor(() => {
      expect(events).toContainEqual(
        expect.objectContaining({ runId: second.runId, type: 'run.completed' }),
      );
    });
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('falls back to closing the DSH client when chat cancellation is unsupported', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-cancel-fallback-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    unsupportedChatCancelRuntimeSource,
  );
  const releaseToolBinding = vi.fn();
  const projectTools = toolBindingProvider(releaseToolBinding);
  const runtime = new DshRuntimeAdapter({
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    environment: {
      NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable,
      PATH: process.env.PATH,
    },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: projectTools,
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('story-cancel-fallback', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));

    const first = await runtime.sendMessage(sessionId, '开始一个长任务');
    const cancellation = runtime.cancel(sessionId);
    const restarted = runtime.sendMessage(sessionId, '重新开始');
    await expect(cancellation).resolves.toBeUndefined();
    await expect(restarted).resolves.toMatchObject({ messageId: 'message-1' });

    expect(events).toContainEqual(
      expect.objectContaining({ runId: first.runId, type: 'run.cancelled' }),
    );
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.failed' }));
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'runtime.closed' }));

    const prematureRestart = runtime.sendMessage(sessionId, '当前回答还没停，不能抢跑');
    const secondCancellation = runtime.cancel(sessionId);
    await expect(prematureRestart).rejects.toThrow('当前回答仍在生成');
    await expect(secondCancellation).resolves.toBeUndefined();
    expect(projectTools.issue).toHaveBeenCalledTimes(2);
  } finally {
    await runtime.close();
    expect(releaseToolBinding).toHaveBeenCalledTimes(2);
    await rm(root, { force: true, recursive: true });
  }
});

test('does not prompt or fail when chat is cancelled during runtime initialization', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-cancel-initialize-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    unsupportedChatCancelRuntimeSource,
  );
  let releaseSettings: (() => void) | undefined;
  const settingsReady = new Promise<void>((resolve) => {
    releaseSettings = resolve;
  });
  const runtime = new DshRuntimeAdapter({
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    environment: {
      NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable,
      PATH: process.env.PATH,
    },
    modelConfigurationProvider: {
      get: vi.fn(async () => {
        await settingsReady;
        return TEST_SETTINGS;
      }),
    },
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('story-cancel-initialize', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));

    const sending = runtime.sendMessage(sessionId, '初始化时就停止');
    await expect(runtime.cancel(sessionId)).resolves.toBeUndefined();
    releaseSettings?.();
    const accepted = await sending;
    const cancelled = events.find((event) => event.type === 'run.cancelled');

    expect(cancelled).toMatchObject({ runId: accepted.runId, type: 'run.cancelled' });
    expect(events).not.toContainEqual(
      expect.objectContaining({ status: 'running', type: 'session.status' }),
    );
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.failed' }));
  } finally {
    releaseSettings?.();
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('restores a session model selection across cold starts and falls back when it expires', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-model-selection-'));
  const dataRoot = join(root, 'dsh', 'sessions');
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    fakeRuntimeSource,
  );

  const createRuntime = (settings: TextModelSettings) => {
    const projectTools = toolBindingProvider();
    return {
      projectTools,
      runtime: new DshRuntimeAdapter({
        credentialResolver: { resolve: async () => 'sk-test-only' },
        dataRoot,
        environment: {
          NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable,
          PATH: process.env.PATH,
        },
        modelConfigurationProvider: modelConfigurationProvider(settings),
        resourceRoot: resources,
        sourceRoot: join(root, 'source'),
        toolBindingProvider: projectTools,
        workspaceRoot: root,
      }),
    };
  };

  const first = createRuntime(TEST_SETTINGS);
  const second = createRuntime(TEST_SETTINGS);
  const deepSeekProfile = TEST_SETTINGS.profiles.find(
    (profile) => profile.id === 'deepseek-official',
  );
  if (deepSeekProfile === undefined) throw new Error('DeepSeek fixture is missing.');
  const fallback = createRuntime({ ...TEST_SETTINGS, profiles: [deepSeekProfile] });
  try {
    const sessionId = first.runtime.startSession('story-persisted-model', PROJECT_ID);
    await first.runtime.selectModel(sessionId, {
      modelId: 'gpt-test',
      provider: 'openai-main',
      reasoningEffort: 'xhigh',
    });
    await first.runtime.close();

    second.runtime.startSession(sessionId, PROJECT_ID);
    expect((await second.runtime.listModels(sessionId)).selection).toEqual({
      modelId: 'gpt-test',
      provider: 'openai-main',
      reasoningEffort: 'xhigh',
    });
    const events: RuntimeEvent[] = [];
    const completed = new Promise<void>((resolve) => {
      second.runtime.onEvent((event) => {
        events.push(event);
        if (event.type === 'run.completed') resolve();
      });
    });
    await second.runtime.sendMessage(sessionId, '继续');
    await completed;
    expect(events).toContainEqual(
      expect.objectContaining({ text: 'openai/gpt-test:xhigh:scoped', type: 'message.delta' }),
    );
    expect(second.projectTools.issue).toHaveBeenCalledWith(PROJECT_ID, {
      modelId: 'gpt-test',
      provider: 'openai-main',
      reasoningEffort: 'xhigh',
    });
    await second.runtime.close();

    fallback.runtime.startSession(sessionId, PROJECT_ID);
    expect((await fallback.runtime.listModels(sessionId)).selection).toEqual({
      modelId: 'deepseek-v4-flash',
      provider: 'deepseek-official',
      reasoningEffort: 'high',
    });
  } finally {
    await Promise.allSettled([
      first.runtime.close(),
      second.runtime.close(),
      fallback.runtime.close(),
    ]);
    await rm(root, { force: true, recursive: true });
  }
});

test('executes a Kernel structured Agent run with a non-DeepSeek Provider', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-agent-runtime-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'agent-runtime.yml',
    fakeRuntimeSource,
  );
  const projectTools = toolBindingProvider(() => {}, { title: 'openai candidate' });
  const credentialResolver = { resolve: vi.fn(async () => 'sk-agent-test-only') };
  const runtime = new DshRuntimeAdapter({
    credentialResolver,
    dataRoot: join(root, 'sessions'),
    environment: {
      NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable,
      PATH: process.env.PATH,
    },
    modelConfigurationProvider: modelConfigurationProvider(OPENAI_SETTINGS),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: projectTools,
    workspaceRoot: root,
  });
  try {
    const response = await runtime.handleAgentRuntimeRequest({
      operation: 'agent-runtime.execute',
      payload: {
        model: {
          authentication: {
            credentialRef: 'nos.credential.ai-provider.openai-main',
            kind: 'credential_ref',
          },
          baseUrl: 'https://api.openai.com/v1',
          id: 'gpt-test',
          providerId: 'openai-main',
        },
        outputTool: {
          description: '提交候选',
          label: '候选',
          name: 'submit_candidate',
          parameters: {
            additionalProperties: false,
            properties: { title: { type: 'string' } },
            required: ['title'],
            type: 'object',
          },
        },
        runId: '33333333-3333-4333-8333-333333333333',
        systemPrompt: '只调用输出工具。',
        userPrompt: '生成候选。',
      },
      requestId: '44444444-4444-4444-8444-444444444444',
    });

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: 'openai candidate' }, stopReason: 'completed' },
    });
    expect(credentialResolver.resolve).toHaveBeenCalledWith(
      'nos.credential.ai-provider.openai-main',
    );
    expect(projectTools.issueAgent).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'submit_candidate' }),
    );
    expect(projectTools.issue).not.toHaveBeenCalled();
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('rejects a structured Agent model snapshot whose Profile ID does not match', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-agent-profile-mismatch-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'agent-runtime.yml',
    fakeRuntimeSource,
  );
  const projectTools = toolBindingProvider(() => {}, { title: 'must not run' });
  const credentialResolver = { resolve: vi.fn(async () => 'sk-agent-test-only') };
  const runtime = new DshRuntimeAdapter({
    credentialResolver,
    dataRoot: join(root, 'sessions'),
    environment: {
      NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable,
      PATH: process.env.PATH,
    },
    modelConfigurationProvider: modelConfigurationProvider(OPENAI_SETTINGS),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: projectTools,
    workspaceRoot: root,
  });
  try {
    const response = await runtime.handleAgentRuntimeRequest({
      operation: 'agent-runtime.execute',
      payload: {
        model: {
          authentication: {
            credentialRef: 'nos.credential.ai-provider.openai-main',
            kind: 'credential_ref',
          },
          baseUrl: 'https://api.openai.com/v1',
          id: 'gpt-test',
          providerId: 'deepseek-official',
        },
        outputTool: {
          description: '提交候选',
          label: '候选',
          name: 'submit_candidate',
          parameters: {
            additionalProperties: false,
            properties: { title: { type: 'string' } },
            required: ['title'],
            type: 'object',
          },
        },
        runId: '35555555-5555-4555-8555-555555555555',
        systemPrompt: '只调用输出工具。',
        userPrompt: '生成候选。',
      },
      requestId: '45555555-5555-4555-8555-555555555555',
    });

    expect(response).toMatchObject({ error: { code: 'AGENT_RUNTIME_FAILED' }, ok: false });
    expect(credentialResolver.resolve).not.toHaveBeenCalled();
    expect(projectTools.issueAgent).not.toHaveBeenCalled();
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('resolves the persisted legacy loopback Provider ID to the current loopback Profile', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-agent-loopback-alias-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'agent-runtime.yml',
    fakeRuntimeSource,
  );
  const projectTools = toolBindingProvider(() => {}, { title: 'loopback candidate' });
  const credentialResolver = { resolve: vi.fn(async () => 'must-not-be-read') };
  const runtime = new DshRuntimeAdapter({
    credentialResolver,
    dataRoot: join(root, 'sessions'),
    environment: {
      NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable,
      PATH: process.env.PATH,
    },
    modelConfigurationProvider: modelConfigurationProvider(LOOPBACK_SETTINGS),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: projectTools,
    workspaceRoot: root,
  });
  try {
    const response = await runtime.handleAgentRuntimeRequest({
      operation: 'agent-runtime.execute',
      payload: {
        model: {
          authentication: { kind: 'none' },
          baseUrl: 'http://127.0.0.1:11434/v1',
          id: 'qwen-test',
          providerId: 'loopback_openai',
        },
        outputTool: {
          description: '提交候选',
          label: '候选',
          name: 'submit_candidate',
          parameters: {
            additionalProperties: false,
            properties: { title: { type: 'string' } },
            required: ['title'],
            type: 'object',
          },
        },
        runId: '36666666-6666-4666-8666-666666666666',
        systemPrompt: '只调用输出工具。',
        userPrompt: '生成候选。',
      },
      requestId: '46666666-6666-4666-8666-666666666666',
    });

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: 'loopback candidate' }, stopReason: 'completed' },
    });
    expect(credentialResolver.resolve).not.toHaveBeenCalled();
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('accepts a matching structured output result that arrives just after idle', async () => {
  const fixture = await createStructuredAgentFixture(
    reorderedOutputRuntimeSource,
    { agentOutputGraceMilliseconds: 80 },
    { title: '迟到但有效' },
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000001',
        '50000000-0000-4000-8000-000000000002',
      ),
    );

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: '迟到但有效' }, stopReason: 'completed' },
    });
  } finally {
    await fixture.close();
  }
});

test('rejects a successful DSH result when the MCP capability captured no output', async () => {
  const fixture = await createStructuredAgentFixture(reorderedOutputRuntimeSource, {}, null);
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000014',
        '50000000-0000-4000-8000-000000000015',
      ),
    );

    expect(response).toMatchObject({ error: { code: 'AGENT_OUTPUT_REJECTED' }, ok: false });
  } finally {
    await fixture.close();
  }
});

test('uses the MCP-validated Agent output when the DSH event contains malformed JSON', async () => {
  const fixture = await createStructuredAgentFixture(
    malformedEventArgumentsRuntimeSource,
    {},
    { title: '来自 MCP 的规范输出' },
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000012',
        '50000000-0000-4000-8000-000000000013',
      ),
    );

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: '来自 MCP 的规范输出' }, stopReason: 'completed' },
    });
  } finally {
    await fixture.close();
  }
});

test('uses MCP-captured output when the DSH result omits its tool-result block', async () => {
  const fixture = await createStructuredAgentFixture(missingOutputBlockRuntimeSource, {
    agentOutputGraceMilliseconds: 10,
  });
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000003',
        '50000000-0000-4000-8000-000000000004',
      ),
    );

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: 'fixture output' }, stopReason: 'completed' },
    });
  } finally {
    await fixture.close();
  }
});

test('reports missing output after idle when the MCP capability captured nothing', async () => {
  const fixture = await createStructuredAgentFixture(
    missingOutputBlockRuntimeSource,
    { agentOutputGraceMilliseconds: 10 },
    null,
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000016',
        '50000000-0000-4000-8000-000000000017',
      ),
    );

    expect(response).toMatchObject({ error: { code: 'AGENT_OUTPUT_MISSING' }, ok: false });
  } finally {
    await fixture.close();
  }
});

test('prompts the structured Agent to submit when its first turn makes no output call', async () => {
  let outputReads = 0;
  const fixture = await createStructuredAgentFixture(
    missingCallThenRecoveryRuntimeSource,
    { agentOutputGraceMilliseconds: 10 },
    () => {
      outputReads += 1;
      return outputReads >= 2 ? { title: '补交后的结构化候选' } : undefined;
    },
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000030',
        '50000000-0000-4000-8000-000000000031',
      ),
    );

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: '补交后的结构化候选' }, stopReason: 'completed' },
    });
  } finally {
    await fixture.close();
  }
});

test('allows several bounded recovery turns for a large structured candidate', async () => {
  let outputReads = 0;
  const fixture = await createStructuredAgentFixture(
    severalMissingCallsThenRecoveryRuntimeSource,
    { agentOutputGraceMilliseconds: 10 },
    () => {
      outputReads += 1;
      return outputReads >= 4 ? { title: '多轮补全后的结构化候选' } : undefined;
    },
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000036',
        '50000000-0000-4000-8000-000000000037',
      ),
    );

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: '多轮补全后的结构化候选' }, stopReason: 'completed' },
    });
  } finally {
    await fixture.close();
  }
});

test('bounds recovery prompts when the structured Agent never submits output', async () => {
  const fixture = await createStructuredAgentFixture(
    neverSubmitsOutputRuntimeSource,
    {
      agentOutputGraceMilliseconds: 10,
      agentRunTimeoutMilliseconds: 1_000,
    },
    null,
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000032',
        '50000000-0000-4000-8000-000000000033',
      ),
    );

    expect(response).toMatchObject({ error: { code: 'AGENT_OUTPUT_MISSING' }, ok: false });
  } finally {
    await fixture.close();
  }
});

test('adds a mandatory structured output completion contract to the isolated Agent', async () => {
  const fixture = await createStructuredAgentFixture(structuredOutputContractRuntimeSource);
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000034',
        '50000000-0000-4000-8000-000000000035',
      ),
    );

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: 'fixture output' }, stopReason: 'completed' },
    });
  } finally {
    await fixture.close();
  }
});

test('classifies provider balance failures without exposing the provider response', async () => {
  const fixture = await createStructuredAgentFixture(insufficientBalanceRuntimeSource, {}, null);
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000026',
        '50000000-0000-4000-8000-000000000027',
      ),
    );

    expect(response).toMatchObject({ error: { code: 'AI_CREDIT_EXHAUSTED' }, ok: false });
    expect(JSON.stringify(response)).not.toContain('Insufficient Balance');
  } finally {
    await fixture.close();
  }
});

test('keeps the credit failure code after the runtime has presented the error in Chinese', async () => {
  const fixture = await createStructuredAgentFixture(
    presentedInsufficientBalanceRuntimeSource,
    {},
    null,
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000028',
        '50000000-0000-4000-8000-000000000029',
      ),
    );

    expect(response).toMatchObject({ error: { code: 'AI_CREDIT_EXHAUSTED' }, ok: false });
  } finally {
    await fixture.close();
  }
});

test('rejects a structured output tool failure without accepting its arguments', async () => {
  const fixture = await createStructuredAgentFixture(
    rejectedOutputRuntimeSource,
    {
      agentOutputGraceMilliseconds: 10,
    },
    null,
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000010',
        '50000000-0000-4000-8000-000000000011',
      ),
    );

    expect(response).toMatchObject({ error: { code: 'AGENT_OUTPUT_REJECTED' }, ok: false });
  } finally {
    await fixture.close();
  }
});

test('allows the structured Agent to correct a rejected output tool call', async () => {
  let firstReadAt: number | undefined;
  const fixture = await createStructuredAgentFixture(
    correctedOutputRuntimeSource,
    { agentOutputGraceMilliseconds: 100 },
    () => {
      firstReadAt ??= Date.now();
      return Date.now() - firstReadAt >= 120 ? { title: 'fixture output' } : undefined;
    },
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000018',
        '50000000-0000-4000-8000-000000000019',
      ),
    );

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: 'fixture output' }, stopReason: 'completed' },
    });
  } finally {
    await fixture.close();
  }
});

test('prompts the structured Agent to resubmit when it stops after a rejected output', async () => {
  let outputReads = 0;
  const fixture = await createStructuredAgentFixture(
    correctionPromptRuntimeSource,
    { agentOutputGraceMilliseconds: 10 },
    () => {
      outputReads += 1;
      return outputReads >= 3 ? { title: '自动追问后的规范输出' } : undefined;
    },
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000022',
        '50000000-0000-4000-8000-000000000023',
      ),
    );

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: '自动追问后的规范输出' }, stopReason: 'completed' },
    });
  } finally {
    await fixture.close();
  }
});

test('prompts for correction after turn end even without a second idle status', async () => {
  let outputReads = 0;
  const fixture = await createStructuredAgentFixture(
    correctionPromptWithoutIdleRuntimeSource,
    { agentOutputGraceMilliseconds: 10 },
    () => {
      outputReads += 1;
      return outputReads >= 3 ? { title: '回合结束后的规范输出' } : undefined;
    },
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000024',
        '50000000-0000-4000-8000-000000000025',
      ),
    );

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: '回合结束后的规范输出' }, stopReason: 'completed' },
    });
  } finally {
    await fixture.close();
  }
});

test('keeps waiting when corrected output follows reordered idle without running status', async () => {
  let firstReadAt: number | undefined;
  const fixture = await createStructuredAgentFixture(
    correctedOutputWithoutRunningRuntimeSource,
    { agentOutputGraceMilliseconds: 50 },
    () => {
      firstReadAt ??= Date.now();
      return Date.now() - firstReadAt >= 120 ? { title: 'fixture output' } : undefined;
    },
  );
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000020',
        '50000000-0000-4000-8000-000000000021',
      ),
    );

    expect(response).toMatchObject({
      ok: true,
      result: { output: { title: 'fixture output' }, stopReason: 'completed' },
    });
  } finally {
    await fixture.close();
  }
});

test('returns a stable timeout and ignores output delivered after cancellation', async () => {
  const timeoutFixture = await createStructuredAgentFixture(hangingOutputRuntimeSource, {
    agentRunTimeoutMilliseconds: 20,
  });
  try {
    const timedOut = await timeoutFixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000005',
        '50000000-0000-4000-8000-000000000006',
      ),
    );
    expect(timedOut).toMatchObject({ error: { code: 'AGENT_RUNTIME_TIMEOUT' }, ok: false });
  } finally {
    await timeoutFixture.close();
  }

  const cancelFixture = await createStructuredAgentFixture(cancelWithLateOutputRuntimeSource);
  try {
    const execute = cancelFixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000007',
        '50000000-0000-4000-8000-000000000008',
      ),
    );
    await vi.waitFor(() => expect(cancelFixture.projectTools.issueAgent).toHaveBeenCalledOnce());
    const cancelled = await cancelFixture.runtime.handleAgentRuntimeRequest({
      operation: 'agent-runtime.cancel',
      payload: { runId: '50000000-0000-4000-8000-000000000007' },
      requestId: '50000000-0000-4000-8000-000000000009',
    });

    expect(cancelled).toMatchObject({ ok: true, result: { cancelled: true } });
    await expect(execute).resolves.toMatchObject({
      ok: true,
      result: { output: {}, stopReason: 'aborted' },
    });
  } finally {
    await cancelFixture.close();
  }
});

function structuredAgentRequest(runId: string, requestId: string): AgentRuntimeExecuteRequest {
  return {
    operation: 'agent-runtime.execute',
    payload: {
      model: {
        authentication: {
          credentialRef: 'nos.credential.ai-provider.deepseek-official',
          kind: 'credential_ref',
        },
        baseUrl: 'https://api.deepseek.com',
        id: 'deepseek-v4-pro',
        providerId: 'deepseek-official',
      },
      outputTool: {
        description: '提交候选',
        label: '候选',
        name: 'submit_candidate',
        parameters: {
          additionalProperties: false,
          properties: { title: { type: 'string' } },
          required: ['title'],
          type: 'object',
        },
      },
      runId,
      systemPrompt: '只调用输出工具。',
      userPrompt: '生成候选。',
    },
    requestId,
  };
}

async function createStructuredAgentFixture(
  source: string,
  timing: {
    readonly agentOutputGraceMilliseconds?: number;
    readonly agentRunTimeoutMilliseconds?: number;
  } = {},
  agentOutput:
    | Readonly<Record<string, unknown>>
    | (() => Readonly<Record<string, unknown>> | undefined)
    | null = { title: 'fixture output' },
) {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-agent-state-'));
  const { executable, resources } = await installFakeDshRuntime(root, 'agent-runtime.yml', source);
  const projectTools = toolBindingProvider(() => {}, agentOutput);
  const runtime = new DshRuntimeAdapter({
    ...timing,
    credentialResolver: { resolve: async () => 'sk-agent-test-only' },
    dataRoot: join(root, 'sessions'),
    environment: {
      NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable,
      PATH: process.env.PATH,
    },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: projectTools,
    workspaceRoot: root,
  });
  return {
    close: async () => {
      await runtime.close();
      await rm(root, { force: true, recursive: true });
    },
    projectTools,
    runtime,
  };
}

async function installFakeDshRuntime(
  root: string,
  configFileName: 'agent-runtime.yml' | 'cordis.yml',
  source: string,
): Promise<{ readonly executable: string; readonly resources: string }> {
  const resources = join(root, 'resources');
  const executable = join(root, `fake-${configFileName}.cjs`);
  const configPath = join(resources, configFileName);
  await mkdir(resources, { recursive: true });
  await writeFile(configPath, '[]\n');
  await writeFile(
    executable,
    `#!/usr/bin/env node
if (process.argv[2] !== '--profile' || process.argv[3] !== 'sdk-minimal' || process.argv[4] !== '--patch' || process.argv[5] !== ${JSON.stringify(configPath)}) {
  throw new Error('Expected DSH sdk-minimal profile and patch arguments.');
}
${source}`,
  );
  await chmod(executable, 0o755);
  return { executable, resources };
}

const reorderedOutputRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'mcp__narrativeos__submit_candidate', arguments: '{"title":"迟到但有效"}' } } });
  notify('session.status', { sessionId, status: 'idle' });
  setTimeout(() => notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } }), 10);
`);

const malformedEventArgumentsRuntimeSource = structuredRuntimeSource(`
  notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{"title":"包含"未转义引号""}' } } });
  notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
`);

const missingOutputBlockRuntimeSource = structuredRuntimeSource(`
  notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{"title":"无确认块"}' } } });
  notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'text', text: 'not a tool result' }] } } } });
  notify('session.status', { sessionId, status: 'idle' });
`);

const missingCallThenRecoveryRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  if (promptCount === 1) {
    notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'max-tokens' } } } });
  } else {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-2', name: 'submit_candidate', arguments: '{"title":"补交后的结构化候选"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-2' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
  }
  notify('session.status', { sessionId, status: 'idle' });
`);

const severalMissingCallsThenRecoveryRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  if (promptCount >= 4) {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-4', name: 'submit_candidate', arguments: '{"title":"多轮补全后的结构化候选"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-4' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
  }
  notify('session.status', { sessionId, status: 'idle' });
`);

const neverSubmitsOutputRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  notify('session.status', { sessionId, status: 'idle' });
`);

const structuredOutputContractRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  const contract = process.env.DSH_SYSTEM_PROMPT ?? '';
  if (contract.includes('<structured_output_contract>') && contract.includes('submit_candidate')) {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{"title":"fixture output"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
  }
  notify('session.status', { sessionId, status: 'idle' });
`);

const insufficientBalanceRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'error', error: { message: '402: {"message":"Insufficient Balance"}' } } } } });
`);

const presentedInsufficientBalanceRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'error', error: { message: '当前模型服务余额不足，请充值或切换模型后重试。' } } } } });
`);

const rejectedOutputRuntimeSource = structuredRuntimeSource(`
  notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{"title":"不应采用"}' } } });
  notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'rejected' }] }] } } } });
  notify('session.status', { sessionId, status: 'idle' });
`);

const correctedOutputRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{}' } } });
  notify('session.status', { sessionId, status: 'idle' });
  setTimeout(() => notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'schema invalid' }] }] } } } }), 20);
  setTimeout(() => notify('session.status', { sessionId, status: 'running' }), 110);
  setTimeout(() => {
  notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-2', name: 'submit_candidate', arguments: '{"title":"fixture output"}' } } });
  }, 140);
  setTimeout(() => notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-2' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } }), 150);
`);

const correctedOutputWithoutRunningRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{}' } } });
  notify('session.status', { sessionId, status: 'idle' });
  setTimeout(() => notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'schema invalid' }] }] } } } }), 20);
  setTimeout(() => notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-2', name: 'submit_candidate', arguments: '{}' } } }), 110);
  setTimeout(() => notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-2' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } }), 150);
`);

const correctionPromptRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  if (promptCount === 1) {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'schema invalid' }] }] } } } });
  } else {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-2', name: 'submit_candidate', arguments: '{"title":"自动追问后的规范输出"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-2' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
  }
  notify('session.status', { sessionId, status: 'idle' });
`);

const correctionPromptWithoutIdleRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  if (promptCount === 1) {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'schema invalid' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
  } else {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-2', name: 'submit_candidate', arguments: '{"title":"回合结束后的规范输出"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-2' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
  }
`);

const hangingOutputRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
`);

const cancelWithLateOutputRuntimeSource = structuredRuntimeSource(
  `
  notify('session.status', { sessionId, status: 'running' });
  notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{"title":"取消后输出"}' } } });
`,
  `
  notify('session.event', { sessionId: activeSessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'late' }] }] } } } });
`,
);

const unsupportedChatCancelRuntimeSource = structuredRuntimeSource(
  `
  notify('session.status', { sessionId, status: 'running' });
`,
  '',
  `setTimeout(() => send({ id: frame.id, jsonrpc: '2.0', error: { code: -32601, message: 'unknown DeepSeek Harness SDK runtime method: session/cancel' } }), 40);`,
);

function structuredRuntimeSource(
  promptEvents: string,
  cancelEvents = '',
  cancelResponse = `send({ id: frame.id, jsonrpc: '2.0', result: null });`,
): string {
  return String.raw`
const readline = require('node:readline');
let activeSessionId = '';
let promptCount = 0;
const send = (value) => process.stdout.write(JSON.stringify(value) + '\n');
const notify = (method, params) => send({ jsonrpc: '2.0', method, params });
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const frame = JSON.parse(line);
  if (frame.method === 'initialize') {
    send({ id: frame.id, jsonrpc: '2.0', result: { serverInfo: { name: 'deepseek-harness-sdk-runtime' } } });
    return;
  }
  if (frame.method === 'session/prompt') {
    const sessionId = frame.params.sessionId;
    activeSessionId = sessionId;
    promptCount += 1;
    send({ id: frame.id, jsonrpc: '2.0', result: { messageId: 'message-1' } });
    ${promptEvents}
    return;
  }
  if (frame.method === 'session/cancel') {
    ${cancelEvents}
    ${cancelResponse}
    return;
  }
  if (frame.method === 'shutdown') {
    send({ id: frame.id, jsonrpc: '2.0', result: null });
    process.exit(0);
  }
});
`;
}

const fakeRuntimeSource = String.raw`
const readline = require('node:readline');
let model = '';
let provider = '';
const send = (value) => process.stdout.write(JSON.stringify(value) + '\n');
const notify = (method, params) => send({ jsonrpc: '2.0', method, params });
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const frame = JSON.parse(line);
  if (frame.method === 'initialize') {
    model = frame.params.model;
    provider = frame.params.provider;
    send({ id: frame.id, jsonrpc: '2.0', result: { serverInfo: { name: 'deepseek-harness-sdk-runtime' } } });
    return;
  }
  if (frame.method === 'session/prompt') {
    const sessionId = frame.params.sessionId;
    send({ id: frame.id, jsonrpc: '2.0', result: { messageId: 'message-1' } });
    if (process.env.DSH_SESSION_ROOT.endsWith('agent-runs')) {
      notify('session.status', { sessionId, status: 'running' });
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'mcp__narrativeos__submit_candidate', arguments: JSON.stringify({ title: provider + ':' + process.env.DSH_REASONING_EFFORT }) } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
      notify('session.status', { sessionId, status: 'idle' });
      return;
    }
    notify('session.status', { sessionId, status: 'running' });
    notify('session.event', { sessionId, event: { type: 'assistant/chunk', data: { chunk: { type: 'reasoning-delta', text: '内部推演' } } } });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'call-1', name: 'subagent', arguments: '{"description":"分析冲突"}' } } });
    notify('subagent.started', { parentSessionId: sessionId, childSessionId: 'child-1' });
    notify('session.event', { sessionId, event: { type: 'tool-workflow/run-start', data: { runId: 'workflow-1', name: '双版本创作' } } });
    notify('session.event', { sessionId, event: { type: 'tool-workflow/agent-start', data: { runId: 'workflow-1', seq: 1, label: '悬疑版', phase: '并行创作', childId: 'child-2' } } });
    notify('session.event', { sessionId, event: { type: 'tool-workflow/agent-end', data: { runId: 'workflow-1', seq: 1, outcome: 'completed' } } });
    notify('session.event', { sessionId, event: { type: 'tool-workflow/run-end', data: { runId: 'workflow-1', stopReason: 'completed' } } });
    notify('subagent.finished', { parentSessionId: sessionId, childSessionId: 'child-1', status: 'ok', stopReason: 'completed', lastAssistantMessage: '冲突成立' });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'call-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '完成' }] }] } } } });
    const scope = process.env.NARRATIVEOS_KERNEL_TOOL_URL && process.env.NARRATIVEOS_KERNEL_TOOL_AUTHORIZATION ? ':scoped' : ':unscoped';
    notify('session.event', { sessionId, event: { type: 'assistant/chunk', data: { chunk: { type: 'text-delta', text: provider + '/' + model + ':' + process.env.DSH_REASONING_EFFORT + scope } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: provider + '/' + model + ':' + process.env.DSH_REASONING_EFFORT + scope }] } } } });
    notify('session.status', { sessionId, status: 'idle' });
    return;
  }
  if (frame.method === 'shutdown') {
    send({ id: frame.id, jsonrpc: '2.0', result: null });
    process.exit(0);
  }
});
`;

const turnEndWithoutIdleRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '保存完成。' }] } } } });
  notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
`);
