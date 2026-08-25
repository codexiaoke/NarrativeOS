import type {
  ResearchRuntimeSearchRequest,
  ResearchRuntimeSource,
} from '@narrativeos/contracts/internal';

type SearchInput = ResearchRuntimeSearchRequest['payload'];
type Fetcher = (input: string | URL, init?: RequestInit) => Promise<Response>;

const REQUEST_TIMEOUT_MILLISECONDS = 15_000;
const MAX_RESPONSE_BYTES = 2_000_000;

export class BingResearchProvider {
  public constructor(private readonly fetcher: Fetcher = fetch) {}

  public async search(input: SearchInput): Promise<readonly ResearchRuntimeSource[]> {
    const endpoint = new URL('https://cn.bing.com/search');
    endpoint.search = new URLSearchParams({
      count: String(input.maxResults),
      q: input.query,
      setlang: searchLocale(input.language),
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
      return parseResponse(await readBoundedText(response), input);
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

function parseResponse(html: string, input: SearchInput): readonly ResearchRuntimeSource[] {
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
    if (url === null || title.length === 0 || excerpt.length === 0) continue;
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

function searchLocale(language: SearchInput['language']): string {
  return { en: 'en-us', ja: 'ja-jp', ko: 'ko-kr', zh: 'zh-hans' }[language];
}
