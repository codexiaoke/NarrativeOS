import type { TextModelSettings } from '@narrativeos/contracts';
import { describe, expect, it, vi } from 'vitest';

import type { AiProviderService } from './ai-provider-service';
import { ImageGenerationProviderError } from './ai-provider-service';
import { ImageGenerationRuntimeService } from './image-generation-runtime-service';

const request = {
  operation: 'image-generation-runtime.generate' as const,
  payload: {
    executionRequestId: '11111111-1111-4111-8111-111111111111',
    preferredModelId: 'gpt-image-2',
    privacy: 'cloud_allowed' as const,
    prompt: '电影分镜画面',
    requestedHeightPixels: 1024,
    requestedWidthPixels: 1536,
  },
  requestId: '22222222-2222-4222-8222-222222222222',
};

describe('ImageGenerationRuntimeService', () => {
  it('returns verified provider output and maps stable redacted errors', async () => {
    const providers = {
      generateImage: vi.fn(async () => ({
        bytes: pngHeader(),
        executionMode: 'cloud' as const,
        externalExecutionRef: null,
        heightPixels: 1024,
        mediaType: 'image/png' as const,
        modelId: 'gpt-image-2',
        providerId: 'openai',
        revisedPrompt: null,
        widthPixels: 1536,
      })),
    } as unknown as AiProviderService;
    const service = new ImageGenerationRuntimeService(providers, {
      get: vi.fn(async () => settings()),
    });
    await expect(service.handle(request)).resolves.toMatchObject({
      ok: true,
      result: { executionRequestId: request.payload.executionRequestId },
    });

    vi.mocked(providers.generateImage).mockRejectedValueOnce(
      new ImageGenerationProviderError('PROVIDER_QUOTA_EXHAUSTED', false),
    );
    await expect(service.handle(request)).resolves.toEqual({
      error: {
        code: 'PROVIDER_QUOTA_EXHAUSTED',
        message: '图片模型额度不足，请补充额度后重试。',
        retryable: false,
      },
      ok: false,
      operation: request.operation,
      requestId: request.requestId,
    });
  });

  it('aborts an active generation through the correlated cancel request', async () => {
    let signal: AbortSignal | undefined;
    const providers = {
      generateImage: vi.fn(
        async (_settings: TextModelSettings, _payload: unknown, currentSignal: AbortSignal) => {
          signal = currentSignal;
          return new Promise<never>((_resolve, reject) => {
            currentSignal.addEventListener(
              'abort',
              () => reject(new ImageGenerationProviderError('CANCELLED', true)),
              { once: true },
            );
          });
        },
      ),
    } as unknown as AiProviderService;
    const service = new ImageGenerationRuntimeService(providers, {
      get: vi.fn(async () => settings()),
    });
    const generation = service.handle(request);
    await vi.waitFor(() => expect(signal).toBeDefined());
    await expect(
      service.handle({
        operation: 'image-generation-runtime.cancel',
        payload: { executionRequestId: request.payload.executionRequestId },
        requestId: '33333333-3333-4333-8333-333333333333',
      }),
    ).resolves.toMatchObject({ result: { cancelled: true } });
    await expect(generation).resolves.toMatchObject({ error: { code: 'CANCELLED' }, ok: false });
  });
});

function pngHeader(): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, 1536);
  view.setUint32(20, 1024);
  return bytes;
}

function settings(): TextModelSettings {
  return {
    profiles: [
      {
        authentication: { credentialRef: 'nos.credential.ai-provider.openai', kind: 'api-key' },
        baseUrl: 'https://api.openai.com/v1',
        catalogProviderId: 'openai',
        displayName: 'OpenAI',
        id: 'openai',
        maxImageBytes: 67_108_864,
        models: [
          {
            contextWindow: 128_000,
            description: 'OpenAI',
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
      },
    ],
    revision: 1,
    selection: { modelId: 'gpt-4o', providerId: 'openai', reasoningEffort: 'off' },
    updatedAt: '2026-09-01T00:00:00.000Z',
  };
}
