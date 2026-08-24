import { randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { DEEPSEEK_API_BASE_URL, DEEPSEEK_CREDENTIAL_REF } from '@narrativeos/contracts';
import {
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentRuntimeExecuteRequestSchema,
} from '@narrativeos/contracts/internal';

import { resolveAgentHostRequest } from './agent-host-request-resolver';
import type { CredentialBroker } from './credential-broker';

describe('resolveAgentHostRequest', () => {
  it('resolves the fixed DeepSeek CredentialRef only for the single Agent Host request', async () => {
    const resolve = vi.fn().mockResolvedValue('sk-private-test-value');
    const broker = fakeBroker(resolve);
    const request = createRequest();

    const resolved = await resolveAgentHostRequest(request, broker);

    expect(resolve).toHaveBeenCalledWith(DEEPSEEK_CREDENTIAL_REF);
    if (resolved.operation !== AGENT_RUNTIME_EXECUTE_OPERATION)
      throw new Error('Unexpected request.');
    expect(resolved.payload.model.authentication).toEqual({
      apiKey: 'sk-private-test-value',
      kind: 'api_key',
    });
    expect(JSON.stringify(request)).not.toContain('sk-private-test-value');
  });

  it('rejects an arbitrary cloud URL before resolving a credential', async () => {
    const resolve = vi.fn().mockResolvedValue('sk-private-test-value');
    const request = createRequest();
    await expect(
      resolveAgentHostRequest(
        agentRuntimeExecuteRequestSchema.parse({
          ...request,
          payload: {
            ...request.payload,
            model: { ...request.payload.model, baseUrl: 'https://example.com' },
          },
        }),
        fakeBroker(resolve),
      ),
    ).rejects.toThrow();
    expect(resolve).not.toHaveBeenCalled();
  });
});

function createRequest() {
  return agentRuntimeExecuteRequestSchema.parse({
    operation: AGENT_RUNTIME_EXECUTE_OPERATION,
    payload: {
      model: {
        authentication: { credentialRef: DEEPSEEK_CREDENTIAL_REF, kind: 'credential_ref' },
        baseUrl: DEEPSEEK_API_BASE_URL,
        id: 'deepseek-v4-flash',
        providerId: 'deepseek',
      },
      outputTool: {
        description: 'Submit a candidate.',
        label: 'Submit candidate',
        name: 'submit_candidate',
        parameters: { additionalProperties: false, properties: {}, type: 'object' },
      },
      runId: randomUUID(),
      systemPrompt: 'System prompt',
      userPrompt: 'User prompt',
    },
    requestId: randomUUID(),
  });
}

function fakeBroker(resolve: CredentialBroker['resolve']): CredentialBroker {
  return {
    deleteDeepSeekCredential: vi.fn(),
    getDeepSeekStatus: vi.fn(),
    resolve,
    saveDeepSeekCredential: vi.fn(),
  };
}
