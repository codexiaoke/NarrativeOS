import type { AiProviderProfile, AiReasoningEffort } from '@narrativeos/contracts';

/** Verified Model Studio contracts, not inferred from a provider's display name. */
const MODELS = {
  'qwen3.7-plus': {
    // https://help.aliyun.com/zh/model-studio/qwen3-7-plus
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxOutputTokens: 131_072,
    reasoningEfforts: ['off', 'high'],
    description: '百炼 Qwen3.7-Plus；high 表示开启思考，不发送未声明支持的推理强度参数。',
  },
  'ZHIPU/GLM-5.3-Flash': {
    contextWindow: 1_048_576,
    maxOutputTokens: 131_072,
    reasoningEfforts: ['low', 'high', 'max'],
    description: '百炼智谱原厂 GLM-5.3-Flash；始终思考，支持 low、high、max。',
  },
  'MiniMax/MiniMax-M3': {
    contextWindow: 1_048_576,
    reasoningEfforts: ['off', 'high'],
    description: '百炼 MiniMax 原厂 M3；high 对应厂商默认 adaptive，不表示独立的强度档位。',
  },
} as const;

function isBailianEndpoint(baseUrl: string): boolean {
  const { hostname, protocol } = new URL(baseUrl);
  return (
    protocol === 'https:' &&
    (hostname.endsWith('.maas.aliyuncs.com') ||
      [
        'dashscope.aliyuncs.com',
        'dashscope-intl.aliyuncs.com',
        'dashscope-us.aliyuncs.com',
      ].includes(hostname))
  );
}

function knownModel(baseUrl: string, modelId: string) {
  return isBailianEndpoint(baseUrl) && Object.hasOwn(MODELS, modelId)
    ? MODELS[modelId as keyof typeof MODELS]
    : undefined;
}

/** Clone only the selected evaluation model; never write the user's stored configuration. */
export function prepareBailianEvaluationProfile(
  profile: AiProviderProfile,
  modelId: string,
): AiProviderProfile {
  const definition = knownModel(profile.baseUrl, modelId);
  if (!definition) return profile;
  return {
    ...profile,
    protocol: 'openai-completions',
    source: 'custom',
    models: profile.models.map((model) =>
      model.id === modelId
        ? {
            ...model,
            ...definition,
            input: [...('input' in definition ? definition.input : model.input)],
            // M3's maximum output is not published; retain the configured bound.
            reasoningEfforts: [...definition.reasoningEfforts],
          }
        : model,
    ),
  };
}

export function bailianModelWireContract(
  profile: AiProviderProfile,
  modelId: string,
  effort: AiReasoningEffort,
) {
  const definition = knownModel(profile.baseUrl, modelId);
  if (!definition || profile.protocol !== 'openai-completions') return undefined;
  if (!(definition.reasoningEfforts as readonly string[]).includes(effort))
    throw new Error(`当前百炼模型不支持 ${effort} 思考设置，请根据模型能力调整配置。`);
  const minimaxAdaptive = modelId === 'MiniMax/MiniMax-M3' && effort !== 'off';
  return {
    ...('input' in definition ? { input: [...definition.input] } : {}),
    reasoningEfforts: [...definition.reasoningEfforts],
    compat: {
      supportsDeveloperRole: false,
      supportsStore: false,
      supportsStrictMode: false,
      supportsUsageInStreaming: true,
      maxTokensField: 'max_tokens',
      supportsReasoningEffort: modelId === 'ZHIPU/GLM-5.3-Flash',
      requiresThinkingAsText: false,
      requiresReasoningContentOnAssistantMessages: modelId === 'ZHIPU/GLM-5.3-Flash',
      thinkingFormat:
        modelId === 'qwen3.7-plus'
          ? 'qwen'
          : modelId === 'ZHIPU/GLM-5.3-Flash'
            ? 'zai'
            : minimaxAdaptive
              ? 'openai' // Omit thinking: M3's documented default is adaptive.
              : 'deepseek', // Off serializes thinking.type=disabled without reasoning_effort.
    },
  };
}
