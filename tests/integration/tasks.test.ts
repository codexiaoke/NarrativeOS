import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { TaskReadOutputSchema } from '@narrativeos/contracts/tasks';
import type { ProductionState } from '@narrativeos/contracts/production';
const ctx: ExecutionContext = { clientId: 'tasks', permissions: ['read', 'write'], allowedProjectRefs: null };
const code = (value: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === value;
test('统一任务按授权作品和固定目录分页，保留真实阶段边界、缺失历史与旧方案状态且读取不触发生成', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-tasks-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options); t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const clock = { ...system, now: () => '2026-10-03T10:00:30.000Z' }, app = createApplication({ persistence: db, system: clock });
  const a = app.projectCreate({ name: '可见作品', idempotencyKey: 'a' }, ctx), b = app.projectCreate({ name: '不可见作品', idempotencyKey: 'b' }, ctx);
  const base = { planRef: 'historical-plan', planVersion: 1, providerUrl: 'http://private-server.example.test:8188', serverRef: 'server-a', serverName: '算力A', stage: '历史任务', createdAt: '2026-10-03T10:00:00.000Z', updatedAt: '2026-10-03T10:00:12.000Z' };
  const state: ProductionState = { scopeRef: a.scope.scopeRef, revision: 'production-one', shots: [], prompts: [], workflows: [], plans: [], sequences: [], jobs: [
    { ...base, jobRef: 'running-task', status: 'running', statusHistory: [{ status: 'queued', enteredAt: base.createdAt }, { status: 'submitting', enteredAt: '2026-10-03T10:00:02.000Z' }, { status: 'running', enteredAt: '2026-10-03T10:00:07.000Z' }] },
    { ...base, jobRef: 'failed-task', status: 'failed' },
    { ...base, jobRef: 'cancelled-task', status: 'cancelled', statusHistory: [{ status: 'queued', enteredAt: base.createdAt }, { status: 'cancelled', enteredAt: base.updatedAt }] },
  ] };
  db.transaction(tx => { tx.production.save(state, 'production:empty'); tx.production.save({ ...state, scopeRef: b.scope.scopeRef, jobs: [{ ...base, jobRef: 'hidden-task', status: 'queued' }] }, 'production:empty'); });
  const restricted = { ...ctx, allowedProjectRefs: [a.project.projectRef] };
  const read = app.taskRead({}, restricted); assert.ok(Value.Check(TaskReadOutputSchema, read)); assert.equal(read.total, 3); assert.equal(read.active, 1); assert.equal(read.failed, 1); assert.equal(read.cancelled, 1);
  assert.ok(!JSON.stringify(read).includes('private-server')); assert.ok(!JSON.stringify(read).includes('不可见作品'));
  const running = read.tasks.find(row => row.taskRef === 'running-task')!;
  assert.equal(running.timing.totalMs, 30000); assert.equal(running.timing.partial, false); assert.deepEqual(running.timing.stages.map(row => row.milliseconds), [2000, 5000, 23000]);
  const failed = read.tasks.find(row => row.taskRef === 'failed-task')!; assert.equal(failed.timing.totalMs, 12000); assert.equal(failed.timing.partial, true); assert.deepEqual(failed.timing.stages, []); assert.equal(failed.canRetry, false); assert.equal(failed.needsReview, true);
  assert.equal(running.canCancel, true); assert.equal(read.tasks.find(row => row.taskRef === 'cancelled-task')!.canCancel, false);
  assert.equal(app.taskRead({ statuses: ['failed'], query: '算力A' }, restricted).total, 1);
  assert.equal(app.taskRead({ serverRef: 'unknown' }, restricted).total, 0);
  assert.throws(() => app.taskRead({ projectRef: b.project.projectRef }, restricted), code('FORBIDDEN'));
  assert.throws(() => app.taskRead({}, { ...ctx, permissions: [] }), code('FORBIDDEN'));
  const first = app.taskRead({ limit: 1 }, restricted), refs = new Set(first.tasks.map(row => row.taskRef)); let page = first;
  while (page.nextCursor) { page = app.taskRead({ limit: 1, catalogVersion: first.catalogVersion, after: page.nextCursor }, restricted); for (const task of page.tasks) { assert.ok(!refs.has(task.taskRef)); refs.add(task.taskRef); } }
  assert.equal(refs.size, 3);
  db.transaction(tx => { const next = structuredClone(tx.production.read(b.scope.scopeRef)!); next.revision = 'hidden-change'; next.jobs[0]!.status = 'cancelled'; tx.production.save(next, state.revision); });
  assert.equal(app.taskRead({}, restricted).catalogVersion, read.catalogVersion, '不可见作品变化不影响读取版本');
  assert.throws(() => app.taskRead({ after: first.nextCursor! }, restricted), code('INVALID_INPUT'));
  db.transaction(tx => tx.production.save({ ...state, revision: 'production-two', jobs: state.jobs.slice(1) }, state.revision));
  assert.throws(() => app.taskRead({ limit: 1, catalogVersion: first.catalogVersion, after: first.nextCursor! }, restricted), code('REVISION_CONFLICT'));
  const reopened = createSqlitePersistence(options);
  try { assert.deepEqual(createApplication({ persistence: reopened, system: clock }).taskRead({}, restricted), app.taskRead({}, restricted)); } finally { reopened.close(); }
});
