import { describe, expect, it } from 'vitest';

import {
  AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION,
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  aiProviderSaveDeepSeekCredentialResponseSchema,
  createAiProviderSaveDeepSeekCredentialRequest,
  createAiProviderSuccessResponse,
} from './ai-provider';

describe('AI Provider contracts', () => {
  it('accepts a one-way DeepSeek credential command without returning the key', () => {
    const request = createAiProviderSaveDeepSeekCredentialRequest(id(), 'sk-test-only');
    const response = createAiProviderSuccessResponse(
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

  it('rejects whitespace and control characters in credentials', () => {
    expect(() => createAiProviderSaveDeepSeekCredentialRequest(id(), '  ')).toThrow();
    expect(() => createAiProviderSaveDeepSeekCredentialRequest(id(), 'sk-test\nleak')).toThrow();
  });
});

function id(): string {
  return '00000000-0000-4000-8000-000000000001';
}
