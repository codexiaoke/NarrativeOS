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
  const plans = [0, 1].map(() => production.videoPlanSave({ ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 3, pacing: { beats: [{ kind: 'action', blockRef, startSeconds: 0, durationSeconds: 3, description: '窗帘被风扬起，露出窗后景色。' }] } }, ctx));
  const items = plans.map((plan, index) => ({ planRef: plan.ref, expectedPlanVersion: 1, serverRef: index ? 'b' : 'a' }));
  const invalidInput = { ...base(), name: '整批核对', source, items: [{ ...items[0]! }, { ...items[1]!, expectedPlanVersion: 99 }] };
  await assert.rejects(production.videoBatchSubmit(invalidInput, ctx), code('INVALID_INPUT')); assert.equal(read().jobs.length, 0); assert.equal(read().batches!.length, 0);
  await assert.rejects(production.videoBatchSubmit({ ...base(), name: '重复', source, items: [items[0]!, items[0]!] }, ctx), code('INVALID_INPUT'));
  const input = { ...base(), name: '窗边两方案', source, items }, batch = await production.videoBatchSubmit(input, ctx);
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
