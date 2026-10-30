import type { ComfyClient } from '@narrativeos/core/ports';
import type { System } from '@narrativeos/core/ports';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence, backupDatabase, archiveDatabaseInfo, selectArchiveProject, importArchiveProject } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createRecycleFiles, createVideoFiles, loadOntology, loadStyleCatalog } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createCapabilities } from '@narrativeos/core/capabilities';
import { createServer } from '@narrativeos/server/http';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { RecycleStateSchema, RecyclePreviewOutputSchema, type RecycleTarget } from '@narrativeos/contracts/recycle';
const ctx: ExecutionContext = { clientId: 'workbuddy-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const source = { kind: 'ai' as const, note: '隔离测试，不提交生成。' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
const migrationsDirectory = resolve('packages/adapters/src/sqlite/migrations');
const code = (expected: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === expected;
async function fixture(t: { after(fn: () => Promise<void>): void }, clock: System = system, comfyOverrides: Partial<ComfyClient> = {}) {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-recycle-'));
  const options = { databasePath: join(root, 'data.sqlite'), migrationsDirectory };
  const db = createSqlitePersistence(options), files = createMediaFiles(join(root, 'media'));
  const app = createApplication({ persistence: db, system: clock, recycleFiles: createRecycleFiles({ media: join(root, 'media'), video: join(root, 'video'), references: join(root, 'references'), films: join(root, 'films') }), ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')), mediaFiles: files, styleCatalog: loadStyleCatalog(resolve('styles')),
    videoFiles: createVideoFiles(join(root, 'video')), getComfyUrl: async () => 'https://unused.example.test',
    comfy: { submit: async () => { throw new Error('Unexpected paid generation'); }, inspect: async () => ({ status: 'running' }), reconcile: async () => undefined, collect: async () => { throw new Error('Unexpected collection'); }, ...comfyOverrides } });
  t.after(async () => { db.close(); await rm(root, { recursive: true, force: true }); });
  const project = app.projectCreate({ name: '回收站隔离作品', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'seed', summary: '测试正文', operations: [
    { action: 'entity_create', localRef: 'new:character', payload: { entityType: 'Character', data: { name: '小陈' } } },
    { action: 'entity_create', localRef: 'new:location', payload: { entityType: 'Location', data: { name: '厨房' } } },
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '归还钥匙', locationRef: 'new:location', characterRefs: ['new:character'], blocks: [{ blockRef: 'new:block', kind: 'action', text: '小陈放下钥匙。', characterRefs: ['new:character'] }] } } },
  ] }, ctx);
  const ref = (local: string) => saved.created.find(row => row.localRef === `new:${local}`)!.ref;
  const scene = app.contentRead({ scopeRef, entityRef: ref('scene') }, ctx).entities[0]!;
  const blockRef = scene.payload.entityType === 'Scene' ? scene.payload.data.blocks![0]!.blockRef : '';
  const shot = app.production!.shotSave({ scopeRef, expectedProductionRevision: 'production:empty', idempotencyKey: 'shot', sceneRef: ref('scene'), blockRefs: [blockRef], title: '放下钥匙', action: '放下钥匙。', camera: '固定中景', durationSeconds: 3, characterRefs: [ref('character')], visualSubjectRefs: [], source }, ctx);
  const prompt = app.production!.videoPromptSave({ scopeRef, expectedProductionRevision: shot.revision, idempotencyKey: 'prompt', shotRef: shot.ref, positive: '放下钥匙后收手。', source }, ctx);
  const workflow = app.production!.workflowRegister({ scopeRef, expectedProductionRevision: prompt.revision, idempotencyKey: 'workflow', name: '测试原图', fileName: 'test-api.json',
    apiJson: JSON.stringify({ '1': { class_type: 'Text', inputs: { text: ref('character') } }, '2': { class_type: 'VideoOutput', inputs: { value: ['1', 0] } }, '3': { class_type: 'Seconds', inputs: { value: 3 } } }),
    promptPort: { nodeId: '1', inputName: 'text' }, durationControl: { port: { nodeId: '3', inputName: 'value' }, unit: 'seconds', minimum: 1, maximum: 15, integer: true }, imageSlots: [], outputNodeId: '2', source: { kind: 'user', note: '固定测试夹具 API 文件' } }, ctx);
  const plan = app.production!.videoPlanSave({ scopeRef, expectedProductionRevision: workflow.revision, idempotencyKey: 'plan', shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 3, generationMode: 'independent' }, ctx);
  const preview = (targets: RecycleTarget[]) => app.recycle.preview({ scopeRef, targets }, ctx);
  const remove = (targets: RecycleTarget[], includeDependents = true) => {
    const read = preview(targets);
    return app.recycle.delete({ scopeRef, targets, expectedCatalogVersion: read.catalogVersion, includeDependents, reason: '用户删除测试内容', idempotencyKey: system.newRef('delete') }, ctx);
  };
  const restore = (trashRef: string) => app.recycle.restore({ scopeRef, trashRef, expectedCatalogVersion: app.recycle.catalogRead({ scopeRef }, ctx).catalogVersion, idempotencyKey: system.newRef('restore') }, ctx);
  return { root, options, db, app, files, project, scopeRef, ref, shot, prompt, workflow, plan, preview, remove, restore };
}
test('删除场次预览准确关联分镜与提示词，显式选择后原子移动并保留历史', async t => {
  const f = await fixture(t), targets: RecycleTarget[] = [{ kind: 'entity', ref: f.ref('scene') }];
  const checked = f.preview(targets); assert.ok(Value.Check(RecyclePreviewOutputSchema, checked)); assert.equal(checked.requiresDependents, true);
  assert.ok(checked.affected.some(row => row.kind === 'shot')); assert.ok(checked.affected.some(row => row.kind === 'video_prompt'));
  assert.throws(() => f.remove(targets, false), code('INVALID_INPUT')); assert.equal(f.app.contentRead({ scopeRef: f.scopeRef }, ctx).entities.length, 3);
  const deleted = f.remove(targets); assert.equal(f.app.contentRead({ scopeRef: f.scopeRef }, ctx).entities.length, 2);
  assert.equal(f.app.production!.productionRead({ scopeRef: f.scopeRef }, ctx).shots.length, 0);
  assert.equal(f.app.production!.productionRead({ scopeRef: f.scopeRef }, ctx).prompts.length, 0);
  assert.equal(f.app.recycle.read({}, ctx).entries[0]!.trashRef, deleted.trashRef);
  assert.ok(Value.Check(RecycleStateSchema, f.db.read.recycle.read(f.scopeRef)));
  assert.equal(f.db.read.content.read(f.scopeRef, f.project.scope.revision)!.entities.length, 0);
  await f.restore(deleted.trashRef); assert.equal(f.app.contentRead({ scopeRef: f.scopeRef }, ctx).entities.length, 3);
  assert.equal(f.app.production!.productionRead({ scopeRef: f.scopeRef }, ctx).shots[0]!.shotRef, f.shot.ref);
  assert.equal(f.app.recycle.read({}, ctx).entries.length, 0); assert.equal(f.app.recycle.read({ status: 'restored' }, ctx).entries.length, 1);
});
test('恢复合并原记录，保留删除后的人物编辑与新增内容；同一幂等请求可安全重放', async t => {
  const f = await fixture(t), targets: RecycleTarget[] = [{ kind: 'shot', ref: f.shot.ref }];
  const before = f.preview(targets), request = { scopeRef: f.scopeRef, targets, expectedCatalogVersion: before.catalogVersion, includeDependents: true, reason: '删除分镜', idempotencyKey: 'same-delete' };
  const deleted = f.app.recycle.delete(request, ctx); assert.deepEqual(f.app.recycle.delete(request, ctx), { ...deleted, replayed: true });
  assert.throws(() => f.app.recycle.delete({ ...request, reason: '另一内容' }, ctx), code('IDEMPOTENCY_CONFLICT'));
  const opened = f.app.projectOpen({ projectRef: f.project.project.projectRef }, ctx);
  await f.app.changesCommit({ scopeRef: f.scopeRef, expectedRevision: opened.scope.revision, idempotencyKey: 'later', summary: '后来编辑', operations: [
    { action: 'entity_update', entityRef: f.ref('character'), changes: { entityType: 'Character', data: { name: '后来改名的小陈' } } },
    { action: 'entity_create', localRef: 'new:newperson', payload: { entityType: 'Character', data: { name: '新增人物' } } },
  ] }, ctx);
  const restoreRequest = { scopeRef: f.scopeRef, trashRef: deleted.trashRef, expectedCatalogVersion: f.app.recycle.catalogRead({ scopeRef: f.scopeRef }, ctx).catalogVersion, idempotencyKey: 'same-restore' };
  const restored = await f.app.recycle.restore(restoreRequest, ctx);
  assert.deepEqual(await f.app.recycle.restore(restoreRequest, ctx), { ...restored, replayed: true });
  const names = f.app.contentRead({ scopeRef: f.scopeRef }, ctx).entities.filter(row => row.payload.entityType === 'Character').map(row => 'name' in row.payload.data ? row.payload.data.name : '');
  assert.deepEqual(new Set(names), new Set(['后来改名的小陈', '新增人物']));
});
test('删除前版本变化、分页失效、只读与跨作品权限均由共享服务拒绝', async t => {
  const f = await fixture(t), targets: RecycleTarget[] = [{ kind: 'shot', ref: f.shot.ref }], old = f.preview(targets);
  f.app.production!.videoPromptSave({ scopeRef: f.scopeRef, expectedProductionRevision: f.app.production!.productionRead({ scopeRef: f.scopeRef }, ctx).revision, idempotencyKey: 'newprompt', shotRef: f.shot.ref, positive: '新版', source }, ctx);
  assert.throws(() => f.app.recycle.delete({ scopeRef: f.scopeRef, targets, expectedCatalogVersion: old.catalogVersion, includeDependents: true, reason: '旧预览', idempotencyKey: 'stale' }, ctx), code('REVISION_CONFLICT'));
  assert.throws(() => f.app.recycle.catalogRead({ scopeRef: f.scopeRef, catalogVersion: old.catalogVersion }, ctx), code('REVISION_CONFLICT'));
  assert.throws(() => f.app.recycle.catalogRead({ scopeRef: f.scopeRef, after: 'bad' }, ctx), code('INVALID_INPUT'));
  assert.throws(() => f.app.recycle.preview({ scopeRef: f.scopeRef, targets }, { ...ctx, allowedProjectRefs: [] }), code('FORBIDDEN'));
  assert.throws(() => f.app.recycle.delete({ scopeRef: f.scopeRef, targets, expectedCatalogVersion: old.catalogVersion, includeDependents: true, reason: '只读', idempotencyKey: 'readonly' }, { ...ctx, permissions: ['read'] }), code('FORBIDDEN'));
  f.remove(targets); assert.equal(f.app.recycle.read({}, { ...ctx, allowedProjectRefs: [] }).entries.length, 0);
});
test('未完成和提交未知的任务阻止相关内容删除，失败记录允许回收', async t => {
  const f = await fixture(t);
  for (const status of ['queued', 'submitting', 'running', 'reconciling', 'collecting', 'failed'] as const) {
    f.db.transaction(tx => { const state = tx.production.read(f.scopeRef)!; const previous = state.revision;
      state.jobs = [{ jobRef: 'testjob', planRef: f.plan.ref, planVersion: 1, providerUrl: 'https://unused.example.test', status, stage: '隔离测试状态', createdAt: system.now(), updatedAt: system.now() }];
      state.revision = system.newRef('test'); tx.production.save(state, previous); });
    const checked = f.preview([{ kind: 'video', ref: 'testjob' }]); assert.equal(checked.blockers.length, status === 'failed' ? 0 : 1);
    if (status !== 'failed') assert.throws(() => f.remove([{ kind: 'video', ref: 'testjob' }]), code('INVALID_INPUT'));
  }
  const deleted = f.remove([{ kind: 'video', ref: 'testjob' }]); assert.equal(f.db.read.production.read(f.scopeRef)!.jobs.length, 0);
  await f.restore(deleted.trashRef); assert.equal(f.db.read.production.read(f.scopeRef)!.jobs[0]!.status, 'failed');
});
test('删除图片候选时关联采用一并回收，原图与采用记录可恢复', async t => {
  const f = await fixture(t), media = f.app.media!;
  const look = media.lookSave({ scopeRef: f.scopeRef, expectedMediaRevision: 'media:empty', idempotencyKey: 'look', characterRef: f.ref('character'), name: '日常造型', description: '白衣', source }, ctx);
  const need = media.requirementSave({ scopeRef: f.scopeRef, expectedMediaRevision: look.revision, idempotencyKey: 'need', lookRef: look.ref, purpose: 'full_body', brief: '全身', source }, ctx);
  const imported = await media.assetImport({ scopeRef: f.scopeRef, expectedMediaRevision: need.revision, idempotencyKey: 'image', requirementRef: need.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } }, ctx);
  media.assetAdopt({ scopeRef: f.scopeRef, expectedMediaRevision: imported.revision, idempotencyKey: 'adopt', requirementRef: need.ref, candidateRef: imported.ref }, ctx);
  const original = f.db.read.media.read(f.scopeRef)!, hash = original.assets[0]!.sha256;
  const deleted = f.remove([{ kind: 'character_image', ref: imported.ref }], false);
  assert.equal(f.db.read.media.read(f.scopeRef)!.candidates.length, 0); assert.equal(f.db.read.media.read(f.scopeRef)!.adoptions.length, 0);
  assert.deepEqual(await f.files.read(hash), png); await f.restore(deleted.trashRef);
  assert.deepEqual(f.db.read.media.read(f.scopeRef)!.candidates, original.candidates); assert.deepEqual(f.db.read.media.read(f.scopeRef)!.adoptions, original.adoptions);
});
test('先恢复依赖；同一引用已被其他入口恢复时不覆盖当前内容', async t => {
  const f = await fixture(t), shot = f.remove([{ kind: 'shot', ref: f.shot.ref }]);
  const scene = f.remove([{ kind: 'entity', ref: f.ref('scene') }]);
  await assert.rejects(f.restore(shot.trashRef), code('INVALID_INPUT'));
  await f.restore(scene.trashRef); await f.restore(shot.trashRef);
  const second = f.remove([{ kind: 'shot', ref: f.shot.ref }]);
  // Simulate a competing restore through another entry point; never overwrite it.
  f.db.transaction(tx => { const state = tx.production.read(f.scopeRef)!; const before = state.revision;
    state.shots.push(...tx.recycle.read(f.scopeRef)!.entries.find(row => row.trashRef === second.trashRef)!.body.production!.shots);
    state.revision = system.newRef('test'); tx.production.save(state, before); });
  await assert.rejects(f.restore(second.trashRef), code('INVALID_INPUT'));
  assert.equal(f.app.recycle.read({}, ctx).entries.length, 1);
});
test('整部作品移入回收站后各入口不可写，恢复作品后保留原数据和独立回收记录', async t => {
  const f = await fixture(t), shot = f.remove([{ kind: 'shot', ref: f.shot.ref }]);
  const deleted = f.remove([{ kind: 'project', ref: f.project.project.projectRef }]);
  assert.equal(f.app.projectList({}, ctx).projects.length, 0);
  assert.throws(() => f.app.projectOpen({ projectRef: f.project.project.projectRef }, ctx), code('NOT_FOUND'));
  assert.throws(() => f.app.contentRead({ scopeRef: f.scopeRef }, ctx), code('NOT_FOUND'));
  assert.equal(f.app.recycle.read({}, ctx).entries.length, 2); await assert.rejects(f.restore(shot.trashRef), code('INVALID_INPUT'));
  await f.restore(deleted.trashRef); assert.equal(f.app.projectList({}, ctx).projects.length, 1); await f.restore(shot.trashRef);
});
test('事务中后续持久化失败会回滚正文、图谱和制作记录', async t => {
  const f = await fixture(t), originalTransaction = f.db.transaction.bind(f.db), revision = f.app.projectOpen({ projectRef: f.project.project.projectRef }, ctx).scope.revision;
  f.db.transaction = work => originalTransaction(tx => work({ ...tx, recycle: { ...tx.recycle, save() { throw new Error('injected disk failure'); } } }));
  assert.throws(() => f.remove([{ kind: 'entity', ref: f.ref('scene') }]), /injected/);
  f.db.transaction = originalTransaction;
  assert.equal(f.app.projectOpen({ projectRef: f.project.project.projectRef }, ctx).scope.revision, revision);
  assert.equal(f.db.read.production.read(f.scopeRef)!.shots.length, 1); assert.equal(f.app.recycle.read({}, ctx).entries.length, 0);
});
test('HTTP 与 MCP 共用权限和业务契约；读取摘要不泄露正文，删除带破坏性声明', async t => {
  const f = await fixture(t), caps = createCapabilities(f.app), scopeRef = f.scopeRef;
  const server = createServer({ application: f.app, instanceId: 'recycle-test', credentials: [{ token: 'isolation-token', context: ctx }] }); t.after(() => server.close());
  const cap = caps.find(row => row.name === 'content_delete')!; assert.equal(cap.destructive, true);
  const payload = { scopeRef, targets: [{ kind: 'shot', ref: f.shot.ref }] };
  assert.equal((await server.inject({ method: 'POST', url: '/api/recycle/preview', payload })).statusCode, 401);
  const checked = await server.inject({ method: 'POST', url: '/api/recycle/preview', headers: { authorization: 'Bearer isolation-token' }, payload });
  assert.equal(checked.statusCode, 200);
  const deleted = await cap.invoke({ ...payload, expectedCatalogVersion: checked.json().catalogVersion, includeDependents: true, reason: '客户端删除', idempotencyKey: 'mcp-delete' }, ctx);
  const read = await server.inject({ method: 'POST', url: '/api/recycle/read', headers: { authorization: 'Bearer isolation-token' }, payload: {} });
  assert.equal(read.json().entries[0].trashRef, deleted.trashRef); assert.ok(!JSON.stringify(read.json()).includes('放下钥匙后收手'));
  await assert.rejects(cap.invoke({ ...payload, passed: true }, ctx), code('INVALID_INPUT'));
});
test('回收站随单作品备份迁移，保留原逻辑引用', async t => {
  const f = await fixture(t), deleted = f.remove([{ kind: 'shot', ref: f.shot.ref }]);
  const backup = join(f.root, 'backup.sqlite'); await backupDatabase(f.options.databasePath, backup); selectArchiveProject(backup, f.project.project.projectRef);
  assert.equal(archiveDatabaseInfo(backup).projects.length, 1);
  const targetPath = join(f.root, 'import.sqlite'), target = createSqlitePersistence({ databasePath: targetPath, migrationsDirectory }); target.close();
  importArchiveProject(backup, targetPath); const restoredDb = createSqlitePersistence({ databasePath: targetPath, migrationsDirectory });
  try { assert.equal(restoredDb.read.recycle.read(f.scopeRef)!.entries[0]!.trashRef, deleted.trashRef); }
  finally { restoredDb.close(); }
});
test('恢复媒体须实际校验原文件；被删视频的文件也进入作品备份依赖', async t => {
  const f = await fixture(t), videoFiles = createVideoFiles(join(f.root, 'video'));
  const bytes = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from('ftypisom0000')]), stored = await videoFiles.put(bytes);
  f.db.transaction(tx => { const state = tx.production.read(f.scopeRef)!, revision = state.revision;
    state.jobs.push({ jobRef: 'stored-video', planRef: f.plan.ref, planVersion: 1, providerUrl: 'https://unused.example.test', status: 'succeeded', stage: '已保存', output: { ...stored, assetRef: 'video-asset', createdAt: system.now() }, createdAt: system.now(), updatedAt: system.now() });
    state.revision = system.newRef('test'); tx.production.save(state, revision); });
  const deleted = f.remove([{ kind: 'video', ref: 'stored-video' }]);
  const backup = join(f.root, 'deleted-video.sqlite'); await backupDatabase(f.options.databasePath, backup); selectArchiveProject(backup, f.project.project.projectRef);
  assert.ok(archiveDatabaseInfo(backup).hashes.has(stored.sha256));
  const path = join(f.root, 'video', stored.sha256.slice(0, 2), stored.sha256); await writeFile(path, Buffer.alloc(bytes.length));
  await assert.rejects(f.restore(deleted.trashRef), code('INVALID_INPUT')); assert.equal(f.db.read.production.read(f.scopeRef)!.jobs.length, 0);
  await writeFile(path, bytes); await f.restore(deleted.trashRef); assert.equal(f.app.production!.productionRead({ scopeRef: f.scopeRef }, ctx).jobs[0]!.jobRef, 'stored-video');
});
test('全局工作流及个人风格可回收恢复，保留冻结副本与后来选择的默认项', async t => {
  const f = await fixture(t), library = f.app.production!.globalWorkflows;
  const published = library.publish({ scopeRef: f.scopeRef, workflowRef: f.workflow.ref, expectedWorkflowVersion: 1, expectedLibraryRevision: 'workflows:empty', idempotencyKey: 'publish', setDefault: true }, ctx);
  const style = await f.app.styles.save({ expectedLibraryRevision: 'styles:empty', idempotencyKey: 'style', definition: { kind: 'visual', name: '测试个人风格', category: '原创', summary: '测试', tags: [], useCases: '测试场面', sections: { visual: '自然柔和光线', example: '静态厨房空间', avoid: '不可见动作' } } }, ctx);
  const targets: RecycleTarget[] = [{ kind: 'global_workflow', ref: published.ref }, { kind: 'personal_style', ref: style.styleRef }];
  const checked = f.app.recycle.preview({ scopeRef: 'instance', targets }, ctx);
  const deleted = f.app.recycle.delete({ scopeRef: 'instance', targets, expectedCatalogVersion: checked.catalogVersion, includeDependents: false, reason: '清理个人库', idempotencyKey: 'global-delete' }, ctx);
  assert.equal(library.read({}, ctx).workflows.length, 0); assert.equal(f.app.styles.list({ view: 'mine' }, ctx).total, 0);
  assert.equal(f.app.production!.productionRead({ scopeRef: f.scopeRef }, ctx).plans.length, 1);
  assert.throws(() => f.app.recycle.catalogRead({ scopeRef: 'instance' }, { ...ctx, allowedProjectRefs: [f.project.project.projectRef] }), code('FORBIDDEN'));
  const later = library.publish({ scopeRef: f.scopeRef, workflowRef: f.workflow.ref, expectedWorkflowVersion: 1, expectedLibraryRevision: library.read({}, ctx).revision, idempotencyKey: 'later-default', setDefault: true }, ctx);
  await f.app.recycle.restore({ scopeRef: 'instance', trashRef: deleted.trashRef, expectedCatalogVersion: f.app.recycle.catalogRead({ scopeRef: 'instance' }, ctx).catalogVersion, idempotencyKey: 'global-restore' }, ctx);
  assert.equal(library.read({}, ctx).defaultWorkflowRef, later.ref); assert.equal(f.app.styles.list({ view: 'mine' }, ctx).total, 1);
});
test('外部工作流文本不扩大删除关联；回收中的实体不能经旧稿恢复绕过', async t => {
  const f = await fixture(t), before = f.app.projectOpen({ projectRef: f.project.project.projectRef }, ctx).scope.revision;
  const checked = f.preview([{ kind: 'entity', ref: f.ref('character') }]);
  assert.ok(!checked.affected.some(row => row.kind === 'workflow'), '工作流任意输入中的同名字符串不是引用');
  f.remove([{ kind: 'entity', ref: f.ref('character') }]);
  const current = f.app.projectOpen({ projectRef: f.project.project.projectRef }, ctx).scope.revision;
  await assert.rejects(f.app.changesCommit({ scopeRef: f.scopeRef, expectedRevision: current, idempotencyKey: 'old-restore', summary: '旧稿恢复', operations: [{ action: 'restore_revision', revision: before }] }, ctx), code('INVALID_INPUT'));
});
test('新集内场次占用原位置时，恢复冲突不会覆盖新场次或部分恢复分镜', async t => {
  const f = await fixture(t), opened = f.app.projectOpen({ projectRef: f.project.project.projectRef }, ctx);
  const episode = await f.app.changesCommit({ scopeRef: f.scopeRef, expectedRevision: opened.scope.revision, idempotencyKey: 'episode', summary: '分集', operations: [
    { action: 'entity_create', localRef: 'new:episode', payload: { entityType: 'Episode', data: { number: 1, title: '第一集' } } },
    { action: 'entity_update', entityRef: f.ref('scene'), changes: { entityType: 'Scene', data: { episodeRef: 'new:episode', orderInEpisode: 1 } } },
  ] }, ctx);
  const episodeRef = episode.created.find(row => row.localRef === 'new:episode')!.ref, deleted = f.remove([{ kind: 'entity', ref: f.ref('scene') }]);
  const current = f.app.projectOpen({ projectRef: f.project.project.projectRef }, ctx).scope.revision;
  await f.app.changesCommit({ scopeRef: f.scopeRef, expectedRevision: current, idempotencyKey: 'replacement', summary: '新场次', operations: [{ action: 'entity_create', localRef: 'new:replacement', payload: { entityType: 'Scene', data: { title: '新的第一场', episodeRef, orderInEpisode: 1 } } }] }, ctx);
  await assert.rejects(f.restore(deleted.trashRef), code('INVALID_INPUT'));
  assert.equal(f.app.production!.productionRead({ scopeRef: f.scopeRef }, ctx).shots.length, 0);
  assert.ok(f.app.contentRead({ scopeRef: f.scopeRef }, ctx).entities.some(row => row.payload.entityType === 'Scene' && row.payload.data.title === '新的第一场'));
});
test('恢复采用历史保持原顺序，不能覆盖删除后新做的采用，即使时间戳完全相同', async t => {
  const f = await fixture(t, { ...system, now: () => '2026-10-30T00:00:00.000Z' }), media = f.app.media!;
  const read = () => media.mediaRead({ scopeRef: f.scopeRef, characterRef: f.ref('character') }, ctx);
  const look = media.lookSave({ scopeRef: f.scopeRef, expectedMediaRevision: 'media:empty', idempotencyKey: 'look', characterRef: f.ref('character'), name: '同一造型', description: '白衣', source }, ctx);
  const need = media.requirementSave({ scopeRef: f.scopeRef, expectedMediaRevision: look.revision, idempotencyKey: 'need', lookRef: look.ref, purpose: 'full_body', brief: '全身', source }, ctx);
  const importImage = (idempotencyKey: string) => media.assetImport({ scopeRef: f.scopeRef, expectedMediaRevision: read().revision, idempotencyKey, requirementRef: need.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } }, ctx);
  const first = await importImage('image-a'), second = await importImage('image-b');
  const adopt = (candidateRef: string, idempotencyKey: string) => media.assetAdopt({ scopeRef: f.scopeRef, expectedMediaRevision: read().revision, idempotencyKey, requirementRef: need.ref, candidateRef }, ctx);
  adopt(first.ref, 'adopt-a'); adopt(second.ref, 'adopt-b');
  const deleted = f.remove([{ kind: 'character_image', ref: second.ref }], false);
  assert.equal(read().adoptions.length, 0, '删除当前采用不自动回退为此前另一张图');
  adopt(first.ref, 'new-adopt-a');
  await f.restore(deleted.trashRef);
  assert.equal(read().adoptions[0]!.candidateRef, first.ref, '删除后新做的采用仍然生效');
  assert.equal(f.db.read.media.read(f.scopeRef)!.adoptions.length, 3, '三条历史按原序保留');
});
test('活动导出阻止删除剪辑或整部作品；外部作品的固定 IP 引用也必须先处理', async t => {
  const f = await fixture(t), production = f.app.production!;
  const sequence = production.sequenceSave({ scopeRef: f.scopeRef, expectedProductionRevision: f.plan.revision, idempotencyKey: 'sequence', title: '黑场测试', entries: [{ kind: 'black', durationSeconds: 3 }], soundCues: [], source }, ctx);
  f.db.transaction(tx => { const state = tx.production.read(f.scopeRef)!, revision = state.revision;
    state.filmExports = [{ exportRef: 'active-film', sequenceRef: sequence.ref, sequenceVersion: 1, sequenceFingerprint: 'test', title: '测试导出', status: 'rendering', progress: 0, stage: '隔离状态',
      spec: { title: '黑场', settings: { width: 256, height: 256, fps: 24, fit: 'contain' }, entries: [{ entryRef: 'black', kind: 'black', durationSeconds: 3 }], audioFiles: [] }, createdAt: system.now(), updatedAt: system.now(), clientId: ctx.clientId }];
    state.revision = system.newRef('test'); tx.production.save(state, revision); });
  assert.ok(f.preview([{ kind: 'sequence', ref: sequence.ref }]).blockers.length);
  assert.throws(() => f.remove([{ kind: 'project', ref: f.project.project.projectRef }]), code('INVALID_INPUT'));
  f.db.transaction(tx => { const state = tx.production.read(f.scopeRef)!, revision = state.revision; state.filmExports![0]!.status = 'cancelled'; state.revision = system.newRef('test'); tx.production.save(state, revision); });
  const current = f.app.projectOpen({ projectRef: f.project.project.projectRef }, ctx).scope.revision;
  const ip = await f.app.changesCommit({ scopeRef: f.scopeRef, expectedRevision: current, idempotencyKey: 'ip', summary: '设定', operations: [{ action: 'entity_create', localRef: 'new:bible', payload: { entityType: 'IPBible', data: { title: '共享设定' } } }] }, ctx);
  const consumer = f.app.projectCreate({ name: '引用方测试作品', idempotencyKey: 'consumer' }, ctx);
  await f.app.changesCommit({ scopeRef: consumer.scope.scopeRef, expectedRevision: consumer.scope.revision, idempotencyKey: 'link', summary: '固定引用', operations: [{ action: 'entity_create', localRef: 'new:shared', payload: { entityType: 'IPBible', data: { title: '引用设定', sharedBible: { scopeRef: f.scopeRef, revision: ip.revision, entityRef: ip.created[0]!.ref } } } }] }, ctx);
  const checked = f.preview([{ kind: 'project', ref: f.project.project.projectRef }]); assert.ok(checked.blockers.some(row => row.message.includes('IP')));
  assert.throws(() => f.remove([{ kind: 'project', ref: f.project.project.projectRef }]), code('INVALID_INPUT'));
});

test('取消不可达任务只请求一次；结束本地跟踪独立校验任务版本、权限与幂等，并可删除和恢复', async t => {
  const f = await fixture(t), now = system.now(), production = f.app.production!;
  function setJobs(status: 'running' | 'submitting' | 'collecting' = 'running') {
    f.db.transaction(tx => { const s = structuredClone(tx.production.read(f.scopeRef)!); const prior = s.revision; s.revision = system.newRef('rev');
      s.jobs = [{ jobRef: 'offline-job', planRef: f.plan.ref, planVersion: 1, providerUrl: 'https://offline.example.test', providerPromptId: 'remote-job', status, stage: '离线', createdAt: now, updatedAt: now }]; tx.production.save(s, prior); });
  }
  setJobs(); const read = () => f.db.read.production.read(f.scopeRef)!;
  const task = () => { const row = f.app.taskRead({ query: 'offline-job' }, ctx).tasks[0]!; assert.equal(row.kind, 'video'); if (row.kind !== 'video') throw new Error('video task expected'); return row; };
  const request = () => ({ scopeRef: f.scopeRef, jobRef: 'offline-job', expectedJobVersion: task().jobControlVersion, idempotencyKey: system.newRef('close'), reason: '云机已关，清理旧分镜。' });
  assert.equal(task().canClose, false); assert.throws(() => production.videoJobClose(request(), ctx), code('INVALID_INPUT'));
  const cancellation = { scopeRef: f.scopeRef, jobRef: 'offline-job', expectedProductionRevision: read().revision, idempotencyKey: 'first-cancel' };
  production.videoJobCancel(cancellation, ctx); await production.advanceJob(f.scopeRef, 'offline-job');
  const requested = read().jobs[0]!.cancelRequestedAt, attempted = read().jobs[0]!.cancelAttemptedAt, revision = read().revision;
  production.videoJobCancel({ ...cancellation, idempotencyKey: 'repeat-cancel' }, ctx);
  assert.equal(read().revision, revision); assert.equal(read().jobs[0]!.cancelRequestedAt, requested); assert.equal(read().jobs[0]!.cancelAttemptedAt, attempted);
  assert.equal(task().canCancel, false); assert.equal(task().canClose, true);
  const close = request();
  assert.throws(() => production.videoJobClose(close, { ...ctx, permissions: ['read'] }), code('FORBIDDEN'));
  assert.throws(() => production.videoJobClose(close, { ...ctx, allowedProjectRefs: [] }), code('FORBIDDEN'));
  assert.throws(() => production.videoJobClose({ ...close, reason: '   ' }, ctx), code('INVALID_INPUT'));
  // A changed remote identity invalidates the decision; stage-only polling and unrelated revisions do not.
  f.db.transaction(tx => { const s = structuredClone(read()), prior = s.revision; s.revision = system.newRef('rev'); s.jobs[0]!.providerPromptId = 'different-remote'; tx.production.save(s, prior); });
  assert.throws(() => production.videoJobClose(close, ctx), code('REVISION_CONFLICT'));
  const current = request();
  f.db.transaction(tx => { const s = structuredClone(read()), prior = s.revision; s.revision = system.newRef('rev'); s.jobs[0]!.stage = '继续核对'; s.jobs[0]!.updatedAt = system.now();
    const unrelated = { ...s.jobs[0]!, jobRef: 'unrelated-job', planRef: 'unrelated-plan' }; delete unrelated.cancelRequestedAt; delete unrelated.cancelAttemptedAt; s.jobs.push(unrelated); tx.production.save(s, prior); });
  const closed = production.videoJobClose(current, ctx); assert.equal(read().jobs[0]!.status, 'cancelled'); assert.equal(task().canRetry, false);
  assert.equal(read().jobs[0]!.localClosure?.remoteStatus, 'unconfirmed'); assert.equal(read().jobs[0]!.providerPromptId, 'different-remote');
  assert.deepEqual(production.videoJobClose(current, ctx), { ...closed, replayed: true });
  assert.throws(() => production.videoJobClose({ ...current, reason: '不同原因' }, ctx), code('IDEMPOTENCY_CONFLICT'));
  await assert.rejects(production.videoJobRetry({ scopeRef: f.scopeRef, jobRef: 'offline-job', expectedProductionRevision: read().revision, idempotencyKey: 'no-automatic-retry' }, ctx), code('INVALID_INPUT'));
  const preview = f.preview([{ kind: 'shot', ref: f.shot.ref }]); assert.equal(preview.blockers.length, 0, '其他无关运行任务不阻止删除');
  const deleted = f.remove([{ kind: 'shot', ref: f.shot.ref }]); assert.deepEqual(read().jobs.map(j => j.jobRef), ['unrelated-job']);
  assert.deepEqual(production.videoJobClose(current, ctx), { ...closed, replayed: true }, '删除后仍能核对原请求');
  await f.restore(deleted.trashRef); assert.equal(read().jobs.find(j => j.jobRef === 'offline-job')!.localClosure?.reason, current.reason);
  assert.equal(production.pendingJobs().some(j => j.jobRef === 'offline-job'), false, '恢复不会复活旧任务');
  for (const status of ['submitting', 'collecting'] as const) {
    setJobs(status); production.videoJobCancel({ scopeRef: f.scopeRef, jobRef: 'offline-job', expectedProductionRevision: read().revision, idempotencyKey: `cancel-${status}` }, ctx);
    assert.equal(task().canClose, false); assert.throws(() => production.videoJobClose(request(), ctx), code('INVALID_INPUT'));
  }
});

test('迟到云端完成响应不能覆盖本地终态，也不能复活已回收的任务；HTTP 与 MCP 共用结束入口', async t => {
  let release!: (value: Awaited<ReturnType<ComfyClient['inspect']>>) => void, releaseBeforeDelete!: typeof release;
  const result = new Promise<Awaited<ReturnType<ComfyClient['inspect']>>>(resolve => { release = resolve; });
  const beforeDelete = new Promise<Awaited<ReturnType<ComfyClient['inspect']>>>(resolve => { releaseBeforeDelete = resolve; });
  const f = await fixture(t, system, { inspect: ({ promptId }) => promptId === 'remote-before-delete' ? beforeDelete : result }), production = f.app.production!, now = system.now();
  f.db.transaction(tx => { const s = structuredClone(tx.production.read(f.scopeRef)!); const prior = s.revision; s.revision = 'pending-cloud';
    s.jobs = [{ jobRef: 'late-job', planRef: f.plan.ref, planVersion: 1, providerUrl: 'https://offline.example.test', providerPromptId: 'remote', status: 'running', cancelRequestedAt: now, cancelAttemptedAt: now, stage: '核对', createdAt: now, updatedAt: now }]; s.jobs.push({ ...s.jobs[0]!, jobRef: 'late-before-delete', providerPromptId: 'remote-before-delete' }); tx.production.save(s, prior); });
  const worker = production.advanceJob(f.scopeRef, 'late-job'), workerBeforeDelete = production.advanceJob(f.scopeRef, 'late-before-delete');
  const task = f.app.taskRead({ query: 'late-job' }, ctx).tasks[0]!; if (task.kind !== 'video') throw new Error('video task expected');
  const server = createServer({ application: f.app, instanceId: 'close-isolation', credentials: [{ token: 'isolation-token', context: ctx }] }); t.after(() => server.close());
  const input = { scopeRef: f.scopeRef, jobRef: 'late-job', expectedJobVersion: task.jobControlVersion, reason: '关闭云机后清理旧任务。', idempotencyKey: 'close-via-http' };
  assert.ok(createCapabilities(f.app).some(cap => cap.name === 'video_job_close'));
  assert.equal((await server.inject({ method: 'POST', url: '/api/production/job/close', payload: input })).statusCode, 401);
  const response = await server.inject({ method: 'POST', url: '/api/production/job/close', headers: { authorization: 'Bearer isolation-token' }, payload: input }); assert.equal(response.statusCode, 200);
  const other = f.app.taskRead({ query: 'late-before-delete' }, ctx).tasks[0]!; if (other.kind !== 'video') throw new Error('video task expected');
  production.videoJobClose({ ...input, jobRef: other.taskRef, expectedJobVersion: other.jobControlVersion, idempotencyKey: 'close-before-delete' }, ctx);
  releaseBeforeDelete({ status: 'complete', filename: 'terminal-late.mp4', subfolder: '', type: 'output' }); await workerBeforeDelete;
  const terminal = f.db.read.production.read(f.scopeRef)!.jobs.find(j => j.jobRef === 'late-before-delete')!; assert.equal(terminal.status, 'cancelled'); assert.equal(terminal.remoteOutput, undefined);
  const deleted = f.remove([{ kind: 'shot', ref: f.shot.ref }]);
  release({ status: 'complete', filename: 'late.mp4', subfolder: '', type: 'output' }); await worker;
  assert.equal(f.db.read.production.read(f.scopeRef)!.jobs.length, 0);
  await f.restore(deleted.trashRef); const restored = f.db.read.production.read(f.scopeRef)!.jobs[0]!;
  assert.equal(restored.status, 'cancelled'); assert.equal(restored.output, undefined); assert.equal(restored.remoteOutput, undefined); assert.equal(restored.localClosure?.remoteStatus, 'unconfirmed');
});
