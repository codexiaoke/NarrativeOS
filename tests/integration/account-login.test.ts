import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { bootstrap } from '@narrativeos/server/bootstrap';

test('管理员首次设置后用固定网页登录，旧引导码失效，服务重启后可再次登录', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-account-'));
  const accountPath = join(directory, 'config', 'account.json');
  const options = { databasePath: join(directory, 'data.sqlite'), accountPath,
    migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'), instanceId: 'account-probe',
    credentials: [{ token: 'admin-token', context: { clientId: 'admin', permissions: ['read', 'write', 'admin'] as ('read' | 'write' | 'admin')[], allowedProjectRefs: null } }],
  };
  let app = bootstrap(options);
  t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true }); });
  const headers = { host: '127.0.0.1', origin: 'http://127.0.0.1' };
  assert.deepEqual((await app.inject({ method: 'GET', url: '/api/session/state', headers })).json(), { accountConfigured: false });
  assert.equal((await app.inject({ method: 'POST', url: '/api/projects/list', headers, payload: {} })).statusCode, 401);
  const issue = await app.inject({ method: 'POST', url: '/api/session/bootstrap', headers: { ...headers, authorization: 'Bearer admin-token' }, payload: {} });
  const code = issue.json().code as string;
  const short = await app.inject({ method: 'POST', url: '/api/session/setup', headers, payload: { code, username: 'admin', password: 'too-short' } });
  assert.equal(short.statusCode, 400);
  const setup = await app.inject({ method: 'POST', url: '/api/session/setup', headers, payload: { code, username: 'admin', password: 'correct-horse-local-only' } });
  assert.equal(setup.statusCode, 200);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/api/session/state', headers })).json(), { accountConfigured: true });
  const file = await readFile(accountPath, 'utf8');
  assert.ok(!file.includes('correct-horse-local-only'));
  assert.equal((await stat(accountPath)).mode & 0o077, 0);
  assert.equal((await app.inject({ method: 'POST', url: '/api/session/exchange', headers, payload: { code } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/session/setup', headers, payload: { code, username: 'admin', password: 'another-password' } })).statusCode, 403);
  const wrong = await app.inject({ method: 'POST', url: '/api/session/login', headers, payload: { username: 'admin', password: 'wrong-password' } });
  assert.equal(wrong.statusCode, 401);
  const login = await app.inject({ method: 'POST', url: '/api/session/login', headers, payload: { username: 'admin', password: 'correct-horse-local-only' } });
  assert.equal(login.statusCode, 200);
  const cookie = String(login.headers['set-cookie']).split(';')[0]!;
  assert.ok(String(login.headers['set-cookie']).includes('HttpOnly'));
  const browser = { ...headers, cookie, 'x-narrativeos-csrf': login.json().csrf as string };
  assert.equal((await app.inject({ method: 'POST', url: '/api/projects/list', headers: browser, payload: {} })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: '/api/projects/list', headers: { ...browser, 'x-narrativeos-csrf': '' }, payload: {} })).statusCode, 403);
  await app.close();
  app = bootstrap(options);
  assert.equal((await app.inject({ method: 'GET', url: '/api/session', headers: browser })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/session/login', headers, payload: { username: 'admin', password: 'correct-horse-local-only' } })).statusCode, 200);
});
