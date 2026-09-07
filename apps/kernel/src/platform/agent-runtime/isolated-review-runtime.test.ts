import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResponse,
} from '@narrativeos/contracts/internal';
import { IsolatedReviewRuntime } from './isolated-review-runtime';

function request(): AgentRuntimeExecuteRequest {
  return {
    operation: 'agent-runtime.execute',
    requestId: randomUUID(),
    payload: {
      runId: randomUUID(),
      systemPrompt: '独立审读',
      userPrompt: '正式事实与候选',
      model: {
        id: 'test',
        baseUrl: 'http://127.0.0.1:11434/v1',
        providerId: 'loopback_openai',
        authentication: { kind: 'none' },
      },
      outputTool: { name: 'submit_review', description: '审读', label: '审读', parameters: {} },
    },
  };
}
function response(
  requestId: string,
  stopReason: 'completed' | 'aborted',
): AgentRuntimeExecuteResponse {
  return {
    operation: 'agent-runtime.execute',
    requestId,
    ok: true,
    result: { output: {}, stopReason },
  };
}

describe('IsolatedReviewRuntime', () => {
  it('uses a fresh session identity for every review, retaining its supplied source without mutating the author request', async () => {
    const execute = vi.fn(async (input: AgentRuntimeExecuteRequest) =>
      response(input.requestId, 'completed'),
    );
    const cancel = vi.fn(async () => true);
    const runtime = new IsolatedReviewRuntime({ execute, cancel });
    const input = request();
    const original = structuredClone(input);
    const recorded: string[] = [];
    await runtime.execute(input.payload.runId, input, (id) => recorded.push(id));
    await runtime.execute(input.payload.runId, input, (id) => recorded.push(id));
    expect(new Set([input.payload.runId, ...recorded]).size).toBe(3);
    expect(execute.mock.calls.map(([call]) => call.payload.runId)).toEqual(recorded);
    expect(execute.mock.calls[0]![0].payload).toEqual({ ...input.payload, runId: recorded[0] });
    expect(input).toEqual(original);
    await runtime.cancel(input.payload.runId);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('cancels only active review sessions belonging to the cancelled parent', async () => {
    const pending = new Map<
      string,
      { requestId: string; finish: (value: AgentRuntimeExecuteResponse) => void }
    >();
    const execute = (input: AgentRuntimeExecuteRequest) =>
      new Promise<AgentRuntimeExecuteResponse>((finish) =>
        pending.set(input.payload.runId, { requestId: input.requestId, finish }),
      );
    const cancel = vi.fn(async (runId: string) => {
      const active = pending.get(runId)!;
      active.finish(response(active.requestId, 'aborted'));
      return true;
    });
    const runtime = new IsolatedReviewRuntime({ execute, cancel });
    const a = request();
    const b = request();
    const ids: string[] = [];
    const aTask = runtime.execute(a.payload.runId, a, (id) => ids.push(id));
    const bTask = runtime.execute(b.payload.runId, b, (id) => ids.push(id));
    await runtime.cancel(a.payload.runId);
    expect(await aTask).toMatchObject({ result: { stopReason: 'aborted' } });
    expect(cancel.mock.calls.map(([id]) => id)).toEqual([ids[0]]);
    await runtime.cancel(b.payload.runId);
    expect(await bTask).toMatchObject({ result: { stopReason: 'aborted' } });
    expect(cancel.mock.calls.map(([id]) => id)).toEqual(ids);
  });
});
