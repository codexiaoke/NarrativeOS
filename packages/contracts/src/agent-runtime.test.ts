import { expect, test } from 'vitest';
import {
  agentRuntimeExecuteRequestSchema,
  agentHostRuntimeExecuteRequestSchema,
  MAX_AGENT_USER_PROMPT_CHARACTERS,
} from './agent-runtime';

test('both runtime hops accept the internal creation budget and reject overflow', () => {
  const request = {
    operation: 'agent-runtime.execute',
    requestId: '00000000-0000-4000-8000-000000000001',
    payload: {
      runId: '00000000-0000-4000-8000-000000000002',
      systemPrompt: 'Write',
      userPrompt: '文'.repeat(MAX_AGENT_USER_PROMPT_CHARACTERS),
      outputTool: {
        name: 'submit_text',
        label: 'Submit',
        description: 'Submit result',
        parameters: {},
      },
      model: {
        baseUrl: 'https://example.com',
        id: 'model',
        providerId: 'test',
        authentication: { kind: 'none' },
      },
    },
  };
  for (const schema of [agentRuntimeExecuteRequestSchema, agentHostRuntimeExecuteRequestSchema]) {
    expect(schema.safeParse(request).success).toBe(true);
    expect(
      schema.safeParse({
        ...request,
        payload: { ...request.payload, userPrompt: request.payload.userPrompt + '字' },
      }).success,
    ).toBe(false);
  }
});
