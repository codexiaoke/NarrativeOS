import type {
  ResearchRuntimeSearchRequest,
  ResearchRuntimeSource,
} from '@narrativeos/contracts/internal';

type SearchInput = ResearchRuntimeSearchRequest['payload'];
type Fetcher = (input: string | URL, init?: RequestInit) => Promise<Response>;

const REQUEST_TIMEOUT_MILLISECONDS = 15_000;
const MAX_RESPONSE_BYTES = 2_000_000;
const MAX_SEARCH_RESULTS = 20;

const QUERY_BOILERPLATE = [
  '请调研',
  '请核实',
  '请确认',
  '需要调研',
  '需要核实',
  '需要确认',
  '在现实中',
  '现实中',
  '是否仍',
  '是否存在',
  '是否',
  '具体机制',
  '具体',
  '如何',
  '哪些',
  '什么',
  '为什么',
  '为何',
  '能否',
  '可能性',
  '以便',
  '从而',
  '为了',
  '以确认',
  '以核实',
  '该职位',
  '真实',
  '实际',
  '叙事可信度',
  '叙事依据',
  '创作参考',
  '故事设定',
  '仍然',
  '仍',
  '保留',
] as const;

const NON_DISTINCTIVE_CJK_BIGRAMS = new Set([
  '以便',
  '依据',
  '创作',
  '参考',
  '可以',
  '可能',
  '哪些',
  '如何',
  '实际',
  '当地',
  '故事',
  '方式',
  '是否',
  '条件',
  '相关',
  '真实',
  '设定',
  '进行',
  '需要',
]);

const NON_DISTINCTIVE_LATIN_WORDS = new Set([
  'about',
  'actual',
  'could',
  'creative',
  'does',
  'evidence',
  'real',
  'research',
  'setting',
  'should',
  'story',
  'what',
  'when',
  'where',
  'which',
  'would',
]);

const TOPIC_DRIFT_MARKERS = [
  '在线观看',
  '剧情',
  '剧集',
  '如何评价',
  '电影',
  '电视剧',
  '豆瓣',
  '角色',
  'episode',
  'movie',
  'streaming',
  'tv series',
] as const;

export class BingResearchProvider {
  public constructor(private readonly fetcher: Fetcher = fetch) {}

  public async search(input: SearchInput): Promise<readonly ResearchRuntimeSource[]> {
    const query = buildSearchQuery(input.query);
    const market = searchMarket(input.language);
    const endpoint = new URL('https://cn.bing.com/search');
    endpoint.search = new URLSearchParams({
      cc: market.country,
      count: String(Math.min(MAX_SEARCH_RESULTS, input.maxResults * 5)),
      mkt: market.market,
      q: query,
      setlang: market.locale,
    }).toString();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MILLISECONDS);
    try {
      const response = await this.fetcher(endpoint, {
        headers: {
          accept: 'text/html',
          'user-agent': 'NarrativeOS-Research/1.0',
        },
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new ResearchProviderError(
          response.status === 429 ? 'RESEARCH_RATE_LIMITED' : 'RESEARCH_PROVIDER_UNAVAILABLE',
          response.status === 429 || response.status >= 500,
        );
      }
      return parseResponse(await readBoundedText(response), input, query);
    } catch (error) {
      if (error instanceof ResearchProviderError) throw error;
      throw new ResearchProviderError('RESEARCH_NETWORK_ERROR', true);
    } finally {
      clearTimeout(timeout);
    }
  }
}

export class ResearchProviderError extends Error {
  public constructor(
    public readonly code: string,
    public readonly retryable: boolean,
  ) {
    super(code);
  }
}

async function readBoundedText(response: Response): Promise<string> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    throw new ResearchProviderError('RESEARCH_RESPONSE_TOO_LARGE', false);
  }
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    totalBytes += chunk.value.byteLength;
    if (totalBytes > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new ResearchProviderError('RESEARCH_RESPONSE_TOO_LARGE', false);
    }
    chunks.push(chunk.value);
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function parseResponse(
  html: string,
  input: SearchInput,
  searchQuery: string,
): readonly ResearchRuntimeSource[] {
  const retrievedAt = new Date().toISOString();
  const sources: ResearchRuntimeSource[] = [];
  const resultPattern = /<li\b[^>]*class="[^"]*\bb_algo\b[^"]*"[^>]*>([\s\S]*?)<\/li>/giu;
  for (const result of html.matchAll(resultPattern)) {
    const body = result[1] ?? '';
    const heading =
      /<h2\b[^>]*>[\s\S]*?<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/h2>/iu.exec(body);
    const paragraph = /<p\b[^>]*>([\s\S]*?)<\/p>/iu.exec(body);
    if (heading === null || paragraph === null) continue;
    const url = safeSourceUrl(decodeHtml(heading[1] ?? ''));
    const title = normalizeText(heading[2] ?? '').slice(0, 300);
    const excerpt = normalizeText(paragraph[1] ?? '').slice(0, 1_500);
    if (
      url === null ||
      title.length === 0 ||
      excerpt.length === 0 ||
      !isRelevantSource(searchQuery, title, excerpt)
    ) {
      continue;
    }
    sources.push({ excerpt, language: input.language, retrievedAt, title, url });
    if (sources.length >= input.maxResults) break;
  }
  return sources;
}

function normalizeText(value: string): string {
  return decodeHtml(value.replace(/<[^>]+>/gu, ' '))
    .replace(/\s+/gu, ' ')
    .trim();
}

function decodeHtml(value: string): string {
  return value
    .replace(/&#(\d+);/gu, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/giu, (_match, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 16)),
    )
    .replace(/&ensp;|&emsp;|&nbsp;/gu, ' ')
    .replace(/&amp;/gu, '&')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;|&apos;/gu, "'")
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>');
}

function safeSourceUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username !== '' ||
      url.password !== '' ||
      url.port !== '' ||
      isLocalHostname(url.hostname)
    ) {
      return null;
    }
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    /^127\./u.test(hostname) ||
    /^10\./u.test(hostname) ||
    /^192\.168\./u.test(hostname) ||
    /^172\.(?:1[6-9]|2\d|3[01])\./u.test(hostname) ||
    hostname.includes(':')
  );
}

function buildSearchQuery(value: string): string {
  let query = normalizeText(value).toLowerCase();
  for (const phrase of QUERY_BOILERPLATE) query = query.replaceAll(phrase, ' ');
  const terms = query
    .replace(/[。，；：？！、,;:?!()[\]{}“”"']/gu, ' ')
    .replace(/(?:以及|并且|或者|关于|针对|与|和|或|的)/gu, ' ')
    .split(/\s+/u)
    .map((term) => term.trim())
    .filter((term) => isUsefulSearchTerm(term))
    .map((term, index) => ({ index, term }))
    .sort((left, right) => right.term.length - left.term.length || left.index - right.index)
    .slice(0, 8)
    .map(({ term }) => term);
  const compact = terms.join(' ').slice(0, 160).trim();
  return compact.length > 0 ? compact : normalizeText(value).slice(0, 160);
}

function isUsefulSearchTerm(term: string): boolean {
  if (/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u.test(term)) return term.length >= 2;
  return term.length >= 3;
}

function isRelevantSource(query: string, title: string, excerpt: string): boolean {
  const normalizedTitle = normalizeForRelevance(title);
  const normalizedQuery = normalizeForRelevance(query);
  if (
    TOPIC_DRIFT_MARKERS.some(
      (marker) => normalizedTitle.includes(marker) && !normalizedQuery.includes(marker),
    )
  ) {
    return false;
  }
  const normalizedContent = `${normalizedTitle} ${normalizeForRelevance(excerpt)}`;
  const concepts = queryConcepts(normalizedQuery);
  if (concepts.length === 0) return false;
  const titleMatches = concepts.filter((concept) =>
    conceptMatches(concept, normalizedTitle),
  ).length;
  const contentMatches = concepts.filter((concept) =>
    conceptMatches(concept, normalizedContent),
  ).length;
  const requiredMatches = concepts.length === 1 ? 1 : 2;
  return contentMatches >= requiredMatches && (titleMatches >= 1 || contentMatches >= 3);
}

function normalizeForRelevance(value: string): string {
  return normalizeText(value).toLowerCase();
}

function queryConcepts(value: string): readonly string[] {
  return normalizeForRelevance(value)
    .split(/\s+/u)
    .filter((concept) => cjkBigrams(concept).size > 0 || latinWords(concept).size > 0);
}

function conceptMatches(concept: string, value: string): boolean {
  if (value.includes(concept)) return true;
  const cjkCharacters = [...concept].filter((character) =>
    /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u.test(character),
  );
  if (cjkCharacters.length >= 4) {
    const uniqueCharacters = new Set(cjkCharacters);
    let matchedCharacters = 0;
    for (const character of uniqueCharacters) if (value.includes(character)) matchedCharacters += 1;
    if (matchedCharacters / uniqueCharacters.size >= 0.75) return true;
  }
  const cjkTerms = cjkBigrams(concept);
  if (cjkTerms.size > 0) {
    const requiredMatches = cjkTerms.size === 1 ? 1 : 2;
    return countMatches(cjkTerms, value) >= requiredMatches;
  }
  return countWordMatches(latinWords(concept), value) >= 1;
}

function cjkBigrams(value: string): ReadonlySet<string> {
  const result = new Set<string>();
  for (const block of normalizeForRelevance(value).matchAll(
    /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+/gu,
  )) {
    const text = block[0];
    for (let index = 0; index < text.length - 1; index += 1) {
      const bigram = text.slice(index, index + 2);
      if (!NON_DISTINCTIVE_CJK_BIGRAMS.has(bigram)) result.add(bigram);
    }
  }
  return result;
}

function latinWords(value: string): ReadonlySet<string> {
  return new Set(
    [...normalizeForRelevance(value).matchAll(/[a-z0-9]{4,}/gu)]
      .map(([word]) => word)
      .filter((word) => !NON_DISTINCTIVE_LATIN_WORDS.has(word)),
  );
}

function countMatches(terms: ReadonlySet<string>, value: string): number {
  let count = 0;
  for (const term of terms) if (value.includes(term)) count += 1;
  return count;
}

function countWordMatches(terms: ReadonlySet<string>, value: string): number {
  const words = new Set([...value.matchAll(/[a-z0-9]{4,}/gu)].map(([word]) => word));
  let count = 0;
  for (const term of terms) if (words.has(term)) count += 1;
  return count;
}

function searchMarket(language: SearchInput['language']): {
  readonly country: string;
  readonly locale: string;
  readonly market: string;
} {
  return {
    en: { country: 'US', locale: 'en-us', market: 'en-US' },
    ja: { country: 'JP', locale: 'ja-jp', market: 'ja-JP' },
    ko: { country: 'KR', locale: 'ko-kr', market: 'ko-KR' },
    zh: { country: 'CN', locale: 'zh-hans', market: 'zh-CN' },
  }[language];
}
