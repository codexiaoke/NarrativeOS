import { useEffect, useState } from 'react';

import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  type AiProviderCatalog,
  type StoryAgentProvider,
  type TextModelSettings,
} from '@narrativeos/contracts';

export interface GlobalTextModelConfiguration {
  readonly catalog: AiProviderCatalog;
  readonly settings: TextModelSettings;
}

export type GlobalTextModelResolution =
  | { readonly ok: true; readonly provider: StoryAgentProvider }
  | { readonly message: string; readonly ok: false };

export function useGlobalTextModel(): {
  readonly configuration: GlobalTextModelConfiguration | null;
  readonly loadError: string | null;
} {
  const [configuration, setConfiguration] = useState<GlobalTextModelConfiguration | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      window.narrativeOS.aiProviders.getCatalog(),
      window.narrativeOS.aiProviders.getTextModelSettings(),
    ])
      .then(([catalog, settings]) => {
        if (!cancelled) setConfiguration({ catalog, settings });
      })
      .catch(() => {
        if (!cancelled) setLoadError('无法读取全局 AI 模型配置，请到设置中检查。');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { configuration, loadError };
}

export function resolveGlobalTextModel(
  configuration: GlobalTextModelConfiguration | null,
  cloudAllowed: boolean,
): GlobalTextModelResolution {
  if (configuration === null) {
    return { message: '全局 AI 模型配置尚未加载，请稍后重试。', ok: false };
  }
  if (configuration.settings.providerId === 'loopback_openai') {
    return {
      ok: true,
      provider: {
        baseUrl: configuration.settings.baseUrl,
        modelId: configuration.settings.modelId,
        providerId: 'loopback_openai',
      },
    };
  }
  if (!configuration.catalog.providers[0].configured) {
    return { message: '全局默认模型是 DeepSeek，请先到设置中保存 API Key。', ok: false };
  }
  if (!cloudAllowed) {
    return {
      message: '当前项目为仅限本地，不能使用全局 DeepSeek。请调整项目隐私策略或改用本机模型。',
      ok: false,
    };
  }
  return {
    ok: true,
    provider: {
      baseUrl: DEEPSEEK_API_BASE_URL,
      credentialRef: DEEPSEEK_CREDENTIAL_REF,
      dataOutboundApproved: true,
      modelId: configuration.settings.modelId,
      providerId: 'deepseek',
    },
  };
}

export function globalTextModelFailureMessage(settings: TextModelSettings | undefined): string {
  return settings?.providerId === 'deepseek'
    ? '启动失败。请检查 DeepSeek 凭据、项目隐私策略、Model ID 和网络。'
    : '启动失败。请确认全局设置中的本机 Endpoint、Model ID 和模型服务。';
}
