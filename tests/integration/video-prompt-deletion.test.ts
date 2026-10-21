import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApplication } from '@narrativeos/core/application';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ProductionReadOutputSchema, ProductionStateSchema } from '@narrativeos/contracts/production';
import { createServer } from '@narrativeos/server/http';

const ctx = { clientId: 'writer', permissions: ['read', 'write'] as const, allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '隔离测试：删除旧提示词，保留已生成视频。' };
const code = (wanted: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === wanted;

test('删除全部编辑版本，保护未完成任务，跨 HTTP 保持权限、冲突、幂等与历史视频', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-prompt-delete-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  let externalCalls = 0;
  const ports = { persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')),
    mediaFiles: createMediaFiles(join(directory, 'media')), videoFiles: createVideoFiles(join(directory, 'video')),
    comfy: { async submit() { externalCalls++; throw new Error('No generation authorized'); },
      async inspect() { externalCalls++; return { status: 'running' as const }; },
      async reconcile() { externalCalls++; return undefined; }, async collect() { externalCalls++; throw new Error('unused'); } },
    getComfyUrl: async () => 'https://fixture.invalid' };
  const app = createApplication(ports), production = app.production!;
  const project = app.projectCreate({ name: '提示词删除隔离作品', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '原稿', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '开门', blocks: [
      { blockRef: 'new:action', kind: 'action', text: '打开门。' },
    ] } } },
  ] }, ctx);
  const sceneRef = saved.created.find(row => row.localRef === 'new:scene')!.ref;
  const blockRef = saved.created.find(row => row.localRef === 'new:action')!.ref;
  const read = () => production.productionRead({ scopeRef }, ctx);
  const base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('operation') });
  const shot = production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title: '开门', action: '打开门。', camera: '侧面中景',
    durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source }, ctx);
  const first = production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: '旧提示词', source }, ctx);
  production.videoPromptSave({ ...base(), promptRef: first.ref, shotRef: shot.ref, positive: '第二版', source }, ctx);
  const second = production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: '另一个镜头提示', source }, ctx);
  const graph = { '1': { class_type: 'Text', inputs: { text: '' } }, '2': { class_type: 'Duration', inputs: { seconds: 6 } }, '3': { class_type: 'Output', inputs: {} } };
  const workflow = production.workflowRegister({ ...base(), name: '用户原图', fileName: 'user-api.json', apiJson: JSON.stringify(graph),
    promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '3', source,
    durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false } }, ctx);
  const plan = production.videoPlanSave({ ...base(), shotRef: shot.ref, promptRef: first.ref, workflowRef: workflow.ref,
    references: [], generationDuration: 6, generationMode: 'independent' }, ctx);
  db.transaction(tx => {
    const state = tx.production.read(scopeRef)!, row = state.plans[0]!;
    row.shotPrompts = [first, second].map((prompt, index) => ({ slotId: `part-${index}`, shotRef: shot.ref, shotVersion: 1,
      narrativeFingerprint: row.narrativeFingerprint, promptRef: prompt.ref, promptVersion: index ? 1 : 2, durationSeconds: 3 }));
    state.jobs.push({ jobRef: 'saved-job', planRef: plan.ref, planVersion: 1, status: 'queued', providerUrl: 'https://fixture.invalid',
      stage: '等待', createdAt: system.now(), updatedAt: system.now() });
    tx.production.save(state, state.revision);
  });
  const before = structuredClone(db.read.production.read(scopeRef)!);
  assert.throws(() => production.videoPromptDelete({ ...base(), promptRef: second.ref }, ctx), code('INVALID_INPUT'));
  assert.deepEqual(db.read.production.read(scopeRef), before, '子镜头提示词被使用时原子拒绝，不取消任务');
  const bytes = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from('ftypisom0000')]);
  const file = await ports.videoFiles.put(bytes);
  db.transaction(tx => {
    const state = tx.production.read(scopeRef)!;
    Object.assign(state.jobs[0]!, { status: 'succeeded', output: { ...file, assetRef: 'saved-video', createdAt: system.now() } });
    tx.production.save(state, state.revision);
  });
  const unchanged = structuredClone(read());
  assert.throws(() => production.videoPromptDelete({ ...base(), promptRef: first.ref }, { ...ctx, permissions: ['read'] }), code('FORBIDDEN'));
  assert.throws(() => production.videoPromptDelete({ ...base(), promptRef: first.ref }, { ...ctx, allowedProjectRefs: [] }), code('FORBIDDEN'));
  assert.throws(() => production.videoPromptDelete({ ...base(), expectedProductionRevision: 'stale', promptRef: first.ref }, ctx), code('REVISION_CONFLICT'));
  const other = app.projectCreate({ name: '另一个作品', idempotencyKey: 'other' }, ctx);
  assert.throws(() => production.videoPromptDelete({ scopeRef: other.scope.scopeRef, expectedProductionRevision: 'production:empty', idempotencyKey: 'cross-project', promptRef: first.ref }, ctx), code('NOT_FOUND'));
  const server = createServer({ application: app, instanceId: 'prompt-test', credentials: [{ token: 'writer-token', context: ctx }] });
  t.after(async () => { await server.close(); });
  const input = { ...base(), promptRef: first.ref };
  const remove = () => server.inject({ method: 'POST', url: '/api/production/prompt/delete', headers: { authorization: 'Bearer writer-token' }, payload: input });
  const response = await remove(); assert.equal(response.statusCode, 200);
  const result = response.json(); assert.equal(result.ref, first.ref); assert.equal(result.replayed, false);
  assert.deepEqual((await remove()).json(), { ...result, replayed: true });
  assert.deepEqual(read().prompts.map(row => row.promptRef), [second.ref]);
  assert.ok(read().planReviews.find(row => row.ref === plan.ref)!.reasons.includes('video_prompt_deleted'));
  assert.deepEqual(read().jobs, unchanged.jobs); assert.deepEqual(read().shots, unchanged.shots);
  assert.deepEqual(read().workflows, unchanged.workflows); assert.deepEqual(read().sequences, unchanged.sequences);
  assert.deepEqual(await ports.videoFiles.read(file.sha256), bytes);
  assert.throws(() => production.videoPromptSave({ ...base(), promptRef: first.ref, shotRef: shot.ref, positive: '不能复活旧提示词', source }, ctx), code('NOT_FOUND'));
  await assert.rejects(production.videoJobSubmit({ ...base(), planRef: plan.ref, expectedPlanVersion: 1 }, ctx), code('INVALID_INPUT'));
  production.videoPromptDelete({ ...base(), promptRef: second.ref }, ctx);
  assert.deepEqual(read().prompts, []);
  assert.equal(db.read.production.read(scopeRef)!.prompts.filter(row => row.deletedAt).length, 3, '历史文本版本留作执行追溯');
  const reopened = createSqlitePersistence(options);
  try { assert.deepEqual(reopened.read.production.read(scopeRef), db.read.production.read(scopeRef)); } finally { reopened.close(); }
  assert.ok(Value.Check(ProductionStateSchema, db.read.production.read(scopeRef))); assert.ok(Value.Check(ProductionReadOutputSchema, read()));
  assert.equal(externalCalls, 0);
});
