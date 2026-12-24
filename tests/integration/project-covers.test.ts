import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, cp, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ProjectCoverWriteOutputSchema, ProjectListOutputSchema, type ProjectCoverImportInput } from '@narrativeos/contracts/projects';
import { createServer } from '@narrativeos/server/http';

const migrationsDirectory = resolve('packages/adapters/src/sqlite/migrations');
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.3.0/manifest.json'));
const ctx: ExecutionContext = { clientId: 'cover-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6hmAAAAAASUVORK5CYII=', 'base64');
const errorCode = (code: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === code;
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-covers-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory };
  const db = createSqlitePersistence(options), files = createMediaFiles(join(directory, 'media'));
  const app = createApplication({ persistence: db, system, ontology, mediaFiles: files });
  const project = app.projectCreate({ name: '封面测试作品', idempotencyKey: 'project' }, ctx);
  t.after(async () => { db.close(); await rm(directory, { recursive: true, force: true }); });
  const upload = (overrides: Partial<ProjectCoverImportInput> = {}): ProjectCoverImportInput => ({ projectRef: project.project.projectRef,
    expectedCoverRevision: app.projectCoverRead({ projectRef: project.project.projectRef }, ctx).revision,
    idempotencyKey: system.newRef('upload'), declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' }, ...overrides });
  async function seedImages() {
    const scopeRef = project.scope.scopeRef;
    const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'story', summary: '隔离封面素材', operations: [
      { action: 'entity_create', localRef: 'new:character', payload: { entityType: 'Character', data: { name: '阿禾' } } },
      { action: 'entity_create', localRef: 'new:location', payload: { entityType: 'Location', data: { name: '旧店' } } },
    ] }, ctx);
    const source = { kind: 'user' as const, note: '隔离测试数据' }, media = app.media!, studio = app.studio!;
    const characterRef = saved.created.find(row => row.localRef === 'new:character')!.ref;
    const look = media.lookSave({ scopeRef, expectedMediaRevision: 'media:empty', idempotencyKey: 'look', characterRef, name: '常服', description: '日常常服', source }, ctx);
    const need = media.requirementSave({ scopeRef, expectedMediaRevision: look.revision, idempotencyKey: 'need', lookRef: look.ref, purpose: 'full_body', brief: '全身参考', source }, ctx);
    await media.assetImport({ scopeRef, expectedMediaRevision: need.revision, idempotencyKey: 'character', requirementRef: need.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } }, ctx);
    const subject = studio.visualSubjectSave({ scopeRef, expectedStudioRevision: 'studio:empty', idempotencyKey: 'scene', kind: 'scene', anchorRef: saved.created.find(row => row.localRef === 'new:location')!.ref, name: '旧店空间', description: '无人空间', source }, ctx);
    await studio.visualImport({ scopeRef, expectedStudioRevision: subject.revision, idempotencyKey: 'scene-image', subjectRef: subject.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } }, ctx);
    return app.library!.assetLibraryRead({ projectRef: project.project.projectRef, collections: ['character', 'studio'] }, ctx).assets;
  }
  return { directory, options, db, files, app, project, upload, seedImages };
}
test('上传封面后跨客户端重开可读，列表与打开返回同一封面；清除不改变正文版本', async t => {
  const f = await fixture(t), input = f.upload();
  assert.equal(f.app.projectCoverRead({ projectRef: input.projectRef }, ctx).cover, null);
  const first = await f.app.projectCoverImport(input, ctx);
  assert.ok(Value.Check(ProjectCoverWriteOutputSchema, first)); assert.ok(first.cover);
  assert.deepEqual((await f.app.projectCoverFileRead(input.projectRef, first.cover.assetRef, ctx)).bytes, png);
  const raw = new DatabaseSync(f.options.databasePath);
  raw.prepare('INSERT INTO branches(branch_ref,project_ref,scope_ref,revision,is_default) VALUES(?,?,?,?,0)').run('branch:other', input.projectRef, 'scope:other', 'revision:other'); raw.close();
  assert.deepEqual(f.app.projectOpen({ projectRef: input.projectRef, branchRef: 'branch:other' }, ctx).project.cover, first.cover, '其他分支共用作品封面');
  const other = createSqlitePersistence(f.options);
  try {
    const resumed = createApplication({ persistence: other, system, mediaFiles: f.files });
    assert.deepEqual(await resumed.projectCoverImport(input, ctx), { ...first, replayed: true });
    const list = resumed.projectList({}, { ...ctx, clientId: 'second-client' });
    assert.ok(Value.Check(ProjectListOutputSchema, list)); assert.deepEqual(list.projects[0]!.cover, first.cover);
    const opened = resumed.projectOpen({ projectRef: input.projectRef }, ctx);
    assert.deepEqual(opened.project.cover, first.cover); assert.equal(opened.scope.revision, f.project.scope.revision);
    const clear = { projectRef: input.projectRef, expectedCoverRevision: first.revision, idempotencyKey: 'clear', cover: null };
    const cleared = await resumed.projectCoverSet(clear, ctx);
    assert.equal(cleared.cover, null); assert.deepEqual(await resumed.projectCoverSet(clear, ctx), { ...cleared, replayed: true });
    assert.equal(resumed.projectOpen({ projectRef: input.projectRef }, ctx).project.cover, undefined);
    assert.equal(resumed.projectOpen({ projectRef: input.projectRef }, ctx).scope.revision, f.project.scope.revision);
    await assert.rejects(resumed.projectCoverFileRead(input.projectRef, first.cover.assetRef, ctx), errorCode('NOT_FOUND'));
    assert.deepEqual(await resumed.projectCoverImport(input, ctx), { ...first, replayed: true });
    assert.equal(resumed.projectCoverRead({ projectRef: input.projectRef }, ctx).cover, null, '旧操作重放不会复活旧封面');
  } finally { other.close(); }
});
test('人物与场景图片均能作封面，冻结准确来源且不改变正文图谱、候选、采用或目录版本', async t => {
  const f = await fixture(t), assets = await f.seedImages(), projectRef = f.project.project.projectRef;
  const narrativeRevision = f.app.projectOpen({ projectRef }, ctx).scope.revision;
  const before = { narrative: f.db.read.content.read(f.project.scope.scopeRef, narrativeRevision), media: f.db.read.media.read(f.project.scope.scopeRef), studio: f.db.read.studio.read(f.project.scope.scopeRef), catalog: f.app.library!.assetLibraryRead({ projectRef, collections: ['character', 'studio'] }, ctx).catalogVersion };
  assert.ok(before.narrative);
  for (const asset of assets) {
    assert.ok(asset.collection === 'character' || asset.collection === 'studio');
    const result = await f.app.projectCoverSet({ projectRef, expectedCoverRevision: f.app.projectCoverRead({ projectRef }, ctx).revision, idempotencyKey: asset.assetRef,
      cover: { scopeRef: asset.scopeRef, collection: asset.collection, assetRef: asset.assetRef, expectedSourceRevision: asset.sourceStateRevision } }, ctx);
    assert.equal(result.cover?.sha256, asset.sha256);
    assert.deepEqual(result.cover?.selectedFrom, { scopeRef: asset.scopeRef, collection: asset.collection, assetRef: asset.assetRef, stateRevision: asset.sourceStateRevision });
    assert.equal(f.app.projectOpen({ projectRef }, ctx).project.cover?.assetRef, result.cover?.assetRef);
  }
  assert.deepEqual(f.db.read.content.read(f.project.scope.scopeRef, narrativeRevision), before.narrative);
  assert.deepEqual(f.db.read.media.read(f.project.scope.scopeRef), before.media);
  assert.deepEqual(f.db.read.studio.read(f.project.scope.scopeRef), before.studio);
  assert.equal(f.app.library!.assetLibraryRead({ projectRef, collections: ['character', 'studio'] }, ctx).catalogVersion, before.catalog);
});
test('权限、来源范围、来源版本和真实文件检查不能被提交参数跳过', async t => {
  const f = await fixture(t), input = f.upload(), other = f.app.projectCreate({ name: '另一作品', idempotencyKey: 'other' }, ctx);
  const denied = { ...ctx, allowedProjectRefs: [other.project.projectRef] };
  assert.throws(() => f.app.projectCoverRead({ projectRef: input.projectRef }, denied), errorCode('FORBIDDEN'));
  await assert.rejects(f.app.projectCoverImport(input, { ...ctx, permissions: ['read'] }), errorCode('FORBIDDEN'));
  const saved = await f.app.projectCoverImport(input, ctx);
  await assert.rejects(f.app.projectCoverFileRead(input.projectRef, saved.cover!.assetRef, denied), errorCode('FORBIDDEN'));
  await assert.rejects(f.app.projectCoverImport(f.upload({ dataBase64: 'not base64' }), ctx), errorCode('INVALID_INPUT'));
  await assert.rejects(f.app.projectCoverImport(f.upload({ declaredMimeType: 'image/jpeg' }), ctx), errorCode('INVALID_INPUT'));
  const asset = (await f.seedImages())[0]!;
  assert.ok(asset.collection === 'character' || asset.collection === 'studio');
  const choice = { scopeRef: asset.scopeRef, collection: asset.collection, assetRef: asset.assetRef, expectedSourceRevision: asset.sourceStateRevision };
  await assert.rejects(f.app.projectCoverSet({ projectRef: other.project.projectRef, expectedCoverRevision: 'cover:empty', idempotencyKey: 'cross-project', cover: choice }, ctx), errorCode('INVALID_INPUT'));
  await assert.rejects(f.app.projectCoverSet({ projectRef: input.projectRef, expectedCoverRevision: saved.revision, idempotencyKey: 'stale-source', cover: { ...choice, expectedSourceRevision: 'wrong' } }, ctx), errorCode('REVISION_CONFLICT'));
  await rm(join(f.directory, 'media', asset.sha256.slice(0, 2), asset.sha256));
  await assert.rejects(f.app.projectCoverSet({ projectRef: input.projectRef, expectedCoverRevision: saved.revision, idempotencyKey: 'missing-file', cover: choice }, ctx));
  assert.equal(f.app.projectCoverRead({ projectRef: input.projectRef }, ctx).revision, saved.revision);
});
test('并发修改只提交一个封面，幂等冲突拒绝改用内容；文件准备后再次核对版本', async t => {
  const f = await fixture(t), firstInput = f.upload(), secondInput = f.upload();
  const attempts = await Promise.allSettled([f.app.projectCoverImport(firstInput, ctx), f.app.projectCoverImport(secondInput, ctx)]);
  assert.equal(attempts.filter(row => row.status === 'fulfilled').length, 1);
  const failed = attempts.find(row => row.status === 'rejected'); assert.ok(failed?.status === 'rejected' && errorCode('REVISION_CONFLICT')(failed.reason));
  const winner = attempts[0]!.status === 'fulfilled' ? firstInput : secondInput;
  await assert.rejects(f.app.projectCoverImport({ ...winner, source: { kind: 'client_generated' } }, ctx), errorCode('IDEMPOTENCY_CONFLICT'));
  const current = f.app.projectCoverRead({ projectRef: winner.projectRef }, ctx);
  let changed = false;
  const racing = createApplication({ persistence: f.db, system, mediaFiles: { ...f.files, async put(bytes, mimeType) {
    if (!changed) { changed = true; await f.app.projectCoverSet({ projectRef: winner.projectRef, expectedCoverRevision: current.revision, idempotencyKey: 'racing-clear', cover: null }, ctx); }
    return f.files.put(bytes, mimeType);
  } } });
  await assert.rejects(racing.projectCoverImport(f.upload(), ctx), errorCode('REVISION_CONFLICT'));
  assert.equal(f.app.projectCoverRead({ projectRef: winner.projectRef }, ctx).cover, null);
});
test('封面与幂等回执同事务提交；失败后重试不丢失原封面', async t => {
  const f = await fixture(t), first = await f.app.projectCoverImport(f.upload(), ctx), next = f.upload();
  const broken = createApplication({ system, mediaFiles: f.files, persistence: { ...f.db, transaction(work) {
    return f.db.transaction(tx => work({ ...tx, operations: { ...tx.operations, save() { throw new Error('injected receipt failure'); } } }));
  } } });
  await assert.rejects(broken.projectCoverImport(next, ctx), /injected receipt failure/);
  assert.equal(f.app.projectCoverRead({ projectRef: first.projectRef }, ctx).revision, first.revision);
  assert.equal((await f.app.projectCoverImport(next, ctx)).replayed, false);
});
test('HTTP 封面输入契约、权限与文件读取；不允许任意扩展参数', async t => {
  const f = await fixture(t), input = f.upload();
  const server = createServer({ application: f.app, instanceId: 'cover-http', credentials: [
    { token: 'writer', context: ctx }, { token: 'reader', context: { ...ctx, permissions: ['read'] } },
  ] });
  t.after(async () => { await server.close(); });
  const headers = { host: '127.0.0.1', authorization: 'Bearer writer' };
  const bad = await server.inject({ method: 'POST', url: '/api/projects/cover/import', headers, payload: { ...input, semanticApproved: true } });
  assert.equal(bad.statusCode, 400);
  const denied = await server.inject({ method: 'POST', url: '/api/projects/cover/import', headers: { ...headers, authorization: 'Bearer reader' }, payload: input });
  assert.equal(denied.statusCode, 403);
  const saved = await server.inject({ method: 'POST', url: '/api/projects/cover/import', headers, payload: input });
  assert.equal(saved.statusCode, 200); assert.ok(Value.Check(ProjectCoverWriteOutputSchema, saved.json()));
  const file = await server.inject({ method: 'GET', url: `/api/projects/${input.projectRef}/cover/${saved.json().cover.assetRef}`, headers });
  assert.equal(file.statusCode, 200); assert.equal(file.headers['content-type'], 'image/png'); assert.deepEqual(file.rawPayload, png);
  const mismatch = await server.inject({ method: 'GET', url: `/api/projects/${input.projectRef}/cover/other`, headers }); assert.equal(mismatch.statusCode, 404);
});
test('已有无封面作品升级迁移后原记录不变，封面允许独立保存', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-cover-migration-')), oldMigrations = join(directory, 'migrations');
  t.after(() => rm(directory, { recursive: true, force: true })); await mkdir(oldMigrations);
  for (const name of await readdir(migrationsDirectory)) if (name < '20261021000100') await cp(join(migrationsDirectory, name), join(oldMigrations, name));
  const databasePath = join(directory, 'old.sqlite');
  const old = createSqlitePersistence({ databasePath, migrationsDirectory: oldMigrations });
  // The previous schema cannot supply cover reads; seed the pre-migration project directly.
  old.close();
  const raw = new DatabaseSync(databasePath); raw.prepare('INSERT INTO projects(project_ref,name,created_at) VALUES(?,?,?)').run('project:old', '旧作品', '2026-10-20');
  raw.prepare('INSERT INTO branches(branch_ref,project_ref,scope_ref,revision) VALUES(?,?,?,?)').run('branch:old', 'project:old', 'scope:old', 'revision:old'); raw.close();
  const upgraded = createSqlitePersistence({ databasePath, migrationsDirectory });
  try {
    const current = createApplication({ persistence: upgraded, system, mediaFiles: createMediaFiles(join(directory, 'media')) });
    assert.deepEqual(current.projectOpen({ projectRef: 'project:old' }, ctx), { project: { projectRef: 'project:old', name: '旧作品', createdAt: '2026-10-20' }, scope: { projectRef: 'project:old', branchRef: 'branch:old', scopeRef: 'scope:old', revision: 'revision:old' } });
    assert.ok((await current.projectCoverImport({ projectRef: 'project:old', expectedCoverRevision: 'cover:empty', idempotencyKey: 'old-cover', dataBase64: png.toString('base64'), declaredMimeType: 'image/png', source: { kind: 'user_import' } }, ctx)).cover);
  } finally { upgraded.close(); }
});
