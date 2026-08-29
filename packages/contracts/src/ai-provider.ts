import { z } from 'zod';

import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const DEEPSEEK_PROVIDER_ID = 'deepseek' as const;
export const DEEPSEEK_API_BASE_URL = 'https://api.deepseek.com' as const;
export const DEEPSEEK_CREDENTIAL_REF = 'nos.credential.ai-provider.deepseek.default' as const;
export const LOOPBACK_OPENAI_PROVIDER_ID = 'loopback-openai' as const;
export const LOOPBACK_OPENAI_BASE_URL = 'http://127.0.0.1:11434/v1' as const;

export const AI_PROVIDER_GET_CATALOG_OPERATION = 'aiProvider.getCatalog' as const;
export const AI_PROVIDER_SAVE_CREDENTIAL_OPERATION = 'aiProvider.saveCredential' as const;
export const AI_PROVIDER_DELETE_CREDENTIAL_OPERATION = 'aiProvider.deleteCredential' as const;
export const AI_PROVIDER_TEST_CONNECTION_OPERATION = 'aiProvider.testConnection' as const;
export const AI_PROVIDER_DISCOVER_MODELS_OPERATION = 'aiProvider.discoverModels' as const;
export const AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION =
  'aiProvider.getTextModelSettings' as const;
export const AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION =
  'aiProvider.setTextModelSettings' as const;

export const AI_PROVIDER_GET_CATALOG_CHANNEL = 'narrativeos:ai-provider:get-catalog' as const;
export const AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL =
  'narrativeos:ai-provider:save-credential' as const;
export const AI_PROVIDER_DELETE_CREDENTIAL_CHANNEL =
  'narrativeos:ai-provider:delete-credential' as const;
export const AI_PROVIDER_TEST_CONNECTION_CHANNEL =
  'narrativeos:ai-provider:test-connection' as const;
export const AI_PROVIDER_DISCOVER_MODELS_CHANNEL =
  'narrativeos:ai-provider:discover-models' as const;
export const AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL =
  'narrativeos:ai-provider:get-text-model-settings' as const;
export const AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL =
  'narrativeos:ai-provider:set-text-model-settings' as const;

export const aiProviderProfileIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u, 'Provider Profile ID is invalid.');
export const textModelIdSchema = z.string().trim().min(1).max(240);
export const aiProviderProtocolSchema = z.enum([
  'dsh-catalog',
  'openai-completions',
  'openai-responses',
  'anthropic-messages',
]);
export const aiProviderProfileSourceSchema = z.enum(['dsh-catalog', 'custom']);
export const aiModelInputModalitySchema = z.enum(['text', 'image']);
export const aiReasoningEffortSchema = z.enum([
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

export const aiProviderBaseUrlSchema = z
  .url()
  .max(500)
  .transform((value, context) => {
    const hasUserInfo = /^https?:\/\/[^/]*@/iu.test(value);
    if (hasUserInfo || value.includes('#')) {
      context.addIssue({
        code: 'custom',
        message: 'Provider Endpoint cannot contain credentials or a fragment.',
      });
      return z.NEVER;
    }
    const secure = value.startsWith('https://');
    const loopback = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/iu.test(value);
    if (!secure && !loopback) {
      context.addIssue({
        code: 'custom',
        message: 'Provider Endpoint must use HTTPS, except for an explicit loopback address.',
      });
      return z.NEVER;
    }
    return value.replace(/\/$/u, '');
  });

export const aiProviderCredentialRefSchema = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .regex(/^nos\.credential\.ai-provider\.[a-zA-Z0-9._-]+$/u);

export const aiProviderApiKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(2_000)
  .regex(/^[\x21-\x7e]+$/u, 'API Key must contain printable ASCII characters only.');

export const aiModelDefinitionSchema = z
  .object({
    contextWindow: z.number().int().min(1_024).max(100_000_000),
    description: z.string().trim().max(500),
    id: textModelIdSchema,
    input: z.array(aiModelInputModalitySchema).min(1).max(2),
    maxOutputTokens: z.number().int().min(1).max(10_000_000),
    name: z.string().trim().min(1).max(160),
    reasoningEfforts: z.array(aiReasoningEffortSchema).min(1).max(7),
  })
  .strict()
  .superRefine((model, context) => {
    if (new Set(model.input).size !== model.input.length) {
      context.addIssue({ code: 'custom', message: 'Model input modalities must be unique.' });
    }
    if (new Set(model.reasoningEfforts).size !== model.reasoningEfforts.length) {
      context.addIssue({ code: 'custom', message: 'Model reasoning efforts must be unique.' });
    }
  });

const aiProviderAuthenticationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(),
  z
    .object({
      credentialRef: aiProviderCredentialRefSchema,
      kind: z.literal('api-key'),
    })
    .strict(),
]);

export const aiProviderProfileSchema = z
  .object({
    authentication: aiProviderAuthenticationSchema,
    baseUrl: aiProviderBaseUrlSchema,
    catalogProviderId: z.string().trim().min(1).max(80).optional(),
    displayName: z.string().trim().min(1).max(80),
    id: aiProviderProfileIdSchema,
    maxImageBytes: z.number().int().min(1_024).max(100_000_000),
    models: z.array(aiModelDefinitionSchema).min(1).max(2_000),
    protocol: aiProviderProtocolSchema,
    requestTimeoutMs: z.number().int().min(1_000).max(300_000),
    source: aiProviderProfileSourceSchema,
  })
  .strict()
  .superRefine((profile, context) => {
    if (profile.source === 'dsh-catalog' && profile.catalogProviderId === undefined) {
      context.addIssue({
        code: 'custom',
        message: 'A DSH catalog Profile must identify its catalog Provider.',
        path: ['catalogProviderId'],
      });
    }
    if (profile.source === 'custom' && profile.protocol === 'dsh-catalog') {
      context.addIssue({
        code: 'custom',
        message: 'A custom Profile must select an explicit API protocol.',
        path: ['protocol'],
      });
    }
    if (
      profile.authentication.kind === 'api-key' &&
      profile.authentication.credentialRef !== createAiProviderCredentialRef(profile.id)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'CredentialRef does not belong to this Provider Profile.',
        path: ['authentication', 'credentialRef'],
      });
    }
    const modelIds = profile.models.map((model) => model.id);
    if (new Set(modelIds).size !== modelIds.length) {
      context.addIssue({ code: 'custom', message: 'Model IDs must be unique within a Profile.' });
    }
  });

export const textModelSelectionSchema = z
  .object({
    modelId: textModelIdSchema,
    providerId: aiProviderProfileIdSchema,
    reasoningEffort: aiReasoningEffortSchema,
  })
  .strict();

export const textModelConfigurationSchema = z
  .object({
    profiles: z.array(aiProviderProfileSchema).min(1).max(100),
    selection: textModelSelectionSchema,
  })
  .strict()
  .superRefine(validateTextModelConfiguration);

export const textModelSettingsSchema = textModelConfigurationSchema
  .extend({
    revision: z.number().int().positive(),
    updatedAt: z.iso.datetime(),
  })
  .strict()
  .superRefine(validateTextModelConfiguration);

export const aiProviderPresetSchema = z
  .object({
    api: z.string().trim().min(1).max(80),
    baseUrl: aiProviderBaseUrlSchema,
    catalogProviderId: z.string().trim().min(1).max(80),
    displayName: z.string().trim().min(1).max(80),
    models: z.array(aiModelDefinitionSchema).min(1).max(2_000),
    requiresApiKey: z.boolean(),
  })
  .strict();

export const aiProviderProfileStatusSchema = z
  .object({
    configured: z.boolean(),
    profile: aiProviderProfileSchema,
    secureStorageAvailable: z.boolean(),
  })
  .strict();

export const aiProviderCatalogSchema = z
  .object({
    presets: z.array(aiProviderPresetSchema).max(100),
    profiles: z.array(aiProviderProfileStatusSchema).min(1).max(100),
    revision: z.number().int().positive(),
    selection: textModelSelectionSchema,
    updatedAt: z.iso.datetime(),
  })
  .strict();

export const aiProviderCredentialStatusSchema = z
  .object({
    configured: z.boolean(),
    profileId: aiProviderProfileIdSchema,
    secureStorageAvailable: z.boolean(),
  })
  .strict();

export const aiProviderConnectionTestResultSchema = z
  .object({
    checkedAt: z.iso.datetime(),
    endpoint: aiProviderBaseUrlSchema,
    profileId: aiProviderProfileIdSchema,
    status: z.literal('ready'),
  })
  .strict();

export const aiProviderDiscoveredModelsSchema = z
  .object({
    models: z
      .array(z.object({ id: textModelIdSchema, name: z.string().trim().min(1).max(160) }).strict())
      .max(2_000),
    profileId: aiProviderProfileIdSchema,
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
export const aiProviderSaveCredentialRequestSchema = requestSchema(
  AI_PROVIDER_SAVE_CREDENTIAL_OPERATION,
  { apiKey: aiProviderApiKeySchema, profileId: aiProviderProfileIdSchema },
);
export const aiProviderDeleteCredentialRequestSchema = requestSchema(
  AI_PROVIDER_DELETE_CREDENTIAL_OPERATION,
  { profileId: aiProviderProfileIdSchema },
);
export const aiProviderTestConnectionRequestSchema = requestSchema(
  AI_PROVIDER_TEST_CONNECTION_OPERATION,
  { profileId: aiProviderProfileIdSchema },
);
export const aiProviderDiscoverModelsRequestSchema = requestSchema(
  AI_PROVIDER_DISCOVER_MODELS_OPERATION,
  {
    apiKey: aiProviderApiKeySchema.optional(),
    profile: aiProviderProfileSchema,
  },
);
export const aiProviderGetTextModelSettingsRequestSchema = requestSchema(
  AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION,
  {},
);
export const aiProviderSetTextModelSettingsRequestSchema = requestSchema(
  AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
  {
    configuration: textModelConfigurationSchema,
    expectedRevision: z.number().int().positive(),
    idempotencyKey: idempotencyKeySchema,
  },
);

export const aiProviderGetCatalogResponseSchema = responseSchema(
  AI_PROVIDER_GET_CATALOG_OPERATION,
  aiProviderCatalogSchema,
);
export const aiProviderSaveCredentialResponseSchema = responseSchema(
  AI_PROVIDER_SAVE_CREDENTIAL_OPERATION,
  aiProviderCredentialStatusSchema,
);
export const aiProviderDeleteCredentialResponseSchema = responseSchema(
  AI_PROVIDER_DELETE_CREDENTIAL_OPERATION,
  aiProviderCredentialStatusSchema,
);
export const aiProviderTestConnectionResponseSchema = responseSchema(
  AI_PROVIDER_TEST_CONNECTION_OPERATION,
  aiProviderConnectionTestResultSchema,
);
export const aiProviderDiscoverModelsResponseSchema = responseSchema(
  AI_PROVIDER_DISCOVER_MODELS_OPERATION,
  aiProviderDiscoveredModelsSchema,
);
export const aiProviderGetTextModelSettingsResponseSchema = responseSchema(
  AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION,
  textModelSettingsSchema,
);
export const aiProviderSetTextModelSettingsResponseSchema = responseSchema(
  AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
  textModelSettingsSchema,
);

export type AiModelDefinition = z.infer<typeof aiModelDefinitionSchema>;
export type AiProviderCatalog = z.infer<typeof aiProviderCatalogSchema>;
export type AiProviderConnectionTestResult = z.infer<typeof aiProviderConnectionTestResultSchema>;
export type AiProviderCredentialStatus = z.infer<typeof aiProviderCredentialStatusSchema>;
export type AiProviderDiscoveredModels = z.infer<typeof aiProviderDiscoveredModelsSchema>;
export type AiProviderProfile = z.infer<typeof aiProviderProfileSchema>;
export type AiProviderPreset = z.infer<typeof aiProviderPresetSchema>;
export type AiReasoningEffort = z.infer<typeof aiReasoningEffortSchema>;
export type TextModelConfiguration = z.infer<typeof textModelConfigurationSchema>;
export type TextModelSelection = z.infer<typeof textModelSelectionSchema>;
export type TextModelSettings = z.infer<typeof textModelSettingsSchema>;
export type AiProviderGetCatalogRequest = z.infer<typeof aiProviderGetCatalogRequestSchema>;
export type AiProviderSaveCredentialRequest = z.infer<typeof aiProviderSaveCredentialRequestSchema>;
export type AiProviderDeleteCredentialRequest = z.infer<
  typeof aiProviderDeleteCredentialRequestSchema
>;
export type AiProviderDiscoverModelsRequest = z.infer<typeof aiProviderDiscoverModelsRequestSchema>;
export type AiProviderGetTextModelSettingsRequest = z.infer<
  typeof aiProviderGetTextModelSettingsRequestSchema
>;
export type AiProviderSetTextModelSettingsRequest = z.infer<
  typeof aiProviderSetTextModelSettingsRequestSchema
>;
export type AiProviderOperation =
  | typeof AI_PROVIDER_GET_CATALOG_OPERATION
  | typeof AI_PROVIDER_SAVE_CREDENTIAL_OPERATION
  | typeof AI_PROVIDER_DELETE_CREDENTIAL_OPERATION
  | typeof AI_PROVIDER_TEST_CONNECTION_OPERATION
  | typeof AI_PROVIDER_DISCOVER_MODELS_OPERATION
  | typeof AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION
  | typeof AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION;
export type AiProviderResponse =
  | z.infer<typeof aiProviderGetCatalogResponseSchema>
  | z.infer<typeof aiProviderSaveCredentialResponseSchema>
  | z.infer<typeof aiProviderDeleteCredentialResponseSchema>
  | z.infer<typeof aiProviderTestConnectionResponseSchema>
  | z.infer<typeof aiProviderDiscoverModelsResponseSchema>
  | z.infer<typeof aiProviderGetTextModelSettingsResponseSchema>
  | z.infer<typeof aiProviderSetTextModelSettingsResponseSchema>;

export function createAiProviderCredentialRef(profileId: string): string {
  const id = aiProviderProfileIdSchema.parse(profileId);
  return id === DEEPSEEK_PROVIDER_ID ? DEEPSEEK_CREDENTIAL_REF : `nos.credential.ai-provider.${id}`;
}

export function createAiProviderGetCatalogRequest(requestId: string) {
  return aiProviderGetCatalogRequestSchema.parse({
    operation: AI_PROVIDER_GET_CATALOG_OPERATION,
    payload: {},
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderSaveCredentialRequest(
  requestId: string,
  profileId: string,
  apiKey: string,
) {
  return aiProviderSaveCredentialRequestSchema.parse({
    operation: AI_PROVIDER_SAVE_CREDENTIAL_OPERATION,
    payload: { apiKey, profileId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderDeleteCredentialRequest(requestId: string, profileId: string) {
  return aiProviderDeleteCredentialRequestSchema.parse({
    operation: AI_PROVIDER_DELETE_CREDENTIAL_OPERATION,
    payload: { profileId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderTestConnectionRequest(requestId: string, profileId: string) {
  return aiProviderTestConnectionRequestSchema.parse({
    operation: AI_PROVIDER_TEST_CONNECTION_OPERATION,
    payload: { profileId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderDiscoverModelsRequest(
  requestId: string,
  payload: AiProviderDiscoverModelsRequest['payload'],
) {
  return aiProviderDiscoverModelsRequestSchema.parse({
    operation: AI_PROVIDER_DISCOVER_MODELS_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderGetTextModelSettingsRequest(requestId: string) {
  return aiProviderGetTextModelSettingsRequestSchema.parse({
    operation: AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION,
    payload: {},
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderSetTextModelSettingsRequest(
  requestId: string,
  payload: AiProviderSetTextModelSettingsRequest['payload'],
) {
  return aiProviderSetTextModelSettingsRequestSchema.parse({
    operation: AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createAiProviderSuccessResponse(
  operation: AiProviderOperation,
  requestId: string,
  result: unknown,
): AiProviderResponse {
  return responseFor(operation).parse({
    ok: true,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
    result,
  });
}

export function createAiProviderErrorResponse(
  operation: AiProviderOperation,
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

function validateTextModelConfiguration(
  configuration: TextModelConfiguration,
  context: z.RefinementCtx,
): void {
  const profileIds = configuration.profiles.map((profile) => profile.id);
  if (new Set(profileIds).size !== profileIds.length) {
    context.addIssue({ code: 'custom', message: 'Provider Profile IDs must be unique.' });
    return;
  }
  const selectedProfile = configuration.profiles.find(
    (profile) => profile.id === configuration.selection.providerId,
  );
  if (selectedProfile === undefined) {
    context.addIssue({
      code: 'custom',
      message: 'The selected Provider Profile does not exist.',
      path: ['selection', 'providerId'],
    });
    return;
  }
  const selectedModel = selectedProfile.models.find(
    (model) => model.id === configuration.selection.modelId,
  );
  if (selectedModel === undefined) {
    context.addIssue({
      code: 'custom',
      message: 'The selected model does not exist in the selected Provider Profile.',
      path: ['selection', 'modelId'],
    });
    return;
  }
  if (!selectedModel.reasoningEfforts.includes(configuration.selection.reasoningEffort)) {
    context.addIssue({
      code: 'custom',
      message: 'The selected reasoning effort is not supported by this model.',
      path: ['selection', 'reasoningEffort'],
    });
  }
}

function responseFor(operation: AiProviderOperation) {
  return {
    [AI_PROVIDER_GET_CATALOG_OPERATION]: aiProviderGetCatalogResponseSchema,
    [AI_PROVIDER_SAVE_CREDENTIAL_OPERATION]: aiProviderSaveCredentialResponseSchema,
    [AI_PROVIDER_DELETE_CREDENTIAL_OPERATION]: aiProviderDeleteCredentialResponseSchema,
    [AI_PROVIDER_TEST_CONNECTION_OPERATION]: aiProviderTestConnectionResponseSchema,
    [AI_PROVIDER_DISCOVER_MODELS_OPERATION]: aiProviderDiscoverModelsResponseSchema,
    [AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION]: aiProviderGetTextModelSettingsResponseSchema,
    [AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION]: aiProviderSetTextModelSettingsResponseSchema,
  }[operation];
}
