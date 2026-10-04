import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ChangesCommitInput } from '@narrativeos/contracts/changes';
import { BusinessError } from '@narrativeos/contracts/common';
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'));
const ctx: ExecutionContext = { clientId: 'versions-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const code = (expected: string) => (e: unknown) => e instanceof BusinessError && e.detail.code === expected;
function fixture(t: { after(fn: () => void): void }) {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-versions-'));
  const db = createSqlitePersistence({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, ontology });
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
test('恢复客户端决定与采用状态，不重新调用语义服务，关联版本重新绑定', async t => {
  const f = fixture(t);
  const saved = await f.app.changesCommit(f.input([
    ...draft,
    { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '用户原话', kind: 'user', excerpt: '可以，就这样。' } } },
    { action: 'entity_create', localRef: 'new:decision', payload: { entityType: 'UserDecision', data: { title: '确定结尾', text: '父亲收下鞋。', sourceRef: 'new:source' } } },
    { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '结尾如何？', status: 'resolved', resolution: '收下鞋。', decisionRef: 'new:decision' } } },
    { action: 'claim_create', localRef: 'new:claim', claim: { subjectRef: 'new:father', predicate: 'state', text: '父亲收下鞋。', object: { kind: 'text', value: '收下鞋' }, evidenceRefs: ['new:decision'], status: 'adopted', perspective: { kind: 'world' }, narrativeScope: {} } },
  ]), ctx);
  const historical = f.read();
  await f.app.changesCommit(f.input([{ action: 'restore_revision', revision: f.project.scope.revision }]), ctx);
  const restored = await f.app.changesCommit(f.input([{ action: 'restore_revision', revision: saved.revision }]), ctx);
  assert.notEqual(restored.revision, saved.revision); assert.deepEqual(restored.reviewRefs, []);
  const current = f.read(); assert.equal(current.claims[0]!.claim.status, 'adopted'); assert.deepEqual(current.claims[0]!.decisionRefs, []);
  assert.ok(current.entities.every(e => e.recordRevision === restored.revision));
  const question = current.entities.find(e => e.payload.entityType === 'OpenQuestion')!;
  assert.equal(question.payload.entityType === 'OpenQuestion' && question.payload.data.status, 'resolved');
  assert.deepEqual(f.app.contentRead({ scopeRef: f.scopeRef, revision: saved.revision }, ctx), historical);
});
