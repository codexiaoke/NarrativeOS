import { expect, it, vi } from 'vitest';
import type { TextModelSettings } from '@narrativeos/contracts';
import type { AgentRuntimeRequest } from '@narrativeos/contracts/internal';
import { evaluateStructuredReplay } from './structured-replay';

const settings = {
  profiles: [{ id: 'test', baseUrl: 'https://example.test/v1', authentication: { kind: 'none' } }],
  selection: { providerId: 'test', modelId: 'fixture', reasoningEffort: 'off' },
} as TextModelSettings;
const input = {
  systemPrompt: '只修正关联',
  userPrompt: '原正式来源',
  parameters: { type: 'object', properties: { patches: { type: 'array' } }, required: ['patches'] },
  outputToolName: 'submit_shot_coverage_bindings',
};

it('runs only the bounded output tool and keeps output acceptance separate from quality', async () => {
  const handleAgentRuntimeRequest = vi.fn(async (request: AgentRuntimeRequest) => ({
    ok: true as const,
    operation: 'agent-runtime.execute' as const,
    requestId: request.requestId,
    result: { output: { patches: [] }, stopReason: 'completed' as const },
  }));
  const result = await evaluateStructuredReplay({ handleAgentRuntimeRequest }, settings, input);
  expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(1);
  expect(handleAgentRuntimeRequest.mock.calls[0]?.[0]).toMatchObject({
    payload: {
      maxModelSteps: 2,
      outputTool: { name: 'submit_shot_coverage_bindings' },
      userPrompt: '原正式来源',
    },
  });
  expect(result).toMatchObject({
    passed: true,
    qualityVerified: false,
    formalProjectWrites: false,
  });
});

it('rejects extra input fields before any model execution', async () => {
  const handleAgentRuntimeRequest = vi.fn();
  await expect(
    evaluateStructuredReplay({ handleAgentRuntimeRequest }, settings, {
      ...input,
      tools: ['shell'],
    }),
  ).rejects.toThrow();
  expect(handleAgentRuntimeRequest).not.toHaveBeenCalled();
});
