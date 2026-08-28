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

export function storyAgentRunFailureMessage(
  error: unknown,
  settings: TextModelSettings | undefined,
): string {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('VALIDATION_ERROR') && message.includes('active story workflow stage')) {
    return '这个内容还未进入创作阶段。请先完成页面顶部提示的当前创作内容，再继续生成。';
  }
  if (message.includes('Project privacy policy does not allow cloud Providers')) {
    return '当前项目的隐私设置不允许使用云端模型，请调整项目设置或改用本机模型。';
  }
  if (message.startsWith('CONFLICT:')) {
    return '故事状态已经变化，请重新打开当前内容后再试。';
  }
  return globalTextModelFailureMessage(settings);
}

export function storyCandidateAdoptionFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('Episode expansion must match the project delivery episode duration.')) {
    return '候选分集的单集时长与项目设置不一致，正式剧情计划没有改变。请重新规划本批分集。';
  }
  if (message.startsWith('CONFLICT:')) {
    return '故事状态已经变化，本批分集未采用。请刷新当前内容后再试。';
  }
  return '无法采用这批分集，正式剧情计划没有改变。请稍后重试。';
}
