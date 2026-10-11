import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence, selectArchiveProject, archiveDatabaseInfo } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ComfyClient } from '@narrativeos/core/ports';
import { BusinessError } from '@narrativeos/contracts/common';
const ctx: ExecutionContext = { clientId: 'global-workflow-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '用户提供原始 API 文件，统一用于作品。' };
const code = (wanted: string) => (e: unknown) => e instanceof BusinessError && e.detail.code === wanted;
const graph = { '1': { class_type: 'Text', inputs: { text: 'original', other: 'original other' } },
  '2': { class_type: 'Duration', inputs: { seconds: 8 } }, '3': { class_type: 'VideoOutput', inputs: { input: ['1', 0] } } };
const registration = { name: '共用测试图', fileName: 'original-api.json', apiJson: JSON.stringify(graph, null, 2),
  promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds' as const, minimum: 1, maximum: 15, integer: false }, outputNodeId: '3', source };

test('全局导入、默认与显式作品选图跨作品共享；任务和导出冻结准确工作流版本', async t => {
  const root = mkdtempSync(join(tmpdir(), 'narrativeos-global-workflows-'));
  const options = { databasePath: join(root, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  let persistence = createSqlitePersistence(options);
  t.after(() => { persistence.close(); rmSync(root, { recursive: true, force: true }); });
  const received: Parameters<ComfyClient['submit']>[0][] = [];
  const comfy: ComfyClient = { async submit(input) { received.push(input); return { promptId: 'remote' }; }, async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); },
    async checkWorkflow() { return { status: 'ready', message: '模拟节点兼容', issues: [], truncated: false }; } };
  const application = () => createApplication({ persistence, system, comfy, mediaFiles: createMediaFiles(join(root, 'media')), videoFiles: createVideoFiles(join(root, 'video')),
    getComfyUrl: async () => 'http://comfy.test', ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  let app = application(), production = app.production!, library = production.globalWorkflows;
  const initial = library.read({}, ctx);
  const input = { ...registration, expectedLibraryRevision: initial.revision, idempotencyKey: 'import', setDefault: true };
  const global = library.register(input, ctx);
  assert.equal(library.register(input, ctx).replayed, true);
  assert.equal(library.read({}, ctx).workflows.length, 1);
  assert.deepEqual(persistence.read.globalWorkflows.read()!.workflows[0]!.graph, graph);
  const createProject = async (name: string) => {
    const project = app.projectCreate({ name, idempotencyKey: name }, ctx), scopeRef = project.scope.scopeRef;
    const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '保存场次', operations: [
      { action: 'entity_create', localRef: 'new:place', payload: { entityType: 'Location', data: { name: '房间' } } },
      { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '打开门', locationRef: 'new:place', characterRefs: [], blocks: [{ blockRef: 'new:action', kind: 'action', text: '门打开。', characterRefs: [] }] } } },
    ] }, ctx);
    const sceneRef = saved.created.find(row => row.localRef === 'new:scene')!.ref;
    const scene = app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!;
    const blockRef = (scene.payload.data as { blocks: { blockRef: string }[] }).blocks[0]!.blockRef;
    const read = () => production.productionRead({ scopeRef }, ctx);
    const shot = production.shotSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'shot', sceneRef, blockRefs: [blockRef], title: '门', action: '门打开', camera: '固定中景', durationSeconds: 4, characterRefs: [], visualSubjectRefs: [], source }, ctx);
    const prompt = production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'prompt', shotRef: shot.ref, positive: 'The door opens.', source }, ctx);
    return { projectRef: project.project.projectRef, scopeRef, read, shotRef: shot.ref, promptRef: prompt.ref };
  };
  const a = await createProject('作品甲'), b = await createProject('作品乙');
  assert.equal(a.read().defaultWorkflowRef, global.ref); assert.equal(b.read().workflows[0]!.libraryScope, 'global');
  assert.equal(persistence.read.production.read(b.scopeRef)!.workflows.length, 0, 'unused global entries are not copied into projects');
  const planInput = { generationMode: 'independent' as const, scopeRef: a.scopeRef, expectedProductionRevision: a.read().revision, idempotencyKey: 'default-plan', shotRef: a.shotRef, promptRef: a.promptRef, references: [], generationDuration: 4, expectedWorkflowVersion: 1 };
  const plan = production.videoPlanSave(planInput, ctx);
  assert.equal(a.read().plans[0]!.workflowRef, global.ref);
  const job = await production.videoJobSubmit({ scopeRef: a.scopeRef, expectedProductionRevision: a.read().revision, idempotencyKey: 'job', planRef: plan.ref, expectedPlanVersion: 1 }, ctx);
  const local = production.workflowRegister({ ...registration, scopeRef: b.scopeRef, expectedProductionRevision: b.read().revision, idempotencyKey: 'local-import', name: '乙的专用图' }, ctx);
  const localPlan = production.videoPlanSave({ generationMode: 'independent', scopeRef: b.scopeRef, expectedProductionRevision: b.read().revision, idempotencyKey: 'local-plan', shotRef: b.shotRef, promptRef: b.promptRef, workflowRef: local.ref, references: [], generationDuration: 4 }, ctx);
  assert.equal(b.read().plans[0]!.workflowRef, local.ref);
  const alternate = library.register({ ...registration, name: '另一个全局默认', expectedLibraryRevision: library.read({}, ctx).revision, idempotencyKey: 'alternate', setDefault: true }, ctx);
  production.videoPlanSave({ generationMode: 'independent', scopeRef: b.scopeRef, planRef: localPlan.ref, expectedProductionRevision: b.read().revision, idempotencyKey: 'edit-local-without-switching', shotRef: b.shotRef, promptRef: b.promptRef, references: [], generationDuration: 4 }, ctx);
  assert.equal(b.read().plans.at(-1)!.workflowRef, local.ref, 'editing a plan does not silently switch to a new global default');
  production.videoPlanSave({ generationMode: 'independent', scopeRef: b.scopeRef, expectedProductionRevision: b.read().revision, idempotencyKey: 'new-default-plan', shotRef: b.shotRef, promptRef: b.promptRef, references: [], generationDuration: 4 }, ctx);
  assert.equal(b.read().plans.at(-1)!.workflowRef, alternate.ref);
  library.setDefault({ workflowRef: global.ref, expectedLibraryRevision: library.read({}, ctx).revision, idempotencyKey: 'restore-default' }, ctx);
  const revision = library.read({}, ctx).revision;
  library.register({ ...registration, name: '共用新映射', workflowRef: global.ref, promptPort: { nodeId: '1', inputName: 'other' }, expectedLibraryRevision: revision, idempotencyKey: 'remap' }, ctx);
  assert.equal(a.read().workflows.find(row => row.workflowRef === global.ref && row.version === 2)?.libraryScope, 'global');
  assert.throws(() => production.videoPlanSave({ ...planInput, expectedProductionRevision: a.read().revision, idempotencyKey: 'stale-version' }, ctx), code('INVALID_INPUT'));
  persistence.close(); persistence = createSqlitePersistence(options); app = application(); production = app.production!; library = production.globalWorkflows;
  assert.equal(library.read({}, ctx).defaultWorkflowRef, global.ref);
  await production.advanceJob(a.scopeRef, job.ref);
  assert.equal(received[0]!.workflow.version, 1); assert.equal(received[0]!.workflow.promptPort.inputName, 'text');
  assert.deepEqual(received[0]!.graph, graph);
  // Freeze library version 1 in the exported project; unrelated global entries/defaults stay local.
  const archived = join(root, 'project.sqlite');
  // WAL must be checkpointed before copying a live fixture database.
  persistence.close(); copyFileSync(options.databasePath, archived); persistence = createSqlitePersistence(options);
  selectArchiveProject(archived, a.projectRef);
  const imported = createSqlitePersistence({ ...options, databasePath: archived });
  assert.equal(imported.read.globalWorkflows.read(), undefined);
  assert.equal(imported.read.production.read(a.scopeRef)!.workflows[0]!.version, 1); imported.close();
  assert.equal(archiveDatabaseInfo(archived).projects.length, 1);
});

test('全局写权限、版本冲突、原图不变和作品共享使用同一技术校验', async t => {
  const root = mkdtempSync(join(tmpdir(), 'nos-global-permissions-'));
  const persistence = createSqlitePersistence({ databasePath: join(root, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { persistence.close(); rmSync(root, { recursive: true, force: true }); });
  const comfy: ComfyClient = { async submit() { throw new Error('unused'); }, async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } };
  const app = createApplication({ persistence, system, comfy, mediaFiles: createMediaFiles(join(root, 'media')), videoFiles: createVideoFiles(join(root, 'video')), getComfyUrl: async () => 'http://comfy.test', ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  const production = app.production!, library = production.globalWorkflows;
  const request = { ...registration, expectedLibraryRevision: library.read({}, ctx).revision, idempotencyKey: 'import' };
  assert.throws(() => library.register(request, { ...ctx, allowedProjectRefs: ['project-one'] }), code('FORBIDDEN'));
  assert.throws(() => library.register({ ...request, source: { kind: 'ai', note: '不是用户原图' } }, ctx), code('INVALID_INPUT'));
  assert.throws(() => library.register({ ...request, promptPort: { nodeId: '3', inputName: 'input' } }, ctx), code('INVALID_INPUT'));
  const global = library.register(request, ctx);
  assert.throws(() => library.setDefault({ expectedLibraryRevision: request.expectedLibraryRevision, idempotencyKey: 'stale-default', workflowRef: global.ref }, ctx), code('REVISION_CONFLICT'));
  const revision = library.read({}, ctx).revision;
  assert.throws(() => library.register({ ...request, workflowRef: global.ref, expectedLibraryRevision: revision, idempotencyKey: 'changed-graph', apiJson: JSON.stringify({ ...graph, '5': { class_type: 'Added', inputs: {} } }) }, ctx), code('INVALID_INPUT'));
  assert.equal(library.read({}, ctx).revision, revision);
  const project = app.projectCreate({ name: '共享源', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  // A normal workflow import requires an actual project context, but not a populated scene.
  const local = production.workflowRegister({ ...registration, scopeRef, expectedProductionRevision: production.productionRead({ scopeRef }, ctx).revision, idempotencyKey: 'local' }, ctx);
  const publish = { scopeRef, workflowRef: local.ref, expectedWorkflowVersion: 1, expectedLibraryRevision: revision, idempotencyKey: 'publish', setDefault: true };
  const shared = library.publish(publish, ctx);
  assert.equal(library.publish(publish, ctx).replayed, true);
  assert.notEqual(shared.ref, local.ref);
  const copied = persistence.read.globalWorkflows.read()!.workflows.find(row => row.workflowRef === shared.ref)!;
  const original = persistence.read.production.read(scopeRef)!.workflows[0]!;
  assert.deepEqual(copied.graph, original.graph); assert.equal(copied.sourceHash, original.sourceHash);
  assert.throws(() => production.workflowRegister({ ...registration, scopeRef, expectedProductionRevision: production.productionRead({ scopeRef }, ctx).revision, workflowRef: shared.ref, idempotencyKey: 'wrong-scope' }, ctx), code('INVALID_INPUT'));
  library.setDefault({ workflowRef: null, expectedLibraryRevision: library.read({}, ctx).revision, idempotencyKey: 'clear' }, ctx);
  assert.equal(library.read({}, ctx).defaultWorkflowRef, null);
});
