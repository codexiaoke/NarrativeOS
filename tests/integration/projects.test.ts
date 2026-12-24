import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, cpSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { BusinessError } from '@narrativeos/contracts/common';
import { createServer } from '@narrativeos/server/http';
const migrationsDirectory = resolve('packages/adapters/src/sqlite/migrations');
const ctx: ExecutionContext = { clientId: 'test', permissions: ['read', 'write'], allowedProjectRefs: null };
function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-test-'));
  const options = { databasePath: join(dir, 'data.sqlite'), migrationsDirectory };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  return { db, options, app: createApplication({ persistence: db, system }) };
}
const errorCode = (code: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === code;
test('真实 SQLite 重开与跨客户端读写；重试仅创建一次', t => {
  const { app, options } = fixture(t);
  const input = { name: '  关店之后  ', idempotencyKey: 'create-one' };
  const first = app.projectCreate(input, ctx);
  assert.equal(first.project.name, '关店之后');
  const another = createSqlitePersistence(options);
  try {
    const resumed = createApplication({ persistence: another, system });
    assert.deepEqual(resumed.projectCreate(input, ctx), { ...first, replayed: true });
    assert.equal(resumed.projectOpen({ projectRef: first.project.projectRef }, { ...ctx, clientId: 'workbuddy' }).scope.revision, first.scope.revision);
    assert.equal(resumed.projectList({}, ctx).projects.length, 1);
    assert.throws(() => resumed.projectCreate({ ...input, name: '另一故事' }, ctx), errorCode('IDEMPOTENCY_CONFLICT'));
  } finally { another.close(); }
});
test('写入后失败会回滚项目与幂等记录，可重试', t => {
  const { db, app } = fixture(t);
  const broken = createApplication({ system, persistence: { ...db, transaction(work) { return db.transaction(tx => work({ ...tx, appendProjectCreated() { throw new Error('injected'); } })); } } });
  const input = { name: '回滚', idempotencyKey: 'retry' };
  assert.throws(() => broken.projectCreate(input, ctx), /injected/);
  assert.equal(app.projectList({}, ctx).projects.length, 0);
  assert.equal(app.projectCreate(input, ctx).replayed, false);
});
test('权限过滤后分页；项目受限连接不能读取或创建越权项目', t => {
  const { app } = fixture(t);
  const records = [1, 2, 3].map(n => app.projectCreate({ name: `故事${n}`, idempotencyKey: `${n}` }, ctx));
  const limited = { ...ctx, allowedProjectRefs: records.slice(0, 2).map(r => r.project.projectRef) };
  const page1 = app.projectList({ limit: 1 }, limited);
  assert.ok(page1.nextCursor);
  const page2 = app.projectList({ limit: 1, after: page1.nextCursor }, limited);
  assert.equal(page2.nextCursor, null);
  assert.equal(new Set([...page1.projects, ...page2.projects].map(p => p.projectRef)).size, 2);
  assert.throws(() => app.projectOpen({ projectRef: records[2]!.project.projectRef }, limited), errorCode('FORBIDDEN'));
  assert.throws(() => app.projectCreate({ name: '越权', idempotencyKey: '4' }, limited), errorCode('FORBIDDEN'));
});
test('已应用迁移被修改时拒绝启动', t => {
  const { options } = fixture(t);
  const directory = join(options.databasePath, '..', 'migrations');
  cpSync(migrationsDirectory, directory, { recursive: true });
  appendFileSync(join(directory, '20260922000100-projects.sql'), '\n-- tampered\n');
  assert.throws(() => createSqlitePersistence({ ...options, migrationsDirectory: directory }), /modified/);
});
test('HTTP 拒绝缺失认证、裸 token、外部 Host/Origin 和隐式字段转换', async t => {
  const { app } = fixture(t);
  const server = createServer({ application: app, instanceId: 'test', credentials: [{ token: 'secret-test-token', context: ctx }] });
  t.after(() => { void server.close(); });
  const headers = { host: '127.0.0.1', authorization: 'Bearer secret-test-token' };
  for (const [bad, code] of [[{ authorization: '' }, 401], [{ authorization: 'secret-test-token' }, 401], [{ host: 'evil.example' }, 403], [{ origin: 'http://evil.example' }, 403]] as const) {
    const response = await server.inject({ method: 'GET', url: '/health', headers: { ...headers, ...bad } });
    assert.equal(response.statusCode, code);
  }
  for (const payload of [{ limit: '2' }, { limit: 1, extra: true }]) {
    const response = await server.inject({ method: 'POST', url: '/api/projects/list', headers, payload });
    assert.equal(response.statusCode, 400);
  }
  const payload = { name: '接口故事', idempotencyKey: 'api-create' };
  const created = await server.inject({ method: 'POST', url: '/api/projects/create', headers, payload });
  assert.equal(created.statusCode, 200);
  assert.equal(app.projectOpen({ projectRef: created.json().project.projectRef }, ctx).project.name, payload.name);
});
