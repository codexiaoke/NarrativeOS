// Disposable asset/voice UI fixture; no external generation or user content.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { createAccountStore, createMediaFiles, createReferenceMediaFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-library-web-'));
const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
const db = createSqlitePersistence(options);
const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json')), mediaFiles: createMediaFiles(join(directory, 'media')), referenceMediaFiles: createReferenceMediaFiles(join(directory, 'references')), videoFiles: createVideoFiles(join(directory, 'videos')), getComfyUrl: async () => 'http://127.0.0.1:1', comfy: { async submit() { throw new Error('No external generation in UI fixture'); }, async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { throw new Error('No external collection'); } } });
const ctx: ExecutionContext = { clientId: 'fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '隔离网页验收。' };
const withTasks = process.argv.includes('--tasks') || process.argv.includes('--batches');
async function seed(name: string) {
  const project = app.projectCreate({ name, idempotencyKey: name }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: name + '-seed', summary: '隔离人物', operations: [
    { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: name === '来源作品' ? '阿禾' : '阿树' } } },
  ] }, ctx);
  const characterRef = saved.created[0]!.ref;
  const read = () => app.media!.mediaRead({ scopeRef, characterRef }, ctx);
  const look = app.media!.lookSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: name + '-look', characterRef, name: '日常灰衣', description: '全身灰衣比例参考', source }, ctx);
  const need = app.media!.requirementSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: name + '-need', lookRef: look.ref, purpose: 'full_body', brief: '核对全身比例', source }, ctx);
  if (name === '来源作品') await app.media!.assetImport({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'test-image', requirementRef: need.ref, declaredMimeType: 'image/png', dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', source: { kind: 'user_import', note: '1×1 PNG 传输测试，非视觉质量材料' } }, ctx);
  const wav = Buffer.alloc(2044); wav.write('RIFF', 0); wav.writeUInt32LE(2036, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(2000, 40);
  await app.production!.referenceMediaImport({ scopeRef, expectedProductionRevision: app.production!.productionRead({ scopeRef }, ctx).revision, idempotencyKey: name + '-audio', kind: 'audio', label: name + '静音传输样本', declaredMimeType: 'audio/wav', dataBase64: wav.toString('base64'), source: { kind: 'user_import', note: '静音样本，仅验证文件传输与预览。' } }, ctx);
  if (withTasks) {
    const production = app.production!, read = () => production.productionRead({ scopeRef }, ctx), base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('op') });
    const scene = await app.changesCommit({ scopeRef, expectedRevision: app.projectOpen({ projectRef: project.project.projectRef }, ctx).scope.revision, idempotencyKey: name + '-scene', summary: '隔离任务场次', operations: [{ action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '窗边', blocks: [{ blockRef: 'new:block', kind: 'action', text: '窗帘被风吹起。' }] } } }] }, ctx);
    const shot = production.shotSave({ ...base(), sceneRef: scene.created.find(row => row.localRef === 'new:scene')!.ref, blockRefs: [scene.created.find(row => row.localRef === 'new:block')!.ref], title: '隔离窗帘测试', action: '窗帘被风吹起。', camera: '固定中景', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source }, ctx);
    const prompt = production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: '窗帘被风吹起。', source }, ctx);
    const graph = { '1': { class_type: 'FixtureText', inputs: { text: '' } }, '2': { class_type: 'FixtureDuration', inputs: { seconds: 3 } }, '3': { class_type: 'FixtureOutput', inputs: {} } };
    const workflow = production.workflowRegister({ ...base(), name: '隔离人工API样本', fileName: 'fixture-api.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '3', durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, source }, ctx);
    const plan = production.videoPlanSave({ ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 3 }, ctx);
    if (process.argv.includes('--batches')) production.videoPlanSave({ ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 4 }, ctx);
    for (let index = 0; index < (name === '来源作品' ? 2 : 1); index++) {
      const job = await production.videoJobSubmit({ ...base(), planRef: plan.ref, expectedPlanVersion: 1 }, ctx);
      if (name === '来源作品') production.videoJobCancel({ ...base(), jobRef: job.ref }, ctx);
      else await production.advanceJob(scopeRef, job.ref);
    }
  }
  return project;
}
await seed('来源作品'); const target = await seed('目标作品'); db.close();
const accountPath = join(directory, 'account.json'); await createAccountStore(accountPath).create('script-ui-probe-2026');
const configPath = join(directory, 'config.json'); const config = defaultApplicationConfig(); if (withTasks) config.comfyui = { apiUrl: 'http://127.0.0.1:1' }; await writeFile(configPath, JSON.stringify(config), { mode: 0o600 });
const server = bootstrap({ ...options, ontologyPath: resolve('ontologies/filmmaking/versions/0.2.0/manifest.json'), accountPath, configPath,
  webDirectory: resolve('apps/web/dist'), instanceId: 'library-browser-fixture', credentials: [{ token: 'fixture-only', context: ctx }] });
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
console.log(JSON.stringify({ url: `${origin}/?project=${target.project.projectRef}`, directory, scopeRef: target.scope.scopeRef }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.close(); await rm(directory, { recursive: true, force: true }); });
