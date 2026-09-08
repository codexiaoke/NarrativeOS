import { afterEach, expect, test, vi } from 'vitest';
const { apply, createCompactionGate, recordCompactionUsage } = await import(
  new URL('../../../resources/dsh/plugins/context-control.mjs', import.meta.url).href
);
afterEach(() => vi.unstubAllEnvs());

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
