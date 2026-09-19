import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { LocalWebService } from './local-web-service';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});
async function fixture(actual = false) {
  const stateRoot = await mkdtemp(path.join(tmpdir(), 'nos-web-service-'));
  const service = new LocalWebService({
    resourceRoot: actual ? path.resolve('resources/search') : path.join(stateRoot, 'missing'),
    stateRoot,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    resolveSystemProxy: async () =>
      process.env.NARRATIVEOS_TEST_WEB_PROXY
        ? `PROXY ${new URL(process.env.NARRATIVEOS_TEST_WEB_PROXY).host}`
        : 'DIRECT',
  });
  cleanups.push(async () => {
    service.close();
    await rm(stateRoot, { recursive: true, force: true });
  });
  await service.start();
  return { service, stateRoot };
}

test('restricts the bridge to authenticated application requests and validates settings', async () => {
  const { service } = await fixture();
  expect((await fetch(service.binding.url + '/search', { method: 'POST' })).status).toBe(403);
  expect(
    (
      await fetch(service.binding.url + '/search', {
        method: 'POST',
        headers: { Authorization: service.binding.authorization, Origin: 'https://example.com' },
      })
    ).status,
  ).toBe(403);
  await expect(
    service.setSettings({
      enabled: true,
      proxyMode: 'custom',
      proxyUrl: 'http://name:secret@localhost:7897',
    }),
  ).rejects.toThrow();
  await service.setSettings({ enabled: false, proxyMode: 'direct', proxyUrl: '' });
  expect((await service.getStatus()).state).toBe('disabled');
  await expect(service.search('测试')).rejects.toThrow(/已关闭/u);
  await expect(service.fetchPage('https://example.com')).rejects.toThrow(/已关闭/u);
});

test('reports a missing bundle, preserves preferences, and honors early cancellation', async () => {
  const { service, stateRoot } = await fixture();
  await expect(service.ensureReady()).rejects.toThrow(/运行环境/u);
  expect((await service.getStatus()).sourceAvailable).toBe(false);
  await service.setSettings({
    enabled: false,
    proxyMode: 'custom',
    proxyUrl: 'socks5://127.0.0.1:7897',
  });
  const other = new LocalWebService({
    stateRoot,
    resourceRoot: path.join(stateRoot, 'missing'),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });
  try {
    await other.start();
    expect((await other.getStatus()).settings).toMatchObject({
      enabled: false,
      proxyUrl: 'socks5://127.0.0.1:7897',
    });
  } finally {
    other.close();
  }
  const controller = new AbortController();
  controller.abort();
  await expect(service.search('测试', 2, controller.signal)).rejects.toThrow(/取消/u);
});

test.skipIf(process.env.NARRATIVEOS_TEST_LIVE_WEB !== '1')(
  'runs the bundled SearXNG and fetch transport with actual network access',
  async () => {
    const { service } = await fixture(true);
    await service.ensureReady();
    expect((await service.getStatus()).state).toBe('ready');
    await expect(service.fetchPage('http://127.0.0.1')).rejects.toThrow(/WEB_URL_BLOCKED/u);
    const result = await service.testConnection();
    console.log('Bundled search connectivity:', result);
    expect(result.search.ok).toBe(true);
    expect(result.fetch.ok).toBe(true);
    const search = await service.search('SearXNG 官方文档', 3);
    expect(search.sources.length).toBeGreaterThan(0);
    expect(search.sources.length).toBeLessThanOrEqual(3);
    expect(search.sources[0]?.url).toMatch(/^https?:\/\//u);
    await service.setSettings({ enabled: false, proxyMode: 'direct', proxyUrl: '' });
    await expect(service.search('SearXNG')).rejects.toThrow(/已关闭/u);
  },
  90000,
);

async function fakeProcessFixture() {
  const stateRoot = await mkdtemp(path.join(tmpdir(), 'nos-web-lifecycle-'));
  const resourceRoot = path.join(stateRoot, 'resources');
  const bin = path.join(resourceRoot, 'runtime/test/python/bin');
  await mkdir(bin, { recursive: true });
  await writeFile(path.join(resourceRoot, 'runtime/test/manifest.json'), '{}');
  await writeFile(
    path.join(bin, 'python3'),
    `#!${process.execPath}
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
let input = '';
process.stdin.on('data', chunk => { input += chunk; if (!input.includes('\\n')) return; boot(JSON.parse(input.split('\\n')[0])); process.stdin.removeAllListeners('data'); });
process.stdin.on('end', () => process.exit(0));
function boot(config) {
 fs.writeFileSync(path.join(config.stateRoot, 'child.pid'), String(process.pid));
 const server = http.createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer ' + config.token) return res.writeHead(403).end();
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/healthz') return res.end('{}');
  if (req.url === '/nos/cancel') return res.end('{}');
  if (req.url.startsWith('/search')) {
   fs.writeFileSync(path.join(config.stateRoot, 'last-search.json'), JSON.stringify(Object.fromEntries(new URL(req.url, 'http://localhost').searchParams)));
   if (new URL(req.url, 'http://localhost').searchParams.get('q') === 'wait') return;
   if (new URL(req.url, 'http://localhost').searchParams.get('q').includes('site:gov.cn')) return res.end(JSON.stringify({results:[{url:'https://gov.cn/article'}, {url:'https://www.msa.gov.cn/article'}, {url:'https://gov.cn.example.com/fake'}, {url:'https://fakegov.cn/fake'}]}));
   return res.end(JSON.stringify({ results: [null, {url:'javascript:evil()'}, {url:'https://example.com',title:'<b>来源</b>'}, {url:'https://example.com'}], unresponsive_engines: [['google', 'timeout']] }));
  }
  res.end('{}');
 });
 server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: server.address().port })));
}
`,
    { mode: 0o755 },
  );
  const service = new LocalWebService({
    stateRoot,
    resourceRoot,
    target: 'test',
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });
  cleanups.push(async () => {
    service.close();
    await rm(stateRoot, { recursive: true, force: true });
  });
  await service.start();
  await service.ensureReady();
  return { service, stateRoot };
}

test('routes Chinese search explicitly and enforces site hostname boundaries', async () => {
  const { service, stateRoot } = await fakeProcessFixture();
  expect((await service.search('site:gov.cn 渡船 浓雾')).sources.map((s) => s.url)).toEqual([
    'https://gov.cn/article',
    'https://www.msa.gov.cn/article',
  ]);
  expect(
    JSON.parse(await readFile(path.join(stateRoot, 'last-search.json'), 'utf8')),
  ).toMatchObject({ language: 'zh-CN', engines: '360search,sogou' });
  expect(
    JSON.parse(await readFile(path.join(stateRoot, 'last-search.json'), 'utf8')),
  ).not.toHaveProperty('categories');
  await expect(service.search('site:msa.gov.cn 渡船')).rejects.toThrow(/指定站点/u);
  await service.search('test');
  expect(
    JSON.parse(await readFile(path.join(stateRoot, 'last-search.json'), 'utf8')),
  ).toMatchObject({ language: 'auto', engines: 'bing,duckduckgo,google' });
});

test('keeps partial results, cancels requests and bounds child recovery', async () => {
  const { service, stateRoot } = await fakeProcessFixture();
  expect(await service.search('test')).toMatchObject({
    sources: [{ url: 'https://example.com', title: '来源' }],
    content: expect.stringContaining('部分'),
  });
  const abort = new AbortController();
  const pending = service.search('wait', 3, abort.signal);
  abort.abort();
  await expect(pending).rejects.toThrow(/取消/u);
  const settings = await Promise.all([
    service.setSettings({ enabled: false, proxyMode: 'direct' }),
    service.setSettings({ enabled: true, proxyMode: 'direct' }),
  ]);
  expect(settings[1]?.settings.enabled).toBe(true);
  expect(JSON.parse(await readFile(path.join(stateRoot, 'preferences.json'), 'utf8')).enabled).toBe(
    true,
  );
  for (let crash = 0; crash < 3; crash++) {
    await service.ensureReady();
    process.kill(Number(await readFile(path.join(stateRoot, 'child.pid'), 'utf8')), 'SIGKILL');
    await vi.waitFor(async () => expect((await service.getStatus()).state).toBe('error'));
  }
  await expect(service.ensureReady()).rejects.toThrow(/反复退出/u);
  await service.setSettings({ enabled: true, proxyMode: 'direct' });
  const endpoint = await service.ensureReady();
  service.close();
  await vi.waitFor(async () => {
    await expect(fetch(endpoint + '/healthz')).rejects.toThrow();
  });
}, 15000);
