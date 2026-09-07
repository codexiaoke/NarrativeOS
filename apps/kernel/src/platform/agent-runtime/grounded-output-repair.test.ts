import type { AgentRuntimeExecuteResponse } from '@narrativeos/contracts/internal';
import { describe, expect, it } from 'vitest';

import { executeWithGroundingRepair } from './grounded-output-repair';

describe('executeWithGroundingRepair', () => {
  it('feeds a local grounding error back once and returns the repaired output', async () => {
    const prompts: string[] = [];
    const outputs = [{ shotIndex: 9 }, { shotIndex: 0 }];

    const result = await executeWithGroundingRepair({
      execute: (prompt) => {
        prompts.push(prompt);
        const output = outputs[prompts.length - 1];
        if (output === undefined) throw new Error('Missing test output.');
        return Promise.resolve(completed(output));
      },
      userPrompt: '请设计这一场的镜头。',
      validate: (output) =>
        (output as { readonly shotIndex: number }).shotIndex === 0
          ? { ok: true, value: 'accepted' }
          : {
              detail: '镜头索引 9 不存在；可用索引为 0 到 0。',
              errorCode: 'MODEL_OUTPUT_GROUNDING_INVALID',
              ok: false,
            },
    });

    expect(result).toEqual({ kind: 'completed', value: 'accepted' });
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('镜头索引 9 不存在；可用索引为 0 到 0。');
    expect(prompts[1]).toContain('不得解释、停下或要求用户确认');
  });

  it('stops after the bounded correction and preserves the final validation code', async () => {
    let calls = 0;
    const result = await executeWithGroundingRepair({
      execute: () => {
        calls += 1;
        return Promise.resolve(completed({ invalid: true }));
      },
      userPrompt: '生成分镜板。',
      validate: () => ({
        detail: '仍缺少必需镜头。',
        errorCode: 'MODEL_OUTPUT_GROUNDING_INVALID',
        ok: false,
      }),
    });

    expect(calls).toBe(2);
    expect(result).toEqual({
      detail: '仍缺少必需镜头。',
      errorCode: 'MODEL_OUTPUT_GROUNDING_INVALID',
      kind: 'failed',
    });
  });

  it('does not retry an unavailable runtime', async () => {
    let calls = 0;
    const result = await executeWithGroundingRepair({
      execute: () => {
        calls += 1;
        return Promise.resolve({
          error: { code: 'AGENT_RUNTIME_UNAVAILABLE', message: 'Unavailable.' },
          ok: false,
          operation: 'agent-runtime.execute',
          requestId: 'request-1',
        });
      },
      userPrompt: '生成候选。',
      validate: () => ({ ok: true, value: 'unreachable' }),
    });

    expect(calls).toBe(1);
    expect(result).toEqual({
      errorCode: 'AGENT_RUNTIME_UNAVAILABLE',
      detail: 'Unavailable.',
      kind: 'failed',
    });
  });
});

function completed(output: Record<string, boolean | number | string>): AgentRuntimeExecuteResponse {
  return {
    ok: true,
    operation: 'agent-runtime.execute',
    requestId: 'request-1',
    result: { output, stopReason: 'completed' },
  };
}
