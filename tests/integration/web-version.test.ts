import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { WEB_ENTRY_HEADER } from '@narrativeos/contracts/runtime';

test('HTTP成功与错误响应标明当前网页入口，重启升级后变化且不缓存旧入口', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-web-version-')), webDirectory = join(directory, 'web');
  await mkdir(webDirectory);
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'),
    instanceId: 'web-version-test', webDirectory, credentials: [{ token: 'fixture-only', context: { clientId: 'fixture', permissions: ['read', 'write', 'admin'] as ('read' | 'write' | 'admin')[], allowedProjectRefs: null } }] };
  await writeFile(join(webDirectory, 'index.html'), '<html><script src="/assets/old.js" type="module"></script></html>');
  let app = bootstrap(options); t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true }); });
  const headers = { host: '127.0.0.1', authorization: 'Bearer fixture-only' };
  const index = await app.inject({ method: 'GET', url: '/', headers: { host: '127.0.0.1' } });
  assert.equal(index.statusCode, 200); assert.equal(index.headers[WEB_ENTRY_HEADER], '/assets/old.js'); assert.equal(index.headers['cache-control'], 'no-store');
  const tasks = await app.inject({ method: 'POST', url: '/api/tasks/read', headers, payload: {} });
  assert.equal(tasks.statusCode, 200); assert.equal(tasks.headers[WEB_ENTRY_HEADER], '/assets/old.js');
  const denied = await app.inject({ method: 'POST', url: '/api/tasks/read', headers: { host: '127.0.0.1' }, payload: {} });
  assert.equal(denied.statusCode, 401); assert.equal(denied.headers[WEB_ENTRY_HEADER], '/assets/old.js');
  await app.close();
  await writeFile(join(webDirectory, 'index.html'), '<html><script type="module" crossorigin src="/assets/new.js"></script></html>');
  app = bootstrap(options);
  const updated = await app.inject({ method: 'POST', url: '/api/tasks/read', headers, payload: {} });
  assert.equal(updated.statusCode, 200); assert.equal(updated.headers[WEB_ENTRY_HEADER], '/assets/new.js'); assert.deepEqual(updated.json().tasks, []);
});
