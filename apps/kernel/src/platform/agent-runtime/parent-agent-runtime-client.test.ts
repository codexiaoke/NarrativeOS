import { randomUUID } from 'node:crypto';
import {
  agentRuntimeExecuteRequestSchema,
  type AgentRuntimeRequest,
} from '@narrativeos/contracts/internal';
import { afterEach, expect, it, vi } from 'vitest';
import { executeWithGroundingRepair } from './grounded-output-repair';
import { ParentAgentRuntimeClient } from './parent-agent-runtime-client';

afterEach(() => vi.useRealTimers());

function request() {
  return agentRuntimeExecuteRequestSchema.parse({
    operation: 'agent-runtime.execute',
    requestId: randomUUID(),
    payload: {
      runId: randomUUID(),
      model: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        id: 'qwen3',
        providerId: 'loopback_openai',
        authentication: { kind: 'none' },
      },
      outputTool: {
        name: 'submit_candidate',
        label: '保存候选',
        description: '提交当前文字候选。',
        parameters: { type: 'object' },
      },
      systemPrompt: '按正式事实编写镜头。',
      userPrompt: '完成这场。',
    },
  });
}

it('preserves channel timeout diagnostics through grounding and cancels only that child', async () => {
  vi.useFakeTimers();
  const sent: AgentRuntimeRequest[] = [];
  const client = new ParentAgentRuntimeClient({
    postMessage: (message) => sent.push(message as AgentRuntimeRequest),
  });
  const input = request();
  const validate = vi.fn();
  const result = executeWithGroundingRepair({
    execute: () => client.execute(input),
    userPrompt: input.payload.userPrompt,
    validate,
  });
  await vi.advanceTimersByTimeAsync(610_000);
  await expect(result).resolves.toMatchObject({
    kind: 'failed',
    errorCode: 'AGENT_RUNTIME_TIMEOUT',
    detail: expect.stringContaining('宿主通信期限'),
  });
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({
    operation: 'agent-runtime.cancel',
    payload: { runId: input.payload.runId },
  });
  expect(validate).not.toHaveBeenCalled();
  // A late success cannot revive the timed-out request or be applied as a candidate.
  expect(
    client.handleMessage({
      operation: input.operation,
      requestId: input.requestId,
      ok: true,
      result: { output: {}, stopReason: 'completed' },
    }),
  ).toBe(true);
  client.close();
  expect(vi.getTimerCount()).toBe(0);
});

it('closes pending and future executions with an explicit runtime-closed result', async () => {
  const postMessage = vi.fn();
  const client = new ParentAgentRuntimeClient({ postMessage });
  const pending = client.execute(request());
  client.close();
  await expect(pending).resolves.toMatchObject({
    ok: false,
    error: { code: 'AGENT_RUNTIME_CLOSED' },
  });
  await expect(client.execute(request())).resolves.toMatchObject({
    ok: false,
    error: { code: 'AGENT_RUNTIME_CLOSED' },
  });
  expect(postMessage).toHaveBeenCalledTimes(1);
});

it('does not expose arbitrary transport exception text', async () => {
  const client = new ParentAgentRuntimeClient({
    postMessage: () => {
      throw new Error('private transport detail');
    },
  });
  const result = await client.execute(request());
  expect(result).toMatchObject({ ok: false, error: { code: 'AGENT_RUNTIME_UNAVAILABLE' } });
  expect(JSON.stringify(result)).not.toContain('private transport detail');
  client.close();
});

it.each([false, true])(
  'validates operation identity before returning a successful result (mismatch=%s)',
  async (mismatch) => {
    const client = new ParentAgentRuntimeClient({ postMessage: () => undefined });
    const input = request();
    const pending = client.execute(input);
    client.handleMessage(
      mismatch
        ? {
            operation: 'agent-runtime.cancel',
            requestId: input.requestId,
            ok: true,
            result: { cancelled: true },
          }
        : {
            operation: input.operation,
            requestId: input.requestId,
            ok: true,
            result: { output: { saved: true }, stopReason: 'completed' },
          },
    );
    expect(await pending).toMatchObject(
      mismatch
        ? { ok: false, error: { code: 'AGENT_RUNTIME_RESPONSE_MISMATCH' } }
        : { ok: true, result: { output: { saved: true } } },
    );
    client.close();
  },
);
