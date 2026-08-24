import { z } from 'zod';

import {
  PROTOCOL_VERSION,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const DEEPSEEK_PROVIDER_ID = 'deepseek' as const;
export const DEEPSEEK_API_BASE_URL = 'https://api.deepseek.com' as const;
export const DEEPSEEK_CREDENTIAL_REF = 'nos.credential.ai-provider.deepseek.default' as const;

export const AI_PROVIDER_GET_CATALOG_OPERATION = 'aiProvider.getCatalog' as const;
export const AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION =
  'aiProvider.saveDeepSeekCredential' as const;
export const AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION =
  'aiProvider.deleteDeepSeekCredential' as const;
export const AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION =
  'aiProvider.testDeepSeekConnection' as const;

export const AI_PROVIDER_GET_CATALOG_CHANNEL = 'narrativeos:ai-provider:get-catalog' as const;
export const AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_CHANNEL =
  'narrativeos:ai-provider:save-deepseek-credential' as const;
export const AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_CHANNEL =
  'narrativeos:ai-provider:delete-deepseek-credential' as const;
export const AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_CHANNEL =
  'narrativeos:ai-provider:test-deepseek-connection' as const;

export const deepSeekApiKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(500)
  .regex(/^[\x21-\x7e]+$/, 'API Key must contain printable ASCII characters only.');

export const deepSeekProviderStatusSchema = z
  .object({
    baseUrl: z.literal(DEEPSEEK_API_BASE_URL),
    configured: z.boolean(),
    credentialRef: z.literal(DEEPSEEK_CREDENTIAL_REF),
    displayName: z.literal('DeepSeek'),
    providerId: z.literal(DEEPSEEK_PROVIDER_ID),
    recommendedModels: z.array(z.string().min(1).max(120)).max(10),
    secureStorageAvailable: z.boolean(),
  })
  .strict();

export const aiProviderCatalogSchema = z
  .object({ providers: z.tuple([deepSeekProviderStatusSchema]) })
  .strict();

export const deepSeekConnectionTestResultSchema = z
  .object({
    checkedAt: z.iso.datetime(),
    endpoint: z.literal(`${DEEPSEEK_API_BASE_URL}/models`),
    providerId: z.literal(DEEPSEEK_PROVIDER_ID),
    status: z.literal('ready'),
  })
  .strict();

function requestSchema<T extends z.ZodRawShape>(operation: string, payload: T) {
  return z
    .object({
      operation: z.literal(operation),
      payload: z.object(payload).strict(),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}

function responseSchema<T extends string, TResult extends z.ZodType>(
  operation: T,
  resultSchema: TResult,
) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result: resultSchema,
      })
      .strict(),
    z
      .object({
        error: protocolErrorSchema,
        ok: z.literal(false),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
      })
      .strict(),
  ]);
}

export const aiProviderGetCatalogRequestSchema = requestSchema(
  AI_PROVIDER_GET_CATALOG_OPERATION,
  {},
);
export const aiProviderSaveDeepSeekCredentialRequestSchema = requestSchema(
  AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION,
  { apiKey: deepSeekApiKeySchema },
);
export const aiProviderDeleteDeepSeekCredentialRequestSchema = requestSchema(
  AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION,
  {},
);
export const aiProviderTestDeepSeekConnectionRequestSchema = requestSchema(
  AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
  {},
);

export const aiProviderGetCatalogResponseSchema = responseSchema(
  AI_PROVIDER_GET_CATALOG_OPERATION,
  aiProviderCatalogSchema,
);
export const aiProviderSaveDeepSeekCredentialResponseSchema = responseSchema(
  AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION,
  aiProviderCatalogSchema,
);
export const aiProviderDeleteDeepSeekCredentialResponseSchema = responseSchema(
  AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION,
  aiProviderCatalogSchema,
);
export const aiProviderTestDeepSeekConnectionResponseSchema = responseSchema(
  AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
  deepSeekConnectionTestResultSchema,
);

export type AiProviderCatalog = z.infer<typeof aiProviderCatalogSchema>;
export type AiProviderGetCatalogRequest = z.infer<typeof aiProviderGetCatalogRequestSchema>;
export type AiProviderSaveDeepSeekCredentialRequest = z.infer<
  typeof aiProviderSaveDeepSeekCredentialRequestSchema
>;
export type AiProviderDeleteDeepSeekCredentialRequest = z.infer<
  typeof aiProviderDeleteDeepSeekCredentialRequestSchema
>;
export type DeepSeekConnectionTestResult = z.infer<typeof deepSeekConnectionTestResultSchema>;
export type AiProviderResponse =
  | z.infer<typeof aiProviderGetCatalogResponseSchema>
  | z.infer<typeof aiProviderSaveDeepSeekCredentialResponseSchema>
  | z.infer<typeof aiProviderDeleteDeepSeekCredentialResponseSchema>
  | z.infer<typeof aiProviderTestDeepSeekConnectionResponseSchema>;

export function createAiProviderGetCatalogRequest(requestId: string) {
  return aiProviderGetCatalogRequestSchema.parse({
    operation: AI_PROVIDER_GET_CATALOG_OPERATION,
    payload: {},
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderSaveDeepSeekCredentialRequest(requestId: string, apiKey: string) {
  return aiProviderSaveDeepSeekCredentialRequestSchema.parse({
    operation: AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION,
    payload: { apiKey },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderDeleteDeepSeekCredentialRequest(requestId: string) {
  return aiProviderDeleteDeepSeekCredentialRequestSchema.parse({
    operation: AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION,
    payload: {},
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderTestDeepSeekConnectionRequest(requestId: string) {
  return aiProviderTestDeepSeekConnectionRequestSchema.parse({
    operation: AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
    payload: {},
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderCatalogSuccessResponse(
  operation:
    | typeof AI_PROVIDER_GET_CATALOG_OPERATION
    | typeof AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION
    | typeof AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION,
  requestId: string,
  result: AiProviderCatalog,
): AiProviderResponse {
  return responseFor(operation).parse({
    ok: true,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
    result,
  });
}

export function createAiProviderConnectionSuccessResponse(
  requestId: string,
  result: DeepSeekConnectionTestResult,
): AiProviderResponse {
  return aiProviderTestDeepSeekConnectionResponseSchema.parse({
    ok: true,
    operation: AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
    result,
  });
}

export function createAiProviderErrorResponse(
  operation:
    | typeof AI_PROVIDER_GET_CATALOG_OPERATION
    | typeof AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION
    | typeof AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION
    | typeof AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
  requestId: string,
  error: ProtocolError,
): AiProviderResponse {
  return responseFor(operation).parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

function responseFor(
  operation:
    | typeof AI_PROVIDER_GET_CATALOG_OPERATION
    | typeof AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION
    | typeof AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION
    | typeof AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
) {
  return {
    [AI_PROVIDER_GET_CATALOG_OPERATION]: aiProviderGetCatalogResponseSchema,
    [AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION]:
      aiProviderSaveDeepSeekCredentialResponseSchema,
    [AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION]:
      aiProviderDeleteDeepSeekCredentialResponseSchema,
    [AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION]:
      aiProviderTestDeepSeekConnectionResponseSchema,
  }[operation];
}
