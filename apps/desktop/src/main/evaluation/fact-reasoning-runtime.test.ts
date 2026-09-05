import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  agentRuntimeExecuteRequestSchema,
  agentRuntimeRequestSchema,
} from '@narrativeos/contracts/internal';
import { withFactReasoning } from './fact-reasoning-runtime';

function execution(outputName: string) {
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
        name: outputName,
        label: '审稿',
        description: '返回审稿结果。',
        parameters: { type: 'object' },
      },
    },
  });
}

function runtime() {
  return {
    handleAgentRuntimeRequest: vi.fn(async (input: unknown) => {
      const request = agentRuntimeRequestSchema.parse(input);
      if (request.operation === 'agent-runtime.cancel')
        return {
          ok: true as const,
          operation: request.operation,
          requestId: request.requestId,
          result: { cancelled: true },
        };
      return {
        ok: true as const,
        operation: request.operation,
        requestId: request.requestId,
        result: { output: {}, stopReason: 'completed' as const },
      };
    }),
  };
}

describe('fact reasoning evaluation ablation', () => {
  it('changes only factual readers and verifiers, preserving literary reasoning and original inputs', async () => {
    const target = runtime();
    const review = withFactReasoning(target, 'off');
    for (const name of [
      'submit_screenplay_fact_review',
      'submit_focused_fact_check',
      'submit_fact_conflict_verification',
      'submit_editorial_review',
    ]) {
      const input = execution(name);
      const before = structuredClone(input);
      await review.handleAgentRuntimeRequest(input);
      const passed = agentRuntimeExecuteRequestSchema.parse(
        target.handleAgentRuntimeRequest.mock.calls.at(-1)![0],
      );
      expect(passed.payload.model.reasoningEffort).toBe(
        name === 'submit_editorial_review' ? 'high' : 'off',
      );
      expect(passed.payload.runId).toBe(input.payload.runId);
      expect(passed.payload.model.authentication).toEqual(input.payload.model.authentication);
      expect(input).toEqual(before);
    }
  });

  it('keeps defaults intact and forwards cancellation to the original run', async () => {
    const target = runtime();
    const input = execution('submit_focused_fact_check');
    await withFactReasoning(target).handleAgentRuntimeRequest(input);
    expect(target.handleAgentRuntimeRequest.mock.calls[0]![0]).toBe(input);
    const cancellation = {
      operation: 'agent-runtime.cancel',
      requestId: randomUUID(),
      payload: { runId: input.payload.runId },
    };
    const result = await withFactReasoning(target, 'off').handleAgentRuntimeRequest(cancellation);
    expect(target.handleAgentRuntimeRequest.mock.calls[1]![0]).toBe(cancellation);
    expect(result).toMatchObject({ result: { cancelled: true } });
  });
});
