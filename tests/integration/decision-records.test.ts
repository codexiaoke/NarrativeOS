import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { DecisionProvider, ProviderEvaluation } from '@narrativeos/core/ports';
import { BusinessError } from '@narrativeos/contracts/common';
const ctx: ExecutionContext = { clientId: 'codex-probe', permissions: ['read', 'write'], allowedProjectRefs: null };
const answer: ProviderEvaluation = { status: 'answered', model: 'test', answer: { choice: 'discuss', probabilities: { discuss: 1 }, confidence: 1 }, elapsedMs: 1, attempts: 1, usage: { inputTokens: 12, outputTokens: 5 } };
function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-decision-'));
  const db = createSqlitePersistence({ databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  return db;
}
test('记录跨应用实例可读取；相同输入复用，不同规则输入重新判断', async t => {
  const db = fixture(t); let calls = 0;
  const provider: DecisionProvider = { identity: 'test', async evaluate() { calls++; return answer; } };
  const app = createApplication({ persistence: db, system, decisionProvider: provider });
  const project = app.projectCreate({ name: '共创', idempotencyKey: 'one' }, ctx);
  const input = { scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, request: { scenario: 'intent' as const, message: '先聊聊人物。' } };
  const first = await app.decisionEvaluate(input, ctx);
  const app2 = createApplication({ persistence: db, system, decisionProvider: provider });
  const second = await app2.decisionEvaluate(input, { ...ctx, clientId: 'workbuddy-probe' });
  assert.equal(first.record.decisionRef, second.record.decisionRef); assert.equal(second.reused, true); assert.equal(calls, 1);
  assert.deepEqual(app2.decisionRead({ scopeRef: input.scopeRef, decisionRef: first.record.decisionRef }, ctx).record, first.record);
  await app2.decisionEvaluate({ ...input, request: { scenario: 'intent', message: '聊另一件事。' } }, ctx);
  assert.equal(calls, 2);
  assert.throws(() => app.decisionRead({ scopeRef: input.scopeRef, decisionRef: first.record.decisionRef }, { ...ctx, allowedProjectRefs: [] }), e => e instanceof BusinessError && e.detail.code === 'FORBIDDEN');
});
test('判断网络期间可写入；并发相同请求合并，完成后版本变化不会通过', async t => {
  const db = fixture(t); let finish!: (answer: ProviderEvaluation) => void; let calls = 0; let revision: string | undefined;
  const provider: DecisionProvider = { identity: 'slow', async evaluate() { calls++; return new Promise(resolve => { finish = resolve; }); } };
  const projects = { ...db.read.projects, openScope(ref: string) { const value = db.read.projects.openScope(ref); return value && revision ? { ...value, scope: { ...value.scope, revision } } : value; } };
  const app = createApplication({ persistence: { ...db, read: { ...db.read, projects } }, system, decisionProvider: provider });
  const project = app.projectCreate({ name: '版本', idempotencyKey: 'one' }, ctx);
  const input = { scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, request: { scenario: 'intent' as const, message: '先聊聊。' } };
  const pending1 = app.decisionEvaluate(input, ctx); const pending2 = app.decisionEvaluate(input, ctx);
  await Promise.resolve();
  app.projectCreate({ name: '网络期间正常创建', idempotencyKey: 'two' }, ctx);
  revision = 'new-revision-fixture'; finish(answer);
  const results = await Promise.allSettled([pending1, pending2]);
  assert.equal(calls, 1);
  assert.ok(results.every(result => result.status === 'rejected' && result.reason instanceof BusinessError && result.reason.detail.code === 'REVISION_CONFLICT'));
});
test('未配置会保存明确不可用记录；不阻断项目读写，也不缓存为可复用通过', async t => {
  const db = fixture(t);
  const app = createApplication({ persistence: db, system });
  const project = app.projectCreate({ name: '无凭证', idempotencyKey: 'one' }, ctx);
  const input = { scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, request: { scenario: 'intent' as const, message: '聊聊。' } };
  const first = await app.decisionEvaluate(input, ctx); const second = await app.decisionEvaluate(input, ctx);
  assert.equal(first.record.status, 'unavailable'); assert.notEqual(first.record.decisionRef, second.record.decisionRef);
  assert.equal(app.projectList({}, ctx).projects.length, 1);
});
