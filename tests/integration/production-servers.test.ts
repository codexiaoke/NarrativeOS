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
import type { GenerationServerCatalog } from '@narrativeos/contracts/configuration';
import { BusinessError } from '@narrativeos/contracts/common';
const ctx: ExecutionContext = { clientId: 'servers', permissions: ['read', 'write'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '隔离算力服务器测试。' };
const code = (value: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === value;
test('算力服务器固定绑定，跨作品与同地址别名共用容量，未知提交和重启先对账且幂等不依赖新配置', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-servers-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options); t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  let catalog: GenerationServerCatalog = { revision: 'one', defaultServerRef: 'a', servers: [
    { serverRef: 'a', name: '服务器A', apiUrl: 'http://a.example.test:8188', enabled: true, maxConcurrent: 1 },
    { serverRef: 'alias', name: 'A别名', apiUrl: 'http://a.example.test:8188/', enabled: true, maxConcurrent: 1 },
    { serverRef: 'b', name: '服务器B', apiUrl: 'http://b.example.test:8188', enabled: true, maxConcurrent: 2 },
  ] };
  const calls: { baseUrl: string; jobRef: string }[] = []; const checks: string[] = [];
  let release!: () => void; const pending = new Promise<void>(resolve => { release = resolve; });
  const comfy: ComfyClient = { async checkWorkflow(input) { checks.push(input.baseUrl); return { status: 'ready', message: 'fixture', issues: [], truncated: false }; },
    async submit(input) { calls.push({ baseUrl: input.baseUrl, jobRef: input.jobRef }); if (input.baseUrl.includes('a.example')) { await pending; return { promptId: input.jobRef }; } throw Object.assign(new Error('response lost'), { uncertain: true }); },
    async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async cancel() { return true; }, async collect() { throw new Error('unused'); } };
  const ports = { persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json')), mediaFiles: createMediaFiles(join(directory, 'media')), videoFiles: createVideoFiles(join(directory, 'videos')), comfy,
    getComfyUrl: async () => '', getComfyServers: async () => structuredClone(catalog) };
  const app = createApplication(ports), production = app.production!;
  async function seed(name: string) {
    const project = app.projectCreate({ name, idempotencyKey: name }, ctx), scopeRef = project.scope.scopeRef;
    const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: name + '-scene', summary: '场次', operations: [{ action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '窗边', blocks: [{ blockRef: 'new:block', kind: 'action', text: '窗帘被风吹起。' }] } } }] }, ctx);
    const sceneRef = saved.created.find(row => row.localRef === 'new:scene')!.ref, blockRef = saved.created.find(row => row.localRef === 'new:block')!.ref;
    const read = () => production.productionRead({ scopeRef }, ctx), base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('op') });
    const shot = production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title: '窗帘', action: '窗帘被风吹起。', camera: '固定中景', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source }, ctx);
    const prompt = production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: '窗帘被风吹起。', source }, ctx);
    const graph = { '1': { class_type: 'Text', inputs: { text: '' } }, '2': { class_type: 'Duration', inputs: { seconds: 3 } }, '3': { class_type: 'Output', inputs: {} } };
    const workflow = production.workflowRegister({ ...base(), name: '人工API图', fileName: 'user-api.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '3', durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, source }, ctx);
    const plan = production.videoPlanSave({ generationMode: 'independent', ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 3, pacing: { beats: [{ kind: 'action', blockRef, startSeconds: 0, durationSeconds: 3, description: '窗帘被风扬起，露出窗后景色。' }] } }, ctx);
    return { scopeRef, read, base, plan, workflow };
  }
  const first = await seed('第一作品'), second = await seed('第二作品');
  const input = { ...first.base(), planRef: first.plan.ref, expectedPlanVersion: 1, serverRef: 'a' };
  const a = await production.videoJobSubmit(input, ctx);
  const alias = await production.videoJobSubmit({ ...second.base(), planRef: second.plan.ref, expectedPlanVersion: 1, serverRef: 'alias' }, ctx);
  const b = await production.videoJobSubmit({ ...second.base(), planRef: second.plan.ref, expectedPlanVersion: 1, serverRef: 'b' }, ctx);
  const b2 = await production.videoJobSubmit({ ...second.base(), planRef: second.plan.ref, expectedPlanVersion: 1, serverRef: 'b' }, ctx);
  const b3 = await production.videoJobSubmit({ ...second.base(), planRef: second.plan.ref, expectedPlanVersion: 1, serverRef: 'b' }, ctx);
  assert.deepEqual(production.schedulableJobs(new Set()).map(row => row.jobRef), [a.ref, b.ref, b2.ref]);
  const stepA = production.advanceJob(first.scopeRef, a.ref);
  await production.advanceJob(second.scopeRef, alias.ref); assert.equal(second.read().jobs[0]!.status, 'queued');
  await Promise.all([production.advanceJob(second.scopeRef, b.ref), production.advanceJob(second.scopeRef, b2.ref)]);
  await production.advanceJob(second.scopeRef, b3.ref); assert.equal(second.read().jobs.at(-1)!.status, 'queued');
  assert.deepEqual(production.schedulableJobs(new Set([JSON.stringify([first.scopeRef, a.ref])])).map(row => row.jobRef), [b.ref, b2.ref]);
  catalog = { revision: 'removed', defaultServerRef: null, servers: [] };
  assert.deepEqual(await production.videoJobSubmit(input, ctx), { ...a, replayed: true });
  await assert.rejects(production.videoJobSubmit({ ...first.base(), planRef: first.plan.ref, expectedPlanVersion: 1, serverRef: 'a' }, ctx), code('INVALID_INPUT'));
  release(); await stepA;
  const reopened = createSqlitePersistence(options);
  try {
    const resumed = createApplication({ ...ports, persistence: reopened }).production!;
    await resumed.advanceJob(second.scopeRef, b.ref); assert.equal(calls.filter(row => row.jobRef === b.ref).length, 1);
    resumed.videoJobCancel({ ...first.base(), jobRef: a.ref }, ctx); await resumed.advanceJob(first.scopeRef, a.ref);
    assert.equal(app.taskRead({}, ctx).tasks.find(row => row.taskRef === a.ref)!.canRetry, true);
    await resumed.advanceJob(second.scopeRef, alias.ref);
    assert.equal(calls.find(row => row.jobRef === alias.ref)?.baseUrl, 'http://a.example.test:8188/');
    assert.equal(second.read().jobs.find(row => row.jobRef === alias.ref)!.serverName, 'A别名');
    assert.equal(first.read().workflows[0]!.graphHash, system.fingerprint({ '1': { class_type: 'Text', inputs: { text: '' } }, '2': { class_type: 'Duration', inputs: { seconds: 3 } }, '3': { class_type: 'Output', inputs: {} } }));
    assert.ok(checks.includes('http://b.example.test:8188'));
  } finally { reopened.close(); }
});
