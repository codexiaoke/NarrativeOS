import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, createConfigurationStore, ensureApplicationConfig, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createServer } from '@narrativeos/server/http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { ComfyClient, VideoApiAccess, VideoApiClient } from '@narrativeos/core/ports';
import { ProductionReadOutputSchema, ProductionWriteOutputSchema, type VideoPlanSaveInput } from '@narrativeos/contracts/production';
import { Value } from '@narrativeos/contracts/common';
import type { VideoApiSelection } from '@narrativeos/contracts/production/video-api';

const ctx: ExecutionContext = { clientId: 'writer', permissions: ['read', 'write'], allowedProjectRefs: null };
const admin: ExecutionContext = { clientId: 'admin', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '隔离接口测试，无真实生成。' };
const selection: VideoApiSelection = { provider: 'autodl', modelId: 'doubao-seedance-2-0-260128', resolution: '720p', ratio: '16:9', generateAudio: true, watermark: false };
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from('ftypisom0000')]);

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'narrativeos-video-api-'));
  const paths = { databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  let db = createSqlitePersistence(paths);
  const configPath = join(dir, 'config.json'); await ensureApplicationConfig(configPath);
  const calls = { submit: 0, inspect: 0, collect: 0 }, submitted: Parameters<VideoApiClient['submit']>[0][] = [];
  const behavior = { uncertain: false, brokenDownload: false, running: false, enabled: true, failAcceptedPersistence: false };
  const access: VideoApiAccess = { settings: async () => ({ configured: true, enabled: behavior.enabled, maxConcurrent: 1 }), client: {
    async submit(input) { calls.submit++; submitted.push(input); if (behavior.uncertain) throw Object.assign(new Error('lost'), { uncertain: true }); return { taskId: `remote-${calls.submit}` }; },
    async inspect() { calls.inspect++; return behavior.running ? { status: 'running' } : { status: 'complete', videoUrl: `https://media.example/video-${calls.inspect}.mp4` }; },
    async collect() { calls.collect++; if (behavior.brokenDownload) throw new Error('expired'); return mp4; },
  } };
  const unexpectedComfy = async (): Promise<never> => { throw new Error('API job misrouted to ComfyUI'); };
  const comfy: ComfyClient = { submit: unexpectedComfy, inspect: unexpectedComfy, reconcile: unexpectedComfy, collect: unexpectedComfy };
  const ports = () => ({ persistence: { ...db, transaction: <T>(run: Parameters<typeof db.transaction<T>>[0]) => db.transaction(tx => run({ ...tx, production: { ...tx.production, save(state, revision) {
    if (behavior.failAcceptedPersistence && state.jobs.some(row => row.status === 'running')) { behavior.failAcceptedPersistence = false; throw new Error('simulated persistence failure after provider accepted'); }
    tx.production.save(state, revision);
  } } })) }, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')),
    configuration: createConfigurationStore(configPath), mediaFiles: createMediaFiles(join(dir, 'images')), videoFiles: createVideoFiles(join(dir, 'video')), comfy, getComfyUrl: async () => '', videoApi: access });
  let app = createApplication(ports());
  const project = app.projectCreate({ name: 'Seedance API 隔离作品', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const scene = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '保存场面', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '交钥匙', blocks: [{ blockRef: 'new:action', kind: 'action', text: '接稳钥匙后松手。' }] } } },
  ] }, ctx);
  const production = () => app.production!, read = () => production().productionRead({ scopeRef }, ctx);
  let counter = 0;
  const base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: `write-${++counter}` });
  const shot = production().shotSave({ ...base(), sceneRef: scene.created.find(row => row.localRef === 'new:scene')!.ref,
    blockRefs: [scene.created.find(row => row.localRef === 'new:action')!.ref], title: '交钥匙', action: '接稳才松手', camera: '双人中景', durationSeconds: 6, characterRefs: [], visualSubjectRefs: [], source }, ctx);
  const prompt = production().videoPromptSave({ ...base(), shotRef: shot.ref, positive: '接稳钥匙之后才松手。1.5×整体动作与对白节奏。', source }, ctx);
  const planInput = (changes: Partial<VideoPlanSaveInput> = {}): VideoPlanSaveInput => ({ ...base(), shotRef: shot.ref, promptRef: prompt.ref,
    api: selection, references: [], generationDuration: 6, generationMode: 'independent', ...changes });
  const plan = production().videoPlanSave(planInput(), ctx);
  const submit = () => production().videoJobSubmit({ ...base(), planRef: plan.ref, expectedPlanVersion: read().plans.at(-1)!.version }, ctx);
  const restart = () => { db.close(); db = createSqlitePersistence(paths); app = createApplication(ports()); };
  t.after(async () => { db.close(); await rm(dir, { recursive: true, force: true }); });
  return { dir, get app() { return app; }, scopeRef, calls, behavior, submitted, production, read, base, planInput, plan, submit, restart };
}

test('API 方案无需工作流或服务器；任务先持久化、跨重启收回视频，候选和采用分开', async t => {
  const f = await fixture(t), p = f.production();
  assert.equal(f.read().workflows.length, 0); assert.ok(Value.Check(ProductionReadOutputSchema, f.read()));
  const preview = p.videoPlanRead({ scopeRef: f.scopeRef, planRef: f.plan.ref, planVersion: 1 }, ctx);
  assert.equal(preview.promptBoundary, 'declared_api_inputs'); assert.deepEqual(preview.unknowns, []);
  assert.equal(preview.apiRequest?.durationSeconds, 6); assert.equal(preview.apiRequest?.modelId, selection.modelId);
  const input = { ...f.base(), planRef: f.plan.ref, expectedPlanVersion: 1 };
  const job = await p.videoJobSubmit(input, ctx);
  assert.equal((await p.videoJobSubmit(input, ctx)).replayed, true); assert.equal(f.calls.submit, 0);
  f.restart(); await f.production().advanceJob(f.scopeRef, job.ref);
  assert.equal(f.calls.submit, 1); assert.equal(f.read().jobs[0]?.provider, 'autodl');
  f.restart(); await f.production().advanceJob(f.scopeRef, job.ref);
  assert.equal(f.read().jobs[0]?.status, 'succeeded'); assert.equal(f.calls.collect, 1);
  assert.ok(f.read().jobs[0]?.output); assert.equal(f.read().videoAdoptions?.length, 0);
  assert.deepEqual(f.production().pendingJobs(), []); assert.equal(f.app.taskRead({}, ctx).tasks[0]?.needsReview, false);
  f.production().videoAdopt({ ...f.base(), jobRef: job.ref, note: '本测试仅验证采用状态。' }, ctx);
  assert.equal(f.read().videoAdoptions?.length, 1);
  // Omitted execution choices on an edit retain the already selected API, mode and duration.
  const original = f.read().plans[0]!;
  const retained = f.production().videoPlanSave({ ...f.base(), planRef: f.plan.ref, shotRef: original.shotRef, promptRef: original.promptRef, references: [] }, ctx);
  assert.equal(retained.version, 2); assert.deepEqual(f.read().plans.at(-1)?.api, original.api); assert.equal(f.read().plans.at(-1)?.generationMode, 'independent');
});

test('提交未知不会重发或重试；核对过的任务编号可关联恢复，权限与任务版本不能跳过', async t => {
  const f = await fixture(t); f.behavior.uncertain = true;
  const job = await f.submit(); await f.production().advanceJob(f.scopeRef, job.ref);
  assert.equal(f.read().jobs[0]?.status, 'reconciling');
  f.restart(); for (let i = 0; i < 3; i++) await f.production().advanceJob(f.scopeRef, job.ref);
  assert.equal(f.calls.submit, 1);
  await assert.rejects(f.production().videoJobRetry({ ...f.base(), jobRef: job.ref }, ctx));
  const task = f.app.taskRead({ query: job.ref }, ctx).tasks[0]!; assert.equal(task.kind, 'video');
  if (task.kind !== 'video') return;
  const input = { scopeRef: f.scopeRef, jobRef: job.ref, expectedJobVersion: task.jobControlVersion, idempotencyKey: 'reconcile', providerTaskId: 'remote-from-user-log', note: '用户核对了生成时间、模型与正文。' };
  await assert.rejects(f.production().videoJobReconcile(input, { ...ctx, allowedProjectRefs: [] }));
  await assert.rejects(f.production().videoJobReconcile({ ...input, expectedJobVersion: 'stale' }, ctx));
  await f.production().videoJobReconcile(input, ctx);
  assert.equal((await f.production().videoJobReconcile(input, ctx)).replayed, true);
  await f.production().advanceJob(f.scopeRef, job.ref);
  assert.equal(f.calls.submit, 1); assert.equal(f.read().jobs[0]?.status, 'succeeded');
  assert.equal(f.read().jobs[0]?.apiReconciliation?.linkedBy, ctx.clientId);
});

test('云端已接收但本地保存编号失败时仍保持核对状态，不能作为失败任务重发', async t => {
  const f = await fixture(t), job = await f.submit(); f.behavior.failAcceptedPersistence = true;
  await f.production().advanceJob(f.scopeRef, job.ref);
  assert.equal(f.read().jobs[0]?.status, 'reconciling'); assert.equal(f.read().jobs[0]?.providerPromptId, 'remote-1');
  await assert.rejects(f.production().videoJobRetry({ ...f.base(), jobRef: job.ref }, ctx));
  f.restart(); await f.production().advanceJob(f.scopeRef, job.ref); await f.production().advanceJob(f.scopeRef, job.ref);
  assert.equal(f.calls.submit, 1); assert.equal(f.read().jobs[0]?.status, 'succeeded');
});

test('下载失败后保留任务，重启刷新过期URL；取消无法确认时仍保存已付费结果', async t => {
  const f = await fixture(t), job = await f.submit(); f.behavior.brokenDownload = true;
  await f.production().advanceJob(f.scopeRef, job.ref);
  f.production().videoJobCancel({ ...f.base(), jobRef: job.ref }, ctx);
  await f.production().advanceJob(f.scopeRef, job.ref);
  assert.equal(f.read().jobs[0]?.status, 'collecting'); assert.ok(!JSON.stringify(f.read()).includes('https://media.example'));
  const task = f.app.taskRead({ query: job.ref }, ctx).tasks[0]!;
  assert.equal(task.kind === 'video' && task.canClose, false);
  f.restart(); f.behavior.brokenDownload = false;
  await f.production().advanceJob(f.scopeRef, job.ref);
  assert.equal(f.read().jobs[0]?.status, 'succeeded'); assert.equal(f.calls.submit, 1); assert.ok(f.calls.inspect >= 2);
});

test('四版本参数独立校验，版本更新不改变已排队请求；批次使用API容量而非Comfy服务器', async t => {
  const f = await fixture(t);
  for (const changes of [{ generationDuration: 3 }, { generationDuration: 16 }, { api: { ...selection, modelId: 'doubao-seedance-2-0-fast-260128' as const, resolution: '1080p' as const } },
    { generationMode: 'latent_continuation' as const }, { workflowRef: 'pretend-workflow' }]) assert.throws(() => f.production().videoPlanSave(f.planInput(changes), ctx));
  const oldJob = await f.submit();
  f.production().videoPlanSave(f.planInput({ planRef: f.plan.ref, api: { ...selection, modelId: 'doubao-seedance-2-5-260628', resolution: '1080p' } }), ctx);
  await f.production().advanceJob(f.scopeRef, oldJob.ref); await f.production().advanceJob(f.scopeRef, oldJob.ref);
  assert.equal(f.submitted[0]?.selection.modelId, selection.modelId);
  assert.throws(() => f.production().videoAdopt({ ...f.base(), jobRef: oldJob.ref, note: '旧版不能冒充新版。' }, ctx));
  const other = f.production().videoPlanSave(f.planInput({ api: { ...selection, modelId: 'doubao-seedance-2-0-mini-260615' } }), ctx);
  await f.production().videoBatchSubmit({ ...f.base(), name: 'API 两项', executionOrder: 'unordered', source,
    items: [{ planRef: f.plan.ref, expectedPlanVersion: 2 }, { planRef: other.ref, expectedPlanVersion: 1 }] }, ctx);
  assert.equal(f.production().schedulableJobs(new Set()).length, 1);
  const first = f.production().schedulableJobs(new Set())[0]!;
  await f.production().advanceJob(first.scopeRef, first.jobRef);
  assert.ok(f.read().jobs.every(row => row.providerUrl.includes('/ark/v3/')));
  assert.equal(f.production().schedulableJobs(new Set()).filter(row => row.status === 'queued').length, 0);
});

test('API 参考图固定正式资产来源与顺序，重复、分镜用途及过期资产不能混入请求', async t => {
  const f = await fixture(t), studio = f.app.studio!, shot = f.read().shots[0]!;
  const readStudio = () => studio.studioRead({ scopeRef: f.scopeRef, detail: 'full' }, ctx);
  const subject = studio.visualSubjectSave({ scopeRef: f.scopeRef, expectedStudioRevision: readStudio().revision, idempotencyKey: 'prop',
    kind: 'prop', anchorRef: shot.sceneRef, blockRef: shot.blockRefs[0]!, name: '钥匙', description: '独立钥匙道具', source }, ctx);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
  // The file adapter checks PNG header dimensions; this test exercises reference provenance, not image decoding.
  png.writeUInt32BE(512, 16); png.writeUInt32BE(512, 20);
  const image = await studio.visualImport({ scopeRef: f.scopeRef, expectedStudioRevision: readStudio().revision, idempotencyKey: 'image', subjectRef: subject.ref,
    declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } }, ctx);
  f.production().shotSave({ ...f.base(), ...(({ shotRef, sceneRef, blockRefs, title, action, camera, durationSeconds, characterRefs }) => ({ shotRef, sceneRef, blockRefs, title, action, camera, durationSeconds, characterRefs }))(shot), visualSubjectRefs: [subject.ref], source }, ctx);
  const prompt = f.production().videoPromptSave({ ...f.base(), shotRef: shot.shotRef, positive: '接稳@图像1中的钥匙后松手。', source }, ctx);
  const references = [{ slotId: 'image:1', source: 'studio' as const, candidateRef: image.ref }];
  const plan = f.production().videoPlanSave(f.planInput({ promptRef: prompt.ref, references }), ctx);
  const saved = f.read().plans.find(row => row.planRef === plan.ref)!;
  assert.equal(saved.references[0]?.assetRef, readStudio().candidates[0]?.assetRef);
  assert.throws(() => f.production().videoPlanSave(f.planInput({ promptRef: prompt.ref, references: [...references, { ...references[0]!, slotId: 'image:2' }] }), ctx));
  assert.throws(() => f.production().videoPlanSave(f.planInput({ promptRef: prompt.ref, references: [{ ...references[0]!, slotId: 'image:2' }] }), ctx));
  const job = await f.production().videoJobSubmit({ ...f.base(), planRef: plan.ref, expectedPlanVersion: 1 }, ctx);
  await f.production().advanceJob(f.scopeRef, job.ref);
  assert.equal(f.submitted[0]?.references[0]?.sha256, saved.references[0]?.sha256);
  assert.deepEqual(await f.submitted[0]!.readImage(saved.references[0]!.sha256), png);
  studio.visualSubjectSave({ scopeRef: f.scopeRef, expectedStudioRevision: readStudio().revision, idempotencyKey: 'changed', subjectRef: subject.ref,
    kind: 'prop', anchorRef: shot.sceneRef, blockRef: shot.blockRefs[0]!, name: '钥匙', description: '修改道具', source }, ctx);
  await assert.rejects(f.production().videoJobSubmit({ ...f.base(), planRef: plan.ref, expectedPlanVersion: 1 }, ctx));
  const board = studio.visualSubjectSave({ scopeRef: f.scopeRef, expectedStudioRevision: readStudio().revision, idempotencyKey: 'board',
    kind: 'storyboard', anchorRef: shot.sceneRef, blockRef: shot.blockRefs[0]!, name: '分镜图', description: '不作为视频参考', source }, ctx);
  const boardImage = await studio.visualImport({ scopeRef: f.scopeRef, expectedStudioRevision: readStudio().revision, idempotencyKey: 'board-image', subjectRef: board.ref,
    declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } }, ctx);
  f.production().shotSave({ ...f.base(), shotRef: shot.shotRef, sceneRef: shot.sceneRef, blockRefs: shot.blockRefs, title: shot.title, action: shot.action,
    camera: shot.camera, durationSeconds: shot.durationSeconds, characterRefs: [], visualSubjectRefs: [board.ref], source }, ctx);
  const boardPrompt = f.production().videoPromptSave({ ...f.base(), shotRef: shot.shotRef, positive: '接稳钥匙后松手。', source }, ctx);
  assert.throws(() => f.production().videoPlanSave(f.planInput({ promptRef: boardPrompt.ref, references: [{ slotId: 'image:1', source: 'studio', candidateRef: boardImage.ref }] }), ctx));
});

test('HTTP共享模型目录与配置权限，Token不回显，更新Comfy配置保留视频API凭证', async t => {
  const f = await fixture(t), server = createServer({ application: f.app, instanceId: 'api-test', credentials: [{ token: 'admin-fixture', context: admin }, { token: 'writer-fixture', context: ctx }] });
  t.after(() => server.close());
  const headers = { host: '127.0.0.1', authorization: 'Bearer admin-fixture' }, writer = { ...headers, authorization: 'Bearer writer-fixture' };
  const read = await server.inject({ method: 'POST', url: '/api/configuration/read', headers, payload: {} });
  const input = { expectedRevision: read.json().revision, changes: { videoApi: { autodl: { token: 'api-private-token', enabled: true, maxConcurrent: 2 } } } };
  assert.equal((await server.inject({ method: 'POST', url: '/api/configuration/update', headers: writer, payload: input })).statusCode, 403);
  const saved = await server.inject({ method: 'POST', url: '/api/configuration/update', headers, payload: input });
  assert.equal(saved.statusCode, 200); assert.equal(saved.json().configuration.videoApi.autodl.configured, true); assert.ok(!saved.body.includes('api-private-token'));
  const updated = await server.inject({ method: 'POST', url: '/api/configuration/update', headers, payload: { expectedRevision: saved.json().revision, changes: { comfyui: { apiUrl: '' } } } });
  assert.equal(updated.statusCode, 200); assert.equal(updated.json().configuration.videoApi.autodl.configured, true);
  const models = await server.inject({ method: 'POST', url: '/api/production/video-api/read', headers: writer, payload: {} });
  assert.equal(models.statusCode, 200); assert.equal(models.json().providers[0].models.length, 4); assert.ok(!models.body.includes('api-private-token'));
  const submitted = await server.inject({ method: 'POST', url: '/api/production/job/submit', headers: writer, payload: { ...f.base(), planRef: f.plan.ref, expectedPlanVersion: 1 } });
  assert.equal(submitted.statusCode, 200); assert.equal(f.calls.submit, 0);
  const address = await server.listen({ host: '127.0.0.1', port: 0 }), client = new Client({ name: 'seedance-contract-test', version: '1' });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp'), { requestInit: { headers: { authorization: 'Bearer writer-fixture' } } }) as unknown as Transport);
  const catalog = await client.callTool({ name: 'video_api_read', arguments: {} });
  assert.equal(catalog.isError, undefined); assert.deepEqual(catalog.structuredContent, models.json());
  const plan = await client.callTool({ name: 'video_plan_save', arguments: f.planInput({ api: { ...selection, modelId: 'doubao-seedance-2-0-fast-260128' } }) });
  assert.equal(plan.isError, undefined); assert.ok(Value.Check(ProductionWriteOutputSchema, plan.structuredContent));
  const preview = await client.callTool({ name: 'video_plan_read', arguments: { scopeRef: f.scopeRef, planRef: plan.structuredContent!.ref, planVersion: 1 } });
  assert.equal(preview.isError, undefined);
  const same = await server.inject({ method: 'POST', url: '/api/production/plan/read', headers: writer, payload: { scopeRef: f.scopeRef, planRef: plan.structuredContent!.ref, planVersion: 1 } });
  assert.deepEqual(same.json(), preview.structuredContent); assert.equal(f.calls.submit, 0);
});
