import { DEEPSEEK_API_BASE_URL, DEEPSEEK_CREDENTIAL_REF } from '@narrativeos/contracts';
import { describe, expect, it, vi } from 'vitest';

import { AiProviderConnectionError, AiProviderService } from './ai-provider-service';
import type { CredentialBroker } from './credential-broker';

describe('AiProviderService connection test', () => {
  it('authenticates against the fixed models endpoint without sending project content', async () => {
    const secret = 'sk-private-test-value';
    const providerFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 200 }));
    const service = new AiProviderService(broker(secret), providerFetch);

    await expect(service.testDeepSeekConnection()).resolves.toMatchObject({
      endpoint: `${DEEPSEEK_API_BASE_URL}/models`,
      providerId: 'deepseek',
      status: 'ready',
    });
    expect(providerFetch).toHaveBeenCalledWith(`${DEEPSEEK_API_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${secret}` },
      method: 'GET',
      signal: expect.any(AbortSignal),
    });
    expect(JSON.stringify(providerFetch.mock.calls)).not.toContain('projectId');
    expect(JSON.stringify(await service.testDeepSeekConnection())).not.toContain(secret);
  });

  it.each([
    [401, 'authentication_rejected', false],
    [403, 'authentication_rejected', false],
    [429, 'provider_rejected', false],
    [503, 'provider_rejected', true],
  ] as const)('maps HTTP %s to a redacted stable failure', async (status, reason, retryable) => {
    const service = new AiProviderService(
      broker('sk-private-test-value'),
      vi.fn<typeof fetch>().mockResolvedValue(new Response('private provider body', { status })),
    );

    await expect(service.testDeepSeekConnection()).rejects.toMatchObject({ reason, retryable });
  });

  it('maps missing credentials without exposing the broker error', async () => {
    const service = new AiProviderService({
      ...broker('unused'),
      resolve: vi.fn(async () => {
        throw new Error('private broker details');
      }),
    });

    await expect(service.testDeepSeekConnection()).rejects.toEqual(
      new AiProviderConnectionError('credential_unavailable', false),
    );
  });

  it('aborts a stalled request at the configured deadline', async () => {
    const providerFetch = vi.fn<typeof fetch>().mockImplementation(
      async (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          });
        }),
    );
    const service = new AiProviderService(broker('sk-private-test-value'), providerFetch, 1);

    await expect(service.testDeepSeekConnection()).rejects.toMatchObject({
      reason: 'timeout',
      retryable: true,
    });
  });
});

function broker(secret: string): CredentialBroker {
  return {
    deleteDeepSeekCredential: vi.fn(),
    getDeepSeekStatus: vi.fn(async () => ({ configured: true, secureStorageAvailable: true })),
    resolve: vi.fn(async (credentialRef) => {
      expect(credentialRef).toBe(DEEPSEEK_CREDENTIAL_REF);
      return secret;
    }),
    saveDeepSeekCredential: vi.fn(),
  };
}
