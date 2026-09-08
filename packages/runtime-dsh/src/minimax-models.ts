import type { AiProviderProfile, AiReasoningEffort } from '@narrativeos/contracts';

/** Official M3 Chat Completions dialect; unrelated compatible gateways are not inferred. */
export function minimaxModelWireContract(
  profile: AiProviderProfile,
  modelId: string,
  effort: AiReasoningEffort,
):
  | {
      input?: AiProviderProfile['models'][number]['input'];
      reasoningEfforts?: AiReasoningEffort[];
      compat: Record<string, boolean | string>;
    }
  | undefined {
  const endpoint = new URL(profile.baseUrl);
  if (
    profile.protocol !== 'openai-completions' ||
    modelId !== 'MiniMax-M3' ||
    endpoint.protocol !== 'https:' ||
    !['api.minimax.cn', 'api.minimaxi.com', 'api.minimax.io'].includes(endpoint.hostname) ||
    endpoint.pathname.replace(/\/$/u, '') !== '/v1'
  )
    return undefined;

  // https://platform.minimax.io/docs/api-reference/text-openai-api#thinking-control
  // M3 defaults to adaptive thinking when thinking is omitted. reasoning_effort
  // is not the documented switch: mapping off to null alone leaves thinking on.
  return {
    compat: {
      supportsDeveloperRole: false,
      supportsStore: false,
      supportsStrictMode: false,
      supportsUsageInStreaming: true,
      maxTokensField: 'max_tokens',
      supportsReasoningEffort: false,
      requiresThinkingAsText: false,
      requiresReasoningContentOnAssistantMessages: false,
      // The shipped adapter's deepseek dialect emits thinking.type=disabled for
      // off. All enabled efforts use M3's documented default adaptive behavior.
      thinkingFormat: effort === 'off' ? 'deepseek' : 'openai',
    },
  };
}
