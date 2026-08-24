import { describe, expect, it } from 'vitest';

import { DEEPSEEK_API_BASE_URL } from '@narrativeos/contracts';

import { assertAllowedProvider, resolveProviderApiKey } from './provider-policy';

describe('Agent Host Provider policy', () => {
  it('accepts only credential-free HTTP loopback requests', () => {
    expect(() =>
      assertAllowedProvider({
        authentication: { kind: 'none' },
        baseUrl: 'http://127.0.0.1:11434/v1',
        id: 'local-model',
        providerId: 'loopback_openai',
      }),
    ).not.toThrow();
    expect(() =>
      assertAllowedProvider({
        authentication: { apiKey: 'sk-should-not-be-used', kind: 'api_key' },
        baseUrl: 'http://127.0.0.1:11434/v1',
        id: 'local-model',
        providerId: 'loopback_openai',
      }),
    ).toThrow();
  });

  it('accepts only the fixed authenticated DeepSeek endpoint', () => {
    const model = {
      authentication: { apiKey: 'sk-private-test', kind: 'api_key' as const },
      baseUrl: DEEPSEEK_API_BASE_URL,
      id: 'deepseek-v4-flash',
      providerId: 'deepseek' as const,
    };
    expect(resolveProviderApiKey(model)).toBe('sk-private-test');
    expect(() => assertAllowedProvider({ ...model, baseUrl: 'https://example.com' })).toThrow();
  });
});
