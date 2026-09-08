import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import type { AiProviderProfile, AiReasoningEffort } from '@narrativeos/contracts';
import { compilePiAiProviders, currentModelInputContext } from '../src/index.ts';
import { prepareBailianEvaluationProfile } from '../src/bailian-models.ts';
import { minimaxModelWireContract } from '../src/minimax-models.ts';
import { DshJsonRpcClient } from '../src/json-rpc-client.ts';

function profile(modelId: string): AiProviderProfile {
  return {
    id: 'bailian',
    displayName: '百炼测试',
    source: 'custom',
    protocol: 'openai-responses',
    baseUrl: 'https://test-workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    authentication: { kind: 'api-key', credentialRef: 'nos.credential.ai-provider.bailian' },
    maxImageBytes: 1024,
    requestTimeoutMs: 15000,
    models: [
      {
        id: modelId,
        name: modelId,
        description: '手工配置的模型',
        contextWindow: 262144,
        maxOutputTokens: 32768,
        input: ['text'],
        reasoningEfforts: ['off'],
      },
    ],
  };
}

test('describes the current configured image capability rather than inferring it from a model name', () => {
  const original = { ...profile('MiniMax-M3'), id: 'minimaxi', baseUrl: 'https://gateway.test/v1' };
  const selection = {
    provider: 'minimaxi',
    modelId: 'MiniMax-M3',
    reasoningEffort: 'off' as const,
  };
  expect(currentModelInputContext(original, selection)).toContain('"input":["text"]');
  const updated: AiProviderProfile = {
    ...original,
    models: original.models.map((model) => ({ ...model, input: ['text', 'image'] })),
  };
  expect(currentModelInputContext(updated, selection)).toContain('"input":["text","image"]');
  expect(compilePiAiProviders(updated, selection).minimaxi).toMatchObject({
    models: [expect.objectContaining({ input: ['text', 'image'] })],
  });
});

test('prepares verified evaluation capabilities without mutating stored profiles or guessing unrelated gateways', () => {
  const original = profile('ZHIPU/GLM-5.3-Flash');
  const before = JSON.stringify(original);
  const prepared = prepareBailianEvaluationProfile(original, original.models[0]!.id);
  expect(prepared).toMatchObject({
    protocol: 'openai-completions',
    authentication: original.authentication,
    models: [
      { contextWindow: 1048576, maxOutputTokens: 131072, reasoningEfforts: ['low', 'high', 'max'] },
    ],
  });
  expect(JSON.stringify(original)).toBe(before);
  const unrelated = { ...original, baseUrl: 'https://maas.aliyuncs.com.unrelated.test/v1' };
  expect(prepareBailianEvaluationProfile(unrelated, original.models[0]!.id)).toBe(unrelated);
  const minimax = profile('MiniMax/MiniMax-M3');
  expect(
    prepareBailianEvaluationProfile(minimax, minimax.models[0]!.id).models[0]?.maxOutputTokens,
  ).toBe(32768);
  expect(() =>
    compilePiAiProviders(
      { ...original, protocol: 'openai-completions' },
      {
        provider: original.id,
        modelId: original.models[0]!.id,
        reasoningEffort: 'off',
      },
    ),
  ).toThrow('不支持 off');
});

test('verified Qwen3.7 advertises real image input without changing unrelated models', () => {
  const original = profile('qwen3.7-plus');
  expect(prepareBailianEvaluationProfile(original, 'qwen3.7-plus').models[0]?.input).toEqual([
    'text',
    'image',
  ]);
  expect(
    Object.values(
      compilePiAiProviders(
        { ...original, protocol: 'openai-completions' },
        { provider: original.id, modelId: 'qwen3.7-plus', reasoningEffort: 'off' },
      ),
    )[0],
  ).toMatchObject({ models: [expect.objectContaining({ input: ['text', 'image'] })] });
  expect(original.models[0]?.input).toEqual(['text']);
});

const binary = resolve(
  `resources/dsh/bin/${process.platform}-${process.arch}/deepseek-harness-sdk-runtime-${process.platform === 'darwin' ? 'macos' : process.platform}-${process.arch}`,
);
const cases: [string, AiReasoningEffort, Record<string, unknown>, string?][] = [
  ['qwen3.7-plus', 'off', { enable_thinking: false }],
  ['qwen3.7-plus', 'high', { enable_thinking: true }],
  [
    'ZHIPU/GLM-5.3-Flash',
    'low',
    { thinking: { type: 'enabled', clear_thinking: false }, reasoning_effort: 'low' },
  ],
  [
    'ZHIPU/GLM-5.3-Flash',
    'max',
    { thinking: { type: 'enabled', clear_thinking: false }, reasoning_effort: 'max' },
  ],
  ['MiniMax/MiniMax-M3', 'off', { thinking: { type: 'disabled' } }],
  ['MiniMax/MiniMax-M3', 'high', {}],
  ['MiniMax-M3', 'off', { thinking: { type: 'disabled' } }],
  ['MiniMax-M3', 'medium', {}],
  ['MiniMax-M3', 'off', { thinking: { type: 'disabled' } }, 'agent-runtime.yml'],
];

test.skipIf(!existsSync(binary)).each(cases)(
  'the shipped DSH sends %s / %s with the provider dialect and preserves the tool round trip',
  async (modelId, effort, expected, configName = 'cordis.yml') => {
    const root = await mkdtemp(join(tmpdir(), 'nos-bailian-wire-'));
    const requests: Record<string, unknown>[] = [];
    const replayedReasoning: string[] = [];
    let ended = false;
    const compactionEvents: string[] = [];
    const server = createServer((request, response) => {
      void (async () => {
        let raw = '';
        for await (const chunk of request) raw += String(chunk);
        const body = JSON.parse(raw);
        if (request.url === '/mcp') {
          if (body.id === undefined) {
            response.writeHead(202).end();
            return;
          }
          const result =
            body.method === 'initialize'
              ? {
                  protocolVersion: '2025-06-18',
                  capabilities: { tools: {} },
                  serverInfo: { name: 'probe', version: '1' },
                }
              : body.method === 'tools/list'
                ? {
                    tools: [
                      {
                        name: 'probe',
                        description: 'Return a test marker.',
                        inputSchema: {
                          type: 'object',
                          properties: {},
                          additionalProperties: false,
                        },
                      },
                    ],
                  }
                : { content: [{ type: 'text', text: 'probe-result' }] };
          response
            .writeHead(200, { 'Content-Type': 'application/json' })
            .end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }));
          return;
        }
        requests.push(body);
        const first = requests.length === 1;
        const previous = body.messages.findLast(
          (message: { role: string }) => message.role === 'assistant',
        );
        if (previous?.reasoning_content) replayedReasoning.push(previous.reasoning_content);
        const deltas = first
          ? [
              {
                role: 'assistant',
                ...(effort === 'off' ? {} : { reasoning_content: 'synthetic-reasoning-marker' }),
                tool_calls: [
                  {
                    index: 0,
                    id: 'probe-call',
                    type: 'function',
                    function: { name: 'mcp__narrativeos__probe', arguments: '{}' },
                  },
                ],
              },
              {},
            ]
          : [{ role: 'assistant', content: '完成测试。' }, {}];
        response.writeHead(200, { 'Content-Type': 'text/event-stream' });
        for (const [index, delta] of deltas.entries())
          response.write(
            `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 0, model: modelId, choices: [{ index: 0, delta, finish_reason: index === 1 ? (first ? 'tool_calls' : 'stop') : null }] })}\n\n`,
          );
        response.end('data: [DONE]\n\n');
      })().catch(() => response.writeHead(500).end());
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing local test address');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const prepared: AiProviderProfile =
      modelId === 'MiniMax-M3'
        ? {
            ...profile(modelId),
            protocol: 'openai-completions',
            baseUrl: 'https://api.minimax.cn/v1',
            models: profile(modelId).models.map((model) => ({
              ...model,
              reasoningEfforts: ['off', 'medium', 'high'],
            })),
          }
        : prepareBailianEvaluationProfile(profile(modelId), modelId);
    const providers = compilePiAiProviders(prepared, {
      provider: prepared.id,
      modelId,
      reasoningEffort: effort,
    });
    const compiled = { ...providers, bailian: { ...providers.bailian, baseURL: `${baseUrl}/v1` } };
    const client = new DshJsonRpcClient(
      {
        command: binary,
        args: ['--profile', 'sdk-minimal', '--patch', resolve('resources/dsh', configName)],
        cwd: root,
        env: {
          PATH: process.env.PATH,
          DSH_CWD: root,
          DSH_HOME: root,
          DSH_DATA_ROOT: root,
          DSH_SESSION_ROOT: join(root, 'sessions'),
          DSH_SYSTEM_PROMPT: 'Complete the test using the available tool.',
          DSH_REASONING_EFFORT: effort,
          NARRATIVEOS_DSH_SKILL_ROOT: resolve('resources/dsh/skills'),
          NARRATIVEOS_KERNEL_TOOL_URL: `${baseUrl}/mcp`,
          NARRATIVEOS_KERNEL_TOOL_AUTHORIZATION: 'Bearer test-only',
          NARRATIVEOS_DSH_PROVIDER_API_KEY: 'test-only',
          NARRATIVEOS_DSH_PI_PROVIDERS_JSON: JSON.stringify(compiled),
          ...(configName === 'agent-runtime.yml'
            ? {
                // Even a threshold below the prompt size must not cause a
                // second-purpose LLM request in the bounded creation profile.
                NARRATIVEOS_DSH_CONTEXT_BUDGET_JSON: JSON.stringify({
                  thresholdRatio: 0.00001,
                  retainRatio: 0.000001,
                  summaryMaxTokens: 32,
                }),
              }
            : {}),
        },
      },
      (notification) => {
        const event = notification.params.event as { type?: string } | undefined;
        if (notification.method === 'session.event' && event?.type === 'turn/end') ended = true;
        if (event?.type?.startsWith('compaction/')) compactionEvents.push(event.type);
      },
    );
    try {
      await client.initialize({ cwd: root, provider: 'bailian', model: modelId });
      await client.prompt(
        configName === 'agent-runtime.yml'
          ? 'agent-50000000000040008000000000000068-50000000000040008000000000000069'
          : 'wire-test',
        '调用工具并返回结果。',
      );
      await vi.waitFor(() => expect(ended).toBe(true), { timeout: 15000 });
      expect(requests).toHaveLength(2);
      if (configName === 'agent-runtime.yml') expect(compactionEvents).toEqual([]);
      for (const request of requests) {
        expect(request).toMatchObject({
          model: modelId,
          stream: true,
          max_tokens: 32768,
          ...expected,
        });
        expect(request).not.toHaveProperty('max_completion_tokens');
        if (modelId !== 'ZHIPU/GLM-5.3-Flash')
          expect(request).not.toHaveProperty('reasoning_effort');
        if (modelId === 'MiniMax/MiniMax-M3' || modelId === 'MiniMax-M3') {
          expect(request).not.toHaveProperty('enable_thinking');
          if (effort !== 'off') expect(request).not.toHaveProperty('thinking');
        }
        expect((request.messages as { role: string }[])[0]?.role).toBe('system');
      }
      if (modelId === 'ZHIPU/GLM-5.3-Flash')
        expect(replayedReasoning).toEqual(['synthetic-reasoning-marker']);
      expect(JSON.stringify(requests[1])).toContain('probe-result');
    } finally {
      await client.close();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
      await rm(root, { recursive: true, force: true });
    }
  },
  30000,
);

test('applies native M3 thinking control only to its verified Chat Completions endpoint', () => {
  const native: AiProviderProfile = {
    ...profile('MiniMax-M3'),
    protocol: 'openai-completions',
    baseUrl: 'https://api.minimax.io/v1/',
  };
  for (const hostname of ['api.minimax.cn', 'api.minimaxi.com', 'api.minimax.io'])
    expect(
      minimaxModelWireContract(
        { ...native, baseUrl: `https://${hostname}/v1/` },
        'MiniMax-M3',
        'off',
      ),
    ).toMatchObject({
      compat: { thinkingFormat: 'deepseek', supportsReasoningEffort: false },
    });
  for (const baseUrl of [
    'https://api.minimax.io.unrelated.test/v1',
    'https://gateway.test/v1',
    'https://api.minimax.io/anthropic',
    'http://api.minimax.io/v1',
  ])
    expect(minimaxModelWireContract({ ...native, baseUrl }, 'MiniMax-M3', 'off')).toBeUndefined();
  expect(minimaxModelWireContract(native, 'MiniMax-M2.7', 'off')).toBeUndefined();
  expect(
    minimaxModelWireContract({ ...native, protocol: 'openai-responses' }, 'MiniMax-M3', 'off'),
  ).toBeUndefined();
});
