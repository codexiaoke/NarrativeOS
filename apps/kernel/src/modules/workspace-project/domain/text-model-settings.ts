import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  LOOPBACK_OPENAI_BASE_URL,
  LOOPBACK_OPENAI_PROVIDER_ID,
  textModelConfigurationSchema,
  textModelSettingsSchema,
  type AiModelDefinition,
  type AiProviderProfile,
  type TextModelConfiguration,
  type TextModelSettings,
} from '@narrativeos/contracts';

export type { TextModelConfiguration, TextModelSettings } from '@narrativeos/contracts';

const DEEPSEEK_MODELS: readonly AiModelDefinition[] = [
  {
    contextWindow: 1_000_000,
    description: 'DeepSeek 高速通用模型',
    id: 'deepseek-v4-flash',
    input: ['text'],
    maxOutputTokens: 384_000,
    name: 'DeepSeek V4 Flash',
    reasoningEfforts: ['off', 'high', 'max'],
  },
  {
    contextWindow: 1_000_000,
    description: 'DeepSeek 高质量通用模型',
    id: 'deepseek-v4-pro',
    input: ['text'],
    maxOutputTokens: 384_000,
    name: 'DeepSeek V4 Pro',
    reasoningEfforts: ['off', 'high', 'max'],
  },
];

export function normalizeTextModelConfiguration(
  configuration: TextModelConfiguration,
): TextModelConfiguration {
  return textModelConfigurationSchema.parse(configuration);
}

export function parseTextModelSettings(value: unknown): TextModelSettings {
  return textModelSettingsSchema.parse(value);
}

export function createDefaultTextModelSettings(updatedAt: string): TextModelSettings {
  const localProfile: AiProviderProfile = {
    authentication: { kind: 'none' },
    baseUrl: LOOPBACK_OPENAI_BASE_URL,
    displayName: '本地 OpenAI 兼容服务',
    id: LOOPBACK_OPENAI_PROVIDER_ID,
    maxImageBytes: 20 * 1_024 * 1_024,
    models: [
      {
        contextWindow: 32_768,
        description: '本机默认模型，可在设置中修改或通过 Endpoint 发现模型',
        id: 'qwen2.5:14b',
        input: ['text'],
        maxOutputTokens: 8_192,
        name: 'Qwen 2.5 14B',
        reasoningEfforts: ['off'],
      },
    ],
    protocol: 'openai-completions',
    requestTimeoutMs: 120_000,
    source: 'custom',
  };
  return textModelSettingsSchema.parse({
    profiles: [localProfile],
    revision: 1,
    selection: {
      modelId: localProfile.models[0]?.id,
      providerId: localProfile.id,
      reasoningEffort: 'off',
    },
    updatedAt,
  });
}

export function createLegacyTextModelSettings(legacy: {
  readonly baseUrl: string | null;
  readonly modelId: string;
  readonly providerId: 'deepseek' | 'loopback_openai';
  readonly revision: number;
  readonly updatedAt: string;
}): TextModelSettings {
  if (legacy.providerId === 'loopback_openai') {
    const defaults = createDefaultTextModelSettings(legacy.updatedAt);
    const profile = defaults.profiles[0];
    if (profile === undefined) throw new Error('Default model Profile is unavailable.');
    const model = profile.models[0];
    if (model === undefined) throw new Error('Default model is unavailable.');
    return textModelSettingsSchema.parse({
      profiles: [
        {
          ...profile,
          baseUrl: legacy.baseUrl ?? LOOPBACK_OPENAI_BASE_URL,
          models: [{ ...model, id: legacy.modelId, name: legacy.modelId }],
        },
      ],
      revision: legacy.revision,
      selection: {
        modelId: legacy.modelId,
        providerId: LOOPBACK_OPENAI_PROVIDER_ID,
        reasoningEffort: 'off',
      },
      updatedAt: legacy.updatedAt,
    });
  }

  const modelIds = new Set(DEEPSEEK_MODELS.map((model) => model.id));
  const models = modelIds.has(legacy.modelId)
    ? [...DEEPSEEK_MODELS]
    : [
        ...DEEPSEEK_MODELS,
        {
          contextWindow: 128_000,
          description: '从旧版 NarrativeOS 模型设置迁移',
          id: legacy.modelId,
          input: ['text'] as const,
          maxOutputTokens: 8_192,
          name: legacy.modelId,
          reasoningEfforts: ['off'] as const,
        },
      ];
  return textModelSettingsSchema.parse({
    profiles: [
      {
        authentication: { credentialRef: DEEPSEEK_CREDENTIAL_REF, kind: 'api-key' },
        baseUrl: DEEPSEEK_API_BASE_URL,
        catalogProviderId: 'deepseek',
        displayName: 'DeepSeek',
        id: 'deepseek',
        maxImageBytes: 20 * 1_024 * 1_024,
        models,
        protocol: 'dsh-catalog',
        requestTimeoutMs: 120_000,
        source: 'dsh-catalog',
      },
    ],
    revision: legacy.revision,
    selection: {
      modelId: legacy.modelId,
      providerId: 'deepseek',
      reasoningEffort: 'off',
    },
    updatedAt: legacy.updatedAt,
  });
}
