import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { DecisionOutputSchema, type DecisionRecord, type ProviderEvaluation } from '@narrativeos/contracts/decisions';
import { createCapabilities } from '@narrativeos/core/capabilities';
import { BusinessError, Value } from '@narrativeos/contracts/common';
const ctx: ExecutionContext = { clientId: 'codex-probe', permissions: ['read', 'write'], allowedProjectRefs: null };
const answer: ProviderEvaluation = { status: 'answered', model: 'test', answer: { choice: 'discuss', probabilities: { discuss: 1 }, confidence: 1 }, elapsedMs: 1, attempts: 1, usage: { inputTokens: 12, outputTokens: 5 } };
function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-decision-'));
  const db = createSqlitePersistence({ databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  return db;
}
test('历史判断跨应用读取且始终标记为历史；权限隔离，不再提供判断工具', t => {
  const db = fixture(t); const app = createApplication({ persistence: db, system });
  const project = app.projectCreate({ name: '历史共创', idempotencyKey: 'one' }, ctx);
  const record: DecisionRecord = { decisionRef: 'decision_old', scopeRef: project.scope.scopeRef, sourceRevision: project.scope.revision, request: { scenario: 'intent', message: '聊聊人物。' }, profileVersion: 'legacy-v1', createdAt: system.now(), status: 'decided', provider: answer };
  db.transaction(tx => tx.decisions.save({ record, fingerprint: 'legacy', providerIdentity: 'retired', clientId: ctx.clientId }));
  const input = { scopeRef: project.scope.scopeRef, decisionRef: record.decisionRef };
  const app2 = createApplication({ persistence: db, system }); const result = app2.decisionRead(input, ctx);
  assert.ok(Value.Check(DecisionOutputSchema, result)); assert.equal(result.historical, true); assert.deepEqual(result.record, record);
  assert.throws(() => app.decisionRead(input, { ...ctx, allowedProjectRefs: [] }), e => e instanceof BusinessError && e.detail.code === 'FORBIDDEN');
  const other = app.projectCreate({ name: '其他作品', idempotencyKey: 'two' }, ctx);
  assert.throws(() => app.decisionRead({ ...input, scopeRef: other.scope.scopeRef }, ctx), e => e instanceof BusinessError && e.detail.code === 'NOT_FOUND');
  const names = createCapabilities(app).map(c => c.name);
  for (const name of ['decision_evaluate', 'research_claim_check', 'continuity_pair_check']) assert.ok(!names.includes(name));
});
