import { describe, expect, it } from 'vitest';

import {
  RESEARCH_RUNTIME_SEARCH_OPERATION,
  researchRuntimeSearchRequestSchema,
  researchRuntimeSearchResponseSchema,
} from './research-runtime';

describe('Research Runtime contracts', () => {
  it('accepts only bounded Bing Web search requests', () => {
    const request = researchRuntimeSearchRequestSchema.parse({
      operation: RESEARCH_RUNTIME_SEARCH_OPERATION,
      payload: {
        language: 'zh',
        maxResults: 3,
        providerId: 'bing_web',
        query: '中国东南沿海 灯塔 管理制度',
        taskId: '11111111-1111-4111-8111-111111111111',
      },
      requestId: '22222222-2222-4222-8222-222222222222',
    });
    expect(request.payload.providerId).toBe('bing_web');
    expect(() =>
      researchRuntimeSearchRequestSchema.parse({
        ...request,
        payload: { ...request.payload, providerId: 'arbitrary-web' },
      }),
    ).toThrow();
  });

  it('validates source URLs and retryable failures', () => {
    const response = researchRuntimeSearchResponseSchema.parse({
      ok: true,
      operation: RESEARCH_RUNTIME_SEARCH_OPERATION,
      requestId: '22222222-2222-4222-8222-222222222222',
      result: {
        sources: [
          {
            excerpt: '灯塔是设置在航道附近的重要航标。',
            language: 'zh',
            retrievedAt: '2026-08-25T00:00:00.000Z',
            title: '灯塔',
            url: 'https://baike.baidu.com/item/%E7%81%AF%E5%A1%94',
          },
        ],
      },
    });
    if (response.ok) {
      expect(response.result.sources).toHaveLength(1);
    } else {
      throw new Error(`Expected successful research response: ${response.error.code}`);
    }
    expect(() =>
      researchRuntimeSearchResponseSchema.parse({
        ...response,
        result: {
          sources: [
            {
              ...response.result.sources[0],
              url: 'https://127.0.0.1/untrusted',
            },
          ],
        },
      }),
    ).toThrow();
    expect(
      researchRuntimeSearchResponseSchema.parse({
        error: { code: 'RESEARCH_RATE_LIMITED', message: 'Rate limited.', retryable: true },
        ok: false,
        operation: RESEARCH_RUNTIME_SEARCH_OPERATION,
        requestId: '22222222-2222-4222-8222-222222222222',
      }).ok,
    ).toBe(false);
  });
});
