import { describe, expect, it } from 'vitest';

import type { AiProviderCatalog } from '@narrativeos/contracts';

import {
  resolveGlobalTextModel,
  storyAgentRunFailureMessage,
  storyCandidateAdoptionFailureMessage,
} from './global-text-model';

describe('global text model resolution', () => {
  it('returns the configured local execution snapshot', () => {
    expect(
      resolveGlobalTextModel(
        {
          catalog: catalog(true),
          settings: {
            baseUrl: 'http://127.0.0.1:11434/v1',
            modelId: 'qwen2.5:14b',
            providerId: 'loopback_openai',
            revision: 1,
            updatedAt: '2026-08-25T03:00:00.000Z',
          },
        },
        false,
      ),
    ).toMatchObject({ ok: true, provider: { providerId: 'loopback_openai' } });
  });

  it('refuses DeepSeek before execution when the project is local-only', () => {
    expect(
      resolveGlobalTextModel(
        {
          catalog: catalog(true),
          settings: {
            modelId: 'deepseek-chat',
            providerId: 'deepseek',
            revision: 2,
            updatedAt: '2026-08-25T03:01:00.000Z',
          },
        },
        false,
      ),
    ).toEqual({
      message: '当前项目为仅限本地，不能使用全局 DeepSeek。请调整项目隐私策略或改用本机模型。',
      ok: false,
    });
  });

  it('does not misreport a workflow gate as a missing DeepSeek key', () => {
    expect(
      storyAgentRunFailureMessage(
        new Error(
          'VALIDATION_ERROR: Story Agent can only run for the active story workflow stage.',
        ),
        {
          modelId: 'deepseek-chat',
          providerId: 'deepseek',
          revision: 3,
          updatedAt: '2026-08-26T16:00:00.000Z',
        },
      ),
    ).toBe('这个内容还未进入创作阶段。请先完成页面顶部提示的当前创作内容，再继续生成。');
  });

  it('does not misreport an Episode adoption validation error as an Agent startup failure', () => {
    expect(
      storyCandidateAdoptionFailureMessage(
        new Error(
          'VALIDATION_ERROR: Episode expansion must match the project delivery episode duration.',
        ),
      ),
    ).toBe('候选分集的单集时长与项目设置不一致，正式剧情计划没有改变。请重新规划本批分集。');
  });
});

function catalog(configured: boolean): AiProviderCatalog {
  return {
    providers: [
      {
        baseUrl: 'https://api.deepseek.com' as const,
        configured,
        credentialRef: 'nos.credential.ai-provider.deepseek.default' as const,
        displayName: 'DeepSeek' as const,
        providerId: 'deepseek' as const,
        recommendedModels: ['deepseek-chat'],
        secureStorageAvailable: true,
      },
    ],
  };
}
