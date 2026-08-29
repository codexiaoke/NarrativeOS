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
});

function id(): string {
  return '00000000-0000-4000-8000-000000000001';
}
