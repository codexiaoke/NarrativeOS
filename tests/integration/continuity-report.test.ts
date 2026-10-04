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
import { ContinuityReportOutputSchema } from '@narrativeos/contracts/continuity';
import { createCapabilities } from '@narrativeos/core/capabilities';
const ctx: ExecutionContext = { clientId: 'continuity-report-test', permissions: ['read', 'write'], allowedProjectRefs: null };
function fixture(t: { after(fn: () => void): void }) {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-continuity-report-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json'));
  const app = createApplication({ persistence: db, system, ontology });
  const { scope } = app.projectCreate({ name: '两集设定', idempotencyKey: 'project' }, ctx);
  const read = () => app.contentRead({ scopeRef: scope.scopeRef }, ctx);
  const commit = (operations: ChangesCommitInput['operations']) => app.changesCommit({ scopeRef: scope.scopeRef, expectedRevision: read().revision, summary: '保存测试设定', idempotencyKey: system.newRef('op'), operations }, ctx);
  const report = () => app.continuityReportRead({ scopeRef: scope.scopeRef }, ctx);
  return { app, db, options, ontology, scopeRef: scope.scopeRef, read, commit, report };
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
  return { result, ref };
}
test('跨集报告提供关联设定与覆盖范围，读取不自动判断或采用', async t => {
  const f = fixture(t); const { ref } = await seed(f);
  const first = f.report(); assert.ok(Value.Check(ContinuityReportOutputSchema, first));
  assert.equal(first.coverage.scenes, 3); assert.equal(first.coverage.scenesWithAssertions, 2); assert.equal(first.coverage.scenesWithoutAssertions, 1);
  assert.equal(first.coverage.pendingAssertions, 2); assert.equal(first.pairCount, 1); assert.equal(first.pairs[0]!.reviewState, 'unreviewed');
  assert.deepEqual(new Set(first.pairs[0]!.first.episodeRefs.concat(first.pairs[0]!.second.episodeRefs)), new Set([ref('episode1'), ref('episode2')]));
  const selected = f.app.continuityReportRead({ scopeRef: f.scopeRef, episodeRefs: [ref('episode1')] }, ctx);
  assert.equal(selected.coverage.scenes, 1); assert.equal(selected.pairCount, 1); // Related facts in another episode remain visible.
  assert.equal(f.read().revision, first.revision); assert.ok(f.read().claims.filter(row => !row.origin).every(row => row.claim.status === 'proposed'));
  const reopened = createSqlitePersistence(f.options);
  try { assert.deepEqual(createApplication({ persistence: reopened, system, ontology: f.ontology }).continuityReportRead({ scopeRef: f.scopeRef }, ctx), f.report()); } finally { reopened.close(); }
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
  assert.ok(!capabilities.some(row => row.name === 'continuity_pair_check'));
});
test('来源变更仅提示上下文变化，保持 LLM 已提交的状态', async t => {
  const f = fixture(t); const { ref } = await seed(f);
  await f.commit([{ action: 'entity_update', entityRef: ref('source2'), changes: { entityType: 'Source', data: { excerpt: '第二集帽子颜色待定。' } } }]);
  const pair = f.report().pairs[0]!; assert.equal(pair.reviewState, 'context_changed'); assert.ok(!('verdict' in pair));
  const claim = f.read().claims.find(row => row.claimRef === ref('claim2'))!.claim;
  await f.commit([{ action: 'claim_replace', claimRef: ref('claim2'), claim: { ...claim, text: '第二集帽子颜色待定。' } }]);
  assert.equal(f.report().pairs[0]!.reviewState, 'unreviewed');
});
