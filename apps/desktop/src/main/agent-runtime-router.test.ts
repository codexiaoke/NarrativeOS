import { describe, expect, it, vi } from 'vitest';

import { AgentRuntimeRouter } from './agent-runtime-router';

const request = {
  operation: 'agent-runtime.execute' as const,
  payload: {
    model: {
      authentication: {
        credentialRef: 'narrativeos.provider.deepseek.api-key',
        kind: 'credential_ref' as const,
      },
      baseUrl: 'https://api.deepseek.com',
      id: 'deepseek-v4-flash',
      providerId: 'deepseek' as const,
    },
    outputTool: {
      description: '提交候选',
      label: '候选',
      name: 'submit_candidate',
      parameters: { properties: {}, type: 'object' },
    },
    runId: '33333333-3333-4333-8333-333333333333',
    systemPrompt: '系统提示',
    userPrompt: '用户任务',
  },
  requestId: '44444444-4444-4444-8444-444444444444',
};

describe('AgentRuntimeRouter', () => {
  it('routes a valid internal request and validates the correlated response', async () => {
    const router = new AgentRuntimeRouter();
    const handler = vi.fn(async () => ({
      ok: true as const,
      operation: 'agent-runtime.execute' as const,
      requestId: request.requestId,
      result: { output: { title: '雨夜站台' }, stopReason: 'completed' as const },
    }));
    router.setHandler(handler);

    await expect(router.handle(request)).resolves.toMatchObject({
      ok: true,
      result: { output: { title: '雨夜站台' } },
    });
    expect(handler).toHaveBeenCalledWith(request);
  });

  it('fails closed when the DSH handler is unavailable and ignores unrelated messages', async () => {
    const router = new AgentRuntimeRouter();
    await expect(router.handle(request)).resolves.toMatchObject({
      error: { code: 'AGENT_RUNTIME_UNAVAILABLE' },
      ok: false,
    });
    await expect(router.handle({ operation: 'project.open' })).resolves.toBeUndefined();
  });
});
