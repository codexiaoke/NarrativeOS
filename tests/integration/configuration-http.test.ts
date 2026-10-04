import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { ensureApplicationConfig, readApplicationConfig } from '@narrativeos/adapters/files';

test('浏览器一次性登录、CSRF、配置并发和脱敏；保存后立即读取新配置', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-settings-'));
  const configPath = join(directory, 'config.json'); await ensureApplicationConfig(configPath);
  const app = bootstrap({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'), configPath, instanceId: 'settings', credentials: [
    { token: 'admin-token', context: { clientId: 'admin', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null } },
    { token: 'writer-token', context: { clientId: 'writer', permissions: ['read', 'write'], allowedProjectRefs: null } },
  ] });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true }); });
  const admin = { host: '127.0.0.1', authorization: 'Bearer admin-token' };
  const issue = await app.inject({ method: 'POST', url: '/api/session/bootstrap', headers: admin, payload: {} });
  assert.equal(issue.statusCode, 200);
  const exchange = await app.inject({ method: 'POST', url: '/api/session/exchange', headers: { host: '127.0.0.1', origin: 'http://127.0.0.1' }, payload: { code: issue.json().code } });
  assert.equal(exchange.statusCode, 200);
  const cookie = String(exchange.headers['set-cookie']).split(';')[0]!;
  assert.ok(String(exchange.headers['set-cookie']).includes('HttpOnly'));
  const browser = { host: '127.0.0.1', origin: 'http://127.0.0.1', cookie, 'x-narrativeos-csrf': String(exchange.json().csrf) };
  const reused = await app.inject({ method: 'POST', url: '/api/session/exchange', headers: { host: '127.0.0.1' }, payload: { code: issue.json().code } });
  assert.equal(reused.statusCode, 401);
  const denied = await app.inject({ method: 'POST', url: '/api/configuration/read', headers: { ...browser, 'x-narrativeos-csrf': '' }, payload: {} });
  assert.equal(denied.statusCode, 403);
  const crossOrigin = await app.inject({ method: 'POST', url: '/api/configuration/read', headers: { ...browser, origin: 'https://evil.example' }, payload: {} });
  assert.equal(crossOrigin.statusCode, 403);
  const read = await app.inject({ method: 'POST', url: '/api/configuration/read', headers: browser, payload: {} });
  assert.equal(read.statusCode, 200);
  const payload = { expectedRevision: read.json().revision, changes: { comfyui: { apiUrl: 'http://127.0.0.1:8188' } } };
  const saved = await app.inject({ method: 'POST', url: '/api/configuration/update', headers: browser, payload });
  assert.equal(saved.statusCode, 200); assert.ok(!('jev' in saved.json().configuration)); assert.ok(!saved.body.includes('test-private-key'));
  assert.equal((await readApplicationConfig(configPath)).comfyui?.apiUrl, 'http://127.0.0.1:8188');
  const stale = await app.inject({ method: 'POST', url: '/api/configuration/update', headers: browser, payload: { ...payload, changes: { comfyui: { apiUrl: 'http://127.0.0.1:8189' } } } });
  assert.equal(stale.statusCode, 409); assert.equal((await readApplicationConfig(configPath)).comfyui?.apiUrl, 'http://127.0.0.1:8188');
  const keep = await app.inject({ method: 'POST', url: '/api/configuration/update', headers: browser, payload: { expectedRevision: saved.json().revision, changes: { comfyui: { servers: [] } } } });
  assert.equal(keep.statusCode, 200); assert.equal((await readApplicationConfig(configPath)).comfyui?.apiUrl, 'http://127.0.0.1:8188');
  const badUrl = await app.inject({ method: 'POST', url: '/api/configuration/update', headers: browser, payload: { expectedRevision: keep.json().revision, changes: { comfyui: { apiUrl: 'https://private-password@example.com/api' } } } });
  assert.equal(badUrl.statusCode, 400); assert.ok(!badUrl.body.includes('private-password'));
  const nonAdmin = await app.inject({ method: 'POST', url: '/api/configuration/read', headers: { ...admin, authorization: 'Bearer writer-token' }, payload: {} });
  assert.equal(nonAdmin.statusCode, 403);
  const clear = await app.inject({ method: 'POST', url: '/api/configuration/update', headers: browser, payload: { expectedRevision: keep.json().revision, changes: { comfyui: { apiUrl: '' } } } });
  assert.equal(clear.statusCode, 200);
  const server = { serverRef: 'gpu-a', name: '免费算力A', apiUrl: 'http://192.0.2.10:8188', enabled: true, maxConcurrent: 2 };
  const servers = await app.inject({ method: 'POST', url: '/api/configuration/update', headers: browser, payload: { expectedRevision: clear.json().revision, changes: { comfyui: { servers: [server], defaultServerRef: server.serverRef } } } });
  assert.equal(servers.statusCode, 200); assert.equal((await readApplicationConfig(configPath)).comfyui?.apiUrl, '');
  const visible = await app.inject({ method: 'POST', url: '/api/production/servers/read', headers: { ...admin, authorization: 'Bearer writer-token' }, payload: {} });
  assert.equal(visible.statusCode, 200); assert.deepEqual(visible.json().servers, [server]); assert.equal(visible.json().defaultServerRef, server.serverRef);
  for (const changes of [{ servers: [server, server] }, { defaultServerRef: 'missing' }, { servers: [{ ...server, apiUrl: 'http://private-password@example.test/' }] }]) {
    const rejected = await app.inject({ method: 'POST', url: '/api/configuration/update', headers: browser, payload: { expectedRevision: servers.json().revision, changes: { comfyui: changes } } });
    assert.equal(rejected.statusCode, 400); assert.ok(!rejected.body.includes('private-password'));
  }
  const legacyEdit = await app.inject({ method: 'POST', url: '/api/configuration/update', headers: browser, payload: { expectedRevision: servers.json().revision, changes: { comfyui: { apiUrl: 'http://127.0.0.1:8188' } } } });
  assert.equal(legacyEdit.statusCode, 200); assert.deepEqual(legacyEdit.json().configuration.comfyui.servers, [server]);
  const check = await app.inject({ method: 'POST', url: '/api/configuration/check', headers: browser, payload: {} });
  assert.equal(check.statusCode, 404);
  const retired = await app.inject({ method: 'POST', url: '/api/configuration/update', headers: browser, payload: { expectedRevision: servers.json().revision, changes: { jev: { apiKey: 'retired-secret' } } } });
  assert.equal(retired.statusCode, 400); assert.ok(!retired.body.includes('retired-secret'));
  await app.inject({ method: 'POST', url: '/api/session/logout', headers: browser, payload: {} });
  assert.equal((await app.inject({ method: 'GET', url: '/api/session', headers: browser })).statusCode, 401);
});
