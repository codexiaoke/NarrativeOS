import { requestsProjectSettingsUpdate } from '../src/index';
import { RuntimeTaskStore, createTaskRecord, type RuntimeTaskPlanner } from '../src/task-control';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import type { AiProviderProfile, TextModelSettings } from '@narrativeos/contracts';
import type {
  RuntimeEvent,
  RuntimeCreatedProject,
  RuntimeModelSelection,
  RuntimeQuestionItem,
} from '@narrativeos/runtime-contracts';
import type { AgentRuntimeExecuteRequest } from '@narrativeos/contracts/internal';

import {
  compilePiAiProviders,
  DshRuntimeAdapter,
  MAIN_AGENT_SYSTEM_PROMPT,
  NARRATIVE_SKILL_NAMES,
  NARRATIVE_SKILL_TOOL_GROUPS,
  narrativeCallableToolName,
  requestsProjectCreation,
  requestsFormalWrite,
  requestsFormalWriteForTurn,
} from '../src/index.ts';

// Transport fixtures supply intent explicitly; semantic interpretation is exercised
// by the real-model evaluation and task-control tests, never a production regex.
const transportTestPlanner: RuntimeTaskPlanner = {
  async plan({ text, previous }) {
    const continuesPrevious =
      text === '继续' && previous !== undefined && previous.intent.mode !== 'answer';
    if (continuesPrevious) return { ...previous.intent, continuesPrevious: true };
    const mode = requestsProjectCreation(text)
      ? 'create_project'
      : requestsProjectSettingsUpdate(text) || requestsFormalWrite(text)
        ? 'edit'
        : 'answer';
    const deliverable =
      mode === 'answer'
        ? 'answer'
        : mode === 'create_project' || requestsProjectSettingsUpdate(text)
          ? 'project'
          : /故事线/u.test(text) || text.startsWith('请修正第7集，不要让叶青')
            ? 'storyline'
            : /剧本/u.test(text)
              ? 'screenplay'
              : /人物|配角|npc/u.test(text)
                ? 'characters'
                : 'story';
    return {
      objective: text,
      mode,
      deliverable,
      writeDomains: deliverable === 'answer' ? [] : [deliverable],
      authorizationQuote: mode === 'answer' ? '' : text,
      continuesPrevious: false,
      constraints: [],
    };
  },
};

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

test('keeps web access connected when the main prompt contains a task contract', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nos-task-web-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`
    const task = JSON.parse(process.env.NARRATIVEOS_TASK_CONTROL_JSON);
    require('node:fs').writeFileSync('web-bound.json', JSON.stringify({ bound: Boolean(process.env.NARRATIVEOS_WEB_URL && process.env.NARRATIVEOS_WEB_AUTHORIZATION), task: Boolean(process.env.NARRATIVEOS_TASK_CONTROL_JSON), researchRequired: task.researchRequired }));
    notify('session.status', { sessionId, status: 'idle' });
  `),
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { PATH: process.env.PATH, NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: root,
    workspaceRoot: root,
    toolBindingProvider: toolBindingProvider(),
    webAccess: { url: 'http://127.0.0.1:43198', authorization: 'Bearer test-only-web' },
  });
  try {
    await runtime.sendMessage(runtime.startSession('web-task', PROJECT_ID), '调研世界观是否合理');
    await vi.waitFor(async () =>
      expect(JSON.parse(await readFile(join(root, 'web-bound.json'), 'utf8'))).toEqual({
        bound: true,
        task: true,
        researchRequired: true,
      }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});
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

test('keeps task intent, tool availability and creative methods separate', () => {
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('咨询、调研、审查只交付分析');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('工具能力由宿主独立提供');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('可组合多个相关技能');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('正式创作文档是作品真相源');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('旧回执里的“不要重复启动”只约束产生它的那一轮');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('单部和系列末集必须完成中心冲突');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('确定性检查通过只代表结构和连续性通过');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('尚未有同 id 的 current_task.confirmedDecisions');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('已回答时按其决定接续，不重复提问');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('项目写入成功不能替代回答事实问题');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain(
    '先完成本项目全部主要人物及当前剧情所需人物的视觉资产',
  );
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain(
    '正式项目中的某场戏、剧情片段、分镜镜头或整集视频不属于人物测试',
  );
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('再调用 director.generate_video');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('视频不采用首尾帧控制模式');
  expect(MAIN_AGENT_SYSTEM_PROMPT).not.toContain('每个用户回合只加载并激活一个');
});

test('distinguishes read-only generation questions from explicit write requests', () => {
  expect(
    requestsFormalWrite(
      '请帮我看看《午夜回响》现在的人物图片生成准备得怎么样了，ComfyUI能不能用，人物标准图工作流和提示词模板有没有准备好？先不要生成新图片。',
    ),
  ).toBe(false);
  expect(requestsFormalWrite('这个工作流能不能用？')).toBe(false);
  expect(requestsFormalWrite('帮我看看现在的作品立场，先不要改成新的，也不要保存。')).toBe(false);
  expect(
    requestsFormalWrite(
      '帮我确认一下《午夜回响》现在的 ComfyUI、人物标准图工作流和提示词模板是不是都能用，先别生成，也不要修改或保存任何内容。',
    ),
  ).toBe(false);
  expect(requestsFormalWrite('请检查准备情况，不要修改、保存或生成任何内容。')).toBe(false);
  expect(
    requestsFormalWrite(
      '刚才那张图应该已经生成好了，请重新读取最新任务状态，把这次生成的候选展示出来并告诉我结果，不要采用。',
    ),
  ).toBe(false);
  expect(
    requestsFormalWrite(
      '把刚才生成的陈晓三视图新候选直接放在这句话下面给我看，不要重新生成，也不要采用。',
    ),
  ).toBe(false);
  expect(requestsFormalWrite('图片生成完成了吗？给我看看生成的候选。')).toBe(false);
  expect(requestsFormalWrite('请生成4张林晚秋正面全身图')).toBe(true);
  expect(requestsFormalWrite('最终用 ComfyUI 生成好给我看一下效果')).toBe(true);
  expect(requestsFormalWrite('先不要生成图片，帮我修改林晚秋的正向提示词')).toBe(true);
  expect(requestsFormalWrite('取消当前生成任务')).toBe(true);
  expect(requestsFormalWrite('请检查第1集，有问题就修改')).toBe(true);
  expect(
    requestsFormalWrite(
      '我觉得这个说法太像总结了。把作品立场改成“路会回来，人不用一起回头”，其他内容都别动；改完帮我看看人物和故事有没有打架。',
    ),
  ).toBe(true);
});

test.each([
  ['人物会不会太少了，我们扩展一些', true],
  [
    '阿亮是海生的发小，不是亲兄弟；售票阿姨和海生也不是上下级。把这两处人物关系改准确，其他人物和故事都别动。',
    true,
  ],
  ['把人物年龄改正确，其他不用改', true],
  ['这两处改好，关系写清楚', true],
  ['先不要改准确，只看看有哪些问题', false],
  ['是的，帮我加一下人物', true],
  ['npc也加一些，功能性的', true],
  ['给海生添加一个师傅，补齐人物关系', true],
  ['先不要扩展人物，只看看当前的人物关系', false],
  ['别加一些无关人物，只检查一下', false],
  ['不要添加人物，也不要保存', false],
  ['不用增加人物，帮我改一下海生的年龄', true],
])('recognizes colloquial creator write permission: %s', (prompt, allowWrites) => {
  expect(requestsFormalWrite(prompt)).toBe(allowWrites);
});

test.each([
  ['帮我创建一个项目可以吗？', true],
  ['新建一个名为雾城来信的项目，6集，每集120秒', true],
  ['我想创建一个项目', true],
  ['给我开个项目', true],
  ['Create a new project called Mist City', true],
  ['目前支持自然语言创建项目吗？', false],
  ['查看刚创建的项目', false],
  ['请检查已经创建的项目', false],
  ['新建项目的入口在哪里？', false],
  ['Agent可以创建项目吗？', false],
  ['请告诉我如何创建项目', false],
  ['不要创建项目，只检查一下', false],
  ["Don't create a new project", false],
  ['帮我创建故事人物', false],
  ['如果创建一个项目会怎么样？', false],
])('recognizes project creation authorization: %s', (text, allowed) =>
  expect(requestsProjectCreation(text)).toBe(allowed),
);
test('does not force a formal write for project capability questions', () => {
  expect(requestsFormalWrite('目前支持自然语言创建项目吗？')).toBe(false);
  expect(requestsFormalWrite('请告诉我如何创建项目')).toBe(false);
});

test('only inherits write permission for an explicit continuation of an unfinished write', () => {
  expect(requestsFormalWriteForTurn('继续', false)).toBe(false);
  expect(requestsFormalWriteForTurn('继续', true)).toBe(true);
  expect(requestsFormalWriteForTurn('好滴，继续做吧', true)).toBe(true);
  expect(requestsFormalWriteForTurn('你在干什么？', true)).toBe(false);
  expect(requestsFormalWriteForTurn('现在是什么状态？', true)).toBe(false);
});

test('declares deterministic duplicate-free tool groups for every narrative skill', () => {
  expect(NARRATIVE_SKILL_NAMES).toEqual([
    'character-visual-development',
    'character-refinement',
    'continuity-audit',
    'episode-storyline',
    'media-generation',
    'original-series-development',
    'screenplay-writing',
    'scene-production',
  ]);

  for (const skillName of NARRATIVE_SKILL_NAMES) {
    const tools = NARRATIVE_SKILL_TOOL_GROUPS[skillName];
    expect(tools.length).toBeGreaterThan(0);
    expect(new Set(tools).size).toBe(tools.length);
  }
});

test('keeps packaged skill manifests synchronized with the runtime whitelist', async () => {
  for (const skillName of NARRATIVE_SKILL_NAMES) {
    const skillRoot = new URL(`../../../resources/dsh/skills/${skillName}/`, import.meta.url);
    const manifest = JSON.parse(await readFile(new URL('tool-group.json', skillRoot), 'utf8')) as {
      readonly name: string;
      readonly tools: readonly string[];
      readonly version: number;
    };
    const skillDocument = await readFile(new URL('SKILL.md', skillRoot), 'utf8');

    expect(manifest).toEqual({
      name: skillName,
      tools: NARRATIVE_SKILL_TOOL_GROUPS[skillName],
      version: [
        'character-refinement',
        'original-series-development',
        'episode-storyline',
        'screenplay-writing',
      ].includes(skillName)
        ? 2
        : 1,
    });
    expect(skillDocument).toContain(`name: ${skillName}`);
    expect(skillDocument).toContain('技能只提供创作方法');
  }
});

test('retired creative draft tools cannot return through packaged skills or system instructions', async () => {
  const retired =
    /(?:story|cast|storyline|screenplay)\.(?:begin_draft|read_draft|discard_draft|commit_draft|set_|remove_|move_|write_scene)/u;
  expect(MAIN_AGENT_SYSTEM_PROMPT).not.toMatch(retired);
  for (const name of NARRATIVE_SKILL_NAMES) {
    expect(JSON.stringify(NARRATIVE_SKILL_TOOL_GROUPS[name])).not.toMatch(retired);
    const skill = await readFile(
      new URL(`../../../resources/dsh/skills/${name}/SKILL.md`, import.meta.url),
      'utf8',
    );
    expect(skill).not.toMatch(retired);
  }
});

test('requires the screenplay skill to audit Canon continuity and repair the saved version', async () => {
  const skillRoot = new URL('../../../resources/dsh/skills/screenplay-writing/', import.meta.url);
  const skillDocument = await readFile(new URL('SKILL.md', skillRoot), 'utf8');

  expect(skillDocument).toContain('单部作品或系列终集完成中心冲突');
  expect(skillDocument).toContain('保存后的正式版本');
  expect(skillDocument).toContain('P0 或可修复 P1');
  expect(skillDocument).toContain('episodeAccepted=true');
  expect(skillDocument).toContain('创作、精修与连续性修复都使用 screenplay.develop');
  expect(skillDocument).toContain('稳定引用、版本和未涉及场次由宿主保留');
  expect(skillDocument).toContain('失败或超时按最新回执停止');
  expect(skillDocument).toContain('不在主会话重复执行');
  expect(skillDocument).toContain('连续相同技术错误必须停止盲试');
  expect(skillDocument).toContain('P2 是待审线索');
  expect(skillDocument).toContain('动作与停顿没有实测依据时明确未计时');
  expect(skillDocument).toContain('不围绕同一版本反复审稿和扩写');
  expect(skillDocument).toContain('只有后续集状态的人物不能提前引入');
});

test('requires the continuity skill to use screenplay findings without inventing evidence', async () => {
  const skillRoot = new URL('../../../resources/dsh/skills/continuity-audit/', import.meta.url);
  const skillDocument = await readFile(new URL('SKILL.md', skillRoot), 'utf8');

  expect(skillDocument).toContain('已保存剧本质量门');
  expect(skillDocument).toContain('没有证据时不得自行补写人物');
  expect(skillDocument).toContain('不能因为知识图谱基础检查显示通过');
  expect(skillDocument).toContain('只要存在任何 P0/P1 或审计错误，就必须明确说“未通过”');
});

test('allows story development to continue toward the requested screenplay', async () => {
  const skillRoot = new URL(
    '../../../resources/dsh/skills/original-series-development/',
    import.meta.url,
  );
  const skillDocument = await readFile(new URL('SKILL.md', skillRoot), 'utf8');

  expect(skillDocument).toContain('工具定义已由宿主加载');
  expect(skillDocument).toContain('resolving a reported source conflict');
  expect(skillDocument).toContain('continue with episode-storyline and screenplay-writing');
  expect(skillDocument).toContain('不能从旧对话拼写工具名');
  expect(skillDocument).toContain('同一人物同一集只保留一个状态节点');
  expect(skillDocument).toContain('失败按最新回执停止');
});

test('requires consumer continuations to resume the earliest missing formal stage', () => {
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('current_task.intent.mode 不是 answer');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('current_task.intent.continuesPrevious=true');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('还没有正式剧本，必须先调用 screenplay.develop');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不要求用户重述需求');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('不要先在工具 instruction');
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('用户说“名字年龄按故事来”');
});

test('requires the episode storyline skill to inspect full events and actually save revisions', async () => {
  const skillRoot = new URL('../../../resources/dsh/skills/episode-storyline/', import.meta.url);
  const skillDocument = await readFile(new URL('SKILL.md', skillRoot), 'utf8');

  expect(skillDocument).toContain('内部模型创作并进行证据审读后保存');
  expect(skillDocument).toContain('对白声称、愿望、拒绝和假设不能当成已经发生的变化');
  expect(skillDocument).toContain('只有内部工具成功返回正式保存回执才能报告已保存');
  expect(skillDocument).toContain('内部返修耗尽、超时或不可重试时停止');
});

test('requires the media generation skill to use real durable jobs and explicit adoption', async () => {
  const skillRoot = new URL('../../../resources/dsh/skills/media-generation/', import.meta.url);
  const skillDocument = await readFile(new URL('SKILL.md', skillRoot), 'utf8');

  expect(skillDocument).toContain('不绕过正式领域工具直接请求 ComfyUI 或写数据库');
  expect(skillDocument).toContain('“看看、检查、有没有、能不能、怎么样、先不要生成”都是只读意图');
  expect(skillDocument).toContain('可查看、可修改、可直接执行的英文文本');
  expect(skillDocument).toContain('成功创建只代表已经真实提交，不代表已经生成完成');
  expect(skillDocument).toContain('不得因为任务完成而自动采用');
  expect(skillDocument).toContain(
    'Z-Image-Turbo 等不使用反向提示词的工作流必须在 `media_generation.create_job` 中传空字符串',
  );
  expect(skillDocument).toContain('`waitSeconds: 45`');
});

test('forbids character visual writes during read-only inspection', async () => {
  const skillRoot = new URL(
    '../../../resources/dsh/skills/character-visual-development/',
    import.meta.url,
  );
  const skillDocument = await readFile(new URL('SKILL.md', skillRoot), 'utf8');

  expect(skillDocument).toContain(
    '询问 ComfyUI、工作流、提示词模板或生成准备是否就绪时不使用本 Skill',
  );
  expect(skillDocument).toContain('均不构成写入授权');
  expect(skillDocument).toContain('恢复会复制旧版完整内容形成一个新的当前版本');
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
  expect(providers.openai).not.toHaveProperty('retryPolicy');
  expect(
    compilePiAiProviders(
      profile,
      {
        modelId: 'gpt-test',
        provider: 'openai-main',
        reasoningEffort: 'xhigh',
      },
      { maxRetries: 1 },
    ).openai,
  ).toMatchObject({ retryPolicy: { maxRetries: 1, mode: 'normal' } });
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
  taskContext?: string,
) {
  const activateSkill = vi.fn();
  const beginTurn = vi.fn();
  const setCreativeContext = vi.fn();
  const binding = () => ({
    activateSkill,
    authorization: 'Bearer test_capability_token_12345678901234567890',
    beginTurn,
    setCreativeContext,
    expiresAt: Date.now() + 60_000,
    ...(taskContext === undefined ? {} : { readTaskContext: vi.fn(async () => taskContext) }),
    release,
    url: 'http://127.0.0.1:43199/mcp',
  });
  return {
    activateSkill,
    beginTurn,
    setCreativeContext,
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
      taskPlanner: transportTestPlanner,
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
    taskPlanner: transportTestPlanner,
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
    taskPlanner: transportTestPlanner,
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

test('starts project creation with a fresh DSH history and retains the source project and model', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nos-project-isolation-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`
    require('node:fs').appendFileSync('prompt-scopes.jsonl', JSON.stringify({ ...frame.params, task: JSON.parse(process.env.NARRATIVEOS_TASK_CONTROL_JSON), effort: process.env.DSH_REASONING_EFFORT }) + String.fromCharCode(10));
    if (frame.params.contentBlocks[0].text === '创建一个全新项目') {
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'create', name: 'mcp__narrativeos__project_create_fixture', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'create' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'created' }] }] } } } });
    }
    if (frame.params.contentBlocks[0].text === '创建一个全新项目') {
      setTimeout(() => {
        notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'new-project-web', name: 'web_search', arguments: '{"queries":["ferry"]}' } } });
        notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'new-project-web' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'ferry evidence' }] }] } } } });
        notify('session.status', { sessionId, status: 'idle' });
      }, 100);
    } else notify('session.status', { sessionId, status: 'idle' });
  `),
  );
  const base = toolBindingProvider();
  const issue = vi.fn(
    (
      projectId: string | null,
      selection?: RuntimeModelSelection,
      creation?: { onProjectCreated: (project: RuntimeCreatedProject) => void },
    ) => {
      void projectId;
      void selection;
      void creation;
      return base.issue();
    },
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'test-key' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: root,
    toolBindingProvider: { ...base, issue },
    workspaceRoot: root,
  });
  const events: RuntimeEvent[] = [];
  runtime.onEvent((event) => events.push(event));
  const waitDone = async (runId: string) =>
    vi.waitFor(() =>
      expect(events).toContainEqual(expect.objectContaining({ type: 'run.completed', runId })),
    );
  try {
    const source = runtime.startSession('old-project', PROJECT_ID);
    const selection = await runtime.selectModel(source, {
      provider: 'deepseek-official',
      modelId: 'deepseek-v4-flash',
      reasoningEffort: 'high',
    });
    await waitDone((await runtime.sendMessage(source, '旧项目的专属信息')).runId);
    const creationText = '创建一个全新项目';
    const result = await runtime.sendMessage(source, creationText);
    const target = result.sessionId!;
    expect(target).not.toBe(source);
    expect(issue.mock.calls[1]?.[0]).toBeNull();
    expect(issue.mock.calls[1]?.[1]).toEqual(selection);
    issue.mock.calls[1]?.[2]?.onProjectCreated({
      createdAt: '2026-09-12T00:00:00.000Z',
      formatVersion: 1,
      name: '新项目',
      projectId: '22222222-2222-4222-8222-222222222222',
      status: 'active',
    });
    await waitDone(result.runId);
    await waitDone((await runtime.sendMessage(source, '继续查看旧项目')).runId);
    expect(issue.mock.calls[2]?.[0]).toBe(PROJECT_ID);
    const prompts = (await readFile(join(root, 'prompt-scopes.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(prompts.map((prompt) => prompt.sessionId)).toEqual([source, target, source]);
    expect(prompts[1].contentBlocks).toEqual([{ type: 'text', text: creationText }]);
    expect(prompts[1].task.originalRequest).toBe(creationText);
    const savedTask = JSON.parse(
      await readFile(join(root, 'tasks-v1', target, 'current.json'), 'utf8'),
    );
    expect(savedTask.creativeContext.research[0].result).toContain('ferry evidence');
    expect(savedTask).toMatchObject({
      sessionId: target,
      userMessage: creationText,
      authorizationSource: creationText,
      intent: { continuesPrevious: false },
    });
    expect(JSON.stringify(prompts[1])).not.toContain('旧项目的专属信息');
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('asks planner-required story questions before launching the main Agent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nos-runtime-host-question-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`notify('session.status', { sessionId, status: 'running' });`),
  );
  const projectTools = toolBindingProvider();
  const questions: RuntimeQuestionItem[] = [
    {
      id: 'father_absence_reason',
      question: '父亲多年缺席的原因，你倾向哪一种？',
      options: [{ label: '外出务工谋生' }, { label: '离异后各自生活' }],
    },
  ];
  const runtime = new DshRuntimeAdapter({
    taskPlanner: {
      async plan({ text }) {
        return {
          objective: '完成人物设计',
          mode: 'edit' as const,
          deliverable: 'characters' as const,
          writeDomains: ['characters' as const],
          authorizationQuote: text,
          continuesPrevious: false,
          constraints: [],
          requiredQuestions: questions,
        };
      },
    },
    credentialResolver: { resolve: async () => 'test-key' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: root,
    toolBindingProvider: projectTools,
    workspaceRoot: root,
  });
  const events: RuntimeEvent[] = [];
  runtime.onEvent((event) => events.push(event));
  const sessionId = runtime.startSession('host-story-question', PROJECT_ID);
  try {
    const sending = runtime.sendMessage(sessionId, '把人物设计一下');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({ type: 'user.question.requested', questions }),
      ),
    );
    expect(projectTools.issue).not.toHaveBeenCalled();
    const questionEvent = events.find(
      (event) => event.type === 'user.question.requested',
    ) as Extract<RuntimeEvent, { type: 'user.question.requested' }>;
    await runtime.answerQuestion(sessionId, questionEvent.requestId, {
      answers: [{ id: 'father_absence_reason', selected: ['外出务工谋生'] }],
    });
    const accepted = await sending;

    expect(accepted.runId).toBe(questionEvent.runId);
    expect(projectTools.issue).toHaveBeenCalledOnce();
    await expect(
      readFile(join(root, 'tasks-v1', sessionId, 'current.json'), 'utf8').then(JSON.parse),
    ).resolves.toMatchObject({
      runId: accepted.runId,
      confirmedDecisions: [
        {
          id: 'father_absence_reason',
          question: '父亲多年缺席的原因，你倾向哪一种？',
          answer: '外出务工谋生',
        },
      ],
    });
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('forwards a DSH story question to the UI and persists the answer on the same task', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nos-runtime-user-question-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`
    notify('session.status', { sessionId, status: 'running' });
  `),
  );
  const base = toolBindingProvider();
  let notifyQuestion:
    | ((request: { requestId: string; questions: readonly RuntimeQuestionItem[] }) => void)
    | undefined;
  const answerQuestion = vi.fn(() => [
    { id: 'ending', question: '父女最后怎样？', answer: '克制和解' },
  ]);
  const unsubscribe = vi.fn();
  const issue = vi.fn(() => ({
    ...base.issue(),
    answerQuestion,
    onQuestion: (
      listener: (request: { requestId: string; questions: readonly RuntimeQuestionItem[] }) => void,
    ) => {
      notifyQuestion = listener;
      return unsubscribe;
    },
  }));
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'test-key' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: root,
    toolBindingProvider: { ...base, issue },
    workspaceRoot: root,
  });
  const events: RuntimeEvent[] = [];
  runtime.onEvent((event) => events.push(event));
  const sessionId = runtime.startSession('story-question', PROJECT_ID);
  try {
    const accepted = await runtime.sendMessage(sessionId, '创建故事');
    const requestId = '492c5c73-b10c-4492-94b6-6b0b0b3704c6';
    const questions: RuntimeQuestionItem[] = [
      {
        id: 'ending',
        question: '父女最后怎样？',
        options: [{ label: '克制和解' }, { label: '彻底决裂' }],
      },
    ];
    expect(notifyQuestion).toBeTypeOf('function');
    notifyQuestion?.({ requestId, questions });
    expect(events).toContainEqual({
      type: 'user.question.requested',
      sessionId,
      runId: accepted.runId,
      requestId,
      questions,
    });

    const answer = { answers: [{ id: 'ending', selected: ['克制和解'] }] };
    await runtime.answerQuestion(sessionId, requestId, answer);
    expect(answerQuestion).toHaveBeenCalledWith(requestId, answer);
    await expect(
      readFile(join(root, 'tasks-v1', sessionId, 'current.json'), 'utf8').then(JSON.parse),
    ).resolves.toMatchObject({
      runId: accepted.runId,
      confirmedDecisions: [{ id: 'ending', question: '父女最后怎样？', answer: '克制和解' }],
    });
  } finally {
    await runtime.close();
    expect(unsubscribe).toHaveBeenCalledOnce();
    await rm(root, { force: true, recursive: true });
  }
});

test.each([
  { editing: false, text: '帮我创建一个项目' },
  { editing: true, text: '把项目改名为雾城来信' },
  { editing: true, text: '我们做微短剧的，不需要集，10分钟就可以了，就做一集' },
])('accepts a project metadata write without a story skill: $text', async ({ editing, text }) => {
  const root = await mkdtemp(join(tmpdir(), 'nos-runtime-project-create-'));
  const source = structuredRuntimeSource(`
    notify('session.status', { sessionId, status: 'running' });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'create', name: 'mcp__narrativeos__project_${editing ? 'update_settings' : 'create'}_fixture', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'create' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '项目已创建' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '已创建雾城来信项目。' }] } } } });
    notify('session.status', { sessionId, status: 'idle' });
  `);
  const { executable, resources } = await installFakeDshRuntime(root, 'cordis.yml', source);
  const base = toolBindingProvider();
  const issue = vi.fn(
    (
      projectId: string | null,
      selection?: RuntimeModelSelection,
      creation?: {
        idempotencyKey: string;
        onProjectCreated: (project: RuntimeCreatedProject) => void;
        onProjectUpdated?: (project: RuntimeCreatedProject) => void;
      },
    ) => {
      void projectId;
      void selection;
      void creation;
      return base.issue();
    },
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'test-key' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: { ...base, issue },
    workspaceRoot: root,
  });
  try {
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const sessionId = runtime.startSession('story-project-create', editing ? PROJECT_ID : null);
    const first = await runtime.sendMessage(sessionId, text);
    const createdSessionId = first.sessionId ?? sessionId;
    if (!editing) {
      expect(createdSessionId).not.toBe(sessionId);
      expect(events).toContainEqual({
        type: 'session.isolated',
        sessionId: createdSessionId,
        sourceSessionId: sessionId,
        runId: first.runId,
      });
      expect(issue.mock.calls[0]?.[0]).toBeNull();
    }
    const creation = issue.mock.calls[0]?.[2];
    expect(creation?.idempotencyKey).toBe(first.runId);
    (editing ? creation?.onProjectUpdated : creation?.onProjectCreated)?.({
      createdAt: '2026-09-05T00:00:00.000Z',
      formatVersion: 1,
      name: '雾城来信',
      projectId: PROJECT_ID,
      status: 'active',
    });
    expect(base.beginTurn).toHaveBeenLastCalledWith({
      allowWrites: true,
      ...(editing ? { allowProjectUpdate: true } : { allowProjectCreation: true }),
    });
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({ type: 'run.completed', runId: first.runId }),
      ),
    );
    expect(events.filter((event) => event.type === 'tool.started')).toHaveLength(1);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: editing ? 'project.updated' : 'project.created',
        sessionId: createdSessionId,
        project: expect.objectContaining({ projectId: PROJECT_ID }),
      }),
    );
    await runtime.sendMessage(createdSessionId, '查看项目');
    expect(issue.mock.calls[1]?.[0]).toBe(PROJECT_ID);
    expect(base.beginTurn).toHaveBeenLastCalledWith({ allowWrites: false });
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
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
    taskPlanner: transportTestPlanner,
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

    expect(projectTools.beginTurn).toHaveBeenCalledTimes(2);
    expect(projectTools.activateSkill).not.toHaveBeenCalled();

    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: '内部推演', type: 'reasoning.delta' }),
        expect.objectContaining({ text: 'openai/gpt-test:xhigh:scoped', type: 'message.updated' }),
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
      undefined,
      'story-events',
    );
  } finally {
    await runtime.close();
    expect(releaseToolBinding).toHaveBeenCalledTimes(2);
    await rm(root, { force: true, recursive: true });
  }
});

test('reconnects the visible chat tool binding before every user turn', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-turn-tool-scope-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    fakeRuntimeSource,
  );
  const releaseToolBinding = vi.fn();
  const projectTools = toolBindingProvider(releaseToolBinding);
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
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
    const sessionId = runtime.startSession('story-turn-tool-scope', PROJECT_ID);
    let completedTurns = 0;
    let resolveCompleted: (() => void) | undefined;
    runtime.onEvent((event) => {
      if (event.type !== 'run.completed') return;
      completedTurns += 1;
      resolveCompleted?.();
    });
    const sendAndWait = async (message: string) => {
      const completed = new Promise<void>((resolve) => {
        resolveCompleted = resolve;
      });
      await runtime.sendMessage(sessionId, message);
      await completed;
    };

    await sendAndWait('第一轮');
    await sendAndWait('第二轮');

    expect(completedTurns).toBe(2);
    expect(projectTools.issue).toHaveBeenCalledTimes(2);
    expect(projectTools.beginTurn).toHaveBeenCalledTimes(2);
    expect(releaseToolBinding).toHaveBeenCalledTimes(1);
  } finally {
    await runtime.close();
    expect(releaseToolBinding).toHaveBeenCalledTimes(2);
    await rm(root, { force: true, recursive: true });
  }
});

test('streams partial prose before completion, including the reply after a tool call', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-live-stream-'));
  const source = structuredRuntimeSource(`
    const chunk = (text) => notify('session.event', { sessionId, event: { type: 'assistant/chunk', data: { chunk: { type: 'text-delta', text } } } });
    const message = (text) => notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } } });
    chunk('<thi');
    chunk('nk>内部分析，不属于正文</think>你好');
    setTimeout(() => {
      chunk('！');
      message('<think>内部分析，不属于正文</think>你好！');
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'read', name: 'project.get_settings', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'read' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{}' }] }] } } } });
      chunk('欢迎');
      setTimeout(() => {
        chunk('回来。 Hello');
        setTimeout(() => {
          chunk(' world！');
          message('欢迎回来。 Hello world！');
          notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
        }, 80);
      }, 80);
    }, 80);
  `);
  const { executable, resources } = await installFakeDshRuntime(root, 'cordis.yml', source);
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const sessionId = runtime.startSession('story-live-stream', PROJECT_ID);
    await runtime.sendMessage(sessionId, '你好');
    await vi.waitFor(() =>
      expect(events.some((event) => event.type === 'run.completed')).toBe(true),
    );
    const updates = events.filter((event) => event.type === 'message.updated');
    expect(updates.map((event) => event.text)).toEqual([
      '你好',
      '你好！',
      '欢迎',
      '欢迎回来。 Hello',
      '欢迎回来。 Hello world！',
    ]);
    expect(updates[0]?.messageId).toBe(updates[1]?.messageId);
    expect(updates[2]?.messageId).not.toBe(updates[0]?.messageId);
    expect(new Set(updates.slice(2).map((event) => event.messageId)).size).toBe(1);
    const firstCompletion = events.findIndex((event) => event.type === 'message.completed');
    expect(events.indexOf(updates[0]!)).toBeLessThan(firstCompletion);
    const toolResult = events.findIndex((event) => event.type === 'tool.completed');
    expect(events.indexOf(updates[2]!)).toBeGreaterThan(toolResult);
    const lastCompletion = events.findLastIndex((event) => event.type === 'message.completed');
    expect(events.indexOf(updates[3]!)).toBeLessThan(lastCompletion);
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('completes a visible chat from turn/end when the runtime omits idle status', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-turn-end-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    turnEndWithoutIdleRuntimeSource.replaceAll(
      '保存完成。',
      '保存完成。参考：[官方资料](https://example.org/article?id=1)。',
    ),
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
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
      expect.objectContaining({
        text: '保存完成。参考：[官方资料](https://example.org/article?id=1)。',
        type: 'message.completed',
      }),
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

test('keeps a visible chat active across a transient idle during dynamic skill activation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-transient-idle-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    transientIdleDuringSkillActivationRuntimeSource,
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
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
    const sessionId = runtime.startSession('story-transient-idle', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));

    const accepted = await runtime.sendMessage(sessionId, '创建故事');
    await vi.waitFor(() => {
      expect(events).toContainEqual(
        expect.objectContaining({ runId: accepted.runId, text: '正式故事已保存。' }),
      );
      expect(events).toContainEqual(
        expect.objectContaining({ runId: accepted.runId, type: 'run.completed' }),
      );
    });

    const completionIndex = events.findIndex(
      (event) => event.type === 'run.completed' && event.runId === accepted.runId,
    );
    const messageIndex = events.findIndex(
      (event) =>
        event.type === 'message.completed' &&
        event.runId === accepted.runId &&
        event.text === '正式故事已保存。',
    );
    expect(messageIndex).toBeGreaterThan(-1);
    expect(completionIndex).toBeGreaterThan(messageIndex);
    expect(events).toContainEqual(
      expect.objectContaining({ callId: 'story-write', type: 'tool.completed' }),
    );
    expect(events).not.toContainEqual(
      expect.objectContaining({
        runId: accepted.runId,
        text: '我正在整理修改范围。',
        type: 'message.completed',
      }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('reports an incomplete turn when the child stops without a real save', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-write-gate-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    missingVisibleWriteThenCorrectionRuntimeSource,
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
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
    const sessionId = runtime.startSession('story-write-gate', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));

    const accepted = await runtime.sendMessage(sessionId, '请修正第7集故事线并保存。');
    await vi.waitFor(() => {
      expect(events).toContainEqual(
        expect.objectContaining({ runId: accepted.runId, type: 'run.failed' }),
      );
    });

    expect(events).not.toContainEqual(
      expect.objectContaining({
        text: '已经保存，但其实没有写入。',
        type: expect.stringMatching(/^message\.(completed|updated)$/u),
      }),
    );
    expect(events).not.toContainEqual(
      expect.objectContaining({
        text: '第7集已真正保存。',
        type: expect.stringMatching(/^message\.(completed|updated)$/u),
      }),
    );
    expect(events).not.toContainEqual(
      expect.objectContaining({
        callId: 'storyline-revise',
        failed: false,
        type: 'tool.completed',
      }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('reports exhausted internal screenplay repair without accepting or retrying', async () => {
  const toolName = narrativeCallableToolName('screenplay.develop');
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-screenplay-repair-exhausted-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'production', name: '${toolName}', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'production' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"automaticRepairStopped":true,"episodeAccepted":false,"repairAttempts":1,"nextRequiredAction":"剧本已保存，内部返修后仍有待解决问题。"}' }] }] } } } });
      notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '不应显示的成功宣称。' }] } } } });
      notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
      notify('session.status', { sessionId, status: 'idle' });
    `),
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: {
      async plan({ text }) {
        return {
          objective: text,
          mode: 'edit',
          deliverable: 'screenplay',
          writeDomains: ['screenplay'],
          authorizationQuote: text,
          continuesPrevious: false,
          constraints: [],
        };
      },
    },
    credentialResolver: { resolve: async () => 'test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('production-completion', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(sessionId, '请优化第1集剧本');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({
          type: 'run.failed',
          runId: accepted.runId,
          message: expect.stringContaining('内部返修后仍有待解决问题'),
        }),
      ),
    );
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.completed' }));
    expect(events.filter((event) => event.type === 'tool.started')).toHaveLength(1);
    expect(events).not.toContainEqual(
      expect.objectContaining({
        type: 'message.completed',
        text: '不应显示的成功宣称。',
      }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test.each([
  ['directing.start_scene_design', null],
  ['storyboard.start_scene_shots', null],
  ['storyboard.start_scene_board', null],
  ['directing.start_scene_design', 'directing.get_scene'],
  ['storyboard.start_scene_shots', 'storyboard.get_shot_candidate'],
  ['storyboard.start_scene_board', 'storyboard.get_panel_candidate'],
])('stops on the current failed candidate receipt from %s via %s', async (name, query) => {
  const toolName = narrativeCallableToolName(query ?? name!);
  const startName = narrativeCallableToolName(name!);
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-candidate-failure-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`
      ${
        query
          ? `
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'dispatch', name: '${startName}', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'dispatch' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"status":"running","candidate":null,"waitExpired":true,"scene":{"episodeNumber":1,"sceneNumber":1}}' }] }] } } } });
      `
          : ''
      }
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'production', name: '${toolName}', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'production' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"status":"failed","candidate":null,"scene":{"episodeNumber":1,"sceneNumber":1},"issueCode":"SHOT_SEMANTIC_REVIEW_FAILED","candidateGenerationFailure":{"code":"SHOT_SEMANTIC_REVIEW_FAILED","message":"第2镜动作提前，本次未交付新候选。"}}' }] }] } } } });
      notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '不应显示的成功宣称。' }] } } } });
      notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
      notify('session.status', { sessionId, status: 'idle' });
    `),
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: {
      async plan({ text }) {
        return {
          objective: text,
          mode: 'edit',
          deliverable: 'production',
          writeDomains: ['production'],
          authorizationQuote: text,
          continuesPrevious: false,
          constraints: [],
        };
      },
    },
    credentialResolver: { resolve: async () => 'test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('production-completion', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(sessionId, '请生成第一场文字分镜候选');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({
          type: 'run.failed',
          runId: accepted.runId,
          message: '第2镜动作提前，本次未交付新候选。',
        }),
      ),
    );
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.completed' }));
    expect(events.filter((event) => event.type === 'tool.started')).toHaveLength(query ? 2 : 1);
    expect(events).not.toContainEqual(
      expect.objectContaining({
        type: 'message.completed',
        text: '不应显示的成功宣称。',
      }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test.each(['history', 'different-scene', 'different-stage'] as const)(
  'does not terminate a turn for a %s candidate failure',
  async (scope) => {
    const toolName = narrativeCallableToolName('storyboard.get_shot_candidate');
    const startName = narrativeCallableToolName(
      scope === 'different-stage' ? 'storyboard.start_scene_board' : 'storyboard.start_scene_shots',
    );
    const query = scope !== 'history';
    const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-candidate-failure-'));
    const { executable, resources } = await installFakeDshRuntime(
      root,
      'cordis.yml',
      structuredRuntimeSource(`
      ${
        query
          ? `
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'dispatch', name: '${startName}', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'dispatch' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"status":"running","candidate":null,"waitExpired":true,"scene":{"episodeNumber":1,"sceneNumber":${scope === 'different-scene' ? 2 : 1}}}' }] }] } } } });
      `
          : ''
      }
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'production', name: '${toolName}', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'production' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"status":"failed","candidate":null,"scene":{"episodeNumber":1,"sceneNumber":1},"issueCode":"SHOT_SEMANTIC_REVIEW_FAILED","candidateGenerationFailure":{"code":"SHOT_SEMANTIC_REVIEW_FAILED","message":"第2镜动作提前，本次未交付新候选。"}}' }] }] } } } });
      notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '已读取候选状态，正式作品保留。' }] } } } });
      notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
      notify('session.status', { sessionId, status: 'idle' });
    `),
    );
    const runtime = new DshRuntimeAdapter({
      taskPlanner: {
        async plan({ text }) {
          return {
            objective: text,
            mode: 'answer',
            authorizationQuote: '',
            deliverable: 'answer',
            writeDomains: [],
            continuesPrevious: false,
            constraints: [],
          };
        },
      },
      credentialResolver: { resolve: async () => 'test-only' },
      dataRoot: join(root, 'sessions'),
      environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
      modelConfigurationProvider: modelConfigurationProvider(),
      resourceRoot: resources,
      sourceRoot: join(root, 'source'),
      toolBindingProvider: toolBindingProvider(),
      workspaceRoot: root,
    });
    try {
      const sessionId = runtime.startSession('production-completion', PROJECT_ID);
      const events: RuntimeEvent[] = [];
      runtime.onEvent((event) => events.push(event));
      const accepted = await runtime.sendMessage(sessionId, '请看看已有候选的状态');
      await vi.waitFor(() =>
        expect(events).toContainEqual(
          expect.objectContaining({ type: 'run.completed', runId: accepted.runId }),
        ),
      );
      expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.failed' }));
      expect(events).toContainEqual(
        expect.objectContaining({
          type: 'message.completed',
          text: '已读取候选状态，正式作品保留。',
        }),
      );
    } finally {
      await runtime.close();
      await rm(root, { force: true, recursive: true });
    }
  },
);

test('stops on director prerequisite failure without accepting or continuing creation', async () => {
  const toolName = narrativeCallableToolName('director.prepare_shot_prompt');
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-director-prerequisite-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'production', name: '${toolName}', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'production' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: '{"code":"DEPENDENCY_ERROR","retryable":false,"message":"缺少正式首尾帧图片，未调用模型。"}' }] }] } } } });
      notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '不应显示的成功宣称。' }] } } } });
      notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
      notify('session.status', { sessionId, status: 'idle' });
    `),
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: {
      async plan({ text }) {
        return {
          objective: text,
          mode: 'edit',
          deliverable: 'production',
          writeDomains: ['production'],
          authorizationQuote: text,
          continuesPrevious: false,
          constraints: [],
        };
      },
    },
    credentialResolver: { resolve: async () => 'test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('production-completion', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(
      sessionId,
      '请为第1集第1场 SH001 准备视频提示词，缺条件就停止',
    );
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({
          type: 'run.failed',
          runId: accepted.runId,
          message: expect.stringContaining('缺少正式首尾帧图片'),
        }),
      ),
    );
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.completed' }));
    expect(events.filter((event) => event.type === 'tool.started')).toHaveLength(1);
    expect(events).not.toContainEqual(
      expect.objectContaining({
        type: 'message.completed',
        text: '不应显示的成功宣称。',
      }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('injects the host-read latest scene task so a status answer needs no model tool call', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-scene-status-context-'));
  const taskContext = JSON.stringify({
    status: 'blocked',
    currentStage: '镜头设计',
    progress: { completed: 1, total: 3 },
    issue: '自动修复三次后，机位要求仍未通过校验。',
    scene: { episodeNumber: 1, sceneNumber: 3, heading: '馆里的告密' },
  });
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`
      notify('session.status', { sessionId, status: 'running' });
      if (!process.env.DSH_SYSTEM_PROMPT.includes(${JSON.stringify(taskContext)})) throw new Error('latest scene task context missing');
      notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '第3场停在镜头设计阶段；自动修复三次后机位要求仍未通过，系统已停止并保留导演方案。' }] } } } });
      notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
      notify('session.status', { sessionId, status: 'idle' });
    `),
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: {
      async plan() {
        return {
          objective: '询问刚才那场文字制作的处理结果与当前状态',
          mode: 'answer',
          authorizationQuote: '',
          deliverable: 'answer',
          writeDomains: [],
          continuesPrevious: false,
          constraints: [],
        };
      },
    },
    credentialResolver: { resolve: async () => 'test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(() => {}, null, taskContext),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('scene-status-context', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(sessionId, '刚才那场怎么样了？');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({ type: 'run.completed', runId: accepted.runId }),
      ),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'message.completed',
        text: '第3场停在镜头设计阶段；自动修复三次后机位要求仍未通过，系统已停止并保留导演方案。',
      }),
    );
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'tool.started' }));
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('requires the exact current character image tool for a direct generation request', async () => {
  const toolName = narrativeCallableToolName('media_generation.generate_character_image');
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-character-image-completion-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`
      const taskControl = JSON.parse(process.env.NARRATIVEOS_TASK_CONTROL_JSON);
      if (taskControl.preferredCompletionTool !== '${toolName}') throw new Error('preferred character image tool missing');
      if (taskControl.requiredCurrentTool !== '${toolName}') throw new Error('required current character image tool missing');
      if (taskControl.maxModelSteps !== 8) throw new Error('character image step budget missing');
      if (JSON.stringify(taskControl.completionTools) !== JSON.stringify(['${toolName}'])) throw new Error('character image completion tools are not narrowed');
      notify('session.status', { sessionId, status: 'running' });
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'character-image', name: '${toolName}', arguments: '{"character":"陈穗","role":"人物三视图合图"}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'character-image' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"status":"queued"}' }] }] } } } });
      notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '陈穗的人物三视图已经开始生成。' }] } } } });
      notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
      notify('session.status', { sessionId, status: 'idle' });
    `),
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: {
      async plan({ text }) {
        return {
          objective: text,
          mode: 'edit',
          deliverable: 'media_generation',
          writeDomains: ['character_visual', 'media_generation'],
          authorizationQuote: text,
          continuesPrevious: false,
          constraints: [],
        };
      },
    },
    credentialResolver: { resolve: async () => 'test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('character-image-completion', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(sessionId, '给陈穗画一张人物三视图吧。');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({ type: 'run.completed', runId: accepted.runId }),
      ),
    );
    expect(events.filter((event) => event.type === 'tool.started')).toHaveLength(1);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'message.completed',
        text: '陈穗的人物三视图已经开始生成。',
      }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('recognizes a successful production task started through a truncated hashed tool name', async () => {
  const toolName = narrativeCallableToolName('storyboard.autonomously_remake_scene');
  expect(toolName).toBe('mcp__narrativeos__storyboard_autonomously_remake_sc_76434df9eb8b');
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-production-completion-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`
      const taskControl = JSON.parse(process.env.NARRATIVEOS_TASK_CONTROL_JSON);
      if (taskControl.preferredCompletionTool !== '${toolName}') throw new Error('preferred production tool missing');
      if (taskControl.productionStartingStage !== 'directing') throw new Error('production starting stage missing');
      if (JSON.stringify(taskControl.completionTools) !== JSON.stringify(['${toolName}'])) throw new Error('production completion tools are not narrowed');
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'production', name: '${toolName}', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'production' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"status":"running","currentStage":"directing"}' }] }] } } } });
      notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '文字制作任务已启动，正在设计导演方案。' }] } } } });
      notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
      notify('session.status', { sessionId, status: 'idle' });
    `),
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: {
      async plan({ text }) {
        return {
          objective: text,
          mode: 'edit',
          deliverable: 'production',
          writeDomains: ['production'],
          productionStartingStage: 'directing',
          authorizationQuote: text,
          continuesPrevious: false,
          constraints: [],
        };
      },
    },
    credentialResolver: { resolve: async () => 'test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('production-completion', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(sessionId, '请自动完成第1集第6场的文字分镜');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({ type: 'run.completed', runId: accepted.runId }),
      ),
    );
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.failed' }));
    expect(events.filter((event) => event.type === 'tool.started')).toHaveLength(1);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'message.completed',
        text: '文字制作任务已启动，正在设计导演方案。',
      }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('does not accept an unrelated production write for a requested scene remake', async () => {
  const wrongTool = narrativeCallableToolName('production_design.develop');
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-production-wrong-write-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    structuredRuntimeSource(`
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'wrong-production', name: '${wrongTool}', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'wrong-production' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"saved":true}' }] }] } } } });
      notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '场景已经重做完成。' }] } } } });
      notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
      notify('session.status', { sessionId, status: 'idle' });
    `),
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: {
      async plan({ text }) {
        return {
          objective: text,
          mode: 'edit',
          deliverable: 'production',
          writeDomains: ['production'],
          productionStartingStage: 'directing',
          authorizationQuote: text,
          continuesPrevious: false,
          constraints: [],
        };
      },
    },
    credentialResolver: { resolve: async () => 'test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('production-wrong-write', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(sessionId, '请从导演方案开始重做第2场');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({ runId: accepted.runId, type: 'run.failed' }),
      ),
    );
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.completed' }));
    expect(events).not.toContainEqual(
      expect.objectContaining({ type: 'message.completed', text: '场景已经重做完成。' }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('recovers from unknown historical tool names without spending the content retry budget', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-tool-recovery-'));
  const source = structuredRuntimeSource(`
    notify('session.status', { sessionId, status: 'running' });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'skill-character', name: 'skill', arguments: '{"name":"character-refinement"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'skill-character' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'loaded' }] }] } } } });
    for (const [i, name] of ['mcp__narrativeos__characters_revise_design_old', 'mcp__narrativeos__characters_add_character_wrong', 'mcp__narrativeos__characters_add_character_wrong'].entries()) {
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'old-' + i, name, arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'old-' + i }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'Error: unknown tool "' + name + '"' }] }] } } } });
    }
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'saved', name: 'mcp__narrativeos__characters_add_character_72a85f741faf', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'saved' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"characterCount":5}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
    notify('session.status', { sessionId, status: 'idle' });
  `);
  const { executable, resources } = await installFakeDshRuntime(root, 'cordis.yml', source);
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('tool-recovery', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(sessionId, '请添加一位功能性配角');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({ runId: accepted.runId, type: 'run.completed' }),
      ),
    );
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.failed' }));
    expect(
      events.filter((event) => event.type === 'tool.started' && event.callId === 'saved'),
    ).toHaveLength(1);
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('stops when a character tool reports that its own repair limit is exhausted', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-nonretryable-'));
  const source = structuredRuntimeSource(`
    notify('session.status', { sessionId, status: 'running' });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'skill-character', name: 'skill', arguments: '{"name":"character-refinement"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'skill-character' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'loaded' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'add-character', name: 'mcp__narrativeos__characters_add_character_fixture', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'add-character' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'Error: {"code":"CHARACTER_SAVE_RETRY_LIMIT_REACHED","message":"同一操作已连续失败两次","retryable":false}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
  `);
  const { executable, resources } = await installFakeDshRuntime(root, 'cordis.yml', source);
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('nonretryable', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(sessionId, '请添加一位功能性配角');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({
          runId: accepted.runId,
          type: 'run.failed',
          message: '同一操作已连续失败两次 已停止本次操作，此前成功保存的内容保留。',
        }),
      ),
    );
    expect(
      events.filter(
        (event) =>
          event.type === 'tool.started' && event.toolName.includes('characters_add_character'),
      ),
    ).toHaveLength(1);
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.completed' }));
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('stops a timed-out internal write without letting the main Agent retry it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-write-timeout-'));
  const source = structuredRuntimeSource(`
    notify('session.status', { sessionId, status: 'running' });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'timed-out-write', name: 'mcp__narrativeos__characters_add_character_fixture', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'timed-out-write' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'Error: {"code":"TIMEOUT","message":"内部创作超时，未保存","retryable":false}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
  `);
  const { executable, resources } = await installFakeDshRuntime(root, 'cordis.yml', source);
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('write-timeout', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(sessionId, '请添加一位功能性配角');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({
          runId: accepted.runId,
          type: 'run.failed',
          message: expect.stringContaining('模型在本轮时限内没有完成'),
        }),
      ),
    );
    expect(
      events.filter((event) => event.type === 'tool.started' && event.callId === 'timed-out-write'),
    ).toHaveLength(1);
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.completed' }));
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('corrects a non-retryable scope error inside the same user task', async () => {
  const toolName = narrativeCallableToolName('characters.develop');
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-correctable-nonretryable-'));
  const source = structuredRuntimeSource(`
    notify('session.status', { sessionId, status: 'running' });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'wrong-scope', name: '${toolName}', arguments: '{"character":"陈桂芳"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'wrong-scope' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'Error: {"code":"SCOPE_REQUIRED","message":"首次建立整套人物视觉无需人物或局部字段。","retryable":false}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'corrected-scope', name: '${toolName}', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'corrected-scope' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"characterCount":2}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '人物设定已经建立完成。' }] } } } });
    notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
    notify('session.status', { sessionId, status: 'idle' });
  `);
  const { executable, resources } = await installFakeDshRuntime(root, 'cordis.yml', source);
  const runtime = new DshRuntimeAdapter({
    taskPlanner: {
      async plan({ text }) {
        return {
          objective: text,
          mode: 'edit',
          deliverable: 'characters',
          writeDomains: ['characters'],
          authorizationQuote: text,
          continuesPrevious: false,
          constraints: [],
        };
      },
    },
    credentialResolver: { resolve: async () => 'test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('correctable-nonretryable', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const accepted = await runtime.sendMessage(sessionId, '帮我把人物设定做好。');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({ runId: accepted.runId, type: 'run.completed' }),
      ),
    );
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.failed' }));
    expect(events.filter((event) => event.type === 'tool.completed')).toHaveLength(2);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'message.completed', text: '人物设定已经建立完成。' }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('stops repeated failed writes and lets a short continuation inherit write access', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-write-continuation-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    failedCharacterWriteTwiceRuntimeSource,
  );
  const projectTools = toolBindingProvider();
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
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
    const sessionId = runtime.startSession('story-write-continuation', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));

    const first = await runtime.sendMessage(sessionId, 'npc也加一些，功能性的');
    expect(projectTools.beginTurn).toHaveBeenLastCalledWith({ allowWrites: true });
    await vi.waitFor(() => {
      expect(events).toContainEqual(
        expect.objectContaining({ runId: first.runId, type: 'run.failed' }),
      );
    });
    expect(
      events.filter((event) => event.type === 'tool.completed' && event.runId === first.runId),
    ).toHaveLength(4);

    await runtime.sendMessage(sessionId, '继续');
    expect(projectTools.beginTurn).toHaveBeenLastCalledWith({ allowWrites: true });
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test('bounds failed writes even when the model guesses new arguments and rereads between attempts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-changing-failed-write-'));
  const source = structuredRuntimeSource(`
    notify('session.status', { sessionId, status: 'running' });
    for (let i = 0; i < 4; i++) {
      const readId = 'read-' + i;
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: readId, name: 'mcp__narrativeos__media_generation_get_workspace_fixture', arguments: '{}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: readId }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{}' }] }] } } } });
      const callId = 'write-' + i;
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId, name: 'mcp__narrativeos__media_generation_save_preset_fixture', arguments: JSON.stringify({ expectedCurrentVersionId: 'guessed-' + i }) } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'CONFLICT: current preset changed' }] }] } } } });
    }
  `);
  const { executable, resources } = await installFakeDshRuntime(root, 'cordis.yml', source);
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'test-key' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('changing-failed-write', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    await runtime.sendMessage(sessionId, '请生成一张场景图');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({
          type: 'run.failed',
          message: expect.stringContaining('系统已自动修正并尝试 4 次'),
        }),
      ),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'run.failed',
        message: expect.stringContaining('正式数据在处理期间发生变化'),
      }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test.each(['repeated-save', 'plugin-abort'] as const)(
  'reports %s immediately but drains pending tools before starting a new turn',
  async (cause) => {
    const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-failed-drain-'));
    const source =
      cause === 'repeated-save'
        ? failedCharacterWriteTwiceRuntimeSource
        : structuredRuntimeSource(`
          notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'aborted', reason: { kind: 'hook', reason: 'narrativeos-repeated-identical-tool-failure' } } } } });
        `);
    const { executable, resources } = await installFakeDshRuntime(root, 'cordis.yml', source);
    let finishDrain!: () => void;
    const drain = new Promise<void>((resolve) => {
      finishDrain = resolve;
    });
    const cancel = vi.fn(() => drain);
    const base = toolBindingProvider();
    const issue = vi.fn(() => ({ ...base.issue(), cancel }));
    const runtime = new DshRuntimeAdapter({
      taskPlanner: transportTestPlanner,
      credentialResolver: { resolve: async () => 'test-key' },
      dataRoot: join(root, 'sessions'),
      environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
      modelConfigurationProvider: modelConfigurationProvider(),
      resourceRoot: resources,
      sourceRoot: join(root, 'source'),
      toolBindingProvider: { ...base, issue },
      workspaceRoot: root,
    });
    try {
      const sessionId = runtime.startSession('failed-drain', PROJECT_ID);
      const events: RuntimeEvent[] = [];
      runtime.onEvent((event) => events.push(event));
      const first = await runtime.sendMessage(sessionId, '请添加一位配角');
      await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
      expect(events).toContainEqual(
        expect.objectContaining({ runId: first.runId, type: 'run.failed' }),
      );
      const next = runtime.sendMessage(sessionId, '继续');
      expect(issue).toHaveBeenCalledOnce();
      finishDrain();
      await next;
      expect(events).toContainEqual(
        expect.objectContaining({ runId: first.runId, type: 'run.failed' }),
      );
      expect(issue).toHaveBeenCalledTimes(2);
      expect(
        events.filter((event) => event.type === 'run.failed' && event.runId === first.runId),
      ).toHaveLength(1);
    } finally {
      finishDrain();
      await runtime.close();
      await rm(root, { force: true, recursive: true });
    }
  },
);

test.each(['legacy', 'draft'])(
  'rejects a %s storyline revision that leaves exclusions or invented dates unresolved',
  async (mode) => {
    const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-storyline-constraint-gate-'));
    const { executable, resources } = await installFakeDshRuntime(
      root,
      'cordis.yml',
      mode === 'draft'
        ? flatStorylineRevisionRuntimeSource
        : incompleteStorylineRevisionRuntimeSource,
    );
    const runtime = new DshRuntimeAdapter({
      taskPlanner: transportTestPlanner,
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
      const sessionId = runtime.startSession('story-constraint-gate', PROJECT_ID);
      const events: RuntimeEvent[] = [];
      runtime.onEvent((event) => events.push(event));

      const accepted = await runtime.sendMessage(
        sessionId,
        '请修正第7集，不要让叶青、叶诚出场，修好后保存。',
      );
      await vi.waitFor(() => {
        expect(events).toContainEqual(
          expect.objectContaining({ runId: accepted.runId, type: 'run.failed' }),
        );
      });

      expect(events).not.toContainEqual(
        expect.objectContaining({ text: '只改了钩子，也声称全改完。', type: 'message.completed' }),
      );
      expect(events).not.toContainEqual(
        expect.objectContaining({
          text: '第7集的排除人物已全部清理并保存。',
          type: 'message.completed',
        }),
      );
      expect(events).not.toContainEqual(
        expect.objectContaining({ callId: 'storyline-full-revise', type: 'tool.completed' }),
      );
    } finally {
      await runtime.close();
      await rm(root, { force: true, recursive: true });
    }
  },
);

test('reports an incomplete task when its saved screenplay has not passed quality review', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-screenplay-gate-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    'cordis.yml',
    screenplayQualityCorrectionRuntimeSource,
  );
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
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
    const sessionId = runtime.startSession('story-screenplay-gate', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));

    const accepted = await runtime.sendMessage(sessionId, '请重写第7集剧本，保存并严格质检。');
    await vi.waitFor(() => {
      expect(events).toContainEqual(
        expect.objectContaining({ runId: accepted.runId, type: 'run.failed' }),
      );
    });

    expect(events).not.toContainEqual(
      expect.objectContaining({ text: '剧本已经通过。', type: 'message.completed' }),
    );
    expect(events).not.toContainEqual(
      expect.objectContaining({ text: '第7集剧本已保存并通过质检。', type: 'message.completed' }),
    );
    expect(events).not.toContainEqual(
      expect.objectContaining({ callId: 'quality-pass', failed: false, type: 'tool.completed' }),
    );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test.each([
  {
    name: 'capacity accepted',
    episodeAccepted: true,
    durationSupport: 'supported',
    timingReviewPending: false,
    repairRequired: false,
    completed: true,
  },
  {
    name: 'saved pending timing',
    episodeAccepted: false,
    durationSupport: 'uncertain',
    timingReviewPending: true,
    repairRequired: false,
    completed: true,
  },
  {
    name: 'content still insufficient',
    episodeAccepted: false,
    durationSupport: 'insufficient',
    timingReviewPending: false,
    repairRequired: true,
    completed: false,
  },
])('finishes the conversation honestly when $name', async (outcome) => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-duration-outcome-'));
  const receipt = JSON.stringify({
    acceptanceScope: 'literary_draft',
    episodeAccepted: outcome.episodeAccepted,
    timingReviewPending: outcome.timingReviewPending,
    repairRequired: outcome.repairRequired,
    editorial: { durationSupport: outcome.durationSupport },
  });
  const finalText = '正式初稿已保存，全片时长未实测。';
  const source = screenplayQualityCorrectionRuntimeSource
    .replace('{"episodeAccepted":false}', receipt)
    .replace('剧本已经通过。', finalText);
  const { executable, resources } = await installFakeDshRuntime(root, 'cordis.yml', source);
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: toolBindingProvider(),
    workspaceRoot: root,
  });
  try {
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const sessionId = runtime.startSession('story-duration-outcome', PROJECT_ID);
    const run = await runtime.sendMessage(sessionId, '请重写第7集剧本，保存并严格质检。');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({
          runId: run.runId,
          type: outcome.completed ? 'run.completed' : 'run.failed',
        }),
      ),
    );
    if (outcome.completed)
      expect(events).toContainEqual(
        expect.objectContaining({ type: 'message.completed', text: finalText }),
      );
    else
      expect(events).not.toContainEqual(
        expect.objectContaining({ type: 'message.completed', text: finalText }),
      );
  } finally {
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
});

test.each(['unsupported', 'unresponsive'] as const)(
  'recovers when chat cancellation is %s',
  async (behavior) => {
    const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-cancel-fallback-'));
    const { executable, resources } = await installFakeDshRuntime(
      root,
      'cordis.yml',
      behavior === 'unsupported'
        ? unsupportedChatCancelRuntimeSource
        : structuredRuntimeSource(
            `notify('session.status', { sessionId, status: 'running' });`,
            '',
            '',
          ).replace(
            "if (frame.method === 'shutdown') {",
            "if (frame.method === 'shutdown') { notify('runtime.closed', { message: 'stale shutdown notification' });",
          ),
    );
    const releaseToolBinding = vi.fn();
    const projectTools = toolBindingProvider(releaseToolBinding);
    const runtime = new DshRuntimeAdapter({
      taskPlanner: transportTestPlanner,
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
      const repeatedCancellation = runtime.cancel(sessionId);
      const restarted = runtime.sendMessage(sessionId, '重新开始');
      await expect(cancellation).resolves.toBeUndefined();
      await expect(repeatedCancellation).resolves.toBeUndefined();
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
  },
  10_000,
);

test('settles an unacknowledged prompt after accepted cancel, while draining saves before the next turn', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-cancel-pending-prompt-'));
  const source = structuredRuntimeSource(
    `notify('session.status', { sessionId, status: 'running' });`,
  ).replace(
    "send({ id: frame.id, jsonrpc: '2.0', result: { messageId: 'message-1' } });",
    "if (frame.params.contentBlocks[0].text !== '长任务') send({ id: frame.id, jsonrpc: '2.0', result: { messageId: 'message-1' } });",
  );
  const { executable, resources } = await installFakeDshRuntime(root, 'cordis.yml', source);
  let finishDrain!: () => void;
  const drain = new Promise<void>((resolve) => {
    finishDrain = resolve;
  });
  const release = vi.fn();
  const base = toolBindingProvider(release);
  const cancel = vi.fn(() => drain);
  const issue = vi.fn(() => ({ ...base.issue(), cancel }));
  const runtime = new DshRuntimeAdapter({
    taskPlanner: transportTestPlanner,
    credentialResolver: { resolve: async () => 'test-only' },
    dataRoot: join(root, 'sessions'),
    environment: { NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable, PATH: process.env.PATH },
    modelConfigurationProvider: modelConfigurationProvider(),
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: { ...base, issue },
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('pending-prompt-cancel', PROJECT_ID);
    const events: RuntimeEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const sending = runtime.sendMessage(sessionId, '长任务');
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({ type: 'session.status', status: 'running' }),
      ),
    );
    const cancellation = runtime.cancel(sessionId);
    const next = runtime.sendMessage(sessionId, '重新开始');
    const accepted = await sending;
    expect(accepted.messageId).toMatch(/^cancelled-/u);
    expect(cancel).toHaveBeenCalledOnce();
    expect(issue).toHaveBeenCalledOnce();
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.cancelled' }));
    finishDrain();
    await cancellation;
    await expect(next).resolves.toMatchObject({ messageId: 'message-1' });
    expect(events.filter((event) => event.type === 'run.cancelled')).toEqual([
      { type: 'run.cancelled', sessionId, runId: accepted.runId },
    ]);
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'run.failed' }));
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'runtime.closed' }));
    expect(issue).toHaveBeenCalledTimes(2);
  } finally {
    finishDrain();
    await runtime.close();
    await rm(root, { force: true, recursive: true });
  }
}, 10_000);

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
    taskPlanner: transportTestPlanner,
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
        taskPlanner: transportTestPlanner,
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
      expect.objectContaining({ text: 'openai/gpt-test:xhigh:scoped', type: 'message.updated' }),
    );
    expect(second.projectTools.issue).toHaveBeenCalledWith(
      PROJECT_ID,
      {
        modelId: 'gpt-test',
        provider: 'openai-main',
        reasoningEffort: 'xhigh',
      },
      undefined,
      sessionId,
    );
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

test.each([undefined, 'off', 'low', 'high'] as const)(
  'passes explicit structured reasoning %s to the actual child runtime',
  async (effort) => {
    const source = structuredRuntimeSource(`
    if (process.env.DSH_REASONING_EFFORT !== ${JSON.stringify(effort ?? 'off')}) throw new Error('Wrong reasoning effort');
    notify('session.status', { sessionId, status: 'running' });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'mcp__narrativeos__submit_candidate', arguments: JSON.stringify({ title: 'fixture output' }) } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
    notify('session.status', { sessionId, status: 'idle' });
  `);
    const fixture = await createStructuredAgentFixture(source);
    try {
      const request = structuredAgentRequest(
        '50000000-0000-4000-8000-000000000080',
        '50000000-0000-4000-8000-000000000081',
      );
      request.payload.model.reasoningEffort = effort;
      expect(await fixture.runtime.handleAgentRuntimeRequest(request)).toMatchObject({ ok: true });
    } finally {
      await fixture.close();
    }
  },
);

test('settles a structured terminal event even when the prompt RPC never acknowledges', async () => {
  const source = structuredRuntimeSource(`
    notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'aborted', reason: { kind: 'hook', reason: 'narrativeos-model-step-budget-exceeded' } } } } });
  `).replace("send({ id: frame.id, jsonrpc: '2.0', result: { messageId: 'message-1' } });", '');
  const fixture = await createStructuredAgentFixture(source);
  try {
    expect(
      await fixture.runtime.handleAgentRuntimeRequest(
        structuredAgentRequest(
          '50000000-0000-4000-8000-000000000086',
          '50000000-0000-4000-8000-000000000087',
        ),
      ),
    ).toMatchObject({ ok: false, error: { code: 'AGENT_MODEL_STEP_BUDGET_EXCEEDED' } });
  } finally {
    await fixture.close();
  }
}, 5000);

test('stops a truncated structured tool call immediately without accepting the streamed fragment', async () => {
  const source = structuredRuntimeSource(`
    notify('session.event', { sessionId, event: { type: 'assistant/chunk', data: { chunk: { type: 'block-end', block: { type: 'tool-call', name: 'mcp__narrativeos__submit_candidate', arguments: '{"title":' } } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/chunk', data: { chunk: { type: 'finish', reason: { kind: 'max-tokens' } } } } });
  `);
  const fixture = await createStructuredAgentFixture(source);
  try {
    expect(
      await fixture.runtime.handleAgentRuntimeRequest(
        structuredAgentRequest(
          '50000000-0000-4000-8000-000000000088',
          '50000000-0000-4000-8000-000000000089',
        ),
      ),
    ).toMatchObject({ ok: false, error: { code: 'AGENT_OUTPUT_LIMIT' } });
  } finally {
    await fixture.close();
  }
}, 5000);

test('accepts the gateway-validated merged output from the isolated repair tool', async () => {
  const source = structuredRuntimeSource(`
    const completionTools = JSON.parse(process.env.NARRATIVEOS_TASK_CONTROL_JSON).completionTools;
    if (!completionTools.includes('mcp__narrativeos__submit_output_field_repair')) throw new Error('Repair completion missing');
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'repair-1', name: 'mcp__narrativeos__submit_output_field_repair', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'repair-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
    notify('session.status', { sessionId, status: 'idle' });
  `);
  const fixture = await createStructuredAgentFixture(source);
  try {
    expect(
      await fixture.runtime.handleAgentRuntimeRequest(
        structuredAgentRequest(
          '50000000-0000-4000-8000-000000000084',
          '50000000-0000-4000-8000-000000000085',
        ),
      ),
    ).toMatchObject({
      ok: true,
      result: { stopReason: 'completed', output: { title: 'fixture output' } },
    });
  } finally {
    await fixture.close();
  }
});

test('rejects unsupported explicit structured reasoning before launching a child', async () => {
  const fixture = await createStructuredAgentFixture(reorderedOutputRuntimeSource);
  try {
    const request = structuredAgentRequest(
      '50000000-0000-4000-8000-000000000082',
      '50000000-0000-4000-8000-000000000083',
    );
    request.payload.model.reasoningEffort = 'xhigh';
    expect(await fixture.runtime.handleAgentRuntimeRequest(request)).toMatchObject({ ok: false });
    expect(fixture.projectTools.issueAgent).not.toHaveBeenCalled();
  } finally {
    await fixture.close();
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
    taskPlanner: transportTestPlanner,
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
    taskPlanner: transportTestPlanner,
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
    taskPlanner: transportTestPlanner,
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

test('does not fabricate a user prompt after missing structured output', async () => {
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
      ok: false,
      error: { code: 'AGENT_OUTPUT_MISSING' },
    });
  } finally {
    await fixture.close();
  }
});

test('does not accept a candidate that exists only after a fabricated prompt', async () => {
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
      ok: false,
      error: { code: 'AGENT_OUTPUT_MISSING' },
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

test('keeps provider credit failures actionable when the initial task planner cannot run', async () => {
  const fixture = await createStructuredAgentFixture(
    insufficientBalanceRuntimeSource,
    { planFromModel: true },
    null,
  );
  try {
    const events: RuntimeEvent[] = [];
    fixture.runtime.onEvent((event) => events.push(event));
    const sessionId = fixture.runtime.startSession('credit-planning', null);
    await expect(fixture.runtime.sendMessage(sessionId, '帮我创建一个项目')).rejects.toThrow(
      '当前模型服务余额不足，请充值或切换模型后重试。',
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'run.failed',
        message: '当前模型服务余额不足，请充值或切换模型后重试。',
      }),
    );
    expect(JSON.stringify(events)).not.toContain('无法确定当前任务');
    expect(JSON.stringify(events)).not.toContain('Insufficient Balance');
    expect(fixture.projectTools.issueAgent).toHaveBeenCalledTimes(1);
  } finally {
    await fixture.close();
  }
});

test('retains the model activation error code from the structured Agent', async () => {
  const fixture = await createStructuredAgentFixture(modelNotActivatedRuntimeSource, {}, null);
  try {
    const response = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000036',
        '50000000-0000-4000-8000-000000000037',
      ),
    );
    expect(response).toMatchObject({ error: { code: 'AI_MODEL_NOT_ACTIVATED' }, ok: false });
    expect(JSON.stringify(response)).not.toContain('The product is not activated');
  } finally {
    await fixture.close();
  }
});

test('shows the required account action when task planning meets an inactive model', async () => {
  const fixture = await createStructuredAgentFixture(
    modelNotActivatedRuntimeSource,
    { planFromModel: true },
    null,
  );
  try {
    const events: RuntimeEvent[] = [];
    fixture.runtime.onEvent((event) => events.push(event));
    const sessionId = fixture.runtime.startSession('activation-planning', null);
    const message = '当前模型尚未开通，请在模型服务控制台开通该模型，或切换已开通的模型。';
    await expect(fixture.runtime.sendMessage(sessionId, '帮我创建一个项目')).rejects.toThrow(
      message,
    );
    expect(events).toContainEqual(expect.objectContaining({ type: 'run.failed', message }));
    expect(JSON.stringify(events)).not.toContain('无法确定当前任务');
    expect(JSON.stringify(events)).not.toContain('The product is not activated');
    expect(fixture.projectTools.issueAgent).toHaveBeenCalledTimes(1);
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

test('reports a rejected structured output after in-turn recovery ends', async () => {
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
      ok: false,
      error: { code: 'AGENT_OUTPUT_REJECTED' },
    });
  } finally {
    await fixture.close();
  }
});

test('reports rejected output at turn end without waiting for another idle', async () => {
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
      ok: false,
      error: { code: 'AGENT_OUTPUT_REJECTED' },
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

test('sequential executions of one logical run do not reopen prior candidate history', async () => {
  const fixture = await createStructuredAgentFixture(
    structuredRuntimeSource(`
    require('node:fs').appendFileSync('execution-sessions.jsonl', JSON.stringify({ sessionId, prompt: frame.params }) + '\\n');
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{"title":"candidate"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
  `),
  );
  try {
    const request = structuredAgentRequest(
      '50000000-0000-4000-8000-000000000068',
      '50000000-0000-4000-8000-000000000069',
    );
    // Even reuse of a transport request ID must not reconnect to old history.
    for (let attempt = 0; attempt < 2; attempt += 1)
      expect(await fixture.runtime.handleAgentRuntimeRequest(request)).toMatchObject({ ok: true });
    const sessions = (await readFile(join(fixture.root, 'execution-sessions.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { sessionId: string });
    expect(sessions).toHaveLength(2);
    expect(new Set(sessions.map((row) => row.sessionId)).size).toBe(2);
    for (const row of sessions)
      expect(row.sessionId).toMatch(/^agent-50000000000040008000000000000068-[a-f0-9]{32}$/u);
  } finally {
    await fixture.close();
  }
});

test.each([undefined, 2] as const)(
  'bounds structured generation with default or explicit steps (%s)',
  async (limit) => {
    const fixture = await createStructuredAgentFixture(
      structuredRuntimeSource(`
    const config = JSON.parse(process.env.NARRATIVEOS_TASK_CONTROL_JSON);
    if (config.maxModelSteps !== ${limit ?? 3}) throw new Error('Structured launch lost its step budget.');
    for (let step = 1; step <= config.maxModelSteps; step++)
      notify('session.event', { sessionId, event: { type: 'step/start', data: { turn: 1, step } } });
    notify('session.event', { sessionId, event: { type: 'turn/end', data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'hook', reason: 'narrativeos-model-step-budget-exceeded' } } } } });
  `),
    );
    try {
      const request = structuredAgentRequest(
        '50000000-0000-4000-8000-000000000066',
        '50000000-0000-4000-8000-000000000067',
      );
      const response = await fixture.runtime.handleAgentRuntimeRequest({
        ...request,
        payload: { ...request.payload, ...(limit === undefined ? {} : { maxModelSteps: limit }) },
      });
      expect(response).toMatchObject({
        ok: false,
        error: { code: 'AGENT_MODEL_STEP_BUDGET_EXCEEDED' },
      });
    } finally {
      await fixture.close();
    }
  },
);

test('retains the latest schema failure when structured correction exhausts its budget', async () => {
  const failure = JSON.stringify({
    code: 'OUTPUT_SCHEMA_INVALID',
    issues: [{ path: '$/shots/0/camera/angleTechniqueIndex', message: 'must be integer' }],
    candidate: 'private candidate body',
  });
  const fixture = await createStructuredAgentFixture(
    structuredRuntimeSource(`
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'invalid-output', name: 'submit_candidate', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'invalid-output' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: ${JSON.stringify('Error: ' + failure)} }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'turn/end', data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'hook', reason: 'narrativeos-model-step-budget-exceeded' } } } } });
  `),
  );
  try {
    const result = await fixture.runtime.handleAgentRuntimeRequest(
      structuredAgentRequest(
        '50000000-0000-4000-8000-000000000070',
        '50000000-0000-4000-8000-000000000071',
      ),
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
        message: expect.stringContaining('$/shots/0/camera/angleTechniqueIndex: must be integer'),
      },
    });
    expect(JSON.stringify(result)).not.toContain('private candidate body');
  } finally {
    await fixture.close();
  }
});

test.each(['idle', 'budget-hook', 'budget-step'] as const)(
  'settles long validation failures through %s without throwing from notifications or timers',
  async (ending) => {
    const onAgentRuntimeFailure = vi.fn();
    const failure = JSON.stringify({
      code: 'OUTPUT_SCHEMA_INVALID',
      candidate: 'private candidate body',
      issues: Array.from({ length: 12 }, (_, index) => ({
        path: `$/checks/${index}/evidence/0/shotIndex`,
        message: 'must be number; authorization=secret-test-token ' + 'invalid index '.repeat(12),
      })),
    });
    const terminal =
      ending === 'idle'
        ? "notify('session.status', { sessionId, status: 'idle' });"
        : ending === 'budget-hook'
          ? "notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'aborted', reason: { kind: 'hook', reason: 'narrativeos-model-step-budget-exceeded' } } } } });"
          : "for (let step = 0; step < 4; step++) notify('session.event', { sessionId, event: { type: 'step/start', data: { step } } });";
    const fixture = await createStructuredAgentFixture(
      structuredRuntimeSource(`
        notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'invalid-output', name: 'submit_candidate', arguments: '{}' } } });
        notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'invalid-output' }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: ${JSON.stringify('Error: ' + failure)} }] }] } } } });
        ${terminal}
      `),
      { agentOutputGraceMilliseconds: 10, onAgentRuntimeFailure },
      null,
    );
    try {
      const result = await fixture.runtime.handleAgentRuntimeRequest(
        structuredAgentRequest(
          '50000000-0000-4000-8000-000000000070',
          '50000000-0000-4000-8000-000000000071',
        ),
      );
      expect(result).toMatchObject({
        ok: false,
        error: {
          code: ending === 'idle' ? 'AGENT_OUTPUT_REJECTED' : 'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
        },
      });
      if (result.ok) throw new Error('Rejected output must not be accepted.');
      expect(result.error.message.length).toBeLessThanOrEqual(300);
      expect(result.error.message).toContain('$/checks/0/evidence/0/shotIndex');
      expect(result.error.message).toContain('更多诊断见运行记录');
      expect(onAgentRuntimeFailure).toHaveBeenCalledTimes(1);
      const diagnostic = onAgentRuntimeFailure.mock.calls[0]?.[0];
      expect(diagnostic.phase).toBe('output-validation');
      expect(diagnostic.message.length).toBeGreaterThan(300);
      expect(JSON.stringify([result, diagnostic])).not.toContain('private candidate body');
      expect(JSON.stringify([result, diagnostic])).not.toContain('secret-test-token');
      expect(fixture.release).toHaveBeenCalledOnce();
    } finally {
      await fixture.close();
    }
  },
);

test.each(['visible', 'structured'] as const)(
  'observes each model step in %s runs without exposing model content',
  async (mode) => {
    const root = await mkdtemp(join(tmpdir(), 'nos-eval-step-'));
    const { executable, resources } = await installFakeDshRuntime(
      root,
      mode === 'visible' ? 'cordis.yml' : 'agent-runtime.yml',
      structuredRuntimeSource(`
    require('node:fs').writeFileSync('context-budget.json', process.env.NARRATIVEOS_DSH_CONTEXT_BUDGET_JSON);
    require('node:fs').writeFileSync('providers.json', process.env.NARRATIVEOS_DSH_PI_PROVIDERS_JSON);
    notify('session.event', { sessionId, event: { type: 'step/start', data: { turn: 1, step: 1 } } });
    notify('session.event', { sessionId, event: { type: 'step/start', data: { turn: 1, step: 2 } } });
    ${
      mode === 'structured'
        ? `
      notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'output-1', name: 'submit_candidate', arguments: '{"title":"off"}' } } });
      notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'output-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'accepted' }] }] } } } });
      notify('session.event', { sessionId, event: { type: 'step/start', data: { turn: 1, step: 3 } } });
    `
        : ''
    }
    notify('session.status', { sessionId, status: 'idle' });
  `),
    );
    const onModelStepStarted = vi.fn();
    const runtime = new DshRuntimeAdapter({
      taskPlanner: transportTestPlanner,
      onModelStepStarted,
      credentialResolver: { resolve: async () => 'test-only' },
      dataRoot: join(root, 'sessions'),
      environment: { PATH: process.env.PATH, NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: executable },
      modelConfigurationProvider: modelConfigurationProvider(),
      resourceRoot: resources,
      sourceRoot: root,
      workspaceRoot: root,
      toolBindingProvider: toolBindingProvider(),
    });
    try {
      if (mode === 'visible') await runtime.sendMessage(runtime.startSession('step-count'), '你好');
      else
        expect(
          await runtime.handleAgentRuntimeRequest(
            structuredAgentRequest(
              '50000000-0000-4000-8000-000000000016',
              '50000000-0000-4000-8000-000000000017',
            ),
          ),
        ).toMatchObject({ ok: true });
      // The structured runtime emits a late third step after accepting the
      // output. A completed execution must not spend another task's budget.
      const observedSteps = 2;
      await vi.waitFor(() => expect(onModelStepStarted).toHaveBeenCalledTimes(observedSteps));
      const budget = JSON.parse(await readFile(join(root, 'context-budget.json'), 'utf8'));
      expect(budget.summaryMaxTokens).toBe(mode === 'visible' ? 4096 : 8192);
      expect(budget.retainRatio).toBeLessThan(budget.thresholdRatio);
      const providers = JSON.parse(await readFile(join(root, 'providers.json'), 'utf8'));
      expect(Object.values(providers)[0]).toMatchObject(
        mode === 'visible' ? {} : { retryPolicy: { maxRetries: 1, mode: 'normal' } },
      );
      if (mode === 'visible') expect(Object.values(providers)[0]).not.toHaveProperty('retryPolicy');
      expect(onModelStepStarted.mock.calls).toEqual(
        Array.from({ length: observedSteps }, () => []),
      );
    } finally {
      await runtime.close();
      await rm(root, { force: true, recursive: true });
    }
  },
);

async function createStructuredAgentFixture(
  source: string,
  timing: {
    readonly agentOutputGraceMilliseconds?: number;
    readonly agentRunTimeoutMilliseconds?: number;
    readonly planFromModel?: boolean;
    readonly visible?: boolean;
    readonly onAgentRuntimeFailure?: (failure: {
      message: string;
      phase: string;
      runId: string;
    }) => void;
  } = {},
  agentOutput:
    | Readonly<Record<string, unknown>>
    | (() => Readonly<Record<string, unknown>> | undefined)
    | null = { title: 'fixture output' },
) {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-agent-state-'));
  const { executable, resources } = await installFakeDshRuntime(
    root,
    timing.visible ? 'cordis.yml' : 'agent-runtime.yml',
    source,
  );
  const release = vi.fn();
  const projectTools = toolBindingProvider(release, agentOutput);
  const { planFromModel, visible: _visible, ...runtimeTiming } = timing;
  void _visible;
  const runtime = new DshRuntimeAdapter({
    ...(planFromModel ? {} : { taskPlanner: transportTestPlanner }),
    ...runtimeTiming,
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
    release,
    root,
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

const modelNotActivatedRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'error', error: { message: '400: {"message":"The product is not activated, please confirm that you have activated products and try again after activation."}' } } } } });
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
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'skill-1', name: 'skill', arguments: '{"name":"character-refinement"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'skill-1' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'loaded' }] }] } } } });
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

const transientIdleDuringSkillActivationRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  notify('session.event', { sessionId, event: { type: 'assistant/chunk', data: { chunk: { type: 'reasoning-delta', text: '选择原创故事技能' } } } });
  notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '我正在整理修改范围。' }] } } } });
  notify('session.status', { sessionId, status: 'idle' });
  setTimeout(() => {
    notify('session.status', { sessionId, status: 'running' });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'story-write', name: 'story.develop', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'story-write' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'saved' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '正式故事已保存。' }] } } } });
    notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
  }, 20);
`);

const missingVisibleWriteThenCorrectionRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  if (promptCount === 1) {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'skill-storyline', name: 'skill', arguments: '{"name":"episode-storyline"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'skill-storyline' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'loaded' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/chunk', data: { chunk: { type: 'text-delta', text: '已经保存，但其实没有写入。' } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '已经保存，但其实没有写入。' }] } } } });
  } else {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'storyline-revise', name: 'mcp__narrativeos__storyline_revise_design_fixture', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'storyline-revise' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"version":4}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '第7集已真正保存。' }] } } } });
  }
  notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
`);

const failedCharacterWriteTwiceRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'skill-original', name: 'skill', arguments: '{"name":"original-series-development"}' } } });
  notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'skill-original' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'loaded' }] }] } } } });
  for (const callId of ['characters-write-1', 'characters-write-2', 'characters-write-3']) {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId, name: 'mcp__narrativeos__characters_add_character_fixture', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId }, content: [{ type: 'tool-result', isError: true, content: [{ type: 'text', text: 'episode states must be strictly increasing' }] }] } } } });
  }
  // No turn/end: the host stops three consecutive identical failed saves.
`);

const incompleteStorylineRevisionRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  if (promptCount === 1) {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'skill-storyline', name: 'skill', arguments: '{"name":"episode-storyline"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'skill-storyline' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'loaded' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'storyline-context', name: 'mcp__narrativeos__storyline_get_context_fixture', arguments: '{"focusEpisodeNumbers":[7]}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'storyline-context' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: JSON.stringify({
      characterDesign: { characters: [
        { characterKey: 'ye-qing', name: '叶青' },
        { characterKey: 'ye-cheng', name: '叶诚' },
      ] },
      revisionTargets: [{ episodeNumber: 7, events: [
        { eventKey: 'ep007-discovery', current: { eventKey: 'ep007-discovery', action: '叶青协助核对药包', outcome: '叶青完成查证', participants: [{ characterKey: 'ye-qing', role: 'source' }], knowledgeChange: { characterUpdates: [{ characterKey: 'ye-qing', learns: ['药包日期'] }] } } },
        { eventKey: 'ep007-choice', current: { eventKey: 'ep007-choice', action: '叶诚见证选择', outcome: '叶诚离开', participants: [{ characterKey: 'ye-cheng', role: 'witness' }], knowledgeChange: { characterUpdates: [{ characterKey: 'ye-cheng', learns: ['陌生签名'] }] }, episodeEndHook: '签名被撕去' } },
      ] }],
      storylineDesign: { events: [{ episodeNumber: 8, action: '医院记录显示领取日期为2014年9月30日' }] },
    }) }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'storyline-partial-revise', name: 'mcp__narrativeos__storyline_revise_design_fixture', arguments: JSON.stringify({ events: [
      { eventKey: 'ep007-discovery', updates: { action: '林晚秋查到领取日期为1999.04.12' } },
      { eventKey: 'ep007-choice', updates: { episodeEndHook: '露出陌生领取签名' } },
    ] }) } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'storyline-partial-revise' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"version":4}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '只改了钩子，也声称全改完。' }] } } } });
  } else {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'storyline-full-revise', name: 'mcp__narrativeos__storyline_revise_design_fixture', arguments: JSON.stringify({ events: [
      { eventKey: 'ep007-discovery', updates: { action: '林晚秋核对药包，确认领取日期为2014年9月30日', outcome: '林晚秋完成查证', participants: [{ characterKey: 'lin-wanqiu', role: 'actor' }], knowledgeChange: { characterUpdates: [{ characterKey: 'lin-wanqiu', learns: ['药包日期'] }] } } },
      { eventKey: 'ep007-choice', updates: { action: '林晚秋保存扫描件', outcome: '扫描件成为下一集线索', participants: [{ characterKey: 'lin-wanqiu', role: 'actor' }], knowledgeChange: { characterUpdates: [{ characterKey: 'lin-wanqiu', learns: ['陌生签名'] }] } } },
    ] }) } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'storyline-full-revise' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"version":5}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '第7集的排除人物已全部清理并保存。' }] } } } });
  }
  notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
`);

const flatStorylineRevisionRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  function tool(callId, name, input, output) {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId, name, arguments: JSON.stringify(input) } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: JSON.stringify(output) }] }] } } } });
  }
  if (promptCount === 1) {
    tool('skill-storyline', 'skill', { name: 'episode-storyline' }, { skillName: 'episode-storyline' });
    tool('storyline-context', 'storyline.get_context', { focusEpisodeNumbers: [7] }, {
      characterDesign: { characters: [{ characterKey: 'ye-qing', name: '叶青' }, { characterKey: 'ye-cheng', name: '叶诚' }] },
      revisionTargets: [{ episodeNumber: 7, events: [{ eventKey: 'removed-event', current: { eventKey: 'removed-event', action: '叶青见证查证', episodeNumber: 7 } }] }],
      storylineDesign: { events: [{ episodeNumber: 8, action: '记录日期为2014年9月30日' }] },
    });
    tool('storyline-partial-revise', 'storyline.commit_draft', { draftId: 'test-draft' }, { affectedEpisodeNumbers: [7], savedEvents: [{ eventKey: 'removed-event', episodeNumber: 7, action: '叶青查到1999.04.12' }] });
  } else {
    // The old event is deleted, not patched. Constraint tracking must replace the episode.
    tool('storyline-full-revise', 'storyline.commit_draft', { draftId: 'fixed-draft' }, { affectedEpisodeNumbers: [7], savedEvents: [{ eventKey: 'replacement-event', episodeNumber: 7, action: '林晚秋核对2014年9月30日的记录' }] });
  }
  notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: promptCount === 1 ? '只改了钩子，也声称全改完。' : '第7集的排除人物已全部清理并保存。' }] } } } });
  notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
`);

const screenplayQualityCorrectionRuntimeSource = structuredRuntimeSource(`
  notify('session.status', { sessionId, status: 'running' });
  if (promptCount === 1) {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'skill-screenplay', name: 'skill', arguments: '{"name":"screenplay-writing"}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'skill-screenplay' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: 'loaded' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'screenplay-save', name: 'mcp__narrativeos__screenplay_develop_fixture', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'screenplay-save' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"version":2}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'quality-fail', name: 'mcp__narrativeos__screenplay_check_quality_fixture', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'quality-fail' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"episodeAccepted":false}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '剧本已经通过。' }] } } } });
  } else {
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'screenplay-revise', name: 'mcp__narrativeos__screenplay_revise_episode_fixture', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'screenplay-revise' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"version":3}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'quality-pass', name: 'mcp__narrativeos__screenplay_check_quality_fixture', arguments: '{}' } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'quality-pass' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '{"episodeAccepted":true}' }] }] } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '第7集剧本已保存并通过质检。' }] } } } });
  }
  notify('session.event', { sessionId, event: { type: 'turn/end', data: { reason: { kind: 'completed' } } } });
`);

test.each([
  ['把项目改名为雾城', true],
  ['我们做微短剧的，不需要集，10分钟就可以了，就做一集', true],
  ['只做一集，十分钟就够了', true],
  ['不要多集，就做一部十分钟的短剧', true],
  ['每集90秒', true],
  ['总时长：十分钟', true],
  ['不要改名，每集时长改成120秒', true],
  ['目前是每集90秒', false],
  ['只做一集可以吗？', false],
  ['例如只做一集', false],
  ['不用修改项目，只是看看目前是不是10分钟', false],

  ['暂不修改项目名称', false],
  ['给主角改名', false],
  ['把平台换成哔哩哔哩', true],
  ['把内容要求改成保留祖母的视角', true],
  ['把名字改成雾城', true],
  ['每集时长改成120秒', true],
  ['把项目调整成8集', true],
  ['帮我修改项目简介可以吗？', true],
  ['清空内容禁区', true],
  ['他可以修改项目的基础信息吗？', false],
  ['支持修改项目吗？', false],
  ['不要修改项目名称', false],
  ['查看项目基础信息', false],
  ['修改主角的对白', false],
])('recognizes project settings intent: %s', (text, allowed) =>
  expect(requestsProjectSettingsUpdate(text)).toBe(allowed),
);
test('does not force a write for a project editing capability question', () => {
  expect(requestsFormalWrite('他可以修改项目的基础信息吗？')).toBe(false);
});

test('delivers current native web evidence to the active gateway before another tool can write', async () => {
  const fixture = await createStructuredAgentFixture(
    structuredRuntimeSource(`
    notify('session.event', { sessionId, event: { type: 'tool/call', data: { callId: 'web-now', name: 'web_search', arguments: JSON.stringify({ query: '渡口封航' }) } } });
    notify('session.event', { sessionId, event: { type: 'tool/result', data: { meta: { sources: [{ url: 'https://example.org/ferry' }], truncated: false }, message: { source: { kind: 'tool', callId: 'web-now' }, content: [{ type: 'tool-result', isError: false, content: [{ type: 'text', text: '封航条件已找到，需核读来源。' }] }] } } } });
    notify('session.status', { sessionId, status: 'idle' });
  `),
    { visible: true },
  );
  try {
    const { runId } = await fixture.runtime.sendMessage(
      fixture.runtime.startSession('evidence-now', PROJECT_ID),
      '这个渡口设定合理吗',
    );
    await vi.waitFor(() => expect(fixture.projectTools.setCreativeContext).toHaveBeenCalledOnce());
    const [receivedRun, context] = fixture.projectTools.setCreativeContext.mock.calls[0]!;
    expect(receivedRun).toBe(runId);
    expect(context.research[0]).toMatchObject({ tool: 'web_search', failed: false, runId });
    expect(context.research[0].input).toContain('渡口封航');
    expect(context.research[0].result).toContain('https://example.org/ferry');
  } finally {
    await fixture.close();
  }
});

test('a short continue after discussion cannot revive an older formal writing commission', async () => {
  const fixture = await createStructuredAgentFixture(
    structuredRuntimeSource(`
    notify('session.status', { sessionId, status: 'idle' });
  `),
    { visible: true },
  );
  try {
    const sessionId = fixture.runtime.startSession('continue-discussion', PROJECT_ID);
    const store = new RuntimeTaskStore(join(fixture.root, 'sessions'));
    const old = createTaskRecord(
      { text: '写好故事', projectId: PROJECT_ID },
      {
        objective: '保存故事',
        mode: 'edit',
        deliverable: 'story',
        writeDomains: ['story'],
        authorizationQuote: '写好故事',
        continuesPrevious: false,
        constraints: [],
      },
      sessionId,
      randomUUID(),
    );
    await store.save({ ...old, status: 'incomplete', updatedAt: '2026-09-18T01:00:00.000Z' });
    const discussion = createTaskRecord(
      { text: '先别写了，聊聊女儿为什么回来', projectId: PROJECT_ID },
      {
        objective: '探讨女儿动机',
        mode: 'answer',
        deliverable: 'answer',
        writeDomains: [],
        authorizationQuote: '',
        continuesPrevious: false,
        constraints: [],
      },
      sessionId,
      randomUUID(),
    );
    await store.save(discussion);
    await store.save({ ...discussion, status: 'completed', updatedAt: '2026-09-18T02:00:00.000Z' });
    await fixture.runtime.sendMessage(sessionId, '继续');
    expect(fixture.projectTools.beginTurn).toHaveBeenLastCalledWith({ allowWrites: false });
  } finally {
    await fixture.close();
  }
});

test('retains project isolation after model changes dispose the visible client', async () => {
  const fixture = await createStructuredAgentFixture(
    structuredRuntimeSource(`
    notify('session.status', { sessionId, status: 'idle' });
  `),
    { visible: true },
  );
  try {
    const events: RuntimeEvent[] = [];
    fixture.runtime.onEvent((event) => events.push(event));
    const sessionId = fixture.runtime.startSession('locked-project-context', PROJECT_ID);
    const { runId } = await fixture.runtime.sendMessage(sessionId, '先聊聊这个故事');
    await vi.waitFor(() =>
      expect(events).toContainEqual(expect.objectContaining({ type: 'run.completed', runId })),
    );
    await fixture.runtime.selectModel(sessionId, {
      provider: 'deepseek-official',
      modelId: 'deepseek-v4-flash',
      reasoningEffort: 'high',
    });
    expect(() => fixture.runtime.startSession(sessionId, randomUUID())).toThrow('不能切换');
  } finally {
    await fixture.close();
  }
});
