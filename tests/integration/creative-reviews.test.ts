import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { createApplication } from '@narrativeos/core/application';
import { system } from '@narrativeos/adapters/system';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { CreativeReviewReadOutputSchema, CreativeReviewStateSchema } from '@narrativeos/contracts/reviews';
const ctx = { clientId: 'review-test', permissions: ['read', 'write'] as const, allowedProjectRefs: null };
const source = { kind: 'ai' as const, note: '隔离用例的假定审读意见，不是创作质量验收。' };
const code = (wanted: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === wanted;
test('审读绑定准确原文、取舍与新稿，保留部分复查、分歧和新版待查，不修改作品', async t => {
  const root = mkdtempSync(join(tmpdir(), 'nos-creative-review-')), options = { databasePath: join(root, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options); t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')) });
  const project = app.projectCreate({ name: '审读测试', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '测试场次', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '交接', blocks: [{ blockRef: 'new:action', kind: 'action', text: '她递出钥匙，等他接住。' }] } } },
  ] }, ctx);
  const sceneRef = saved.created.find(row => row.localRef === 'new:scene')!.ref, snapshot = db.read.content.read(scopeRef, saved.revision)!, scene = snapshot.entities[0]!;
  assert.equal(scene.payload.entityType, 'Scene'); if (scene.payload.entityType !== 'Scene') throw new Error('fixture');
  const blockRef = scene.payload.data.blocks![0]!.blockRef;
  const read = () => app.creativeReviewRead({ scopeRef }, ctx), base = () => ({ scopeRef, expectedReviewRevision: read().revision, idempotencyKey: system.newRef('op'), source });
  const input = { ...base(), target: { kind: 'entity' as const, ref: sceneRef, contentRevision: saved.revision }, goal: '让观众看懂交接', coverage: '只审一段行动', issues: [
    { observation: '假定等待过程重复', basis: '测试用的主观审读', blockRef, excerpt: '等他接住', suggestion: '比较直接接住的版本' },
    { observation: '假定钥匙去向不清', basis: '动作结果未描述', category: 'understanding' as const },
  ] };
  assert.throws(() => app.creativeReviewSave({ ...input, issues: [{ ...input.issues[0]!, excerpt: '不存在的句子' }] }, ctx), code('INVALID_INPUT'));
  assert.throws(() => app.creativeReviewSave({ ...input, issues: [{ ...input.issues[0]!, blockRef: 'another' }] }, ctx), code('INVALID_INPUT'));
  assert.equal(read().total, 0);
  const reviewed = app.creativeReviewSave(input, ctx); assert.equal(reviewed.issueRefs.length, 2);
  assert.deepEqual(app.creativeReviewSave(input, ctx), { ...reviewed, replayed: true });
  assert.throws(() => app.creativeReviewSave({ ...input, goal: '另一个目标' }, ctx), code('IDEMPOTENCY_CONFLICT'));
  assert.throws(() => app.creativeReviewDecisionSave({ ...base(), choices: [{ issueRef: reviewed.issueRefs[0]!, choice: 'accept', reason: '准备修改' }] }, { ...ctx, allowedProjectRefs: [] }), code('FORBIDDEN'));
  app.creativeReviewDecisionSave({ ...base(), choices: [{ issueRef: reviewed.issueRefs[0]!, choice: 'accept', reason: '测试接受' }, { issueRef: reviewed.issueRefs[1]!, choice: 'defer', reason: '保留分歧' }] }, ctx);
  assert.deepEqual(db.read.content.read(scopeRef, saved.revision), snapshot);
  assert.throws(() => app.creativeRevisionSave({ ...base(), issueRefs: reviewed.issueRefs, target: input.target, changes: '假装已改' }, ctx), code('INVALID_INPUT'));
  const revised = await app.changesCommit({ scopeRef, expectedRevision: saved.revision, idempotencyKey: 'revised', summary: '测试实际返修', operations: [{ action: 'scene_edit', sceneRef, edits: [{ action: 'update', blockRef, changes: { kind: 'action', text: '她递出钥匙，他接住并放进外套口袋。' } }] }] }, ctx);
  const revision = app.creativeRevisionSave({ ...base(), issueRefs: reviewed.issueRefs, target: { ...input.target, contentRevision: revised.revision }, changes: '改成交接与入袋' }, ctx);
  const recheck = { ...base(), revisionRef: revision.ref, findings: [{ issueRef: reviewed.issueRefs[0]!, status: 'resolved' as const, observation: '测试观察：删掉等待，接住动作直接发生。' }], newConcerns: ['测试新疑问：口袋是否与前场一致'] };
  app.creativeRecheckSave(recheck, ctx); assert.deepEqual(app.creativeRecheckSave(recheck, ctx).replayed, true);
  assert.throws(() => app.creativeRecheckSave({ ...base(), revisionRef: revision.ref, findings: [{ ...recheck.findings[0]!, issueRef: 'missing' }], newConcerns: [] }, ctx), code('INVALID_INPUT'));
  const firstPage = app.creativeReviewRead({ scopeRef, limit: 1 }, ctx); assert.ok(Value.Check(CreativeReviewReadOutputSchema, firstPage));
  const nextPage = app.creativeReviewRead({ scopeRef, limit: 1, after: firstPage.nextCursor!, catalogVersion: firstPage.catalogVersion }, ctx); assert.notEqual(nextPage.records[0]?.record.ref, firstPage.records[0]?.record.ref);
  const third = await app.changesCommit({ scopeRef, expectedRevision: revised.revision, idempotencyKey: 'third', summary: '再改', operations: [{ action: 'scene_edit', sceneRef, edits: [{ action: 'update', blockRef, changes: { kind: 'action', text: '她收回钥匙。' } }] }] }, ctx);
  assert.throws(() => app.creativeReviewRead({ scopeRef, limit: 1, after: firstPage.nextCursor!, catalogVersion: firstPage.catalogVersion }, ctx), code('REVISION_CONFLICT'));
  assert.ok(read().records.filter(row => row.kind !== 'decision').every(row => 'current' in row && !row.current));
  assert.equal(db.read.projects.openScope(scopeRef)!.scope.revision, third.revision);
  const state = db.read.reviews.read(scopeRef)!; assert.ok(Value.Check(CreativeReviewStateSchema, state));
  assert.equal(state.rechecks[0]!.findings.length, 1); assert.equal(state.rechecks[0]!.basis.recordVersion, db.read.content.read(scopeRef, revised.revision)!.entities[0]!.recordRevision);
  const sequence = { sequenceRef: 'sequence', version: 1, title: '分镜预演', entries: [{ entryRef: 'black', kind: 'black' as const, durationSeconds: 2 }], soundCues: [], source, createdAt: system.now() };
  db.transaction(tx => tx.production.save({ scopeRef, revision: 'fixture', shots: [], prompts: [], workflows: [], plans: [], jobs: [], sequences: [sequence, { ...sequence, version: 2, title: '返修预演' }] }, 'production:empty'));
  const board = app.creativeReviewSave({ ...base(), target: { kind: 'sequence', ref: 'sequence', version: 1 }, goal: '检查观看顺序', coverage: '测试黑场', issues: [{ observation: '假定需要更换顺序', basis: '测试依据' }] }, ctx);
  const boardRevision = app.creativeRevisionSave({ ...base(), issueRefs: board.issueRefs, target: { kind: 'sequence', ref: 'sequence', version: 2 }, changes: '测试新版序列' }, ctx);
  app.creativeRecheckSave({ ...base(), revisionRef: boardRevision.ref, findings: [{ issueRef: board.issueRefs[0]!, status: 'not_checked', observation: '尚未观看实际预演' }], newConcerns: [] }, ctx);
  assert.throws(() => app.creativeReviewSave({ ...input, ...base(), target: { kind: 'entity', ref: sceneRef, contentRevision: project.scope.revision } }, ctx), code('NOT_FOUND'));
  assert.throws(() => app.creativeReviewDecisionSave({ ...base(), choices: [{ issueRef: 'other-project-issue', choice: 'accept', reason: '测试跨作品' }] }, ctx), code('NOT_FOUND'));
  assert.throws(() => app.creativeRevisionSave({ ...base(), issueRefs: board.issueRefs, target: { kind: 'entity', ref: sceneRef, contentRevision: third.revision }, changes: '错误对象' }, ctx), code('INVALID_INPUT'));
  const finalState = db.read.reviews.read(scopeRef)!;
  const reopened = createSqlitePersistence(options); try { assert.deepEqual(reopened.read.reviews.read(scopeRef), finalState); } finally { reopened.close(); }
});
