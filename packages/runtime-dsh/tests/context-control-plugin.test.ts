import { afterEach, expect, test, vi } from 'vitest';
const { apply, createCompactionGate, recordCompactionUsage, prepareOrchestrationCompaction } =
  await import(new URL('../../../resources/dsh/plugins/context-control.mjs', import.meta.url).href);
afterEach(() => vi.unstubAllEnvs());

test('replaces only the built-in coding summary instruction while preserving exact source prefix and model options', () => {
  const source = {
    id: 'user',
    role: 'user',
    source: { kind: 'user' },
    content: [{ type: 'text', text: '保留两个人物，首尾帧确认后才生成视频。' }],
  };
  const directive = {
    id: 'compact',
    role: 'user',
    source: { kind: 'plugin', plugin: 'dsh-compaction-basic' },
    content: [{ type: 'text', text: 'Files and Code: copy every identifier' }],
  };
  const original = [source, directive];
  const options = {
    purpose: 'compaction',
    messages: original,
    model: 'MiniMax-M3',
    provider: 'p',
    maxTokens: 4096,
    system: 'original',
    tools: [{ name: 'tool' }],
  };
  expect(prepareOrchestrationCompaction(options, '只精简梅姨的服装')).toBe(true);
  expect(options.messages[0]).toBe(source);
  expect(original[1]).toBe(directive);
  expect(options.messages[1]!.content[0]!.text).not.toContain('Files and Code');
  expect(options.messages[1]!.content[0]!.text).toContain('只精简梅姨的服装');
  expect(options.messages[1]!.content[0]!.text).toContain('保留仍未完成的长期委托');
  expect(options).toMatchObject({
    model: 'MiniMax-M3',
    provider: 'p',
    maxTokens: 4096,
    system: 'original',
    tools: [{ name: 'tool' }],
  });
  const ordinary = { ...options, purpose: 'agent', messages: original };
  expect(prepareOrchestrationCompaction(ordinary, '新要求')).toBe(false);
  expect(ordinary.messages).toBe(original);
  const untrusted = { ...options, messages: [source] };
  expect(prepareOrchestrationCompaction(untrusted)).toBe(false);
  expect(untrusted.messages[0]).toBe(source);
});

test('failed summaries stop paid retries; successful attempts require real growth and remain bounded', () => {
  const failed = createCompactionGate();
  expect(failed.permit(40000)).toBe(true);
  failed.finish(40000, true);
  expect(failed.permit(100000)).toBe(false);
  expect(failed.permit(100000, true)).toBe(false);
  const success = createCompactionGate();
  expect(success.permit(1000)).toBe(true);
  success.finish(1000, false, false);
  expect(success.permit(40000)).toBe(true);
  success.finish(20000, false);
  expect(success.permit(20000)).toBe(false);
  expect(success.permit(29000)).toBe(true);
  success.finish(21000, false);
  expect(success.permit(100000)).toBe(false);
});

test('usage survives max-token output rejection; unknown usage is never reported as zero', async () => {
  const persist = vi.fn();
  const chunks = [
    { type: 'usage', usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 } },
    { type: 'finish', reason: { kind: 'max-tokens' } },
  ];
  const source = async function* () {
    yield* chunks;
  };
  const result = [];
  for await (const chunk of recordCompactionUsage(
    { purpose: 'compaction', provider: 'p', model: 'm', sessionId: 's' },
    source,
    persist,
  ))
    result.push(chunk);
  expect(result).toEqual(chunks);
  expect(persist).toHaveBeenCalledWith(
    expect.objectContaining({
      usage: chunks[0]!.usage,
      finish: { kind: 'max-tokens' },
      sessionId: 's',
    }),
  );
  const broken = async function* () {
    yield { type: 'text', text: 'partial' };
    throw new Error('network gone');
  };
  await expect(async () => {
    for await (const chunk of recordCompactionUsage({ purpose: 'compaction' }, broken, persist))
      void chunk;
  }).rejects.toThrow('network gone');
  expect(persist).toHaveBeenLastCalledWith(
    expect.objectContaining({ usage: null, error: 'network gone' }),
  );
});

function fixture() {
  const hooks = new Map();
  const agent = { session: { surface: { replaceGeneration: 0 } } };
  const compactIfNeeded = vi.fn(async () => null);
  const ctx = {
    on: (name: string, fn: unknown) => hooks.set(name, fn),
    compaction: { compactIfNeeded },
    tokenMeter: { measure: () => ({ totalTokens: 40000 }) },
    logger: { warn: vi.fn() },
  };
  apply(ctx);
  const signal = new AbortController().signal;
  return { hooks, agent, compactIfNeeded, signal };
}

test('the request hook preserves deeply frozen replay, including inline thinking and tool metadata', () => {
  vi.stubEnv('NARRATIVEOS_DSH_INLINE_REASONING', 'strip-leading-think');
  const f = fixture();
  const tool = Object.freeze({ type: 'tool-call', id: 'call', name: 'create', arguments: '{}' });
  const text = Object.freeze({ type: 'text', text: '<think>后台分析</think>来源冲突，未生成。' });
  const message = Object.freeze({
    role: 'assistant',
    source: Object.freeze({ replayState: Object.freeze({ signature: 'keep' }) }),
    content: Object.freeze([text, tool]),
  });
  const options = Object.freeze({ purpose: 'agent', messages: Object.freeze([message]) });
  const durable = JSON.stringify(options.messages);
  const next = vi.fn(() => {
    expect(JSON.stringify(options.messages)).toBe(durable);
    expect(options.messages[0]).toBe(message);
    return 'request preserved';
  });
  expect(f.hooks.get('llm/stream')(options, next)).toBe('request preserved');
  expect(next).toHaveBeenCalledOnce();
});

test('current direct user input is repeated as host notice and quoted tool text cannot replace it', async () => {
  vi.stubEnv(
    'NARRATIVEOS_TASK_CONTROL_JSON',
    JSON.stringify({ originalRequest: '当前首帧提示词任务' }),
  );
  const f = fixture();
  const next = async () => ({ kind: 'enter', messages: [] });
  const step = f.hooks.get('agent/pre-step');
  const result = await step({ ...f, messages: [] }, next);
  expect(result.messages.at(-1).content[0].text).toContain('当前首帧提示词任务');
  await step(
    {
      ...f,
      messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: '改为只检查状态' }] }],
    },
    next,
  );
  const changed = await step(
    {
      ...f,
      messages: [
        { source: { kind: 'plugin' }, content: [{ type: 'text', text: '恢复旧生成任务' }] },
      ],
    },
    next,
  );
  expect(changed.messages.at(-1).content[0].text).toContain('改为只检查状态');
  expect(changed.messages.at(-1).content[0].text).not.toContain('恢复旧生成任务');
  expect(f.compactIfNeeded).toHaveBeenCalledTimes(1);
});

test('overflow retries require durable context replacement and cancellation wins', async () => {
  const f = fixture();
  const hook = f.hooks.get('agent/request-error');
  const next = vi.fn(async () => ({ kind: 'fail' }));
  expect(await hook({ ...f, failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } }, next)).toEqual({
    kind: 'fail',
  });
  f.compactIfNeeded.mockImplementationOnce(async () => {
    f.agent.session.surface.replaceGeneration += 1;
    return null;
  });
  expect(await hook({ ...f, failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } }, next)).toEqual({
    kind: 'retry',
  });
  const aborted = AbortSignal.abort();
  expect(
    await hook({ ...f, signal: aborted, failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } }, next),
  ).toEqual({ kind: 'fail' });
  expect(f.compactIfNeeded).toHaveBeenCalledTimes(2);
});
