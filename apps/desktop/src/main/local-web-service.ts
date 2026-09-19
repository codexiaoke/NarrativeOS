import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  webAccessSettingsSchema,
  type WebAccessSettings,
  type WebAccessStatus,
  type WebAccessTest,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

export interface LocalWebOptions {
  resourceRoot: string;
  stateRoot: string;
  logger: Logger;
  resolveSystemProxy?: (url: string) => Promise<string>;
  target?: string;
}
export class LocalWebService {
  #settings = webAccessSettingsSchema.parse({});
  #child: ChildProcessWithoutNullStreams | undefined;
  #start: Promise<string> | undefined;
  #pythonUrl: string | undefined;
  #pythonToken = '';
  #server: Server | undefined;
  #closed = false;
  #settingsWrite: Promise<unknown> = Promise.resolve();
  #generation = 0;
  #crashes: number[] = [];
  #controllers = new Set<AbortController>();
  #state: WebAccessStatus['state'] = 'stopped';
  #message = '';
  readonly #token = randomBytes(32).toString('hex');
  #url = '';
  constructor(private readonly options: LocalWebOptions) {}
  get binding() {
    return { url: this.#url, authorization: `Bearer ${this.#token}` };
  }
  get sourcesPath() {
    return path.join(this.runtimeRoot, 'source');
  }
  get runtimeRoot() {
    return path.join(
      this.options.resourceRoot,
      'runtime',
      this.options.target ?? `${process.platform}-${process.arch}`,
    );
  }
  async start() {
    await mkdir(this.options.stateRoot, { recursive: true, mode: 0o700 });
    try {
      this.#settings = webAccessSettingsSchema.parse(
        JSON.parse(await readFile(path.join(this.options.stateRoot, 'preferences.json'), 'utf8')),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.#settings = webAccessSettingsSchema.parse({ enabled: false });
        this.#message = '联网设置无法读取，已暂停联网。请重新保存设置。';
      }
    }
    this.#server = createServer((request, response) => {
      void (async () => {
        if (request.headers.authorization !== `Bearer ${this.#token}` || request.headers.origin) {
          response.writeHead(403).end();
          return;
        }
        if (request.method !== 'POST' || !['/search', '/fetch'].includes(request.url ?? '')) {
          response.writeHead(404).end();
          return;
        }
        const controller = new AbortController();
        response.once('close', () => controller.abort());
        try {
          let body = '';
          const decoder = new TextDecoder();
          for await (const chunk of request) {
            body += decoder.decode(chunk, { stream: true });
            if (body.length > 32768) throw new Error('请求内容过长。');
          }
          body += decoder.decode();
          const payload = JSON.parse(body) as Record<string, unknown>;
          const result =
            request.url === '/search'
              ? await this.search(payload.query, payload.maxResults, controller.signal)
              : await this.fetchPage(payload.url, controller.signal);
          response
            .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            .end(JSON.stringify(result));
        } catch (error) {
          if (!response.destroyed)
            response
              .writeHead(502, { 'Content-Type': 'application/json' })
              .end(JSON.stringify({ error: message(error) }));
        }
      })();
    });
    this.#server.requestTimeout = 35000;
    this.#server.headersTimeout = 10000;
    await new Promise<void>((resolve, reject) => {
      this.#server!.once('error', reject);
      this.#server!.listen(0, '127.0.0.1', resolve);
    });
    const address = this.#server.address();
    if (!address || typeof address === 'string') throw new Error('无法启动本机搜索连接。');
    this.#url = `http://127.0.0.1:${address.port}`;
    if (this.#settings.enabled) void this.ensureReady().catch(() => {});
    else this.#state = 'disabled';
  }
  async getStatus(): Promise<WebAccessStatus> {
    let sourceAvailable = false;
    try {
      await access(path.join(this.sourcesPath, 'searxng-source.tar.gz'));
      sourceAvailable = true;
    } catch {
      /* missing bundle */
    }
    return {
      settings: this.#settings,
      state: this.#state,
      message: this.#message,
      sourceAvailable,
    };
  }
  async setSettings(raw: unknown): Promise<WebAccessStatus> {
    const settings = webAccessSettingsSchema.parse(raw);
    const save = this.#settingsWrite.catch(() => {}).then(() => this.saveSettings(settings));
    this.#settingsWrite = save;
    return save;
  }
  private async saveSettings(settings: WebAccessSettings) {
    if (this.#closed) throw new Error('联网服务已关闭。');
    const file = path.join(this.options.stateRoot, 'preferences.json');
    await writeFile(`${file}.tmp`, JSON.stringify(settings), { mode: 0o600 });
    await rename(`${file}.tmp`, file);
    this.#settings = settings;
    if (this.#closed) return this.getStatus();
    this.stopChild();
    this.#crashes = [];
    this.#message = '';
    this.#state = settings.enabled ? 'starting' : 'disabled';
    if (settings.enabled) void this.ensureReady().catch(() => {});
    return this.getStatus();
  }
  async proxyFor(url: string) {
    if (this.#settings.proxyMode === 'direct') return '';
    if (this.#settings.proxyMode === 'custom') return this.#settings.proxyUrl;
    const rules = (await this.options.resolveSystemProxy?.(url)) ?? 'DIRECT';
    const first = rules.split(';')[0]?.trim() ?? '';
    if (!first || first === 'DIRECT') return '';
    const match = /^(PROXY|HTTPS|SOCKS5|SOCKS)\s+([^\s]+)$/u.exec(first);
    if (!match)
      throw new Error('当前系统代理规则不受支持，请在联网设置中填写 HTTP 或 SOCKS5 代理。');
    return `${match[1] === 'PROXY' ? 'http' : match[1] === 'HTTPS' ? 'https' : 'socks5'}://${match[2]}`;
  }
  async ensureReady(): Promise<string> {
    if (this.#closed) throw new Error('联网服务已关闭。');
    if (!this.#settings.enabled) throw new Error('联网搜索已关闭，可在设置中的“联网搜索”开启。');
    if (this.#pythonUrl) return this.#pythonUrl;
    if (this.#start) return this.#start;
    this.#crashes = this.#crashes.filter((time) => Date.now() - time < 60000);
    if (this.#crashes.length >= 3)
      throw new Error('搜索服务短时间内反复退出，请检查联网设置后重试。');
    const generation = this.#generation;
    this.#state = 'starting';
    const start = this.launch(generation)
      .catch((error) => {
        if (generation === this.#generation) {
          this.#state = 'error';
          this.#message = message(error);
          this.#crashes.push(Date.now());
        }
        throw error;
      })
      .finally(() => {
        if (this.#start === start) this.#start = undefined;
      });
    this.#start = start;
    return start;
  }
  private async launch(generation: number) {
    const python = path.join(this.runtimeRoot, 'python/bin/python3');
    try {
      await access(python);
      await access(path.join(this.runtimeRoot, 'manifest.json'));
    } catch {
      throw new Error(
        '安装包缺少当前平台的内置搜索运行环境，请重新安装完整版本。开发者可运行 pnpm search:ensure。',
      );
    }
    const proxyUrl = await this.proxyFor('https://www.google.com');
    if (generation !== this.#generation || this.#closed) throw new Error('联网设置已更新。');
    this.#pythonToken = randomBytes(32).toString('hex');
    const child = spawn(
      python,
      ['-I', '-u', '-B', path.join(this.options.resourceRoot, 'launcher.py')],
      {
        cwd: this.options.stateRoot,
        env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' },
        stdio: 'pipe',
      },
    );
    this.#child = child;
    child.stdin.on('error', () => {});
    // Do not log stderr: search engines may include queries or proxy addresses in errors.
    child.stderr.resume();
    child.stdin.write(
      JSON.stringify({ token: this.#pythonToken, stateRoot: this.options.stateRoot, proxyUrl }) +
        '\n',
    );
    const endpoint = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('内置搜索服务启动超时，请检查代理配置。'));
      }, 45000);
      const finish = (error?: Error, url?: string) => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(url!);
      };
      let output = '';
      child.stdout.on('data', (data) => {
        output += String(data);
        if (output.length > 32768) {
          child.kill();
          finish(new Error('搜索服务启动响应无效。'));
          return;
        }
        for (const line of output.split('\n').slice(0, -1)) {
          try {
            const result = JSON.parse(line);
            const port = Number(result.port);
            if (result.ready === true && Number.isInteger(port) && port > 0 && port <= 65535)
              finish(undefined, `http://127.0.0.1:${port}`);
          } catch {
            /* ignore startup diagnostics */
          }
        }
      });
      child.once('error', () => finish(new Error('无法启动内置搜索进程。')));
      child.once('exit', () => {
        finish(new Error('内置搜索进程已退出。'));
        if (this.#child === child) {
          const wasReady = Boolean(this.#pythonUrl);
          this.#child = undefined;
          this.#pythonUrl = undefined;
          this.#state = 'error';
          this.#message = '搜索服务已退出，下次请求会尝试恢复。';
          if (wasReady) this.#crashes.push(Date.now());
        }
      });
    });
    if (generation !== this.#generation || this.#closed) {
      child.kill();
      throw new Error('联网设置已更新。');
    }
    try {
      const health = await fetch(`${endpoint}/healthz`, {
        headers: { Authorization: `Bearer ${this.#pythonToken}` },
        signal: AbortSignal.timeout(3000),
      });
      if (!health.ok) throw new Error('内置搜索服务未通过就绪检查。');
    } catch (error) {
      child.kill();
      throw error;
    }
    if (generation !== this.#generation || this.#closed) {
      child.kill();
      throw new Error('联网设置已更新。');
    }
    this.#pythonUrl = endpoint;
    this.#state = 'ready';
    this.#message = '由本机搜索服务提供，无需搜索 API Key。';
    return endpoint;
  }
  async search(raw: unknown, count: unknown = 5, signal?: AbortSignal) {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 500)
      throw new Error('搜索词应为 1–500 个字符。');
    const maxResults = count === undefined ? 5 : Number(count);
    if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 10)
      throw new Error('搜索结果数量应为 1–10。');
    const chinese = /\p{Script=Han}/u.test(raw);
    const query = new URLSearchParams({
      q: raw,
      format: 'json',
      language: chinese ? 'zh-CN' : 'auto',
      // categories would re-add every general engine, defeating this selection.
      engines: chinese ? '360search,sogou' : 'bing,duckduckgo,google',
      safesearch: '0',
    });
    const sites = [...raw.matchAll(/(?:^|\s)site:([a-z0-9.-]+)(?=\s|$)/giu)].map((match) =>
      match[1]!.toLowerCase().replace(/\.$/u, ''),
    );
    const result = (await this.request(`/search?${query}`, undefined, signal)) as {
      results?: unknown[];
      unresponsive_engines?: unknown[];
    };
    const seen = new Set<string>();
    const sources = (result.results ?? []).flatMap((value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
      const item = value as Record<string, unknown>;
      if (typeof item.url !== 'string') return [];
      try {
        const url = new URL(item.url);
        if (
          !['http:', 'https:'].includes(url.protocol) ||
          url.username ||
          url.password ||
          (sites.length > 0 &&
            !sites.some((site) => url.hostname === site || url.hostname.endsWith(`.${site}`))) ||
          seen.has(url.href)
        )
          return [];
        seen.add(url.href);
      } catch {
        return [];
      }
      return [
        {
          url: item.url,
          ...(typeof item.title === 'string'
            ? { title: stripMarkup(item.title).slice(0, 500) }
            : {}),
          ...(typeof item.content === 'string'
            ? { snippet: stripMarkup(item.content).slice(0, 1600) }
            : {}),
          ...(typeof item.publishedDate === 'string' ? { publishedAt: item.publishedDate } : {}),
        },
      ];
    });
    const failures = result.unresponsive_engines?.length ?? 0;
    if (!sources.length && sites.length)
      throw new Error(
        '未找到符合指定站点的可验证结果，请调整检索词或直接读取已知来源；不能将其他站点当作该站点的依据。',
      );
    if (!sources.length && failures)
      throw new Error('搜索引擎暂时未返回可用结果，请检查代理或稍后重试。');
    return {
      sources: sources.slice(0, maxResults),
      truncated: sources.length > maxResults,
      ...(failures ? { content: `部分搜索引擎暂时不可用，以下为其余引擎返回的结果。` } : {}),
    };
  }
  async fetchPage(url: unknown, signal?: AbortSignal) {
    if (typeof url !== 'string') throw new Error('请提供要读取的网页地址。');
    return this.request('/nos/fetch', { url }, signal);
  }
  private async request(route: string, body?: object, signal?: AbortSignal): Promise<unknown> {
    if (this.#controllers.size >= 8) throw new Error('联网请求较多，请等待当前请求完成后重试。');
    const controller = new AbortController();
    const combined = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(30000),
      ...(signal ? [signal] : []),
    ]);
    this.#controllers.add(controller);
    const requestId = randomUUID();
    let endpoint: string | undefined;
    const cancel = () => {
      if (endpoint && body)
        void fetch(`${endpoint}/nos/cancel`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.#pythonToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ requestId }),
          signal: AbortSignal.timeout(1000),
        }).catch(() => {});
    };
    combined.addEventListener('abort', cancel, { once: true });
    try {
      combined.throwIfAborted();
      endpoint = await waitForReady(this.ensureReady(), combined);
      combined.throwIfAborted();
      const response = await fetch(endpoint + route, {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${this.#pythonToken}`,
          'Content-Type': 'application/json',
          'X-NOS-Request-Id': requestId,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: combined,
      });
      let data = '';
      const decoder = new TextDecoder();
      for await (const chunk of response.body ?? []) {
        data += decoder.decode(chunk, { stream: true });
        if (data.length > 2_500_000) {
          controller.abort();
          throw new Error('网页结果超过读取上限。');
        }
      }
      data += decoder.decode();
      const result = JSON.parse(data);
      if (!response.ok)
        throw new Error(typeof result.error === 'string' ? result.error : '联网请求失败。');
      return result;
    } catch (error) {
      if (combined.aborted)
        throw new Error(signal?.aborted ? '联网请求已取消。' : '联网请求超时或设置已变更。', {
          cause: error,
        });
      throw error;
    } finally {
      combined.removeEventListener('abort', cancel);
      this.#controllers.delete(controller);
    }
  }
  async testConnection(): Promise<WebAccessTest> {
    const [search, page] = await Promise.allSettled([
      this.search('SearXNG official documentation', 3),
      this.fetchPage('https://example.com'),
    ]);
    return {
      search: {
        ok: search.status === 'fulfilled' && search.value.sources.length > 0,
        message:
          search.status === 'fulfilled'
            ? `找到 ${search.value.sources.length} 条结果。`
            : message(search.reason),
      },
      fetch: {
        ok:
          page.status === 'fulfilled' &&
          Number((page.value as { statusCode: number }).statusCode) < 400,
        message:
          page.status === 'fulfilled'
            ? `网页读取完成，HTTP ${(page.value as { statusCode: number }).statusCode}。`
            : message(page.reason),
      },
    };
  }
  private stopChild() {
    this.#generation++;
    for (const controller of this.#controllers) controller.abort();
    this.#controllers.clear();
    const child = this.#child;
    this.#child = undefined;
    this.#pythonUrl = undefined;
    this.#start = undefined;
    if (child) {
      child.stdin.end();
      child.kill('SIGTERM');
      const timer = setTimeout(() => {
        if (child.exitCode === null) child.kill('SIGKILL');
      }, 1500);
      timer.unref();
    }
  }
  close() {
    this.#closed = true;
    this.#state = 'stopped';
    this.stopChild();
    this.#server?.closeAllConnections();
    this.#server?.close();
    this.#server = undefined;
  }
}
function message(error: unknown) {
  return error instanceof Error ? error.message : '联网服务发生错误。';
}
function stripMarkup(value: string) {
  return value
    .replace(/<[^>]*>/gu, '')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .trim();
}

async function waitForReady(ready: Promise<string>, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const aborted = () => reject(signal.reason);
    signal.addEventListener('abort', aborted, { once: true });
    ready.then(resolve, reject).finally(() => signal.removeEventListener('abort', aborted));
  });
}
