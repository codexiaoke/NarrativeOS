import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ComfyClient } from '@narrativeos/core/ports';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ProductionReadOutputSchema } from '@narrativeos/contracts/production';
import type { GenerationServerCatalog } from '@narrativeos/contracts/configuration';
const ctx: ExecutionContext = { clientId: 'batch', permissions: ['read', 'write'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '隔离批量测试。' };
const code = (value: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === value;
test('批量提交先核对全部方案并原子落库，逐项固定服务器，取消保留已结束与其他任务且跨重启幂等', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-batches-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options); t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  let catalog: GenerationServerCatalog = { revision: 'one', defaultServerRef: 'a', servers: [
    { serverRef: 'a', name: 'A', apiUrl: 'http://a.example.test:8188', enabled: true, maxConcurrent: 1 },
    { serverRef: 'b', name: 'B', apiUrl: 'http://b.example.test:8188', enabled: true, maxConcurrent: 1 },
  ] };
  const submissions: string[] = [], cancellations: string[] = [];
  const comfy: ComfyClient = { async submit(input) { submissions.push(input.baseUrl); if (input.baseUrl.includes('b.example')) throw Object.assign(new Error('response lost'), { uncertain: true }); return { promptId: input.jobRef }; }, async inspect() { return { status: 'running' }; }, async reconcile() { return { promptId: 'found-b' }; }, async cancel(input) { cancellations.push(input.promptId); return true; }, async collect() { throw new Error('unused'); } };
  const ports = { persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json')), mediaFiles: createMediaFiles(join(directory, 'media')), videoFiles: createVideoFiles(join(directory, 'videos')), comfy, getComfyUrl: async () => '', getComfyServers: async () => structuredClone(catalog) };
  const app = createApplication(ports), production = app.production!, project = app.projectCreate({ name: '批量作品', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '隔离场次', operations: [{ action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '窗边', blocks: [{ blockRef: 'new:block', kind: 'action', text: '窗帘被风吹起。' }] } } }] }, ctx);
  const sceneRef = saved.created.find(row => row.localRef === 'new:scene')!.ref, blockRef = saved.created.find(row => row.localRef === 'new:block')!.ref;
  const read = () => production.productionRead({ scopeRef }, ctx), base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('op') });
  const shot = production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title: '窗帘', action: '窗帘被风吹起。', camera: '固定中景', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source }, ctx);
  const prompt = production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: '窗帘被风吹起。', source }, ctx);
  const graph = { '1': { class_type: 'Text', inputs: { text: '' } }, '2': { class_type: 'Duration', inputs: { seconds: 3 } }, '3': { class_type: 'Output', inputs: {} } };
  const workflow = production.workflowRegister({ ...base(), name: '人工API图', fileName: 'user-api.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '3', durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, source }, ctx);
  const draftFields = { shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 3 };
  const draft = production.videoPlanSave({ ...base(), ...draftFields, connectionIntent: { kind: 'same_scene_cut', note: '镜头关系尚不能代替生成方式的选择。' } }, ctx);
  assert.equal(read().plans.find(row => row.planRef === draft.ref)!.generationMode, undefined);
  await assert.rejects(production.videoJobSubmit({ ...base(), planRef: draft.ref, expectedPlanVersion: 1 }, ctx), code('INVALID_INPUT'));
  await assert.rejects(production.videoBatchSubmit({ ...base(), name: '未选方式', source, items: [{ planRef: draft.ref, expectedPlanVersion: 1 }] }, ctx), code('INVALID_INPUT'));
  const waiting = production.videoPlanSave({ ...base(), ...draftFields, generationMode: 'latent_continuation' }, ctx);
  await assert.rejects(production.videoJobSubmit({ ...base(), planRef: waiting.ref, expectedPlanVersion: 1 }, ctx), code('INVALID_INPUT'));
  assert.equal(read().jobs.length, 0); assert.equal(submissions.length, 0, '不因缺失续接输入而上传或静默独立生成');
  production.videoPlanSave({ ...base(), ...draftFields, planRef: draft.ref, generationMode: 'independent' }, ctx);
  production.videoPlanSave({ ...base(), ...draftFields, planRef: draft.ref }, ctx);
  assert.equal(read().plans.filter(row => row.planRef === draft.ref).at(-1)!.generationMode, 'independent', '局部修订保留已明确的方式');
  const plans = [0, 1].map(() => production.videoPlanSave({ generationMode: 'independent', ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 3, pacing: { beats: [{ kind: 'action', blockRef, startSeconds: 0, durationSeconds: 3, description: '窗帘被风扬起，露出窗后景色。' }] } }, ctx));
  const items = plans.map((plan, index) => ({ planRef: plan.ref, expectedPlanVersion: 1, serverRef: index ? 'b' : 'a' }));
  const invalidInput = { ...base(), name: '整批核对', source, items: [{ ...items[0]! }, { ...items[1]!, expectedPlanVersion: 99 }] };
  await assert.rejects(production.videoBatchSubmit(invalidInput, ctx), code('INVALID_INPUT')); assert.equal(read().jobs.length, 0); assert.equal(read().batches!.length, 0);
  await assert.rejects(production.videoBatchSubmit({ ...base(), name: '重复', source, items: [items[0]!, items[0]!] }, ctx), code('INVALID_INPUT'));
  const input = { ...base(), name: '窗边两方案', executionOrder: 'unordered' as const, source, items }, batch = await production.videoBatchSubmit(input, ctx);
  assert.deepEqual(await production.videoBatchSubmit(input, ctx), { ...batch, replayed: true });
  assert.ok(Value.Check(ProductionReadOutputSchema, read())); const record = read().batches![0]!;
  assert.equal(record.items.length, 2); assert.equal(read().jobs.length, 2); assert.equal(submissions.length, 0);
  assert.deepEqual(read().jobs.map(row => row.serverRef), ['a', 'b']); assert.ok(read().jobs.every(row => row.batchRef === batch.ref));
  const batchTasks = app.taskRead({ batchRef: batch.ref, query: '窗边两方案' }, ctx); assert.equal(batchTasks.total, 2); assert.ok(batchTasks.tasks.every(row => row.kind === 'video' && row.batchName === '窗边两方案'));
  const outside = await production.videoJobSubmit({ ...base(), planRef: plans[0]!.ref, expectedPlanVersion: 1, serverRef: 'a' }, ctx);
  await Promise.all(record.items.map(row => production.advanceJob(scopeRef, row.jobRef)));
  assert.deepEqual(read().jobs.slice(0, 2).map(row => row.status), ['running', 'reconciling']);
  const cancelInput = { ...base(), batchRef: batch.ref }; const cancelled = production.videoBatchCancel(cancelInput, ctx);
  assert.deepEqual(production.videoBatchCancel(cancelInput, ctx), { ...cancelled, replayed: true });
  assert.equal(read().jobs.find(row => row.jobRef === outside.ref)!.status, 'queued');
  const reopened = createSqlitePersistence(options);
  try {
    const resumed = createApplication({ ...ports, persistence: reopened }).production!;
    catalog = { revision: 'removed', defaultServerRef: null, servers: [] };
    assert.deepEqual(await resumed.videoBatchSubmit(input, ctx), { ...batch, replayed: true });
    await resumed.advanceJob(scopeRef, record.items[0]!.jobRef); await resumed.advanceJob(scopeRef, record.items[1]!.jobRef); await resumed.advanceJob(scopeRef, record.items[1]!.jobRef);
    assert.deepEqual(read().jobs.slice(0, 2).map(row => row.status), ['cancelled', 'cancelled']); assert.deepEqual(cancellations, [record.items[0]!.jobRef, 'found-b']); assert.equal(submissions.length, 2);
    assert.throws(() => resumed.videoBatchCancel({ ...base(), batchRef: batch.ref }, ctx), code('INVALID_INPUT'));
    assert.equal(read().jobs.find(row => row.jobRef === outside.ref)!.status, 'queued');
    assert.equal(read().workflows[0]!.graphHash, system.fingerprint(graph));
  } finally { reopened.close(); }
});

test('默认按提交列表逐项执行，轮转、跨服务器、直接驱动和数据库重开均不能越过未结束的前项', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-ordered-batch-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  let db = createSqlitePersistence(options); t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const submissions: string[] = [];
  const comfy: ComfyClient = { async submit(input) { submissions.push(input.jobRef); return { promptId: input.jobRef }; },
    async inspect() { return { status: 'complete', filename: 'test.mp4', subfolder: '', type: 'output' }; },
    async reconcile() { return undefined; }, async collect() { return Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from('ftypisom0000')]); } };
  const catalog: GenerationServerCatalog = { revision: 'one', defaultServerRef: 'a', servers: [
    { serverRef: 'a', name: 'A', apiUrl: 'http://a.example.test:8188', enabled: true, maxConcurrent: 8 },
    { serverRef: 'b', name: 'B', apiUrl: 'http://b.example.test:8188', enabled: true, maxConcurrent: 8 },
  ] };
  const application = () => createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json')),
    mediaFiles: createMediaFiles(join(directory, 'media')), videoFiles: createVideoFiles(join(directory, 'video')), comfy,
    getComfyUrl: async () => '', getComfyServers: async () => catalog });
  let app = application(), production = app.production!;
  const project = app.projectCreate({ name: '有序片段', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '隔离顺序验证', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '窗边', blocks: [{ blockRef: 'new:block', kind: 'action', text: '窗帘被风吹起。' }] } } },
  ] }, ctx);
  const sceneRef = saved.created.find(row => row.localRef === 'new:scene')!.ref, blockRef = saved.created.find(row => row.localRef === 'new:block')!.ref;
  const read = () => production.productionRead({ scopeRef }, ctx), base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('operation') });
  const shot = production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title: '顺序测试', action: '窗帘被风吹起。', camera: '固定机位', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source }, ctx);
  const prompt = production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: '测试片段', source }, ctx);
  const graph = { '1': { class_type: 'Text', inputs: { text: '' } }, '2': { class_type: 'Output', inputs: {} }, '3': { class_type: 'Duration', inputs: { seconds: 3 } } };
  const workflow = production.workflowRegister({ ...base(), name: '隔离API', fileName: 'isolated.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '2', durationControl: { port: { nodeId: '3', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, source }, ctx);
  const plans = [0, 1, 2].map(() => production.videoPlanSave({ ...base(), generationMode: 'independent', shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 3 }, ctx));
  const input = { ...base(), name: '按剧情列表', source, items: plans.map((plan, i) => ({ planRef: plan.ref, expectedPlanVersion: 1, serverRef: i === 1 ? 'b' : 'a' })) };
  const receipt = await production.videoBatchSubmit(input, ctx), batch = read().batches!.find(row => row.batchRef === receipt.ref)!;
  const [first, second, third] = batch.items.map(row => row.jobRef) as [string, string, string];
  assert.equal(batch.executionOrder, 'ordered'); assert.ok(Value.Check(ProductionReadOutputSchema, read()));
  assert.equal(read().jobs.find(row => row.jobRef === second)!.dispatchAfterJobRef, first);
  assert.equal(read().jobs.find(row => row.jobRef === third)!.dispatchAfterJobRef, second);
  for (let offset = 0; offset < 3; offset++) assert.deepEqual(production.schedulableJobs(new Set(), offset).map(row => row.jobRef), [first]);
  await production.advanceJob(scopeRef, third); await production.advanceJob(scopeRef, second); assert.equal(submissions.length, 0);
  await production.advanceJob(scopeRef, first);
  await production.advanceJob(scopeRef, second); assert.deepEqual(submissions, [first]);
  await production.advanceJob(scopeRef, first); assert.equal(read().jobs.find(row => row.jobRef === first)!.status, 'collecting');
  await production.advanceJob(scopeRef, second); assert.deepEqual(submissions, [first], '前段结果未回收前不执行后段');
  await production.advanceJob(scopeRef, first); assert.equal(read().jobs.find(row => row.jobRef === first)!.status, 'succeeded');
  db.close(); db = createSqlitePersistence(options); app = application(); production = app.production!;
  assert.deepEqual(await production.videoBatchSubmit(input, ctx), { ...receipt, replayed: true });
  assert.deepEqual(production.schedulableJobs(new Set(), 100).map(row => row.jobRef), [second]);
  await production.advanceJob(scopeRef, third); assert.deepEqual(submissions, [first]);
  for (let step = 0; step < 3; step++) await production.advanceJob(scopeRef, second);
  assert.deepEqual(submissions, [first, second]);
  await production.advanceJob(scopeRef, third); assert.deepEqual(submissions, [first, second, third]);
  await production.advanceJob(scopeRef, third); await production.advanceJob(scopeRef, third);
  assert.ok(read().jobs.every(row => row.status === 'succeeded')); assert.equal(read().jobs.length, 3);
  const legacyDraft = production.videoPlanSave({ ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 3 }, ctx);
  const legacyJobRef = system.newRef('video_job');
  // Simulate a pre-upgrade accepted job whose frozen plan never declared a mode.
  db.transaction(tx => { const state = tx.production.read(scopeRef)!; tx.production.save({ ...state, revision: system.newRef('production_rev'), jobs: [...state.jobs,
    { jobRef: legacyJobRef, planRef: legacyDraft.ref, planVersion: 1, status: 'queued', providerUrl: 'http://a.example.test:8188', stage: '升级前待处理', createdAt: system.now(), updatedAt: system.now() },
  ] }, state.revision); });
  await production.advanceJob(scopeRef, legacyJobRef);
  const rejected = read().jobs.find(row => row.jobRef === legacyJobRef)!;
  assert.equal(rejected.status, 'failed'); assert.equal(rejected.errorCode, 'execution_policy_failed'); assert.match(rejected.stage, /明确本段/);
  assert.deepEqual(submissions, [first, second, third], '升级前尚未发出的任务也不能绕过新检查或上传云端');
  assert.equal(read().plans.find(row => row.planRef === legacyDraft.ref)!.generationMode, undefined, '不替用户改写旧方案的方式');
});
