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

it.each([
  [9, 13, 14, 15, 60, 105, 131, 132, 135],
  [84, 91, 94, 95, 97, 98, 131],
])(
  'accepts the evidence positions rejected in the bounded Qwen replay: %j',
  async (...positions) => {
    const lines = Array.from({ length: 199 }, (_, index) => `第${index + 1}行正文。`);
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          output: {
            evidenceLineNumbers: [...positions, positions[0]],
            explanation: '逐项核对同场和跨场的相关行为。',
            status: 'consistent',
          },
          stopReason: 'completed' as const,
        },
      };
    });
    const result = await reviewScreenplayConstraint(
      { handleAgentRuntimeRequest },
      settings,
      '核对人物行动。',
      lines.join('\n'),
    );
    expect(result.evidenceLineNumbers).toEqual(positions);
    expect(result.evidenceQuotes).toEqual(positions.map((line) => lines[line - 1]));
    expect(handleAgentRuntimeRequest).toHaveBeenCalledOnce();
  },
);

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
    Array.from({ length: 25 }, (_, index) => ({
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

it('uses a fresh verifier before a factual veto and retains the incorrect initial finding for audit', async () => {
  const calls: ReturnType<typeof agentRuntimeExecuteRequestSchema.parse>[] = [];
  const handleAgentRuntimeRequest = vi.fn(async (value: unknown) => {
    const request = agentRuntimeExecuteRequestSchema.parse(value);
    calls.push(request);
    const verifying = request.payload.outputTool.name === 'submit_fact_conflict_verification';
    return {
      ok: true as const,
      operation: 'agent-runtime.execute' as const,
      requestId: request.requestId,
      result: {
        output: {
          status: verifying ? 'consistent' : 'contradicted',
          evidenceLineNumbers: [1, 2],
          explanation: verifying ? '返航在后面的钟声之前，不构成迟到。' : '18:30钟声证明返航迟到。',
        },
        stopReason: 'completed' as const,
      },
    };
  });
  const result = await reviewScreenplayConstraint(
    { handleAgentRuntimeRequest },
    settings,
    '18:20返回码头。',
    '18:20，渡船靠岸。\n18:30，父女离开码头。',
  );
  expect(result).toMatchObject({
    status: 'consistent',
    evidenceQuotes: ['18:20，渡船靠岸。', '18:30，父女离开码头。'],
    initialFinding: { status: 'contradicted', explanation: '18:30钟声证明返航迟到。' },
  });
  expect(calls).toHaveLength(2);
  expect(calls[0]!.payload.runId).not.toBe(calls[1]!.payload.runId);
  expect(calls[1]!.payload.userPrompt).toContain('待核验的退稿意见（不是事实证据）');
  expect(calls[1]!.payload.userPrompt).toContain('[1] 18:20，渡船靠岸。');
});

it('does not turn a failed conflict verification into a positive result', async () => {
  const handleAgentRuntimeRequest = vi.fn(async (value: unknown) => {
    const request = agentRuntimeExecuteRequestSchema.parse(value);
    if (request.payload.outputTool.name === 'submit_fact_conflict_verification')
      throw new Error('Verifier unavailable');
    return {
      ok: true as const,
      operation: 'agent-runtime.execute' as const,
      requestId: request.requestId,
      result: {
        output: { status: 'contradicted', evidenceLineNumbers: [1], explanation: '多出乘客。' },
        stopReason: 'completed' as const,
      },
    };
  });
  await expect(
    reviewScreenplayConstraint(
      { handleAgentRuntimeRequest },
      settings,
      '只有一位乘客。',
      '两位乘客登船。',
    ),
  ).rejects.toThrow('Verifier unavailable');
});

it('keeps character tendencies as literary findings and cannot downgrade world constraints', async () => {
  const handleAgentRuntimeRequest = vi.fn(async (value: unknown) => {
    const request = agentRuntimeExecuteRequestSchema.parse(value);
    expect(request.payload.systemPrompt).toContain('习惯用做事代替说话');
    return {
      ok: true as const,
      operation: 'agent-runtime.execute' as const,
      requestId: request.requestId,
      result: {
        stopReason: 'completed' as const,
        output: {
          constraintNature: 'character_tendency',
          status: 'contradicted',
          evidenceLineNumbers: [1],
          explanation: '人物用长篇对白解释，需要文学审读确认是否符合声线。',
        },
      },
    };
  });
  const review = (source: string) =>
    reviewScreenplayConstraint(
      { handleAgentRuntimeRequest },
      settings,
      '习惯用做事代替说话。',
      '小林说了一大段话。',
      { source, subject: '小林' },
    );
  expect(await review('characters[xiaolin].limitations[0]')).toMatchObject({
    constraintNature: 'character_tendency',
    status: 'contradicted',
  });
  expect(handleAgentRuntimeRequest).toHaveBeenCalledOnce();
  await expect(review('story.world.governingRules[0]')).rejects.toThrow('constraintNature');
  await expect(review('characters[xiaolin].prohibitedBehaviors[0]')).rejects.toThrow(
    'constraintNature',
  );
});

it('reviews every rule once in bounded batches while preserving subject, order and exact evidence', async () => {
  const constraints = Array.from({ length: 17 }, (_, index) => ({
    source: `rule.${index}`,
    text: `规则${index}`,
    subject: `人物${index}`,
  }));
  const seen: typeof constraints = [];
  let omitLast = false;
  const handleAgentRuntimeRequest = vi.fn(async (value: unknown) => {
    const request = agentRuntimeExecuteRequestSchema.parse(value);
    expect(request.payload.outputTool.name).toBe('submit_screenplay_constraint_batch');
    const parameters = request.payload.outputTool.parameters as {
      required?: string[];
      properties?: { findings?: { items?: { required?: string[] } } };
    };
    expect(parameters.required).not.toContain('constraintNature');
    expect(parameters.properties?.findings?.items?.required).not.toContain('constraintNature');
    const material = JSON.parse(request.payload.userPrompt);
    expect(material.screenplay).toBe('[1] 回到家，钥匙仍在父亲手中。');
    expect(material.reference).toBe('完整正式来源');
    const rules = Object.entries(material.rules) as [string, (typeof constraints)[number]][];
    expect(rules.length).toBeLessThanOrEqual(8);
    seen.push(...rules.map(([, rule]) => rule));
    return {
      ok: true as const,
      operation: 'agent-runtime.execute' as const,
      requestId: request.requestId,
      result: {
        stopReason: 'completed' as const,
        output: {
          findings: (omitLast ? rules.slice(0, -1) : rules).map(([key], index) => ({
            ruleKey: key,
            status: 'consistent',
            ...(index === 0 ? { constraintNature: 'character_tendency' } : {}),
            explanation: '已核对人物、条件和先后动作。',
            evidenceLineNumbers: [1],
          })),
        },
      },
    };
  });
  const run = () =>
    reviewScreenplayConstraints(
      { handleAgentRuntimeRequest },
      settings,
      constraints,
      '回到家，钥匙仍在父亲手中。',
      { reference: '完整正式来源' },
    );
  const result = await run();
  expect(seen).toEqual(constraints);
  expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(3);
  expect(result.map(({ source, text, subject }) => ({ source, text, subject }))).toEqual(
    constraints,
  );
  expect(result.every((item) => item.evidenceQuotes[0] === '回到家，钥匙仍在父亲手中。')).toBe(
    true,
  );
  expect(result[0]!.constraintNature).toBe('literal_constraint');
  omitLast = true;
  await expect(run()).rejects.toThrow();
});
