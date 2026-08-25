import { describe, expect, it, vi } from 'vitest';

import { BingResearchProvider } from './bing-research-provider';
import type { ResearchProviderError } from './bing-research-provider';

const resultHtml = `
  <ol>
    <li class="b_algo"><h2><a href="https://baike.baidu.com/item/lighthouse"><strong>中国灯塔</strong>（航标建筑）</a></h2><p class="b_lineclamp2">灯塔是帮助船舶定位与航行的航标。</p></li>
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
    const requestUrl = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(requestUrl.origin + requestUrl.pathname).toBe('https://cn.bing.com/search');
    expect(requestUrl.searchParams.get('cc')).toBe('CN');
    expect(requestUrl.searchParams.get('mkt')).toBe('zh-CN');
    expect(requestUrl.searchParams.get('q')).toBe('中国灯塔 航标');
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error' });
    expect(result).toMatchObject([
      {
        excerpt: '灯塔是帮助船舶定位与航行的航标。',
        language: 'zh',
        title: '中国灯塔 （航标建筑）',
        url: 'https://baike.baidu.com/item/lighthouse',
      },
    ]);
  });

  it('turns narrative questions into compact fact-search terms', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(resultHtml, { status: 200 }));
    const provider = new BingResearchProvider(fetcher);
    await provider.search({
      language: 'zh',
      maxResults: 3,
      providerId: 'bing_web',
      query: '在现实中，沿海小城是否仍保留人工守望员或半自动灯塔，该职位的实际值守制度如何？',
      taskId: '11111111-1111-4111-8111-111111111111',
    });
    const requestUrl = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(requestUrl.searchParams.get('q')).toBe('人工守望员 半自动灯塔 沿海小城 值守制度');
    expect(requestUrl.searchParams.get('count')).toBe('15');
  });

  it('returns no evidence when search results do not meet the relevance threshold', async () => {
    const unrelatedHtml = `
      <li class="b_algo"><h2><a href="https://example.com/movie">Seattle movie guide</a></h2><p>Browse cinemas, streaming releases and entertainment news.</p></li>
      <li class="b_algo"><h2><a href="https://example.com/writing">Text rewriting tools</a></h2><p>Rewrite paragraphs with an online writing assistant.</p></li>
      <li class="b_algo"><h2><a href="https://example.com/mirage-movie">海市蜃楼电影</a></h2><p>古装剧集把光学折射现象作为角色剧情设定。</p></li>
    `;
    const provider = new BingResearchProvider(
      vi.fn().mockResolvedValue(new Response(unrelatedHtml, { status: 200 })),
    );
    await expect(
      provider.search({
        language: 'zh',
        maxResults: 3,
        providerId: 'bing_web',
        query: '海市蜃楼 船舶 光学折射 海面轮廓 特定气象',
        taskId: '11111111-1111-4111-8111-111111111111',
      }),
    ).resolves.toEqual([]);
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
