import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  agentRuntimeExecuteRequestSchema,
  agentRuntimeRequestSchema,
  type AgentRuntimeResponse,
} from '@narrativeos/contracts/internal';
import { EvaluationBudget } from './budget';
import { evaluationBudgetFromEnvironment } from './budget-limits';

function execution() {
  return agentRuntimeExecuteRequestSchema.parse({
    operation: 'agent-runtime.execute',
    requestId: randomUUID(),
    payload: {
      runId: randomUUID(),
      systemPrompt: '核对正文。',
      userPrompt: '待审稿。',
      model: {
        providerId: 'local',
        id: 'test',
        baseUrl: 'http://localhost:1234',
        authentication: { kind: 'none' },
      },
      outputTool: {
        name: 'submit_review',
        label: '审稿',
        description: '返回审稿结果。',
        parameters: { type: 'object' },
      },
    },
  });
}

function runtime() {
  let finish: ((response: AgentRuntimeResponse) => void) | undefined;
  let requestId = '';
  return {
    startSession: vi.fn(() => 'test-session'),
    sendMessage: vi.fn(async () => ({
      accepted: true as const,
      runId: randomUUID(),
      messageId: randomUUID(),
    })),
    cancel: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    handleAgentRuntimeRequest: vi.fn(async (input: unknown): Promise<AgentRuntimeResponse> => {
      const request = agentRuntimeRequestSchema.parse(input);
      if (request.operation === 'agent-runtime.cancel') {
        finish?.({
          ok: true,
          operation: 'agent-runtime.execute',
          requestId,
          result: { output: {}, stopReason: 'aborted' },
        });
        return {
          ok: true,
          operation: request.operation,
          requestId: request.requestId,
          result: { cancelled: true },
        };
      }
      requestId = request.requestId;
      return new Promise((resolve) => {
        finish = resolve;
      });
    }),
  };
}

afterEach(() => vi.useRealTimers());

describe('evaluation budgets', () => {
  it('supplies bounded defaults and rejects invalid environment overrides before any model request', () => {
    expect(evaluationBudgetFromEnvironment({})).toEqual({
      maxSeconds: 300,
      maxModelSteps: 32,
      maxToolCalls: 40,
    });
    expect(
      evaluationBudgetFromEnvironment({
        NARRATIVEOS_EVAL_MAX_SECONDS: '45',
        NARRATIVEOS_EVAL_MAX_MODEL_STEPS: '8',
        NARRATIVEOS_EVAL_MAX_TOOL_CALLS: '12',
      }),
    ).toEqual({ maxSeconds: 45, maxModelSteps: 8, maxToolCalls: 12 });
    for (const value of ['', '0', '-1', 'Infinity', 'NaN', '1.5', '3601'])
      expect(() =>
        evaluationBudgetFromEnvironment({ NARRATIVEOS_EVAL_MAX_SECONDS: value }),
      ).toThrow();
  });

  it('cancels visible work and isolated reviewers at the model-step limit, blocks new work, and keeps cancellation available', async () => {
    const source = runtime();
    const budget = new EvaluationBudget({ maxModelSteps: 2 });
    const wrapped = budget.wrap(source);
    wrapped.startSession('test-session');
    await wrapped.sendMessage('test-session', '写剧本');
    const request = execution();
    const pending = wrapped.handleAgentRuntimeRequest(request);
    budget.observeModelStep();
    expect(budget.stopped).toBeUndefined();
    budget.observeModelStep();
    await expect(pending).resolves.toMatchObject({ result: { stopReason: 'aborted' } });
    await budget.dispose();
    expect(source.cancel).toHaveBeenCalledWith('test-session');
    expect(source.handleAgentRuntimeRequest).toHaveBeenLastCalledWith(
      expect.objectContaining({
        operation: 'agent-runtime.cancel',
        payload: { runId: request.payload.runId },
      }),
    );
    expect(source.close).toHaveBeenCalledTimes(1);
    expect(budget.snapshot()).toMatchObject({
      modelStepsStarted: 2,
      stopped: { reason: 'model_steps' },
    });
    await expect(wrapped.sendMessage('test-session', '继续')).rejects.toThrow('model_steps');
    await expect(wrapped.handleAgentRuntimeRequest(execution())).rejects.toThrow('model_steps');
    expect(() => wrapped.startSession('later')).toThrow('model_steps');
    await wrapped.cancel('test-session');
    await wrapped.handleAgentRuntimeRequest({
      operation: 'agent-runtime.cancel',
      requestId: randomUUID(),
      payload: { runId: request.payload.runId },
    });
    expect(source.sendMessage).toHaveBeenCalledTimes(1);
    budget.stop('interrupted');
    expect(budget.stopped?.reason).toBe('model_steps');
    budget.observeModelStep();
    expect(budget.snapshot().modelStepsStarted).toBe(3);
    expect(source.close).toHaveBeenCalledTimes(1);
  });

  it('stops on elapsed time even without model/tool events, retaining progress counters', async () => {
    vi.useFakeTimers();
    const source = runtime();
    const budget = new EvaluationBudget({ maxSeconds: 1 });
    budget.wrap(source).startSession('test-session');
    budget.observeModelStep();
    budget.observeToolCall();
    await vi.advanceTimersByTimeAsync(1000);
    expect(budget.snapshot()).toMatchObject({
      modelStepsStarted: 1,
      visibleToolCallsStarted: 1,
      stopped: { reason: 'wall_time', elapsedMs: 1000 },
    });
    expect(source.close).toHaveBeenCalledOnce();
    await budget.dispose();
  });

  it('limits tool loops independently and disposes a completed evaluation without later cancellation', async () => {
    vi.useFakeTimers();
    const source = runtime();
    const budget = new EvaluationBudget({ maxToolCalls: 2 });
    budget.wrap(source);
    budget.observeToolCall();
    budget.observeToolCall();
    await budget.dispose();
    expect(budget.stopped?.reason).toBe('tool_calls');
    const completed = new EvaluationBudget({ maxSeconds: 1 });
    const finishedRuntime = runtime();
    completed.wrap(finishedRuntime);
    await completed.dispose();
    await vi.advanceTimersByTimeAsync(2000);
    expect(completed.stopped).toBeUndefined();
    expect(finishedRuntime.close).not.toHaveBeenCalled();
  });
});
