import { expect, it, vi } from 'vitest';
import type { TextModelSettings } from '@narrativeos/contracts';
import { agentRuntimeExecuteRequestSchema } from '@narrativeos/contracts/internal';
import { reviewScreenplayConstraint, reviewScreenplayConstraints } from './screenplay-fact-review';

const settings = {
  profiles: [
    { id: 'xiaomi', baseUrl: 'https://api.xiaomimimo.com/v1', authentication: { kind: 'none' } },
  ],
  selection: { providerId: 'xiaomi', modelId: 'mimo-v2.5-pro', reasoningEffort: 'high' },
} as TextModelSettings;

it('resolves the exact saved evidence and rejects invented line numbers or evidence-free contradictions', async () => {
  let output = { evidenceLineNumbers: [2], explanation: '额外乘客登船。', status: 'contradicted' };
  const handleAgentRuntimeRequest = vi.fn(async (value: unknown) => {
    const request = agentRuntimeExecuteRequestSchema.parse(value);
    expect(request.payload.userPrompt).toContain('规则适用对象：许宁（xu_ning）');
    expect(request.payload.userPrompt).toContain('[2] 两位乘客登船。');
    return {
      ok: true as const,
      operation: 'agent-runtime.execute' as const,
      requestId: request.requestId,
      result: { output, stopReason: 'completed' as const },
    };
  });
  const review = () =>
    reviewScreenplayConstraint(
      { handleAgentRuntimeRequest },
      settings,
      '只有一位乘客。',
      '第1场\n\n两位乘客登船。',
      { source: 'characters[xu_ning].limitations[0]', subject: '许宁（xu_ning）' },
    );
  expect(await review()).toMatchObject({ evidenceQuotes: ['两位乘客登船。'] });
  output = { ...output, evidenceLineNumbers: [3] };
  await expect(review()).rejects.toThrow('evidenceLineNumbers');
  output = { ...output, evidenceLineNumbers: [] };
  await expect(review()).rejects.toThrow('requires a saved screenplay evidence line');
});

it('bounds concurrent rule readers and cancels active readers without starting pending rules', async () => {
  const abort = new AbortController();
  const pending = new Map<string, (error: Error) => void>();
  const cancelled: string[] = [];
  const handleAgentRuntimeRequest = vi.fn(async (value: unknown) => {
    const request = value as { operation: string; payload: { runId: string } };
    if (request.operation === 'agent-runtime.execute') {
      return new Promise<never>((_, reject) => pending.set(request.payload.runId, reject));
    }
    cancelled.push(request.payload.runId);
    pending.get(request.payload.runId)!(new Error('cancelled rule'));
    return {
      ok: true as const,
      operation: 'agent-runtime.cancel' as const,
      requestId: 'cancel',
      result: { cancelled: true },
    };
  });
  const review = reviewScreenplayConstraints(
    { handleAgentRuntimeRequest },
    settings,
    Array.from({ length: 5 }, (_, index) => ({
      source: `rule.${index}`,
      text: `第${index}条规则。`,
    })),
    '第1场\n人物走进码头。',
    { signal: abort.signal },
  );
  expect(pending.size).toBe(2);
  abort.abort();
  await expect(review).rejects.toThrow('cancelled rule');
  expect(new Set(cancelled)).toEqual(new Set(pending.keys()));
  expect(pending.size).toBe(2);
  expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(4);
});
