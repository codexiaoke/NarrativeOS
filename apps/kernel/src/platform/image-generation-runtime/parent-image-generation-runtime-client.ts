import {
  IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION,
  imageGenerationRuntimeCancelRequestSchema,
  imageGenerationRuntimeResponseSchema,
  type ImageGenerationRuntimeGenerateRequest,
  type ImageGenerationRuntimeGenerateResponse,
  type ImageGenerationRuntimeRequest,
  type ImageGenerationRuntimeResponse,
} from '@narrativeos/contracts/internal';

import type { ImageGenerationRuntimePort } from './image-generation-runtime-port';

interface ParentPort {
  postMessage(message: unknown): void;
}

interface PendingRequest {
  readonly reject: (error: Error) => void;
  readonly resolve: (response: ImageGenerationRuntimeResponse) => void;
  readonly timeout: ReturnType<typeof setTimeout>;
}

export class ParentImageGenerationRuntimeClient implements ImageGenerationRuntimePort {
  readonly #pending = new Map<string, PendingRequest>();

  public constructor(private readonly port: ParentPort) {}

  public generate(
    request: ImageGenerationRuntimeGenerateRequest,
  ): Promise<ImageGenerationRuntimeGenerateResponse> {
    return this.#request(request, 190_000).then((response) => {
      if (response.operation !== request.operation) {
        throw new Error('Image Generation Runtime response mismatch.');
      }
      return response;
    });
  }

  public cancel(executionRequestId: string): Promise<boolean> {
    const request = imageGenerationRuntimeCancelRequestSchema.parse({
      operation: IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION,
      payload: { executionRequestId },
      requestId: crypto.randomUUID(),
    });
    return this.#request(request, 5_000).then((response) => {
      if (response.operation !== IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION) return false;
      return response.result.cancelled;
    });
  }

  public handleMessage(message: unknown): boolean {
    const response = imageGenerationRuntimeResponseSchema.safeParse(message);
    if (!response.success) return false;
    const pending = this.#pending.get(response.data.requestId);
    if (pending === undefined) return true;
    clearTimeout(pending.timeout);
    this.#pending.delete(response.data.requestId);
    pending.resolve(response.data);
    return true;
  }

  public close(): void {
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('Image Generation Runtime client closed.'));
    }
    this.#pending.clear();
  }

  #request(
    request: ImageGenerationRuntimeRequest,
    timeoutMilliseconds: number,
  ): Promise<ImageGenerationRuntimeResponse> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.#pending.delete(request.requestId);
        reject(new Error('Image Generation Runtime request timed out.'));
      }, timeoutMilliseconds);
      this.#pending.set(request.requestId, { reject, resolve, timeout });
      try {
        this.port.postMessage(request);
      } catch (error) {
        clearTimeout(timeout);
        this.#pending.delete(request.requestId);
        reject(
          error instanceof Error ? error : new Error('Image Generation Runtime is unavailable.'),
        );
      }
    });
  }
}
