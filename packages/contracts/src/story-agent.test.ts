import { describe, expect, it } from 'vitest';

import { DEEPSEEK_API_BASE_URL, DEEPSEEK_CREDENTIAL_REF } from './ai-provider';
import {
  createNarrativeStartStoryAgentRunRequest,
  narrativeStartStoryAgentRunRequestSchema,
} from './story-agent';

describe('Story Agent provider contracts', () => {
  it('accepts a validated authenticated HTTPS Provider snapshot', () => {
    const request = createNarrativeStartStoryAgentRunRequest(id(), {
      idempotencyKey: id(),
      instruction: '强化核心冲突。',
      projectId: id(),
      provider: {
        baseUrl: DEEPSEEK_API_BASE_URL,
        credentialRef: DEEPSEEK_CREDENTIAL_REF,
        dataOutboundApproved: true,
        modelId: 'deepseek-v4-flash',
        providerId: 'deepseek',
      },
    });

    expect(request.payload.provider.providerId).toBe('deepseek');
    expect(
      narrativeStartStoryAgentRunRequestSchema.safeParse({
        ...request,
        payload: {
          ...request.payload,
          provider: { ...request.payload.provider, baseUrl: 'https://example.com' },
        },
      }).success,
    ).toBe(true);
    expect(
      narrativeStartStoryAgentRunRequestSchema.safeParse({
        ...request,
        payload: {
          ...request.payload,
          provider: {
            ...request.payload.provider,
            baseUrl: 'http://provider.example.com',
          },
        },
      }).success,
    ).toBe(false);
    expect(
      narrativeStartStoryAgentRunRequestSchema.safeParse({
        ...request,
        payload: {
          ...request.payload,
          provider: { ...request.payload.provider, credentialRef: '../secret' },
        },
      }).success,
    ).toBe(false);
  });

  it('continues to accept explicit loopback providers', () => {
    const request = createNarrativeStartStoryAgentRunRequest(id(), {
      idempotencyKey: id(),
      instruction: '强化核心冲突。',
      projectId: id(),
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'qwen2.5:14b',
        providerId: 'loopback_openai',
      },
    });
    expect(request.payload.provider.providerId).toBe('loopback_openai');
  });

  it('accepts any authenticated API-key Profile snapshot with explicit outbound approval', () => {
    const request = createNarrativeStartStoryAgentRunRequest(id(), {
      idempotencyKey: id(),
      instruction: '生成故事核心候选。',
      projectId: id(),
      provider: {
        baseUrl: 'https://api.openai.com/v1',
        credentialRef: 'nos.credential.ai-provider.openai-main',
        dataOutboundApproved: true,
        modelId: 'gpt-test',
        providerId: 'openai-main',
      },
    });

    expect(request.payload.provider).toMatchObject({
      providerId: 'openai-main',
      credentialRef: 'nos.credential.ai-provider.openai-main',
    });
  });

  it('rejects API-key Profiles without credentials or outbound approval', () => {
    const request = createNarrativeStartStoryAgentRunRequest(id(), {
      idempotencyKey: id(),
      instruction: '生成故事核心候选。',
      projectId: id(),
      provider: {
        baseUrl: 'https://api.openai.com/v1',
        credentialRef: 'nos.credential.ai-provider.openai-main',
        dataOutboundApproved: true,
        modelId: 'gpt-test',
        providerId: 'openai-main',
      },
    });
    const provider = request.payload.provider;

    expect(
      narrativeStartStoryAgentRunRequestSchema.safeParse({
        ...request,
        payload: { ...request.payload, provider: { ...provider, dataOutboundApproved: false } },
      }).success,
    ).toBe(false);
    const withoutCredential = {
      baseUrl: provider.baseUrl,
      dataOutboundApproved: true,
      modelId: provider.modelId,
      providerId: provider.providerId,
    };
    expect(
      narrativeStartStoryAgentRunRequestSchema.safeParse({
        ...request,
        payload: { ...request.payload, provider: withoutCredential },
      }).success,
    ).toBe(false);
  });

  it.each(['loopback_openai', 'loopback-openai'])(
    'does not let an API-key Profile impersonate the reserved loopback Provider %s',
    (providerId) => {
      const request = createNarrativeStartStoryAgentRunRequest(id(), {
        idempotencyKey: id(),
        instruction: '生成故事核心候选。',
        projectId: id(),
        provider: {
          baseUrl: 'https://api.openai.com/v1',
          credentialRef: 'nos.credential.ai-provider.openai-main',
          dataOutboundApproved: true,
          modelId: 'gpt-test',
          providerId: 'openai-main',
        },
      });

      expect(
        narrativeStartStoryAgentRunRequestSchema.safeParse({
          ...request,
          payload: {
            ...request.payload,
            provider: { ...request.payload.provider, providerId },
          },
        }).success,
      ).toBe(false);
    },
  );
});

function id(): string {
  return '00000000-0000-4000-8000-000000000001';
}
