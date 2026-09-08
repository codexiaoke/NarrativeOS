import { randomUUID } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import type { TextModelSettings } from '@narrativeos/contracts';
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
