import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { DecisionProvider } from '@narrativeos/core/ports';
import type { ChangesCommitInput } from '@narrativeos/contracts/changes';
import { BusinessError } from '@narrativeos/contracts/common';
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'));
const ctx: ExecutionContext = { clientId: 'versions-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const code = (expected: string) => (e: unknown) => e instanceof BusinessError && e.detail.code === expected;
function fixture(t: { after(fn: () => void): void }, provider?: DecisionProvider) {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-versions-'));
  const db = createSqlitePersistence({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, ontology, ...(provider ? { decisionProvider: provider } : {}) });
  const project = app.projectCreate({ name: '版本恢复测试', idempotencyKey: 'project' }, ctx);
  const scopeRef = project.scope.scopeRef;
  const read = () => app.contentRead({ scopeRef }, ctx);
  const input = (operations: ChangesCommitInput['operations']): ChangesCommitInput => ({ scopeRef, expectedRevision: read().revision, operations, summary: '本轮修改', idempotencyKey: system.newRef('op') });
  return { app, db, project, scopeRef, read, input };
}
const draft: ChangesCommitInput['operations'] = [
  { action: 'entity_create', localRef: 'new:father', payload: { entityType: 'Character', data: { name: '父亲' } } },
  { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '一双鞋', characterRefs: ['new:father'], blocks: [{ blockRef: 'new:line', kind: 'dialogue', speakerRef: 'new:father', text: '先别放这儿。' }] } } },
];
test('历史按提交顺序分页且固定版本，比较列出真实前后内容，跨项目版本不可读', async t => {
  const f = fixture(t); const first = await f.app.changesCommit(f.input(draft), ctx);
  const scene = first.created.find(r => r.localRef === 'new:scene')!.ref;
  const second = await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: scene, changes: { entityType: 'Scene', data: { title: '退鞋' } } }]), ctx);
  const page = f.app.versionsList({ scopeRef: f.scopeRef, limit: 1 }, ctx);
  assert.equal(page.versions[0]!.revision, second.revision); assert.equal(page.versions[0]!.parentRevision, first.revision);
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: scene, changes: { entityType: 'Scene', data: { title: '接鞋' } } }]), ctx);
  const oldPage = f.app.versionsList({ scopeRef: f.scopeRef, revision: page.revision, before: page.nextCursor!, limit: 30 }, ctx);
  assert.deepEqual(oldPage.versions.map(v => v.revision), [first.revision, f.project.scope.revision]); assert.equal(oldPage.versions[1]!.parentRevision, null);
  const diff = f.app.versionsCompare({ scopeRef: f.scopeRef, fromRevision: first.revision, toRevision: second.revision, limit: 1 }, ctx);
  assert.ok(diff.total >= 1); let after = diff.nextCursor; const all = [...diff.differences];
  while (after) { const page = f.app.versionsCompare({ scopeRef: f.scopeRef, fromRevision: first.revision, toRevision: second.revision, after }, ctx); all.push(...page.differences); after = page.nextCursor; }
  const changed = all.find(d => d.kind === 'entity' && d.ref === scene)!;
  assert.ok(changed.kind === 'entity' && changed.before?.payload.entityType === 'Scene' && changed.after?.payload.entityType === 'Scene');
  assert.equal(changed.before.payload.data.title, '一双鞋'); assert.equal(changed.after.payload.data.title, '退鞋');
  assert.equal(f.app.versionsCompare({ scopeRef: f.scopeRef, fromRevision: first.revision, toRevision: first.revision }, ctx).total, 0);
  const foreign = f.app.projectCreate({ name: '另一个作品', idempotencyKey: 'foreign' }, ctx);
  assert.throws(() => f.app.versionsCompare({ scopeRef: f.scopeRef, fromRevision: foreign.scope.revision, toRevision: second.revision }, ctx), code('NOT_FOUND'));
  assert.throws(() => f.app.versionsList({ scopeRef: f.scopeRef, before: foreign.scope.revision }, ctx), code('NOT_FOUND'));
  assert.throws(() => f.app.versionsList({ scopeRef: f.scopeRef }, { ...ctx, allowedProjectRefs: [] }), code('FORBIDDEN'));
});
test('恢复生成新修订并同步正文图谱，原有段落引用保留，历史与被撤销内容仍可读', async t => {
  const f = fixture(t); const first = await f.app.changesCommit(f.input(draft), ctx); const old = f.read();
  const sceneRef = first.created.find(r => r.localRef === 'new:scene')!.ref;
  const line = first.created.find(r => r.localRef === 'new:line')!.ref;
  await f.app.changesCommit(f.input([
    { action: 'scene_edit', sceneRef, edits: [{ action: 'replace', blockRef: line, block: { kind: 'action', text: '父亲退后一步。' } }] },
    { action: 'entity_create', localRef: 'new:extra', payload: { entityType: 'Character', data: { name: '后来添加的人' } } },
  ]), ctx);
  const beforeRestore = f.read(); const request = f.input([{ action: 'restore_revision', revision: first.revision }]);
  const restored = await f.app.changesCommit(request, ctx);
  assert.notEqual(restored.revision, first.revision); assert.notEqual(restored.revision, beforeRestore.revision);
  assert.equal(restored.created.length, 0); assert.equal(f.read().total, 2);
  assert.deepEqual(f.read().entities.map(e => e.payload), old.entities.map(e => e.payload));
  assert.deepEqual(f.read().claims.map(c => c.claim), old.claims.map(c => c.claim));
  assert.deepEqual(f.read().reviewRefs, []);
  assert.deepEqual(f.app.contentRead({ scopeRef: f.scopeRef, revision: beforeRestore.revision }, ctx), beforeRestore);
  assert.deepEqual(f.app.contentRead({ scopeRef: f.scopeRef, revision: first.revision }, ctx), old);
  assert.deepEqual(await f.app.changesCommit(request, ctx), { ...restored, replayed: true });
  const history = f.app.versionsList({ scopeRef: f.scopeRef }, ctx);
  assert.equal(history.versions[0]!.parentRevision, beforeRestore.revision); assert.equal(history.versions[0]!.restoredFrom, first.revision);
  const toEmpty = await f.app.changesCommit(f.input([{ action: 'restore_revision', revision: f.project.scope.revision }]), ctx);
  assert.equal(f.read().total, 0); assert.deepEqual(f.read().claims, []);
  assert.equal(f.app.versionsCompare({ scopeRef: f.scopeRef, fromRevision: restored.revision, toRevision: toEmpty.revision }, ctx).differences.every(d => d.change === 'removed'), true);
});
test('恢复拒绝混合修改、过期提交、跨范围与只读身份；保存失败整批回滚', async t => {
  const f = fixture(t); const first = await f.app.changesCommit(f.input(draft), ctx); const before = f.read();
  await assert.rejects(f.app.changesCommit(f.input([{ action: 'restore_revision', revision: f.project.scope.revision }, draft[0]!]), ctx), code('INVALID_INPUT'));
  await assert.rejects(f.app.changesCommit(f.input([{ action: 'restore_revision', revision: 'foreign-version' }]), ctx), code('NOT_FOUND'));
  await assert.rejects(f.app.changesCommit({ ...f.input([{ action: 'restore_revision', revision: first.revision }]), expectedRevision: f.project.scope.revision }, ctx), code('REVISION_CONFLICT'));
  await assert.rejects(f.app.changesCommit(f.input([{ action: 'restore_revision', revision: f.project.scope.revision }]), { ...ctx, permissions: ['read'] }), code('FORBIDDEN'));
  const broken = createApplication({ system, ontology, persistence: { ...f.db, transaction(work) { return f.db.transaction(tx => work({ ...tx, operations: { ...tx.operations, save() { throw new Error('restore-save-failed'); } } })); } } });
  await assert.rejects(broken.changesCommit(f.input([{ action: 'restore_revision', revision: f.project.scope.revision }]), ctx), /restore-save-failed/);
  assert.deepEqual(f.read(), before); assert.equal(f.app.versionsList({ scopeRef: f.scopeRef }, ctx).versions.length, 2);
});
test('恢复不沿用旧通过记录；不可用时保留正文并标待核对，采用依据仍需复核', async t => {
  let calls = 0;
  const provider: DecisionProvider = { identity: 'restore-fixture', async evaluate(input) {
    calls++; const choice = JSON.parse(input.state).scenario === 'user_confirmation' ? 'confirmed' : 'supported';
    return { status: 'answered', model: 'test-double', answer: { choice, probabilities: { [choice]: 1 }, confidence: 1 }, usage: { inputTokens: 1, outputTokens: 1 }, elapsedMs: 0, attempts: 1 };
  } };
  const f = fixture(t, provider);
  const saved = await f.app.changesCommit(f.input([...draft,
    { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '用户原话', kind: 'user', excerpt: '父亲把鞋收下，接鞋这件事就这样定了。' } } },
    { action: 'entity_create', localRef: 'new:decision', payload: { entityType: 'UserDecision', data: { title: '接鞋', text: '父亲把鞋收下。', sourceRef: 'new:words' } } },
    { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '父亲是否接鞋？', status: 'resolved', resolution: '父亲把鞋收下。', decisionRef: 'new:decision' } } },
    { action: 'claim_create', localRef: 'new:fact', claim: { subjectRef: 'new:father', predicate: 'state', object: { kind: 'text', value: '把鞋收下' }, text: '父亲把鞋收下。', status: 'adopted', evidenceRefs: ['new:decision'], perspective: { kind: 'world' }, narrativeScope: {} } },
  ]), ctx);
  const old = f.read();
  await f.app.changesCommit(f.input([{ action: 'restore_revision', revision: f.project.scope.revision }]), ctx);
  const empty = f.read(); const request = f.input([{ action: 'restore_revision', revision: saved.revision }]);
  const unavailable = createApplication({ persistence: f.db, system, ontology });
  const pending = await unavailable.changesCommit(request, ctx);
  assert.equal(pending.reviewRefs.length, 3);
  assert.equal(f.read().entities.find(e => e.payload.entityType === 'UserDecision')?.pendingReview?.reason, 'unavailable');
  const pendingQuestion = f.read().entities.find(e => e.payload.entityType === 'OpenQuestion');
  assert.equal(pendingQuestion?.pendingReview?.reason, 'decision_pending');
  assert.equal(pendingQuestion?.payload.entityType === 'OpenQuestion' ? pendingQuestion.payload.data.status : undefined, 'pending');
  assert.equal(pendingQuestion?.payload.entityType === 'OpenQuestion' ? pendingQuestion.payload.data.resolution : undefined, '父亲把鞋收下。');
  assert.deepEqual(f.app.contentRead({ scopeRef: f.scopeRef, revision: empty.revision }, ctx), empty);
  await f.app.changesCommit(f.input([{ action: 'restore_revision', revision: f.project.scope.revision }]), ctx);
  const beforeCalls = calls; const confirmedRequest = f.input([{ action: 'restore_revision', revision: saved.revision }]);
  const restored = await f.app.changesCommit(confirmedRequest, ctx);
  assert.equal(calls - beforeCalls, 2); assert.equal(restored.reviewRefs.length, 1);
  assert.equal(restored.reviewRefs[0], f.read().claims[0]!.claimRef);
  const decision = f.read().entities.find(e => e.payload.entityType === 'UserDecision')!;
  assert.ok(decision.confirmation && 'decisionRef' in decision.confirmation);
  const originalConfirmation = old.entities.find(e => e.payload.entityType === 'UserDecision')!.confirmation;
  assert.ok(originalConfirmation && 'decisionRef' in originalConfirmation);
  assert.notEqual(decision.confirmation.decisionRef, originalConfirmation.decisionRef);
  assert.ok(decision.confirmation!.evidenceVersions.every(e => e.recordRevision === restored.revision));
  const afterCalls = calls; await f.app.changesCommit(confirmedRequest, ctx); assert.equal(calls, afterCalls);
});
test('恢复的外部检查等待期间出现新修改，拒绝覆盖并保留并发版本', async t => {
  let hold = false; let entered!: () => void; const started = new Promise<void>(r => { entered = r; });
  let resume!: () => void; const waiting = new Promise<void>(r => { resume = r; });
  const provider: DecisionProvider = { identity: 'restore-race-fixture', async evaluate() {
    if (hold) { entered(); await waiting; }
    return { status: 'answered', model: 'test-double', answer: { choice: 'confirmed', probabilities: { confirmed: 1 }, confidence: 1 }, usage: { inputTokens: 1, outputTokens: 1 }, elapsedMs: 0, attempts: 1 };
  } };
  const f = fixture(t, provider);
  const saved = await f.app.changesCommit(f.input([
    { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '原话', kind: 'user', excerpt: '先讨论父亲。' } } },
    { action: 'entity_create', localRef: 'new:choice', payload: { entityType: 'UserDecision', data: { title: '讨论范围', text: '先讨论父亲。', sourceRef: 'new:words' } } },
  ]), ctx);
  await f.app.changesCommit(f.input([{ action: 'restore_revision', revision: f.project.scope.revision }]), ctx);
  hold = true; const pending = f.app.changesCommit(f.input([{ action: 'restore_revision', revision: saved.revision }]), ctx);
  await started;
  await f.app.changesCommit(f.input(draft), { ...ctx, clientId: 'other-protocol' }); const latest = f.read(); resume();
  await assert.rejects(pending, code('REVISION_CONFLICT')); assert.deepEqual(f.read(), latest);
});
