import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { ChangesCommitInput } from '@narrativeos/contracts/changes';
import type { DecisionRequest, ProviderEvaluation } from '@narrativeos/contracts/decisions';
import { ContinuityReportOutputSchema, ContinuityPairCheckOutputSchema } from '@narrativeos/contracts/continuity';
import { createCapabilities } from '@narrativeos/core/capabilities';
const ctx: ExecutionContext = { clientId: 'continuity-report-test', permissions: ['read', 'write'], allowedProjectRefs: null };
function fixture(t: { after(fn: () => void): void }) {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-continuity-report-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  let calls = 0; let answer: ProviderEvaluation = { status: 'answered', model: 'test-double', answer: { choice: 'compatible', confidence: 1, probabilities: { compatible: 1 } }, usage: { inputTokens: 1, outputTokens: 1 }, elapsedMs: 1, attempts: 1 };
  const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json'));
  const app = createApplication({ persistence: db, system, ontology, decisionProvider: { identity: 'report-test', async evaluate() { calls++; return answer; } } });
  const { scope } = app.projectCreate({ name: '两集设定', idempotencyKey: 'project' }, ctx);
  const read = () => app.contentRead({ scopeRef: scope.scopeRef }, ctx);
  const commit = (operations: ChangesCommitInput['operations']) => app.changesCommit({ scopeRef: scope.scopeRef, expectedRevision: read().revision, summary: '保存测试设定', idempotencyKey: system.newRef('op'), operations }, ctx);
  const report = () => app.continuityReportRead({ scopeRef: scope.scopeRef }, ctx);
  return { app, db, options, ontology, scopeRef: scope.scopeRef, read, commit, report, calls: () => calls, setAnswer(value: ProviderEvaluation) { answer = value; } };
}
async function seed(f: ReturnType<typeof fixture>) {
  const result = await f.commit([
    { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: '阿禾' } } },
    ...[1, 2].map(number => ({ action: 'entity_create' as const, localRef: `new:episode${number}`, payload: { entityType: 'Episode' as const, data: { number, title: `第${number}集` } } })),
    ...[1, 2].map(number => ({ action: 'entity_create' as const, localRef: `new:scene${number}`, payload: { entityType: 'Scene' as const, data: { title: `第${number}场`, episodeRef: `new:episode${number}`, characterRefs: ['new:person'] } } })),
    { action: 'entity_create', localRef: 'new:unlinked', payload: { entityType: 'Scene', data: { title: '未关联正文', body: '这句正文没有结构化断言。' } } },
    ...[1, 2].map(number => ({ action: 'entity_create' as const, localRef: `new:source${number}`, payload: { entityType: 'Source' as const, data: { title: `原话${number}`, kind: 'user' as const, excerpt: '阿禾戴着灰帽子。' } } })),
    ...[1, 2].map(number => ({ action: 'claim_create' as const, localRef: `new:claim${number}`, claim: { subjectRef: 'new:person', predicate: 'state', object: { kind: 'text' as const, value: '戴灰帽子' }, text: '阿禾戴着灰帽子。', perspective: { kind: 'world' as const }, narrativeScope: { sceneRef: `new:scene${number}`, timeLabel: `第${number}天` }, evidenceRefs: [`new:source${number}`], status: 'proposed' as const } })),
  ]);
  const ref = (name: string) => result.created.find(row => row.localRef === `new:${name}`)!.ref;
  const check = () => f.app.continuityPairCheck({ scopeRef: f.scopeRef, expectedRevision: f.read().revision, firstClaimRef: ref('claim1'), secondClaimRef: ref('claim2') }, ctx);
  return { result, ref, check };
}
test('跨集报告只检查显式覆盖，读取不调用模型；单对检查持久化且不自动采用', async t => {
  const f = fixture(t); const { ref, check } = await seed(f);
  const first = f.report(); assert.ok(Value.Check(ContinuityReportOutputSchema, first));
  assert.equal(f.calls(), 0); assert.equal(first.coverage.scenes, 3); assert.equal(first.coverage.scenesWithAssertions, 2); assert.equal(first.coverage.scenesWithoutAssertions, 1);
  assert.equal(first.coverage.pendingAssertions, 2); assert.equal(first.pairCount, 1); assert.equal(first.pairs[0]!.verdict, 'unchecked');
  assert.deepEqual(new Set(first.pairs[0]!.first.episodeRefs.concat(first.pairs[0]!.second.episodeRefs)), new Set([ref('episode1'), ref('episode2')]));
  const selected = f.app.continuityReportRead({ scopeRef: f.scopeRef, episodeRefs: [ref('episode1')] }, ctx);
  assert.equal(selected.coverage.scenes, 1); assert.equal(selected.pairCount, 1); // Related facts in another episode remain visible.
  const checked = await check(); assert.ok(Value.Check(ContinuityPairCheckOutputSchema, checked)); assert.equal(checked.pair.verdict, 'compatible'); assert.equal(f.calls(), 1);
  assert.equal(f.read().revision, first.revision); assert.ok(f.read().claims.filter(row => !row.origin).every(row => row.claim.status === 'proposed'));
  assert.equal(f.report().pairs[0]!.decisionRef, checked.pair.decisionRef);
  const reopened = createSqlitePersistence(f.options);
  try { assert.deepEqual(createApplication({ persistence: reopened, system, ontology: f.ontology }).continuityReportRead({ scopeRef: f.scopeRef }, ctx), f.report()); } finally { reopened.close(); }
});
test('任一设定或来源变更使旧结论失效；伪造当前引用与判断文本不能成为有效检查', async t => {
  const f = fixture(t); const { ref, check } = await seed(f);
  const checked = await check(); const decisionRef = checked.pair.decisionRef!;
  assert.equal(f.app.decisionRead({ scopeRef: f.scopeRef, decisionRef }, ctx).isCurrent, true);
  await f.commit([{ action: 'entity_update', entityRef: ref('source2'), changes: { entityType: 'Source', data: { excerpt: '第二集帽子颜色待定。' } } }]);
  assert.equal(f.app.decisionRead({ scopeRef: f.scopeRef, decisionRef }, ctx).isCurrent, false);
  assert.equal(f.report().pairs[0]!.verdict, 'stale'); const count = f.calls(); assert.equal((await check()).pair.verdict, 'stale'); assert.equal(f.calls(), count);
  const claim = f.read().claims.find(row => row.claimRef === ref('claim2'))!.claim;
  await f.commit([{ action: 'claim_replace', claimRef: ref('claim2'), claim: { ...claim, text: '第二集帽子颜色待定。', object: { kind: 'text', value: '颜色待定' } } }]);
  assert.equal(f.report().pairs[0]!.verdict, 'unchecked');
  const original = f.app.decisionRead({ scopeRef: f.scopeRef, decisionRef }, ctx).record.request;
  assert.ok(original.scenario === 'continuity');
  const second = f.read().claims.find(row => row.claimRef === original.second.claimRef)!;
  const first = f.read().claims.find(row => row.claimRef === original.first.claimRef)!;
  const forged: DecisionRequest = { ...original, first: { claimRef: first.claimRef, recordRevision: first.recordRevision, claim: first.claim }, second: { claimRef: second.claimRef, recordRevision: second.recordRevision, claim: { ...second.claim, text: '伪造表述' } } };
  const fake = await f.app.decisionEvaluate({ scopeRef: f.scopeRef, expectedRevision: f.read().revision, request: forged }, ctx);
  assert.equal(f.app.decisionRead({ scopeRef: f.scopeRef, decisionRef: fake.record.decisionRef }, ctx).isCurrent, false);
  assert.equal(f.report().pairs[0]!.verdict, 'unchecked');
});
test('分页固定版本和筛选范围，权限与错误断言对均在共享服务拒绝', async t => {
  const f = fixture(t); const { ref } = await seed(f);
  await f.commit([{ action: 'claim_create', localRef: 'new:third', claim: { ...f.read().claims.find(row => row.claimRef === ref('claim1'))!.claim, text: '阿禾带着布袋。' } }]);
  const page = f.app.continuityReportRead({ scopeRef: f.scopeRef, limit: 1 }, ctx); assert.equal(page.pairCount, 3); assert.ok(page.nextCursor);
  const next = f.app.continuityReportRead({ scopeRef: f.scopeRef, revision: page.revision, limit: 1, after: page.nextCursor }, ctx); assert.notDeepEqual(next.pairs, page.pairs);
  assert.throws(() => f.app.continuityReportRead({ scopeRef: f.scopeRef, after: page.nextCursor! }, ctx), error => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT');
  assert.throws(() => f.app.continuityReportRead({ scopeRef: f.scopeRef, revision: page.revision, episodeRefs: [ref('episode1')], after: page.nextCursor! }, ctx), error => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT');
  assert.throws(() => f.app.continuityReportRead({ scopeRef: f.scopeRef }, { ...ctx, allowedProjectRefs: [] }), error => error instanceof BusinessError && error.detail.code === 'FORBIDDEN');
  const capabilities = createCapabilities(f.app);
  assert.equal(capabilities.find(row => row.name === 'continuity_report_read')!.readOnly, true);
  await assert.rejects(capabilities.find(row => row.name === 'continuity_pair_check')!.invoke({ scopeRef: f.scopeRef, expectedRevision: page.revision, firstClaimRef: ref('claim1'), secondClaimRef: ref('claim2') }, { ...ctx, permissions: ['read'] }), error => error instanceof BusinessError && error.detail.code === 'FORBIDDEN');
  await assert.rejects(f.app.continuityPairCheck({ scopeRef: f.scopeRef, expectedRevision: page.revision, firstClaimRef: ref('claim1'), secondClaimRef: ref('claim1') }, ctx), error => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT');
});
