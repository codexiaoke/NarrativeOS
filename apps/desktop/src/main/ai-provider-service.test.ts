import path from 'node:path';

import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  aiProviderCatalogSchema,
  type AiProviderPreset,
  type AiProviderProfile,
  type TextModelSettings,
} from '@narrativeos/contracts';
import { describe, expect, it, vi } from 'vitest';

import {
  AiProviderConnectionError,
  AiProviderService,
  loadAiProviderPresets,
} from './ai-provider-service';
import type { CredentialBroker } from './credential-broker';

const deepSeekPreset: AiProviderPreset = {
  api: 'openai-completions',
  baseUrl: DEEPSEEK_API_BASE_URL,
  catalogProviderId: 'deepseek',
  displayName: 'DeepSeek',
  models: [
    {
      contextWindow: 1_000_000,
      description: 'DeepSeek model',
      id: 'deepseek-v4-flash',
      input: ['text'],
      maxOutputTokens: 384_000,
      name: 'DeepSeek V4 Flash',
      reasoningEfforts: ['off', 'high', 'max'],
    },
  ],
  requiresApiKey: true,
};

const deepSeekProfile: AiProviderProfile = {
  authentication: { credentialRef: DEEPSEEK_CREDENTIAL_REF, kind: 'api-key' },
  baseUrl: DEEPSEEK_API_BASE_URL,
  catalogProviderId: 'deepseek',
  displayName: 'DeepSeek',
  id: 'deepseek',
  maxImageBytes: 20_971_520,
  models: deepSeekPreset.models,
  protocol: 'dsh-catalog',
  requestTimeoutMs: 120_000,
  source: 'dsh-catalog',
};

describe('AiProviderService', () => {
  it('loads and validates the complete catalog generated from the pinned DSH version', async () => {
    const presets = await loadAiProviderPresets(
      path.resolve(import.meta.dirname, '../../../../resources/dsh/model-catalog.json'),
    );
    expect(presets.length).toBeGreaterThan(20);
    expect(
      presets.find((preset) => preset.catalogProviderId === 'openai')?.models.length,
    ).toBeGreaterThan(10);
    expect(presets.find((preset) => preset.catalogProviderId === 'anthropic')).toBeDefined();
    expect(presets.find((preset) => preset.catalogProviderId === 'openrouter')).toBeDefined();
  });

  it('merges secure per-Profile status without returning a credential', async () => {
    const secret = 'sk-private-test-value';
    const service = new AiProviderService(broker(secret), [deepSeekPreset]);
    const catalog = await service.getCatalog(settings());

    expect(catalog).toMatchObject({
      presets: [{ catalogProviderId: 'deepseek' }],
      profiles: [{ configured: true, profile: { id: 'deepseek' } }],
      selection: { modelId: 'deepseek-v4-flash', providerId: 'deepseek' },
    });
    expect(JSON.stringify(catalog)).not.toContain(secret);
    expect(() => aiProviderCatalogSchema.parse(catalog)).not.toThrow();
  });

  it('authenticates against the selected Profile endpoint without sending project content', async () => {
    const secret = 'sk-private-test-value';
    const providerFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 200 }));
    const service = new AiProviderService(broker(secret), [deepSeekPreset], providerFetch);

    await expect(service.testConnection(deepSeekProfile)).resolves.toMatchObject({
      endpoint: `${DEEPSEEK_API_BASE_URL}/models`,
      profileId: 'deepseek',
      status: 'ready',
    });
    expect(providerFetch).toHaveBeenCalledWith(`${DEEPSEEK_API_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${secret}` },
      method: 'GET',
      redirect: 'manual',
      signal: expect.any(AbortSignal),
    });
    expect(JSON.stringify(providerFetch.mock.calls)).not.toContain('projectId');
    expect(JSON.stringify(await service.testConnection(deepSeekProfile))).not.toContain(secret);
  });

  it('discovers and normalizes models only for an OpenAI-compatible Profile', async () => {
    const customProfile: AiProviderProfile = {
      ...deepSeekProfile,
      baseUrl: 'http://127.0.0.1:11434/v1',
      catalogProviderId: undefined,
      displayName: 'Ollama',
      id: 'ollama',
      protocol: 'openai-completions',
      source: 'custom',
      authentication: { kind: 'none' },
    };
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        data: [{ id: 'qwen2.5:14b' }, { id: 'qwen2.5:14b' }, { id: 'gemma3:12b' }],
      }),
    );
    const service = new AiProviderService(broker('unused'), [deepSeekPreset], providerFetch);

    await expect(service.discoverModels(customProfile)).resolves.toEqual({
      models: [
        { id: 'gemma3:12b', name: 'gemma3:12b' },
        { id: 'qwen2.5:14b', name: 'qwen2.5:14b' },
      ],
      profileId: 'ollama',
    });
    expect(providerFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:11434/v1/models',
      expect.objectContaining({ headers: {} }),
    );
  });

  it('discovers models for an OpenAI-compatible DSH catalog Profile', async () => {
    const providerFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ data: [{ id: 'deepseek-v4-pro' }] }));
    const service = new AiProviderService(
      broker('sk-private-test-value'),
      [deepSeekPreset],
      providerFetch,
    );

    await expect(service.discoverModels(deepSeekProfile)).resolves.toEqual({
      models: [{ id: 'deepseek-v4-pro', name: 'deepseek-v4-pro' }],
      profileId: 'deepseek',
    });
    expect(providerFetch).toHaveBeenCalledWith(
      `${DEEPSEEK_API_BASE_URL}/models`,
      expect.objectContaining({
        headers: { Authorization: 'Bearer sk-private-test-value' },
      }),
    );
  });

  it.each([
    [401, 'authentication_rejected', false],
    [403, 'authentication_rejected', false],
    [429, 'provider_rejected', false],
    [503, 'provider_rejected', true],
  ] as const)('maps HTTP %s to a redacted stable failure', async (status, reason, retryable) => {
    const service = new AiProviderService(
      broker('sk-private-test-value'),
      [deepSeekPreset],
      vi.fn<typeof fetch>().mockResolvedValue(new Response('private provider body', { status })),
    );

    await expect(service.testConnection(deepSeekProfile)).rejects.toMatchObject({
      reason,
      retryable,
    });
  });

  it('maps missing credentials without exposing the broker error', async () => {
    const service = new AiProviderService(
      {
        ...broker('unused'),
        resolve: vi.fn(async () => {
          throw new Error('private broker details');
        }),
      },
      [deepSeekPreset],
    );

    await expect(service.testConnection(deepSeekProfile)).rejects.toEqual(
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
    const service = new AiProviderService(
      broker('sk-private-test-value'),
      [deepSeekPreset],
      providerFetch,
      1,
    );

    await expect(service.testConnection(deepSeekProfile)).rejects.toMatchObject({
      reason: 'timeout',
      retryable: true,
    });
  });
});

function settings(): TextModelSettings {
  return {
    profiles: [deepSeekProfile],
    revision: 2,
    selection: {
      modelId: 'deepseek-v4-flash',
      providerId: 'deepseek',
      reasoningEffort: 'high',
    },
    updatedAt: '2026-08-29T10:00:00.000Z',
  };
}

function broker(secret: string): CredentialBroker {
  return {
    delete: vi.fn(),
    getStatus: vi.fn(async () => ({ configured: true, secureStorageAvailable: true })),
    resolve: vi.fn(async (credentialRef) => {
      expect(credentialRef).toBe(DEEPSEEK_CREDENTIAL_REF);
      return secret;
    }),
    save: vi.fn(),
  };
}
