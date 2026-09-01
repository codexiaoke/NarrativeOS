import { z } from 'zod';

import { requestIdSchema } from './protocol';

export const IMAGE_GENERATION_RUNTIME_GENERATE_OPERATION =
  'image-generation-runtime.generate' as const;
export const IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION = 'image-generation-runtime.cancel' as const;

export const imageGenerationRuntimeFailureCodeSchema = z.enum([
  'AUTHENTICATION_REJECTED',
  'CANCELLED',
  'IMAGE_PROVIDER_NOT_CONFIGURED',
  'NETWORK_UNAVAILABLE',
  'PROVIDER_QUOTA_EXHAUSTED',
  'PROVIDER_REJECTED',
  'RESPONSE_INVALID',
  'TIMEOUT',
]);

const imageGenerationPayloadSchema = z
  .object({
    executionRequestId: z.uuid(),
    preferredModelId: z.string().trim().min(1).max(240),
    privacy: z.enum(['cloud_allowed', 'local_only']),
    prompt: z.string().trim().min(1).max(30_000),
    requestedHeightPixels: z.number().int().min(64).max(16_384),
    requestedWidthPixels: z.number().int().min(64).max(16_384),
  })
  .strict();

export const imageGenerationRuntimeGenerateRequestSchema = z
  .object({
    operation: z.literal(IMAGE_GENERATION_RUNTIME_GENERATE_OPERATION),
    payload: imageGenerationPayloadSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const imageGenerationRuntimeCancelRequestSchema = z
  .object({
    operation: z.literal(IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION),
    payload: z.object({ executionRequestId: z.uuid() }).strict(),
    requestId: requestIdSchema,
  })
  .strict();

const imageBytesSchema = z
  .instanceof(Uint8Array)
  .refine((bytes) => bytes.byteLength >= 24 && bytes.byteLength <= 67_108_864, {
    message: 'Generated image bytes are outside the supported size.',
  });

export const imageGenerationRuntimeGenerateResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      operation: z.literal(IMAGE_GENERATION_RUNTIME_GENERATE_OPERATION),
      requestId: requestIdSchema,
      result: z
        .object({
          bytes: imageBytesSchema,
          executionMode: z.enum(['cloud', 'local']),
          executionRequestId: z.uuid(),
          externalExecutionRef: z.string().trim().min(1).max(500).nullable(),
          heightPixels: z.number().int().min(64).max(16_384),
          mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
          modelId: z.string().trim().min(1).max(240),
          providerId: z.string().trim().min(1).max(120),
          revisedPrompt: z.string().trim().min(1).max(30_000).nullable(),
          widthPixels: z.number().int().min(64).max(16_384),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      error: z
        .object({
          code: imageGenerationRuntimeFailureCodeSchema,
          message: z.string().trim().min(1).max(300),
          retryable: z.boolean(),
        })
        .strict(),
      ok: z.literal(false),
      operation: z.literal(IMAGE_GENERATION_RUNTIME_GENERATE_OPERATION),
      requestId: requestIdSchema,
    })
    .strict(),
]);

export const imageGenerationRuntimeCancelResponseSchema = z
  .object({
    ok: z.literal(true),
    operation: z.literal(IMAGE_GENERATION_RUNTIME_CANCEL_OPERATION),
    requestId: requestIdSchema,
    result: z.object({ cancelled: z.boolean() }).strict(),
  })
  .strict();

export const imageGenerationRuntimeRequestSchema = z.union([
  imageGenerationRuntimeGenerateRequestSchema,
  imageGenerationRuntimeCancelRequestSchema,
]);
export const imageGenerationRuntimeResponseSchema = z.union([
  imageGenerationRuntimeGenerateResponseSchema,
  imageGenerationRuntimeCancelResponseSchema,
]);

export type ImageGenerationRuntimeFailureCode = z.infer<
  typeof imageGenerationRuntimeFailureCodeSchema
>;
export type ImageGenerationRuntimeGenerateRequest = z.infer<
  typeof imageGenerationRuntimeGenerateRequestSchema
>;
export type ImageGenerationRuntimeGenerateResponse = z.infer<
  typeof imageGenerationRuntimeGenerateResponseSchema
>;
export type ImageGenerationRuntimeRequest = z.infer<typeof imageGenerationRuntimeRequestSchema>;
export type ImageGenerationRuntimeResponse = z.infer<typeof imageGenerationRuntimeResponseSchema>;
