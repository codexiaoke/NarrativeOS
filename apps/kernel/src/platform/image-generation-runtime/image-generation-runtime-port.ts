import type {
  ImageGenerationRuntimeGenerateRequest,
  ImageGenerationRuntimeGenerateResponse,
} from '@narrativeos/contracts/internal';

export interface ImageGenerationRuntimePort {
  cancel(executionRequestId: string): Promise<boolean>;
  generate(
    request: ImageGenerationRuntimeGenerateRequest,
  ): Promise<ImageGenerationRuntimeGenerateResponse>;
}
