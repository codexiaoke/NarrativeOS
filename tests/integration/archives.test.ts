import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir, rename, symlink, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { initializeRuntime, createMediaFiles, createVideoFiles, loadOntology, atomicJson } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { system } from '@narrativeos/adapters/system';
import { createArchive, inspectArchive, restoreArchive, importProjectArchive, recoverArchiveRestore } from '../../apps/cli/src/commands/archive.js';
import { startInstanceLocked } from '../../apps/cli/src/runtime/instance.js';
const migrationsDirectory = resolve('packages/adapters/src/sqlite/migrations');
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.3.0/manifest.json'));
const ctx: ExecutionContext = { clientId: 'archive-test', permissions: ['read','write'], allowedProjectRefs: null };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6hmAAAAAASUVORK5CYII=', 'base64');
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-archives-')), root = join(directory, 'instance');
  t.after(() => rm(directory, { recursive: true, force: true })); await initializeRuntime(root);
  const db = createSqlitePersistence({ databasePath: join(root, 'data','narrativeos.sqlite'), migrationsDirectory });
  const files = createMediaFiles(join(root, 'data','media'));
  const app = createApplication({ persistence: db, system, ontology, mediaFiles: files });
  const project = app.projectCreate({ name: '迁移作品', idempotencyKey: 'create' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'story', summary: '保存第一集与人物', operations: [
    { action: 'entity_create', localRef: 'new:hero', payload: { entityType: 'Character', data: { name: '小满' } } },
    { action: 'entity_create', localRef: 'new:episode', payload: { entityType: 'Episode', data: { title: '第一集', number: 1 } } },
  ] }, ctx);
  const characterRef = saved.created.find(row => row.localRef === 'new:hero')!.ref;
  const media = app.media!, source = { kind: 'ai' as const, note: '隔离传输测试' }, read = () => media.mediaRead({ scopeRef, characterRef }, ctx);
  const look = media.lookSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'look', characterRef, name: '常服', description: '蓝色衣服', source }, ctx);
  const requirement = media.requirementSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'requirement', lookRef: look.ref, purpose: 'full_body', brief: '独立全身图', source }, ctx);
  await media.assetImport({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'asset', requirementRef: requirement.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } }, ctx);
  const asset = read().assets[0]!;
  const library = app.library!, candidate = read().candidates[0]!;
  const semanticIndex = library.assetSemanticsSave({ scopeRef, expectedLibraryRevision: 'library:empty', expectedSourceRevision: read().revision, idempotencyKey: 'semantic-index', collection: 'character', candidateRef: candidate.candidateRef, description: '隔离传输测试的蓝衣人物描述', concepts: ['蓝衣'], source }, ctx);
  const creativeReview = app.creativeReviewSave({ scopeRef, expectedReviewRevision: 'review:empty', idempotencyKey: 'review', target: { kind: 'entity', ref: characterRef, contentRevision: saved.revision }, goal: '传输测试', coverage: '人物名称', issues: [{ observation: '测试意见', basis: '隔离数据' }], source }, ctx);
  const other = app.projectCreate({ name: '不要进入作品包', idempotencyKey: 'other' }, ctx);
  db.close(); return { directory, root, project, other, scopeRef, saved, asset, semanticIndex, creativeReview };
}
test('完整备份与恢复保留历史、引用媒体和当前登录；恢复前数据另存，不带凭证', async t => {
  const f = await fixture(t), output = join(f.directory, 'backup');
  const identity = await readFile(join(f.root, 'config','instance.json'));
  const result = await createArchive(f.root, output); assert.equal(result.manifest.kind, 'instance'); assert.equal(result.manifest.projects.length, 2);
  assert.ok(!result.manifest.files.some(row => /instance|account/.test(row.path))); assert.equal((await inspectArchive(output)).manifest.archiveRef, result.manifest.archiveRef);
  const db = createSqlitePersistence({ databasePath: join(f.root,'data','narrativeos.sqlite'), migrationsDirectory });
  const app = createApplication({ persistence: db, system, ontology }); app.projectCreate({ name: '恢复后留在保护副本的作品', idempotencyKey: 'later' }, ctx); db.close();
  const restored = await restoreArchive(f.root, output);
  assert.deepEqual(await readFile(join(f.root,'config','instance.json')), identity);
  assert.deepEqual(await readFile(join(f.root,'data','media',f.asset.sha256.slice(0,2),f.asset.sha256)), png);
  const saved = createSqlitePersistence({ databasePath: join(restored.recovery,'data','narrativeos.sqlite'), migrationsDirectory }); assert.equal(saved.read.projects.list({ limit: 20, allowedProjectRefs: null }).length, 3); saved.close();
  const after = createSqlitePersistence({ databasePath: join(f.root,'data','narrativeos.sqlite'), migrationsDirectory }); assert.equal(after.read.projects.list({ limit: 20, allowedProjectRefs: null }).length, 2); assert.equal(after.read.content.read(f.scopeRef, f.saved.revision)!.entities.length, 2); assert.equal(after.read.library.read(f.scopeRef)?.indexes[0]?.indexRef, f.semanticIndex.ref); assert.equal(after.read.reviews.read(f.scopeRef)?.reviews[0]?.ref, f.creativeReview.ref); after.close();
});
test('单作品包迁移包含完整历史与媒体，隔离其他作品；同引用拒绝覆盖', async t => {
  const f = await fixture(t), output = join(f.directory,'project'); await createArchive(f.root, output, f.project.project.projectRef);
  const checked = await inspectArchive(output); assert.equal(checked.manifest.projects.length, 1); assert.ok(!checked.manifest.files.some(row => row.path.startsWith('config/')));
  const target = join(f.directory,'target'); await initializeRuntime(target);
  const blank = createSqlitePersistence({ databasePath: join(target,'data','narrativeos.sqlite'), migrationsDirectory }); blank.close();
  assert.equal((await importProjectArchive(target, output)).projectRef, f.project.project.projectRef);
  const after = createSqlitePersistence({ databasePath: join(target,'data','narrativeos.sqlite'), migrationsDirectory });
  assert.equal(after.read.projects.list({ limit: 20, allowedProjectRefs: null }).length, 1); assert.ok(after.read.content.read(f.scopeRef, f.saved.revision)); assert.ok(!after.read.projects.open(f.other.project.projectRef)); assert.equal(after.read.library.read(f.scopeRef)?.indexes[0]?.indexRef, f.semanticIndex.ref); assert.equal(after.read.reviews.read(f.scopeRef)?.reviews[0]?.ref, f.creativeReview.ref); after.close();
  assert.deepEqual(await readFile(join(target,'data','media',f.asset.sha256.slice(0,2),f.asset.sha256)), png);
  await assert.rejects(importProjectArchive(target, output), /已有同一作品/);
});
test('专用封面随作品导出和迁移，包含独立上传原图和来源；无关作品的封面记录不会进入作品包', async t => {
  const f = await fixture(t), imageFiles = createMediaFiles(join(f.root, 'data', 'media'));
  const db = createSqlitePersistence({ databasePath: join(f.root, 'data', 'narrativeos.sqlite'), migrationsDirectory });
  const app = createApplication({ persistence: db, system, mediaFiles: imageFiles });
  const coverBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
  const cover = await app.projectCoverImport({ projectRef: f.project.project.projectRef, expectedCoverRevision: 'cover:empty', idempotencyKey: 'portable-cover', declaredMimeType: 'image/png', dataBase64: coverBytes.toString('base64'), source: { kind: 'user_import', note: '专用封面传输样本' } }, ctx);
  await app.projectCoverImport({ projectRef: f.other.project.projectRef, expectedCoverRevision: 'cover:empty', idempotencyKey: 'other-cover', declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import', note: '不能进入目标作品包的封面记录' } }, ctx);
  db.close();
  const output = join(f.directory, 'cover-export'), archived = await createArchive(f.root, output, f.project.project.projectRef);
  assert.ok(archived.manifest.files.some(row => row.path.endsWith(cover.cover!.sha256)));
  const target = join(f.directory, 'cover-target'); await initializeRuntime(target);
  const blank = createSqlitePersistence({ databasePath: join(target, 'data', 'narrativeos.sqlite'), migrationsDirectory }); blank.close();
  await importProjectArchive(target, output);
  const imported = createSqlitePersistence({ databasePath: join(target, 'data', 'narrativeos.sqlite'), migrationsDirectory });
  try {
    const resumed = createApplication({ persistence: imported, system, mediaFiles: createMediaFiles(join(target, 'data', 'media')) });
    assert.deepEqual(resumed.projectCoverRead({ projectRef: cover.projectRef }, ctx), { projectRef: cover.projectRef, revision: cover.revision, cover: cover.cover });
    assert.deepEqual((await resumed.projectCoverFileRead(cover.projectRef, cover.cover!.assetRef, ctx)).bytes, coverBytes);
    assert.equal(imported.read.projects.open(f.other.project.projectRef), undefined);
  } finally { imported.close(); }
});
test('损坏、路径穿越、符号链接均在写入目标前拒绝', async t => {
  const f = await fixture(t), output = join(f.directory,'project'); const created = await createArchive(f.root, output, f.project.project.projectRef);
  const original = await readFile(join(f.root,'data','narrativeos.sqlite'));
  const file = created.manifest.files.find(row => row.path.startsWith('data/media/'))!;
  const path = join(output, file.path); await writeFile(path, 'damaged'); await assert.rejects(restoreArchive(f.root, output), /校验失败/);
  assert.deepEqual(await readFile(join(f.root,'data','narrativeos.sqlite')), original);
  await writeFile(path, png); const bad = { ...created.manifest, files: [...created.manifest.files, { ...file, path: '../outside' }] };
  await atomicJson(join(output,'manifest.json'), bad); await assert.rejects(inspectArchive(output), /路径/);
  await atomicJson(join(output,'manifest.json'), created.manifest); await rm(path); await symlink(join(f.root,file.path), path); await assert.rejects(inspectArchive(output), /符号链接/);
  const alias = join(f.directory,'media-alias'); await symlink(join(f.root,'data','media'), alias);
  await assert.rejects(createArchive(f.root, join(alias,'hidden-output')), /不能位于运行文件或素材目录/);
  await assert.rejects(access(join(alias,'hidden-output')));
});
test('恢复中断阻止启动，显式恢复保留提交后数据并回退未提交的数据切换', async t => {
  const f = await fixture(t), recoveryId = randomUUID(), recovery = join(f.root,'recovery',recoveryId), stageName = 'restore-test';
  await mkdir(recovery, { recursive: true }); await writeFile(join(recovery,'config.json'), await readFile(join(f.root,'config','config.json')));
  await rename(join(f.root,'data'), join(recovery,'data')); await mkdir(join(f.root,'data'));
  await writeFile(join(f.root,'data','uncommitted'), '中断后的新目录');
  await atomicJson(join(f.root,'run','restore.json'), { version: 1, phase: 'prepared', recoveryId, stageName });
  await assert.rejects(startInstanceLocked(f.root), /恢复尚未完成/);
  assert.equal((await recoverArchiveRestore(f.root)).restored, false); await access(join(f.root,'data','narrativeos.sqlite'));
  await assert.rejects(access(join(f.root,'data','uncommitted')));
  await atomicJson(join(f.root,'run','restore.json'), { version: 1, phase: 'committed', recoveryId, stageName });
  assert.equal((await recoverArchiveRestore(f.root)).restored, true); await access(join(f.root,'data','narrativeos.sqlite'));
});
test('只接受当前制作契约；不补写旧记录缺少的序列或接受无效序列', async t => {
  const f = await fixture(t), path = join(f.root,'data','narrativeos.sqlite');
  const legacy = { scopeRef: f.scopeRef, revision: 'production:legacy', shots: [], prompts: [], workflows: [], plans: [], jobs: [] };
  let db = new DatabaseSync(path);
  db.prepare('INSERT INTO production_states(scope_ref,revision,state_json) VALUES(?,?,?)').run(f.scopeRef, legacy.revision, JSON.stringify(legacy)); db.close();
  await assert.rejects(createArchive(f.root, join(f.directory,'legacy')), /production_states/);
  db = new DatabaseSync(path);
  assert.deepEqual(JSON.parse((db.prepare('SELECT state_json FROM production_states WHERE scope_ref=?').get(f.scopeRef) as { state_json: string }).state_json), legacy);
  db.prepare('UPDATE production_states SET state_json=? WHERE scope_ref=?').run(JSON.stringify({ ...legacy, sequences: null }), f.scopeRef); db.close();
  await assert.rejects(createArchive(f.root, join(f.directory,'invalid')), /production_states/);
});
test('用户工作流中的任意 sha256 参数按原文保留，不作为素材依赖或跨作品导出依据', async t => {
  const f = await fixture(t), db = createSqlitePersistence({ databasePath: join(f.root,'data','narrativeos.sqlite'), migrationsDirectory });
  const unexpected = async () => { throw new Error('归档测试不应调用外部生成服务。'); };
  const app = createApplication({ persistence: db, system, ontology, mediaFiles: createMediaFiles(join(f.root,'data','media')), videoFiles: createVideoFiles(join(f.root,'data','video')), comfy: { submit: unexpected, inspect: unexpected, reconcile: unexpected, cancel: unexpected, collect: unexpected }, getComfyUrl: unexpected }), fake = 'd'.repeat(64);
  const graph = { '1': { class_type: 'Text', inputs: { text: '', sha256: fake } }, '2': { class_type: 'SaveVideo', inputs: {} } };
  app.production!.workflowRegister({ scopeRef: f.scopeRef, expectedProductionRevision: 'production:empty', idempotencyKey: 'raw-hash', name: '原文校验输入', fileName: 'user-api.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '2', source: { kind: 'user', note: '隔离工作流原文' } }, ctx); db.close();
  const output = join(f.directory,'raw-workflow'); await createArchive(f.root, output, f.project.project.projectRef);
  const checked = await inspectArchive(output); assert.ok(!checked.manifest.files.some(file => file.path.endsWith(fake)));
  const copy = createSqlitePersistence({ databasePath: join(output,'data','narrativeos.sqlite'), migrationsDirectory });
  assert.deepEqual(copy.read.production.read(f.scopeRef)!.workflows[0]!.graph, graph); copy.close();
});
