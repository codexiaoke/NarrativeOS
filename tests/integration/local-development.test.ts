import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { initializeRuntime, readPrivateJson, atomicJson, readApplicationConfig, acquireRuntimeLock } from '@narrativeos/adapters/files';
import { IdentitySchema } from '@narrativeos/contracts/runtime';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { runningState, startInstance } from '../../apps/cli/src/runtime/instance.js';
import { serveLocalDevelopment } from '../../scripts/local-development.js';

test('开发服务复用既有作品、账号、素材及客户端凭证，备份并协调安装器启动', async t => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dev-local-'));
  const paths = await initializeRuntime(root);
  const identity = await readPrivateJson(paths.identity, IdentitySchema);
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const port = (reservation.address() as { port: number }).port;
  await new Promise<void>((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));
  await atomicJson(paths.config, { ...await readApplicationConfig(paths.config), server: { host: '127.0.0.1', port } });
  const options = { databasePath: paths.database, migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'),
    accountPath: paths.account, instanceId: identity.instanceId,
    credentials: [{ token: identity.adminToken, context: { clientId: 'test-admin', permissions: ['read', 'write', 'admin'] as ('read' | 'write' | 'admin')[], allowedProjectRefs: null } }],
  };
  let app = bootstrap(options);
  t.after(async () => { await app.close(); await rm(root, { recursive: true, force: true }); });
  const headers = { authorization: `Bearer ${identity.adminToken}` };
  assert.equal((await app.inject({ method: 'POST', url: '/api/projects/create', headers, payload: { name: '原来的作品', idempotencyKey: 'dev-fixture' } })).statusCode, 200);
  const before = (await app.inject({ method: 'POST', url: '/api/projects/list', headers, payload: {} })).json();
  const password = 'existing-local-account-password';
  assert.equal((await app.inject({ method: 'POST', url: '/api/session/setup', payload: { username: 'admin', password } })).statusCode, 200);
  const account = await readFile(paths.account, 'utf8');
  await mkdir(join(paths.data, 'media'), { recursive: true });
  const media = join(paths.data, 'media', 'existing.bin');
  await writeFile(media, 'existing-reference');
  await app.close();

  const development = await serveLocalDevelopment(root);
  app = development.app;
  assert.equal((await runningState(root))?.version, 'development');
  assert.equal((await startInstance(root)).address, development.address);
  await assert.rejects(serveLocalDevelopment(root), /开发服务已在/);
  assert.deepEqual((await app.inject({ method: 'POST', url: '/api/projects/list', headers: { authorization: `Bearer ${identity.clientTokens.codex}` }, payload: {} })).json(), before);
  assert.equal((await app.inject({ method: 'POST', url: '/api/session/login', payload: { username: 'admin', password } })).statusCode, 200);
  assert.equal(await readFile(paths.account, 'utf8'), account);
  assert.equal(await readFile(media, 'utf8'), 'existing-reference');
  assert.equal((await app.inject({ method: 'POST', url: '/api/admin/stop', headers: { authorization: `Bearer ${identity.clientTokens.codex}` }, payload: {} })).statusCode, 403);
  const snapshot = bootstrap({ ...options, databasePath: development.backupPath });
  try { assert.deepEqual((await snapshot.inject({ method: 'POST', url: '/api/projects/list', headers, payload: {} })).json(), before); }
  finally { await snapshot.close(); }
  await app.close();
  assert.equal(await runningState(root), undefined);
  const release = await acquireRuntimeLock(join(paths.run, 'service')); await release();

  await writeFile(paths.upgrade, '{}');
  await assert.rejects(serveLocalDevelopment(root), /未完成的更新/);
  await rm(paths.upgrade);
  // A failed bind must release both locks and must not leave a live service record.
  const occupied = createServer();
  await new Promise<void>(resolve => occupied.listen(port, '127.0.0.1', resolve));
  try { await assert.rejects(serveLocalDevelopment(root), { code: 'EADDRINUSE' }); }
  finally { await new Promise<void>((resolve, reject) => occupied.close(error => error ? reject(error) : resolve())); }
  await assert.rejects(access(paths.state), { code: 'ENOENT' });
  const restarted = await serveLocalDevelopment(root); app = restarted.app;
  assert.deepEqual((await app.inject({ method: 'POST', url: '/api/projects/list', headers, payload: {} })).json(), before);
});
