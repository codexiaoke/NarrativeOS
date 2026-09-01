import {
  IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION,
  IMAGE_GENERATION_RUNTIME_GENERATE_OPERATION,
  imageGenerationRuntimeCancelResponseSchema,
  imageGenerationRuntimeGenerateResponseSchema,
  type ImageGenerationRuntimeRequest,
  type ImageGenerationRuntimeResponse,
} from '@narrativeos/contracts/internal';
import type { TextModelSettings } from '@narrativeos/contracts';

import { ImageGenerationProviderError } from './ai-provider-service';
import type { AiProviderService } from './ai-provider-service';

interface ModelConfigurationProvider {
  get(): Promise<TextModelSettings>;
}

export class ImageGenerationRuntimeService {
  readonly #controllers = new Map<string, AbortController>();

  public constructor(
    private readonly aiProviders: AiProviderService,
    private readonly modelConfiguration: ModelConfigurationProvider,
  ) {}

  public async handle(
    request: ImageGenerationRuntimeRequest,
  ): Promise<ImageGenerationRuntimeResponse> {
    if (request.operation === IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION) {
      const controller = this.#controllers.get(request.payload.executionRequestId);
      controller?.abort();
      return imageGenerationRuntimeCancelResponseSchema.parse({
        ok: true,
        operation: IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION,
        requestId: request.requestId,
        result: { cancelled: controller !== undefined },
      });
    }
    const executionRequestId = request.payload.executionRequestId;
    if (this.#controllers.has(executionRequestId)) {
      return failure(request, 'PROVIDER_REJECTED', false, '同一个图片任务正在执行。');
    }
    const controller = new AbortController();
    this.#controllers.set(executionRequestId, controller);
    try {
      const settings = await this.modelConfiguration.get();
      const result = await this.aiProviders.generateImage(
        settings,
        request.payload,
        controller.signal,
      );
      return imageGenerationRuntimeGenerateResponseSchema.parse({
        ok: true,
        operation: IMAGE_GENERATION_RUNTIME_GENERATE_OPERATION,
        requestId: request.requestId,
        result: { ...result, executionRequestId },
      });
    } catch (error) {
      const failureError =
        error instanceof ImageGenerationProviderError
          ? error
          : new ImageGenerationProviderError('NETWORK_UNAVAILABLE', true);
      return failure(
        request,
        failureError.code,
        failureError.retryable,
        messageFor(failureError.code),
      );
    } finally {
      this.#controllers.delete(executionRequestId);
    }
  }

  public close(): void {
    for (const controller of this.#controllers.values()) controller.abort();
    this.#controllers.clear();
  }
}

function failure(
  request: Extract<
    ImageGenerationRuntimeRequest,
    { readonly operation: typeof IMAGE_GENERATION_RUNTIME_GENERATE_OPERATION }
  >,
  code: ImageGenerationProviderError['code'],
  retryable: boolean,
  message: string,
): ImageGenerationRuntimeResponse {
  return imageGenerationRuntimeGenerateResponseSchema.parse({
    error: { code, message, retryable },
    ok: false,
    operation: IMAGE_GENERATION_RUNTIME_GENERATE_OPERATION,
    requestId: request.requestId,
  });
}

function messageFor(code: ImageGenerationProviderError['code']): string {
  switch (code) {
    case 'AUTHENTICATION_REJECTED':
      return '图片模型凭证无效，请在设置中重新保存。';
    case 'CANCELLED':
      return '图片生成已取消。';
    case 'IMAGE_PROVIDER_NOT_CONFIGURED':
      return '尚未配置可用的图片模型，请先在设置中添加 OpenAI 图片模型。';
    case 'NETWORK_UNAVAILABLE':
      return '图片模型网络暂时不可用。';
    case 'PROVIDER_QUOTA_EXHAUSTED':
      return '图片模型额度不足，请补充额度后重试。';
    case 'PROVIDER_REJECTED':
      return '图片模型拒绝了本次生成请求。';
    case 'RESPONSE_INVALID':
      return '图片模型返回了无法验证的图片。';
    case 'TIMEOUT':
      return '图片生成超时，请稍后重试。';
  }
}
