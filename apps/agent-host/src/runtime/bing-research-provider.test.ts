import { describe, expect, it, vi } from 'vitest';

import { BingResearchProvider } from './bing-research-provider';
import type { ResearchProviderError } from './bing-research-provider';

const resultHtml = `
  <ol>
    <li class="b_algo"><h2><a href="https://baike.baidu.com/item/lighthouse"><strong>灯塔</strong>（航标建筑）</a></h2><p class="b_lineclamp2">灯塔是帮助船舶定位与航行的航标。</p></li>
    <li class="b_algo"><h2><a href="http://127.0.0.1/private">本地地址</a></h2><p>不应返回。</p></li>
  </ol>
`;

describe('BingResearchProvider', () => {
  it('uses the fixed search host and returns bounded public HTTPS sources', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(resultHtml, { status: 200 }));
    const provider = new BingResearchProvider(fetcher);
    const result = await provider.search({
      language: 'zh',
      maxResults: 3,
      providerId: 'bing_web',
      query: '中国灯塔 航标',
      taskId: '11111111-1111-4111-8111-111111111111',
    });
    expect(String(fetcher.mock.calls[0]?.[0])).toMatch(/^https:\/\/cn\.bing\.com\/search/u);
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error' });
    expect(result).toMatchObject([
      {
        excerpt: '灯塔是帮助船舶定位与航行的航标。',
        language: 'zh',
        title: '灯塔 （航标建筑）',
        url: 'https://baike.baidu.com/item/lighthouse',
      },
    ]);
  });

  it('classifies rate limits as retryable without exposing provider bodies', async () => {
    const provider = new BingResearchProvider(
      vi.fn().mockResolvedValue(new Response('private provider body', { status: 429 })),
    );
    await expect(
      provider.search({
        language: 'en',
        maxResults: 2,
        providerId: 'bing_web',
        query: 'lighthouse',
        taskId: '11111111-1111-4111-8111-111111111111',
      }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<ResearchProviderError>>({
        code: 'RESEARCH_RATE_LIMITED',
        retryable: true,
      }),
    );
  });

  it('rejects oversized responses before parsing them', async () => {
    const provider = new BingResearchProvider(
      vi
        .fn()
        .mockResolvedValue(
          new Response('{}', { headers: { 'content-length': '2000001' }, status: 200 }),
        ),
    );
    await expect(
      provider.search({
        language: 'en',
        maxResults: 2,
        providerId: 'bing_web',
        query: 'lighthouse',
        taskId: '11111111-1111-4111-8111-111111111111',
      }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<ResearchProviderError>>({
        code: 'RESEARCH_RESPONSE_TOO_LARGE',
        retryable: false,
      }),
    );
  });
});
