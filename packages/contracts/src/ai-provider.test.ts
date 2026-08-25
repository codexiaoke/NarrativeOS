import { describe, expect, it } from 'vitest';

import {
  AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION,
  AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
  AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  aiProviderSaveDeepSeekCredentialResponseSchema,
  aiProviderSetTextModelSettingsRequestSchema,
  aiProviderSetTextModelSettingsResponseSchema,
  aiProviderTestDeepSeekConnectionResponseSchema,
  createAiProviderCatalogSuccessResponse,
  createAiProviderConnectionSuccessResponse,
  createAiProviderSaveDeepSeekCredentialRequest,
  createAiProviderSetTextModelSettingsRequest,
  createAiProviderTextModelSettingsSuccessResponse,
  createAiProviderTestDeepSeekConnectionRequest,
} from './ai-provider';

describe('AI Provider contracts', () => {
  it('accepts a one-way DeepSeek credential command without returning the key', () => {
    const request = createAiProviderSaveDeepSeekCredentialRequest(id(), 'sk-test-only');
    const response = createAiProviderCatalogSuccessResponse(
      AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION,
      request.requestId,
      {
        providers: [
          {
            baseUrl: DEEPSEEK_API_BASE_URL,
            configured: true,
            credentialRef: DEEPSEEK_CREDENTIAL_REF,
            displayName: 'DeepSeek',
            providerId: 'deepseek',
            recommendedModels: ['deepseek-v4-flash', 'deepseek-v4-pro'],
            secureStorageAvailable: true,
          },
        ],
      },
    );

    expect(request.payload.apiKey).toBe('sk-test-only');
    expect(aiProviderSaveDeepSeekCredentialResponseSchema.parse(response).ok).toBe(true);
    expect(JSON.stringify(response)).not.toContain('sk-test-only');
  });

  it('defines a no-payload connectivity request and a redacted ready result', () => {
    const request = createAiProviderTestDeepSeekConnectionRequest(id());
    const response = createAiProviderConnectionSuccessResponse(id(), {
      checkedAt: '2026-08-25T00:00:00.000Z',
      endpoint: `${DEEPSEEK_API_BASE_URL}/models`,
      providerId: 'deepseek',
      status: 'ready',
    });

    expect(request).toMatchObject({
      operation: AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
      payload: {},
    });
    expect(aiProviderTestDeepSeekConnectionResponseSchema.parse(response)).toMatchObject({
      ok: true,
      result: { providerId: 'deepseek', status: 'ready' },
    });
    expect(JSON.stringify(response)).not.toContain('Authorization');
  });

  it('rejects whitespace and control characters in credentials', () => {
    expect(() => createAiProviderSaveDeepSeekCredentialRequest(id(), '  ')).toThrow();
    expect(() => createAiProviderSaveDeepSeekCredentialRequest(id(), 'sk-test\nleak')).toThrow();
  });

  it('validates a versioned global text model selection without accepting remote custom URLs', () => {
    const request = createAiProviderSetTextModelSettingsRequest(id(), {
      expectedRevision: 1,
      idempotencyKey: '00000000-0000-4000-8000-000000000002',
      selection: {
        baseUrl: 'http://127.0.0.1:11434/v1/',
        modelId: 'qwen2.5:14b',
        providerId: 'loopback_openai',
      },
    });
    const response = createAiProviderTextModelSettingsSuccessResponse(
      AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
      request.requestId,
      {
        baseUrl:
          request.payload.selection.providerId === 'loopback_openai'
            ? request.payload.selection.baseUrl
            : '',
        modelId: 'qwen2.5:14b',
        providerId: 'loopback_openai',
        revision: 2,
        updatedAt: '2026-08-25T03:00:00.000Z',
      },
    );

    expect(request.payload.selection).toMatchObject({
      baseUrl: 'http://127.0.0.1:11434/v1',
      providerId: 'loopback_openai',
    });
    expect(aiProviderSetTextModelSettingsResponseSchema.parse(response).ok).toBe(true);
    expect(() =>
      aiProviderSetTextModelSettingsRequestSchema.parse({
        ...request,
        payload: {
          ...request.payload,
          selection: {
            baseUrl: 'https://models.example.com/v1',
            modelId: 'remote-model',
            providerId: 'loopback_openai',
          },
        },
      }),
    ).toThrow();
  });
});

function id(): string {
  return '00000000-0000-4000-8000-000000000001';
}
