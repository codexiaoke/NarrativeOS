import path from 'node:path';
import { deflateSync } from 'node:zlib';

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
  ImageGenerationProviderError,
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

const openAiProfile: AiProviderProfile = {
  authentication: {
    credentialRef: 'nos.credential.ai-provider.openai',
    kind: 'api-key',
  },
  baseUrl: 'https://api.openai.com/v1',
  catalogProviderId: 'openai',
  displayName: 'OpenAI',
  id: 'openai',
  maxImageBytes: 67_108_864,
  models: [
    {
      contextWindow: 128_000,
      description: 'OpenAI multimodal model',
      id: 'gpt-4o',
      input: ['text', 'image'],
      maxOutputTokens: 16_384,
      name: 'GPT-4o',
      reasoningEfforts: ['off'],
    },
  ],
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

  it('generates a verified PNG through an OpenAI image profile without exposing its secret', async () => {
    const secret = 'sk-openai-private-test';
    const bytes = pngBytes(1536, 1024);
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json(
        {
          data: [{ b64_json: Buffer.from(bytes).toString('base64'), revised_prompt: 'refined' }],
        },
        { headers: { 'x-request-id': 'image-request-123' } },
      ),
    );
    const service = new AiProviderService(imageBroker(secret), [], providerFetch);

    await expect(
      service.generateImage(imageSettings(), {
        executionRequestId: '11111111-1111-4111-8111-111111111111',
        preferredModelId: 'gpt-image-2',
        privacy: 'cloud_allowed',
        prompt: '电影分镜：父亲在旧房间门口停步。',
        requestedHeightPixels: 1080,
        requestedWidthPixels: 1920,
      }),
    ).resolves.toMatchObject({
      executionMode: 'cloud',
      externalExecutionRef: 'image-request-123',
      heightPixels: 1024,
      mediaType: 'image/png',
      modelId: 'gpt-image-2',
      providerId: 'openai',
      revisedPrompt: 'refined',
      widthPixels: 1536,
    });
    expect(providerFetch).toHaveBeenCalledWith(
      'https://api.openai.com/v1/images/generations',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: `Bearer ${secret}`,
          'Idempotency-Key': '11111111-1111-4111-8111-111111111111',
        }),
        method: 'POST',
        redirect: 'manual',
      }),
    );
    const requestBody = JSON.parse(
      String((providerFetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body),
    ) as Record<string, unknown>;
    expect(requestBody).toMatchObject({
      model: 'gpt-image-2',
      output_format: 'png',
      quality: 'medium',
      size: '1536x1024',
    });
    expect(JSON.stringify(requestBody)).not.toContain(secret);
  });

  it('does not mistake a text-only DeepSeek profile for an image provider', async () => {
    const providerFetch = vi.fn<typeof fetch>();
    const service = new AiProviderService(broker('sk-private-test-value'), [], providerFetch);
    await expect(
      service.generateImage(settings(), {
        executionRequestId: '11111111-1111-4111-8111-111111111111',
        preferredModelId: 'gpt-image-2',
        privacy: 'cloud_allowed',
        prompt: '分镜画面',
        requestedHeightPixels: 1024,
        requestedWidthPixels: 1024,
      }),
    ).rejects.toEqual(new ImageGenerationProviderError('IMAGE_PROVIDER_NOT_CONFIGURED', false));
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it('prefers the profile that explicitly declares the requested image model', async () => {
    const exactProfile: AiProviderProfile = {
      ...openAiProfile,
      authentication: {
        credentialRef: 'nos.credential.ai-provider.image-lab',
        kind: 'api-key',
      },
      baseUrl: 'https://images.example.com/v1',
      catalogProviderId: undefined,
      displayName: 'Image Lab',
      id: 'image-lab',
      models: [{ ...openAiProfile.models[0]!, id: 'gpt-image-2', name: 'GPT Image 2' }],
      protocol: 'openai-responses',
      source: 'custom',
    };
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        data: [{ b64_json: Buffer.from(pngBytes(1024, 1024)).toString('base64') }],
      }),
    );
    const credentialBroker: CredentialBroker = {
      ...imageBroker('unused'),
      resolve: vi.fn(async (credentialRef) => {
        expect(credentialRef).toBe('nos.credential.ai-provider.image-lab');
        return 'sk-image-lab';
      }),
    };
    const service = new AiProviderService(credentialBroker, [], providerFetch);
    await service.generateImage(
      { ...imageSettings(), profiles: [openAiProfile, exactProfile] },
      {
        executionRequestId: '11111111-1111-4111-8111-111111111111',
        preferredModelId: 'gpt-image-2',
        privacy: 'cloud_allowed',
        prompt: '分镜画面',
        requestedHeightPixels: 1024,
        requestedWidthPixels: 1024,
      },
    );
    expect(providerFetch.mock.calls[0]?.[0]).toBe(
      'https://images.example.com/v1/images/generations',
    );
  });

  it('keeps the explicitly selected compatible provider when another image profile exists', async () => {
    const exactProfile: AiProviderProfile = {
      ...openAiProfile,
      baseUrl: 'https://images.example.com/v1',
      catalogProviderId: undefined,
      displayName: 'Image Lab',
      id: 'image-lab',
      models: [{ ...openAiProfile.models[0]!, id: 'gpt-image-2', name: 'GPT Image 2' }],
      protocol: 'openai-responses',
      source: 'custom',
    };
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        data: [{ b64_json: Buffer.from(pngBytes(1024, 1024)).toString('base64') }],
      }),
    );
    const service = new AiProviderService(imageBroker('sk-openai-private-test'), [], providerFetch);
    await service.generateImage(
      {
        ...imageSettings(),
        profiles: [openAiProfile, exactProfile],
        selection: { modelId: 'gpt-4o', providerId: 'openai', reasoningEffort: 'off' },
      },
      {
        executionRequestId: '11111111-1111-4111-8111-111111111111',
        preferredModelId: 'gpt-image-2',
        privacy: 'cloud_allowed',
        prompt: '分镜画面',
        requestedHeightPixels: 1024,
        requestedWidthPixels: 1024,
      },
    );
    expect(providerFetch.mock.calls[0]?.[0]).toBe('https://api.openai.com/v1/images/generations');
  });

  it('blocks a cloud image profile for local-only material before resolving credentials', async () => {
    const credentialBroker = imageBroker('sk-openai-private-test');
    const providerFetch = vi.fn<typeof fetch>();
    const service = new AiProviderService(credentialBroker, [], providerFetch);
    await expect(
      service.generateImage(imageSettings(), {
        executionRequestId: '11111111-1111-4111-8111-111111111111',
        preferredModelId: 'gpt-image-2',
        privacy: 'local_only',
        prompt: '私有分镜画面',
        requestedHeightPixels: 1024,
        requestedWidthPixels: 1024,
      }),
    ).rejects.toMatchObject({ code: 'IMAGE_PROVIDER_NOT_CONFIGURED' });
    expect(credentialBroker.resolve).not.toHaveBeenCalled();
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it('rejects forged image bytes and maps exhausted quota without leaking provider content', async () => {
    const invalidService = new AiProviderService(
      imageBroker('sk-openai-private-test'),
      [],
      vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          data: [{ b64_json: Buffer.from(pngHeaderOnly(1024, 1024)).toString('base64') }],
        }),
      ),
    );
    const input = {
      executionRequestId: '11111111-1111-4111-8111-111111111111',
      preferredModelId: 'gpt-image-2',
      privacy: 'cloud_allowed' as const,
      prompt: '分镜画面',
      requestedHeightPixels: 1024,
      requestedWidthPixels: 1024,
    };
    await expect(invalidService.generateImage(imageSettings(), input)).rejects.toMatchObject({
      code: 'RESPONSE_INVALID',
      retryable: false,
    });

    const quotaService = new AiProviderService(
      imageBroker('sk-openai-private-test'),
      [],
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          Response.json(
            { error: { code: 'insufficient_quota', message: 'private account details' } },
            { status: 429 },
          ),
        ),
    );
    await expect(quotaService.generateImage(imageSettings(), input)).rejects.toEqual(
      new ImageGenerationProviderError('PROVIDER_QUOTA_EXHAUSTED', false),
    );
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

function imageSettings(): TextModelSettings {
  return {
    profiles: [deepSeekProfile, openAiProfile],
    revision: 3,
    selection: {
      modelId: 'deepseek-v4-flash',
      providerId: 'deepseek',
      reasoningEffort: 'high',
    },
    updatedAt: '2026-09-01T10:00:00.000Z',
  };
}

function imageBroker(secret: string): CredentialBroker {
  return {
    delete: vi.fn(),
    getStatus: vi.fn(async () => ({ configured: true, secureStorageAvailable: true })),
    resolve: vi.fn(async (credentialRef) => {
      expect(credentialRef).toBe('nos.credential.ai-provider.openai');
      return secret;
    }),
    save: vi.fn(),
  };
}

function pngBytes(width: number, height: number): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const decoded = Buffer.alloc((1 + width * 4) * height);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(decoded)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pngHeaderOnly(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, 'ascii');
  const chunk = Buffer.alloc(12 + data.byteLength);
  chunk.writeUInt32BE(data.byteLength, 0);
  typeBytes.copy(chunk, 4);
  Buffer.from(data).copy(chunk, 8);
  chunk.writeUInt32BE(
    pngTestCrc32(Buffer.concat([typeBytes, Buffer.from(data)])),
    8 + data.byteLength,
  );
  return chunk;
}

function pngTestCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) === 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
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
