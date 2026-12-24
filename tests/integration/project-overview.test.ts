import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology, loadGuidanceCatalog, createMediaFiles, createVideoFiles } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createServer } from '@narrativeos/server/http';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ProjectOverviewOutputSchema } from '@narrativeos/contracts/projects/overview';
import { ProductionStateSchema, type VideoJobRecord } from '@narrativeos/contracts/production';
const ctx: ExecutionContext = { clientId: 'overview-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const clock = { ...system, now: () => '2026-10-30T10:00:00.000Z' };
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-overview-'));
  const db = createSqlitePersistence({ databasePath: join(root, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  const app = createApplication({ persistence: db, system: clock, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')),
    guidanceCatalog: loadGuidanceCatalog('skills', 'integrations/guidance/catalog.json'), mediaFiles: createMediaFiles(join(root, 'media')),
    videoFiles: createVideoFiles(join(root, 'video')), getComfyUrl: async () => '',
    comfy: { submit: async () => { throw new Error('Unexpected generation'); }, inspect: async () => { throw new Error('Unexpected provider access'); }, reconcile: async () => undefined, collect: async () => { throw new Error('Unexpected collection'); } } });
  t.after(async () => { db.close(); await rm(root, { recursive: true, force: true }); });
  const project = app.projectCreate({ name: '大作品概览夹具', idempotencyKey: 'overview-project' }, ctx), { scopeRef } = project.scope;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'seed', summary: '真实内容与大量制作版本，不请求生成',
    operations: Array.from({ length: 7 }, (_, i) => ({ action: 'entity_create' as const, localRef: 'new:scene' + i,
      payload: { entityType: 'Scene' as const, data: { title: '第' + i + '场', blocks: [{ blockRef: 'new:block' + i, kind: 'action' as const, text: '这是真实保存的正文，不应出现在概览里。'.repeat(100) }] } } })) }, ctx);
  const sceneRef = saved.created[0]!.ref;
  const scene = app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!;
  const blockRef = scene.payload.entityType === 'Scene' ? scene.payload.data.blocks![0]!.blockRef : '';
  const first = app.production!.shotSave({ scopeRef, expectedProductionRevision: 'production:empty', idempotencyKey: 'first-shot', sceneRef,
    title: '原镜头', action: '只用于夹具。', camera: '固定中景', durationSeconds: 3, blockRefs: [blockRef], characterRefs: [], visualSubjectRefs: [], source: { kind: 'ai', note: '隔离测试' } }, ctx);
  const prompted = app.production!.videoPromptSave({ scopeRef, expectedProductionRevision: first.revision, idempotencyKey: 'first-prompt', shotRef: first.ref,
    positive: '这是不应出现在概览中的历史提示全文。'.repeat(100), source: { kind: 'ai', note: '隔离测试' } }, ctx);
  const state = db.read.production.read(scopeRef)!;
  const template = state.shots[0]!, prompt = state.prompts[0]!;
  state.shots = Array.from({ length: 7 }, (_, i) => Array.from({ length: 20 }, (_, j) => ({ ...template, shotRef: 'overview-shot-' + i, version: 20 - j,
    title: '镜头' + i + '第' + (20 - j) + '版', action: '不应传给概览的历史动作。'.repeat(100) }))).flat();
  state.prompts = Array.from({ length: 20 }, (_, i) => ({ ...prompt, promptRef: 'overview-prompt', version: i + 1 }));
  state.prompts.push({ ...prompt, promptRef: 'deleted-prompt', version: 1 }, { ...prompt, promptRef: 'deleted-prompt', version: 2, deletedAt: clock.now() });
  const statuses: VideoJobRecord['status'][] = ['queued', 'submitting', 'running', 'reconciling', 'collecting', 'running', 'succeeded', 'failed', 'cancelled'];
  state.jobs = statuses.map((status, i) => ({ jobRef: 'overview-job-' + i, planRef: 'overview-plan', planVersion: 1, status,
    providerUrl: 'https://unused.example.test/private-provider', stage: '进行状态'.repeat(100), createdAt: clock.now(), updatedAt: clock.now() }));
  assert.ok(Value.Check(ProductionStateSchema, state));
  state.revision = 'production:overview-fixture'; db.transaction(tx => tx.production.save(state, prompted.revision));
  return { root, db, app, project, scopeRef, sceneRef };
}
test('概览按稳定引用取当前版本，限制预览且不返回正文、提示词、供应商或历史全文', async t => {
  const f = await fixture(t), before = JSON.stringify(f.db.read.production.read(f.scopeRef));
  const overview = f.app.projectOverview({ projectRef: f.project.project.projectRef }, ctx);
  assert.ok(Value.Check(ProjectOverviewOutputSchema, overview));
  assert.equal(overview.content.scenes, 7); assert.equal(overview.content.claims, 0);
  assert.equal(overview.content.scenePreview.length, 5); assert.equal(overview.content.scenePreviewTruncated, true);
  assert.equal(overview.production.shots, 7); assert.ok(overview.production.shotPreview.every(row => row.version === 20));
  assert.equal(overview.production.prompts, 1); assert.equal(overview.production.videoJobs.active, 6);
  assert.equal(overview.production.videoJobs.activePreview.length, 5); assert.equal(overview.production.videoJobs.activePreviewTruncated, true);
  assert.equal(overview.production.videoJobs.statuses.find(row => row.status === 'running')!.count, 2);
  const text = JSON.stringify(overview); assert.ok(text.length < 8000);
  assert.doesNotMatch(text, /历史提示全文|真实保存的正文|历史动作|private-provider/);
  assert.equal(JSON.stringify(f.db.read.production.read(f.scopeRef)), before);
  assert.equal(f.app.production!.productionRead({ scopeRef: f.scopeRef }, ctx).shots.length, 140, '既有完整档案入口保持兼容');
});
test('概览复用正式权限与回收边界，内容删除恢复后读取当前数量', async t => {
  const f = await fixture(t), input = { projectRef: f.project.project.projectRef };
  const rejected = (code: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === code;
  assert.throws(() => f.app.projectOverview(input, { ...ctx, allowedProjectRefs: [] }), rejected('FORBIDDEN'));
  assert.throws(() => f.app.projectOverview(input, { ...ctx, permissions: ['write'] }), rejected('FORBIDDEN'));
  const targets = [{ kind: 'entity' as const, ref: f.sceneRef }];
  const preview = f.app.recycle.preview({ scopeRef: f.scopeRef, targets }, ctx);
  // Active video jobs are unrelated to this scene's synthetic history; remove
  // their fixture records so this assertion concerns normal content recovery.
  const state = f.db.read.production.read(f.scopeRef)!; const revision = state.revision; state.jobs=[]; state.shots=[]; state.prompts=[]; state.revision='production:no-dependencies';f.db.transaction(tx=>tx.production.save(state,revision));
  const checked = f.app.recycle.preview({ scopeRef: f.scopeRef, targets }, ctx);
  assert.ok(preview.affected.length);
  const deleted = f.app.recycle.delete({ scopeRef: f.scopeRef, targets, expectedCatalogVersion: checked.catalogVersion, includeDependents: true, reason:'测试移入回收站', idempotencyKey:'delete-scene' },ctx);
  assert.equal(f.app.projectOverview(input,ctx).content.scenes,6);
  await f.app.recycle.restore({scopeRef:f.scopeRef,trashRef:deleted.trashRef,expectedCatalogVersion:f.app.recycle.catalogRead({scopeRef:f.scopeRef},ctx).catalogVersion,idempotencyKey:'restore-scene'},ctx);
  assert.equal(f.app.projectOverview(input,ctx).content.scenes,7);
  const projectTargets=[{kind:'project' as const,ref:input.projectRef}];const p=f.app.recycle.preview({scopeRef:f.scopeRef,targets:projectTargets},ctx);
  f.app.recycle.delete({scopeRef:f.scopeRef,targets:projectTargets,expectedCatalogVersion:p.catalogVersion,includeDependents:true,reason:'测试作品回收',idempotencyKey:'delete-project'},ctx);
  assert.throws(()=>f.app.projectOverview(input,ctx),rejected('NOT_FOUND'));
});
test('MCP 与 HTTP 共享概览契约，固定集合可读且拒绝多余参数', async t => {
  const f=await fixture(t);const server=createServer({application:f.app,instanceId:'overview-test',credentials:[{token:'reader',context:{...ctx,permissions:['read']}}]});
  const address=await server.listen({host:'127.0.0.1',port:0});const client=new Client({name:'overview-client',version:'1'});
  t.after(async()=>{await client.close();await server.close();});
  await client.connect(new StreamableHTTPClientTransport(new URL(address+'/mcp'),{requestInit:{headers:{authorization:'Bearer reader','x-narrativeos-profile':'creation','x-narrativeos-read-format':'compact-v3'}}}) as unknown as Transport);
  const input={projectRef:f.project.project.projectRef};const result=await client.callTool({name:'project_overview',arguments:input});assert.notEqual(result.isError,true);
  const response=await fetch(address+'/api/projects/overview',{method:'POST',headers:{authorization:'Bearer reader','content-type':'application/json'},body:JSON.stringify(input)});
  assert.deepEqual(await response.json(),result.structuredContent);
  assert.ok((await client.listTools()).tools.some(row=>row.name==='project_overview'));
  assert.ok(!(await client.listTools()).tools.some(row=>row.name==='changes_commit'));
  assert.equal((await client.callTool({name:'project_overview',arguments:{...input,includeHistory:true}})).isError,true);
});
