import { describe, expect, it, vi } from 'vitest';

import { ImageGenerationRuntimeRouter } from './image-generation-runtime-router';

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

describe('ImageGenerationRuntimeRouter', () => {
  it('routes a valid request and validates a correlated binary response', async () => {
    const router = new ImageGenerationRuntimeRouter();
    const handler = vi.fn(async () => ({
      ok: true as const,
      operation: 'image-generation-runtime.generate' as const,
      requestId: request.requestId,
      result: {
        bytes: pngHeader(),
        executionMode: 'cloud' as const,
        executionRequestId: request.payload.executionRequestId,
        externalExecutionRef: 'request-1',
        heightPixels: 1024,
        mediaType: 'image/png' as const,
        modelId: 'gpt-image-2',
        providerId: 'openai',
        revisedPrompt: null,
        widthPixels: 1536,
      },
    }));
    router.setHandler(handler);

    await expect(router.handle(request)).resolves.toMatchObject({
      ok: true,
      result: { modelId: 'gpt-image-2', providerId: 'openai' },
    });
    expect(handler).toHaveBeenCalledWith(request);
  });

  it('fails closed without a handler and ignores unrelated messages', async () => {
    const router = new ImageGenerationRuntimeRouter();
    await expect(router.handle(request)).resolves.toMatchObject({
      error: { code: 'IMAGE_PROVIDER_NOT_CONFIGURED' },
      ok: false,
    });
    await expect(router.handle({ operation: 'project.open' })).resolves.toBeUndefined();
  });
});

function pngHeader(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(24));
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(bytes.buffer).setUint32(16, 1536);
  new DataView(bytes.buffer).setUint32(20, 1024);
  return bytes;
}
