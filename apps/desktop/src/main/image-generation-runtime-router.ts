import {
  IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION,
  IMAGE_GENERATION_RUNTIME_GENERATE_OPERATION,
  imageGenerationRuntimeCancelResponseSchema,
  imageGenerationRuntimeGenerateResponseSchema,
  imageGenerationRuntimeRequestSchema,
  imageGenerationRuntimeResponseSchema,
  type ImageGenerationRuntimeRequest,
  type ImageGenerationRuntimeResponse,
} from '@narrativeos/contracts/internal';

export type ImageGenerationRuntimeHandler = (
  request: ImageGenerationRuntimeRequest,
) => Promise<ImageGenerationRuntimeResponse>;

/** Validates and routes the Kernel child process' internal image-generation protocol. */
export class ImageGenerationRuntimeRouter {
  #handler: ImageGenerationRuntimeHandler | undefined;

  public setHandler(handler: ImageGenerationRuntimeHandler | undefined): void {
    this.#handler = handler;
  }

  public async handle(input: unknown): Promise<ImageGenerationRuntimeResponse | undefined> {
    const parsed = imageGenerationRuntimeRequestSchema.safeParse(input);
    if (!parsed.success) return undefined;
    const request = parsed.data;
    if (this.#handler === undefined) return unavailableResponse(request);
    try {
      const response = imageGenerationRuntimeResponseSchema.parse(await this.#handler(request));
      if (response.requestId !== request.requestId || response.operation !== request.operation) {
        return unavailableResponse(request);
      }
      return response;
    } catch {
      return unavailableResponse(request);
    }
  }
}

function unavailableResponse(
  request: ImageGenerationRuntimeRequest,
): ImageGenerationRuntimeResponse {
  if (request.operation === IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION) {
    return imageGenerationRuntimeCancelResponseSchema.parse({
      ok: true,
      operation: IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION,
      requestId: request.requestId,
      result: { cancelled: false },
    });
  }
  return imageGenerationRuntimeGenerateResponseSchema.parse({
    error: {
      code: 'IMAGE_PROVIDER_NOT_CONFIGURED',
      message: '图片生成服务暂时不可用。',
      retryable: false,
    },
    ok: false,
    operation: IMAGE_GENERATION_RUNTIME_GENERATE_OPERATION,
    requestId: request.requestId,
  });
}
