import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import type { RuntimeEvent } from '@narrativeos/runtime-contracts';

import { DshRuntimeAdapter } from '../src/index.ts';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

function toolBindingProvider(release = () => {}) {
  return {
    issue: vi.fn(() => ({
      authorization: 'Bearer test_capability_token_12345678901234567890',
      expiresAt: Date.now() + 60_000,
      release,
      url: 'http://127.0.0.1:43199/mcp',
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
      credentialRef: 'test.deepseek',
      credentialResolver: { resolve: async () => 'sk-test-only' },
      dataRoot: sessions,
      deepSeekBaseUrl: 'https://api.deepseek.com',
      environment: { PATH: process.env.PATH },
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
    credentialRef: 'test.deepseek',
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    deepSeekBaseUrl: 'https://api.deepseek.com',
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

test('switches the session model and projects DSH reasoning, tool, subagent, and workflow events', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-events-'));
  const resources = join(root, 'resources');
  await mkdir(resources, { recursive: true });
  await writeFile(join(resources, 'cordis.yml'), fakeRuntimeSource);
  const releaseToolBinding = vi.fn();
  const projectTools = toolBindingProvider(releaseToolBinding);
  const runtime = new DshRuntimeAdapter({
    credentialRef: 'test.deepseek',
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    deepSeekBaseUrl: 'https://api.deepseek.com',
    environment: {
      NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: process.execPath,
      PATH: process.env.PATH,
    },
    resourceRoot: resources,
    sourceRoot: join(root, 'source'),
    toolBindingProvider: projectTools,
    workspaceRoot: root,
  });
  try {
    const sessionId = runtime.startSession('story-events', PROJECT_ID);
    expect(runtime.listModels(sessionId).selection).toMatchObject({
      modelId: 'deepseek-v4-flash',
      reasoningEffort: 'high',
    });
    await runtime.selectModel(sessionId, {
      modelId: 'deepseek-v4-pro',
      provider: 'deepseek-official',
      reasoningEffort: 'max',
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

    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: '内部推演', type: 'reasoning.delta' }),
        expect.objectContaining({ text: 'deepseek-v4-pro:max:scoped', type: 'message.delta' }),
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
    expect(projectTools.issue).toHaveBeenCalledWith(PROJECT_ID);
  } finally {
    await runtime.close();
    expect(releaseToolBinding).toHaveBeenCalledTimes(2);
    await rm(root, { force: true, recursive: true });
  }
});

const fakeRuntimeSource = String.raw`
const readline = require('node:readline');
let model = '';
const send = (value) => process.stdout.write(JSON.stringify(value) + '\n');
const notify = (method, params) => send({ jsonrpc: '2.0', method, params });
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const frame = JSON.parse(line);
  if (frame.method === 'initialize') {
    model = frame.params.model;
    send({ id: frame.id, jsonrpc: '2.0', result: { serverInfo: { name: 'deepseek-harness-sdk-runtime' } } });
    return;
  }
  if (frame.method === 'session/prompt') {
    const sessionId = frame.params.sessionId;
    send({ id: frame.id, jsonrpc: '2.0', result: { messageId: 'message-1' } });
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
    notify('session.event', { sessionId, event: { type: 'assistant/chunk', data: { chunk: { type: 'text-delta', text: model + ':' + process.env.DSH_REASONING_EFFORT + scope } } } });
    notify('session.event', { sessionId, event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: model + ':' + process.env.DSH_REASONING_EFFORT + scope }] } } } });
    notify('session.status', { sessionId, status: 'idle' });
    return;
  }
  if (frame.method === 'shutdown') {
    send({ id: frame.id, jsonrpc: '2.0', result: null });
    process.exit(0);
  }
});
`;
