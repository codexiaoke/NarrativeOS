import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createCapabilities } from '@narrativeos/core/capabilities';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ImagePrepareOutputSchema, type ImagePrepareInput } from '@narrativeos/contracts/media';

const ctx: ExecutionContext = { clientId: 'codex', permissions: ['read', 'write'], allowedProjectRefs: null };
const code = (code: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === code;
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=';
async function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-prepare-'));
  const options = { databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const ports = { persistence: db, system, mediaFiles: createMediaFiles(join(dir, 'media')), ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')) };
  const app = createApplication(ports);
  const project = app.projectCreate({ name: '一次准备图片', idempotencyKey: 'project' }, ctx);
  const scopeRef = project.scope.scopeRef;
  const people = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'people', summary: '人物', operations: [
    { action: 'entity_create', localRef: 'new:a', payload: { entityType: 'Character', data: { name: '林宁' } } },
    { action: 'entity_create', localRef: 'new:b', payload: { entityType: 'Character', data: { name: '周航' } } },
  ] }, ctx);
  const characterRef = people.created.find(row => row.localRef === 'new:a')!.ref;
  const input: ImagePrepareInput = { scopeRef, characterRef, expectedMediaRevision: 'media:empty', idempotencyKey: 'prepare',
    look: { mode: 'save', name: '校园服装', description: '蓝灰校服，黑短发。' },
    requirement: { purpose: 'full_body', brief: '同一装造正侧背，完整鞋履。' },
    prompt: { framing: 'head_to_toe', focus: '同一身份和服装', text: '蓝灰校服、黑短发，同一人物的正面侧面背面全身参考。' },
    source: { kind: 'ai', note: '根据用户已确认方向准备。' } };
  const read = () => app.media!.mediaRead({ scopeRef, characterRef, detail: 'full' }, ctx);
  return { app, db, ports, options, input, read, otherRef: people.created.find(row => row.localRef === 'new:b')!.ref };
}
test('组合准备只提交一个媒体版本，回执直接导入采用，跨客户端重试不会重复创建', async t => {
  const f = await fixture(t);
  const capability = createCapabilities(f.app).find(row => row.name === 'image_prepare')!;
  const output = await capability.invoke(f.input, ctx);
  assert.ok(Value.Check(ImagePrepareOutputSchema, output));
  const state = f.read();
  assert.deepEqual([state.looks.length, state.requirements.length, state.prompts.length], [1, 1, 1]);
  assert.equal(output.prepared.lookRef, state.looks[0]!.lookRef);
  assert.equal(output.prepared.requirementRef, state.requirements[0]!.requirementRef);
  assert.equal(output.ref, state.prompts[0]!.promptRef); assert.equal(output.prepared.promptRef, output.ref);
  const imported = await f.app.media!.assetImport({ scopeRef: f.input.scopeRef, expectedMediaRevision: output.revision,
    idempotencyKey: 'import', requirementRef: output.prepared.requirementRef, promptRef: output.prepared.promptRef,
    declaredMimeType: 'image/png', dataBase64: png, source: { kind: 'client_generated', client: 'test' } }, ctx);
  const adopted = f.app.media!.assetAdopt({ scopeRef: f.input.scopeRef, expectedMediaRevision: imported.revision,
    idempotencyKey: 'adopt', requirementRef: output.prepared.requirementRef, candidateRef: imported.ref }, { ...ctx, clientId: 'workbuddy' });
  const reopened = createSqlitePersistence(f.options);
  try {
    const resumed = createApplication({ ...f.ports, persistence: reopened });
    assert.deepEqual(resumed.media!.imagePrepare(f.input, ctx), { ...output, replayed: true });
    assert.equal(f.read().revision, adopted.revision); assert.equal(f.read().looks.length, 1);
  } finally { reopened.close(); }
  const next = f.app.media!.imagePrepare({ ...f.input, expectedMediaRevision: adopted.revision, idempotencyKey: 'face',
    look: { mode: 'reuse', lookRef: output.prepared.lookRef }, requirement: { purpose: 'face_closeup', brief: '脸部补充' },
    prompt: { framing: 'head_and_shoulders', focus: '五官', text: '黑短发人物头肩近景，完整发型。' } }, ctx);
  assert.equal(next.prepared.lookVersion, 1); assert.equal(f.read().looks.length, 1); assert.equal(f.read().requirements.length, 2);
  assert.throws(() => f.app.media!.imagePrepare({ ...f.input, idempotencyKey: 'stale' }, ctx), code('REVISION_CONFLICT'));
  assert.throws(() => f.app.media!.imagePrepare({ ...f.input, source: { kind: 'ai', note: 'changed' } }, ctx), code('IDEMPOTENCY_CONFLICT'));
  assert.throws(() => f.app.media!.imagePrepare(f.input, { ...ctx, permissions: ['read'] }), code('FORBIDDEN'));
  assert.throws(() => f.app.media!.imagePrepare({ ...f.input, characterRef: f.otherRef, expectedMediaRevision: next.revision,
    idempotencyKey: 'wrong-person', look: { mode: 'reuse', lookRef: output.prepared.lookRef } }, ctx), code('INVALID_INPUT'));
});
test('后续提示词校验失败或持久化失败时，造型、用途和幂等记录一起回滚', async t => {
  const f = await fixture(t), before = f.read();
  assert.throws(() => f.app.media!.imagePrepare({ ...f.input, prompt: { ...f.input.prompt, framing: 'head_and_shoulders' } }, ctx), code('INVALID_INPUT'));
  assert.deepEqual(f.read(), before);
  const broken = createApplication({ ...f.ports, persistence: { ...f.db, transaction(work) {
    return f.db.transaction(tx => work({ ...tx, operations: { ...tx.operations, save() { throw new Error('injected-save-failure'); } } }));
  } } });
  assert.throws(() => broken.media!.imagePrepare(f.input, ctx), /injected-save-failure/);
  assert.deepEqual(f.read(), before);
  const saved = f.app.media!.imagePrepare(f.input, ctx); assert.equal(saved.replayed, false);
  const revised = f.app.media!.imagePrepare({ ...f.input, idempotencyKey: 'revise', expectedMediaRevision: saved.revision,
    look: { mode: 'save', lookRef: saved.prepared.lookRef, name: '新版服装', description: '白色校服。' },
    requirement: { ...f.input.requirement, requirementRef: saved.prepared.requirementRef },
    prompt: { ...f.input.prompt, promptRef: saved.prepared.promptRef, text: '白色校服同一人物正侧背全身参考。' } }, ctx);
  assert.deepEqual([revised.prepared.lookVersion, revised.prepared.requirementVersion, revised.prepared.promptVersion], [2, 2, 2]);
  assert.deepEqual(f.read().looks.map(row => row.version), [1, 2]);
  assert.deepEqual(f.app.media!.mediaRead({ scopeRef: f.input.scopeRef, characterRef: f.input.characterRef }, ctx).looks.map(row => row.version), [2]);
});
