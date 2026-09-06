import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  agentRuntimeExecuteRequestSchema,
  agentRuntimeRequestSchema,
  type AgentRuntimeResponse,
} from '@narrativeos/contracts/internal';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';
import { EvaluationProviderAvailability } from './provider-availability';
import { evaluateProjectCreation } from './project-creation';

function execution() {
  return agentRuntimeExecuteRequestSchema.parse({
    operation: 'agent-runtime.execute',
    requestId: randomUUID(),
    payload: {
      runId: randomUUID(),
      systemPrompt: '核对实际正文。',
      userPrompt: '已经保存的文本。',
      model: {
        providerId: 'xiaomi',
        id: 'mimo-v2.5-pro',
        baseUrl: 'https://api.xiaomimimo.com/v1',
        authentication: { kind: 'credential_ref', credentialRef: 'test-only' },
        reasoningEffort: 'high',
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
  return {
    startSession: vi.fn(() => 'test-session'),
    sendMessage: vi.fn(async () => ({
      accepted: true as const,
      runId: randomUUID(),
      messageId: randomUUID(),
    })),
    cancel: vi.fn(async () => {}),
    handleAgentRuntimeRequest: vi.fn(async (input: unknown): Promise<AgentRuntimeResponse> => {
      const request = agentRuntimeRequestSchema.parse(input);
      if (request.operation === 'agent-runtime.cancel')
        return {
          ok: true,
          operation: request.operation,
          requestId: request.requestId,
          result: { cancelled: true },
        };
      return {
        ok: true,
        operation: request.operation,
        requestId: request.requestId,
        result: { output: {}, stopReason: 'completed' },
      };
    }),
  };
}

describe('evaluation provider availability', () => {
  it('stops later paid requests after a structured credit failure but still forwards both forms of cancellation', async () => {
    const source = runtime();
    const gate = new EvaluationProviderAvailability();
    const wrapped = gate.wrap(source);
    const first = execution();
    source.handleAgentRuntimeRequest.mockResolvedValueOnce({
      ok: false,
      operation: 'agent-runtime.execute',
      requestId: first.requestId,
      error: { code: 'AI_CREDIT_EXHAUSTED', message: 'Insufficient account balance' },
    });
    expect(await wrapped.handleAgentRuntimeRequest(first)).toMatchObject({ ok: false });
    expect(gate.failure).toMatchObject({ code: 'AI_CREDIT_EXHAUSTED', runId: first.payload.runId });
    await expect(wrapped.handleAgentRuntimeRequest(execution())).rejects.toThrow(
      'AI_CREDIT_EXHAUSTED',
    );
    await expect(wrapped.sendMessage('test-session', '继续下一轮')).rejects.toThrow(
      'AI_CREDIT_EXHAUSTED',
    );
    expect(source.sendMessage).not.toHaveBeenCalled();
    expect(source.handleAgentRuntimeRequest).toHaveBeenCalledTimes(1);
    const cancellation = {
      operation: 'agent-runtime.cancel',
      requestId: randomUUID(),
      payload: { runId: first.payload.runId },
    };
    await wrapped.handleAgentRuntimeRequest(cancellation);
    await wrapped.cancel('test-session');
    expect(source.handleAgentRuntimeRequest.mock.calls.at(-1)![0]).toBe(cancellation);
    expect(source.cancel).toHaveBeenCalledWith('test-session');
  });

  it('records the first visible credit failure without storing provider payloads and leaves unrelated failures retryable', async () => {
    const source = runtime();
    const gate = new EvaluationProviderAvailability();
    const wrapped = gate.wrap(source);
    gate.observe('Model connection timed out');
    const input = execution();
    await wrapped.handleAgentRuntimeRequest(input);
    expect(source.handleAgentRuntimeRequest.mock.calls[0]![0]).toBe(input);
    expect(gate.failure).toBeUndefined();
    gate.observe('当前模型服务余额不足，请充值或切换模型后重试。', {
      runId: 'visible',
      phase: 'visible-run',
    });
    gate.observe('402: {"code":"402","message":"Insufficient account balance"}', {
      runId: 'later',
    });
    expect(gate.failure?.runId).toBe('visible');
    expect(gate.failure?.message).not.toContain('{');
    await expect(wrapped.handleAgentRuntimeRequest(execution())).rejects.toThrow(
      'AI_CREDIT_EXHAUSTED',
    );
    expect(source.handleAgentRuntimeRequest).toHaveBeenCalledTimes(1);
  });

  it('retains the actual terminal failure and does not send the project follow-up after a failed first turn', async () => {
    const events: RuntimeEvent[] = [];
    const runId = randomUUID();
    const source = runtime();
    const gate = new EvaluationProviderAvailability();
    source.sendMessage.mockImplementationOnce(async () => {
      const message = '当前模型服务余额不足，请充值或切换模型后重试。';
      events.push({ type: 'run.failed', runId, sessionId: 'test-session', message });
      gate.observe(message, { runId, phase: 'visible-run' });
      return { accepted: true, runId, messageId: randomUUID() };
    });
    const readSettings = vi.fn();
    const report = await evaluateProjectCreation(gate.wrap(source), events, readSettings);
    expect(report.passed).toBe(false);
    expect(report.failure).toContain('余额不足');
    expect(report.runIds).toEqual([runId]);
    expect(source.sendMessage).toHaveBeenCalledTimes(1);
    expect(readSettings).not.toHaveBeenCalled();
  });
});
