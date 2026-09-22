import { randomUUID } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import type { TextModelSettings } from '@narrativeos/contracts';
import { agentRuntimeExecuteRequestSchema } from '@narrativeos/contracts/internal';
import { executeStructuredTextTask } from './screenplay-review-runtime';
import { ProjectAgentToolError } from './project-agent-query-service';

test('preserves exhausted output validation as a typed domain error without retrying the runtime', async () => {
  const handleAgentRuntimeRequest = vi.fn(async () => ({
    ok: false as const,
    operation: 'agent-runtime.execute' as const,
    requestId: randomUUID(),
    error: { code: 'AGENT_OUTPUT_REJECTED', message: 'schema rejected' },
  }));
  const settings = {
    profiles: [
      { id: 'test', baseUrl: 'https://example.test/v1', authentication: { kind: 'none' } },
    ],
    selection: { providerId: 'test', modelId: 'test', reasoningEffort: 'medium' },
  } as TextModelSettings;
  const promise = executeStructuredTextTask({ handleAgentRuntimeRequest }, settings, {
    systemPrompt: 'Create',
    userPrompt: 'Task',
    outputTool: {
      name: 'submit_creation',
      label: '提交',
      description: '提交',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  });
  await expect(promise).rejects.toBeInstanceOf(ProjectAgentToolError);
  await expect(promise).rejects.toMatchObject({
    code: 'AGENT_OUTPUT_REJECTED',
    message: expect.stringContaining('不是网络故障'),
  });
  expect(handleAgentRuntimeRequest).toHaveBeenCalledOnce();
});

test('retries one transient runtime failure inside the structured task', async () => {
  const handleAgentRuntimeRequest = vi
    .fn()
    .mockResolvedValueOnce({
      ok: false as const,
      operation: 'agent-runtime.execute' as const,
      requestId: randomUUID(),
      error: { code: 'AGENT_RUNTIME_FAILED', message: 'completed response had no content' },
    })
    .mockResolvedValueOnce({
      ok: true as const,
      operation: 'agent-runtime.execute' as const,
      requestId: randomUUID(),
      result: { stopReason: 'completed' as const, output: { title: '故事线' } },
    });
  const settings = {
    profiles: [
      {
        id: 'minimaxi',
        protocol: 'openai-completions',
        baseUrl: 'https://api.minimaxi.com/v1',
        authentication: { kind: 'none' },
        models: [{ id: 'MiniMax-M3', reasoningEfforts: ['off', 'high'] }],
      },
    ],
    selection: { providerId: 'minimaxi', modelId: 'MiniMax-M3', reasoningEffort: 'high' },
  } as TextModelSettings;
  const output = await executeStructuredTextTask({ handleAgentRuntimeRequest }, settings, {
    runId: randomUUID(),
    systemPrompt: 'Create',
    userPrompt: 'Create the episode storyline',
    outputTool: {
      name: 'submit_storyline_candidate',
      label: '提交',
      description: '提交',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  });
  expect(output).toEqual({ title: '故事线' });
  expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(2);
  const requests = handleAgentRuntimeRequest.mock.calls.map(([value]) =>
    agentRuntimeExecuteRequestSchema.parse(value),
  );
  expect(requests[1]!.payload.runId).toBe(requests[0]!.payload.runId);
  expect(requests[1]!.requestId).not.toBe(requests[0]!.requestId);
});

test('stops after the bounded retry when the runtime remains empty', async () => {
  const handleAgentRuntimeRequest = vi.fn(async () => ({
    ok: false as const,
    operation: 'agent-runtime.execute' as const,
    requestId: randomUUID(),
    error: { code: 'AGENT_RUNTIME_FAILED', message: 'completed response had no content' },
  }));
  const settings = {
    profiles: [
      { id: 'test', baseUrl: 'https://example.test/v1', authentication: { kind: 'none' } },
    ],
    selection: { providerId: 'test', modelId: 'test', reasoningEffort: 'medium' },
  } as TextModelSettings;
  await expect(
    executeStructuredTextTask({ handleAgentRuntimeRequest }, settings, {
      systemPrompt: 'Create',
      userPrompt: 'Task',
      outputTool: {
        name: 'submit_creation',
        label: '提交',
        description: '提交',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
      },
    }),
  ).rejects.toMatchObject({
    code: 'AGENT_RUNTIME_FAILED',
    message: expect.stringContaining('连续两次'),
  });
  expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(2);
});

test.each([
  ...[
    'submit_screenplay_fact_review',
    'submit_focused_fact_check',
    'submit_screenplay_constraint_batch',
    'submit_fact_conflict_verification',
    'submit_editorial_review',
  ].map((tool) => ({
    tool,
    selected: 'high',
    supported: ['off', 'low', 'high'],
    expected: 'low',
  })),
  {
    tool: 'submit_creation_review',
    selected: 'high',
    supported: ['off', 'low', 'high'],
    expected: 'low',
  },
  {
    tool: 'submit_creation_review',
    selected: 'xhigh',
    supported: ['low', 'medium', 'xhigh'],
    expected: 'low',
  },
  {
    tool: 'submit_creation_review',
    selected: 'high',
    supported: ['off', 'high', 'medium'],
    expected: 'high',
  },
  {
    tool: 'submit_creation_review',
    selected: 'off',
    supported: ['off', 'low', 'high'],
    expected: 'off',
  },
  {
    tool: 'submit_creation',
    selected: 'high',
    supported: ['off', 'low', 'high'],
    expected: 'high',
  },
])(
  'uses supported bounded reasoning only for review: $tool $selected → $expected',
  async ({ tool, selected, supported, expected }) => {
    const handleAgentRuntimeRequest = vi.fn(async () => ({
      ok: true as const,
      operation: 'agent-runtime.execute' as const,
      requestId: randomUUID(),
      result: { stopReason: 'completed' as const, output: { issues: [], uncertainties: [] } },
    }));
    const settings = {
      profiles: [
        {
          id: 'test',
          baseUrl: 'https://example.test/v1',
          authentication: { kind: 'none' },
          models: [{ id: 'test', reasoningEfforts: supported }],
        },
      ],
      selection: { providerId: 'test', modelId: 'test', reasoningEffort: selected },
    } as TextModelSettings;
    await executeStructuredTextTask({ handleAgentRuntimeRequest }, settings, {
      systemPrompt: 'Review',
      userPrompt: 'Full source and candidate',
      outputTool: {
        name: tool,
        label: '提交',
        description: '提交',
        parameters: { type: 'object' },
      },
    });
    expect(handleAgentRuntimeRequest).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          model: expect.objectContaining({ id: 'test', reasoningEffort: expected }),
        }),
      }),
    );
    expect(settings.selection.reasoningEffort).toBe(selected);
  },
);

test('official Flash review uses low even when an older stored snapshot omitted that capability', async () => {
  const handleAgentRuntimeRequest = vi.fn(async () => ({
    ok: true as const,
    operation: 'agent-runtime.execute' as const,
    requestId: randomUUID(),
    result: { stopReason: 'completed' as const, output: { issues: [], uncertainties: [] } },
  }));
  const settings = {
    profiles: [
      {
        id: 'deepseek',
        protocol: 'dsh-catalog',
        source: 'dsh-catalog',
        catalogProviderId: 'deepseek',
        baseUrl: 'https://api.deepseek.com',
        authentication: { kind: 'none' },
        models: [{ id: 'deepseek-v4-flash', reasoningEfforts: ['off', 'high', 'medium', 'max'] }],
      },
    ],
    selection: { providerId: 'deepseek', modelId: 'deepseek-v4-flash', reasoningEffort: 'high' },
  } as TextModelSettings;
  await executeStructuredTextTask({ handleAgentRuntimeRequest }, settings, {
    systemPrompt: 'Review',
    userPrompt: 'Source and candidate',
    outputTool: {
      name: 'submit_creation_review',
      label: 'Review',
      description: 'Review',
      parameters: { type: 'object' },
    },
  });
  expect(handleAgentRuntimeRequest).toHaveBeenCalledWith(
    expect.objectContaining({
      payload: expect.objectContaining({
        model: expect.objectContaining({ reasoningEffort: 'low' }),
      }),
    }),
  );
  expect(settings.profiles[0]!.models[0]!.reasoningEfforts).toEqual([
    'off',
    'high',
    'medium',
    'max',
  ]);
});

test.each(['submit_screenplay_candidate', 'submit_creation_review'])(
  'official MiniMax M3 disables adaptive thinking for structured task %s',
  async (outputToolName) => {
    const handleAgentRuntimeRequest = vi.fn(async () => ({
      ok: true as const,
      operation: 'agent-runtime.execute' as const,
      requestId: randomUUID(),
      result: { stopReason: 'completed' as const, output: { title: '候选' } },
    }));
    const settings = {
      profiles: [
        {
          id: 'minimaxi',
          protocol: 'openai-completions',
          baseUrl: 'https://api.minimaxi.com/v1',
          authentication: { kind: 'none' },
          models: [
            {
              id: 'MiniMax-M3',
              reasoningEfforts: ['off', 'minimal', 'low', 'medium', 'high', 'xhigh'],
            },
          ],
        },
      ],
      selection: { providerId: 'minimaxi', modelId: 'MiniMax-M3', reasoningEffort: 'high' },
    } as TextModelSettings;
    await executeStructuredTextTask({ handleAgentRuntimeRequest }, settings, {
      systemPrompt: 'Create a structured screenplay',
      userPrompt: 'Source',
      outputTool: {
        name: outputToolName,
        label: 'Submit',
        description: 'Submit',
        parameters: { type: 'object' },
      },
    });
    expect(handleAgentRuntimeRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          model: expect.objectContaining({ reasoningEffort: 'off' }),
        }),
      }),
    );
    expect(settings.selection.reasoningEffort).toBe('high');
  },
);
