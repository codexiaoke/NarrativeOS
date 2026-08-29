import { describe, expect, it } from 'vitest';

import {
  AI_PROVIDER_SAVE_CREDENTIAL_OPERATION,
  AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
  AI_PROVIDER_TEST_CONNECTION_OPERATION,
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  aiProviderProfileSchema,
  aiProviderSaveCredentialResponseSchema,
  aiProviderSetTextModelSettingsRequestSchema,
  aiProviderSetTextModelSettingsResponseSchema,
  aiProviderTestConnectionResponseSchema,
  createAiProviderCredentialRef,
  createAiProviderSaveCredentialRequest,
  createAiProviderSetTextModelSettingsRequest,
  createAiProviderSuccessResponse,
  createAiProviderTestConnectionRequest,
  textModelSettingsSchema,
  type AiProviderProfile,
} from './ai-provider';

const deepSeekProfile: AiProviderProfile = {
  authentication: { credentialRef: DEEPSEEK_CREDENTIAL_REF, kind: 'api-key' },
  baseUrl: DEEPSEEK_API_BASE_URL,
  catalogProviderId: 'deepseek',
  displayName: 'DeepSeek',
  id: 'deepseek',
  maxImageBytes: 10_000_000,
  models: [
    {
      contextWindow: 128_000,
      description: 'DeepSeek chat model',
      id: 'deepseek-chat',
      input: ['text'],
      maxOutputTokens: 8_192,
      name: 'DeepSeek Chat',
      reasoningEfforts: ['off'],
    },
  ],
  protocol: 'dsh-catalog',
  requestTimeoutMs: 60_000,
  source: 'dsh-catalog',
};

describe('AI Provider contracts', () => {
  it('accepts a one-way Profile credential command without returning the key', () => {
    const request = createAiProviderSaveCredentialRequest(id(), 'deepseek', 'sk-test-only');
    const response = createAiProviderSuccessResponse(
      AI_PROVIDER_SAVE_CREDENTIAL_OPERATION,
      request.requestId,
      { configured: true, profileId: 'deepseek', secureStorageAvailable: true },
    );

    expect(request.payload.apiKey).toBe('sk-test-only');
    expect(aiProviderSaveCredentialResponseSchema.parse(response).ok).toBe(true);
    expect(JSON.stringify(response)).not.toContain('sk-test-only');
  });

  it('defines a generic connectivity request and a redacted ready result', () => {
    const request = createAiProviderTestConnectionRequest(id(), 'deepseek');
    const response = createAiProviderSuccessResponse(
      AI_PROVIDER_TEST_CONNECTION_OPERATION,
      request.requestId,
      {
        checkedAt: '2026-08-29T00:00:00.000Z',
        endpoint: DEEPSEEK_API_BASE_URL,
        profileId: 'deepseek',
        status: 'ready',
      },
    );

    expect(request.payload).toEqual({ profileId: 'deepseek' });
    expect(aiProviderTestConnectionResponseSchema.parse(response)).toMatchObject({
      ok: true,
      result: { profileId: 'deepseek', status: 'ready' },
    });
    expect(JSON.stringify(response)).not.toContain('Authorization');
  });

  it('rejects whitespace and control characters in credentials', () => {
    expect(() => createAiProviderSaveCredentialRequest(id(), 'deepseek', '  ')).toThrow();
    expect(() =>
      createAiProviderSaveCredentialRequest(id(), 'deepseek', 'sk-test\nleak'),
    ).toThrow();
  });

  it('accepts HTTPS and explicit loopback HTTP but rejects unsafe remote HTTP URLs', () => {
    expect(aiProviderProfileSchema.parse(deepSeekProfile).baseUrl).toBe(DEEPSEEK_API_BASE_URL);
    expect(
      aiProviderProfileSchema.parse({
        ...deepSeekProfile,
        authentication: { kind: 'none' },
        baseUrl: 'http://127.0.0.1:11434/v1/',
        catalogProviderId: undefined,
        id: 'ollama',
        protocol: 'openai-completions',
        source: 'custom',
      }).baseUrl,
    ).toBe('http://127.0.0.1:11434/v1');
    expect(() =>
      aiProviderProfileSchema.parse({
        ...deepSeekProfile,
        baseUrl: 'http://models.example.com/v1',
      }),
    ).toThrow();
    expect(() =>
      aiProviderProfileSchema.parse({
        ...deepSeekProfile,
        baseUrl: 'https://user:secret@models.example.com/v1',
      }),
    ).toThrow();
  });

  it('validates Profile-scoped selection and supported reasoning effort', () => {
    const request = createAiProviderSetTextModelSettingsRequest(id(), {
      configuration: {
        profiles: [deepSeekProfile],
        selection: {
          modelId: 'deepseek-chat',
          providerId: 'deepseek',
          reasoningEffort: 'off',
        },
      },
      expectedRevision: 1,
      idempotencyKey: '00000000-0000-4000-8000-000000000002',
    });
    const settings = {
      ...request.payload.configuration,
      revision: 2,
      updatedAt: '2026-08-29T03:00:00.000Z',
    };
    const response = createAiProviderSuccessResponse(
      AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
      request.requestId,
      settings,
    );

    expect(textModelSettingsSchema.parse(settings).profiles[0]?.id).toBe('deepseek');
    expect(aiProviderSetTextModelSettingsResponseSchema.parse(response).ok).toBe(true);
    expect(() =>
      aiProviderSetTextModelSettingsRequestSchema.parse({
        ...request,
        payload: {
          ...request.payload,
          configuration: {
            ...request.payload.configuration,
            selection: {
              ...request.payload.configuration.selection,
              reasoningEffort: 'high',
            },
          },
        },
      }),
    ).toThrow();
  });

  it('binds every credential reference to its Profile ID', () => {
    expect(createAiProviderCredentialRef('openrouter-personal')).toBe(
      'nos.credential.ai-provider.openrouter-personal',
    );
    expect(() =>
      aiProviderProfileSchema.parse({
        ...deepSeekProfile,
        authentication: {
          credentialRef: 'nos.credential.ai-provider.someone-else',
          kind: 'api-key',
        },
      }),
    ).toThrow();
  });
});

function id(): string {
  return '00000000-0000-4000-8000-000000000001';
}
