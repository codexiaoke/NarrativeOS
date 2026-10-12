import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { FilmRenderer } from '@narrativeos/core/ports';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, loadOntology, createConfigurationStore, ensureApplicationConfig } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { Value } from '@narrativeos/contracts/common';
import { FilmPreviewReadOutputSchema, type FilmSpec } from '@narrativeos/contracts/films';
const ctx: ExecutionContext = { clientId: 'preview-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '隔离确定性预览测试；视频和渲染器由fixture模拟。' };
test('讨论预览冻结正式顺序、准确候选和缺段，保留原声来源；不采用或生成且重启恢复', async t => {
  const root = mkdtempSync(join(tmpdir(), 'narrativeos-film-preview-'));
  const options = { databasePath: join(root, 'db.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  let persistence = createSqlitePersistence(options), submitted = 0;
  const configPath = join(root, 'config.json'); await ensureApplicationConfig(configPath); const configuration = createConfigurationStore(configPath);
  const specs: FilmSpec[] = [];
  const renderer: FilmRenderer = { shutdown() {}, async check() { return { ready: true, message: 'fixture' }; }, async lookup() { return undefined; },
    async render(input) { specs.push(input.spec); return { sha256: 'b'.repeat(64), mimeType: 'video/mp4', sizeBytes: 12, durationSeconds: 2.5, width: 320, height: 256, fps: 24, hasAudio: true }; },
    async fileSize() { return 12; }, async file() { throw new Error('unused'); } };
  const application = () => createApplication({ persistence, system, configuration,
    autodl: { async list() { return { instances: [], page: 1, totalPages: 0 }; }, async status() { return 'shutdown'; }, async power() { throw new Error('must not auto-start'); } },
    ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')),
    mediaFiles: createMediaFiles(join(root, 'media')), videoFiles: createVideoFiles(join(root, 'video')), filmRenderer: renderer,
    comfy: { async submit() { submitted++; throw new Error('must not generate'); }, async inspect() { throw new Error('unused'); }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } }, getComfyUrl: async () => 'http://fixture.test' });
  let app = application(), production = app.production!, films = production.films!;
  const admin = { ...ctx, permissions: ['read', 'write', 'admin'] as const };
  await app.configuration!.configurationUpdate({ expectedRevision: (await configuration.read()).revision, changes: { comfyui: { apiUrl: 'http://fixture.test' } } }, admin);
  await app.autodl!.settingsSave({ expectedRevision: (await configuration.read()).revision, token: 'fixture-token', binding: { instanceUuid: 'pro-fixture', serverRef: 'comfy:legacy' } }, admin);
  t.after(() => { persistence.close(); rmSync(root, { recursive: true, force: true }); });
  const project = app.projectCreate({ name: '讨论预览fixture', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '测试场次', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '门口', blocks: [{ blockRef: 'new:action', kind: 'action', text: '门打开。' }] } } },
  ] }, ctx);
  const sceneRef = saved.created[0]!.ref, scene = app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!;
  const blockRef = (scene.payload.data as { blocks: { blockRef: string }[] }).blocks[0]!.blockRef;
  const read = () => production.productionRead({ scopeRef }, ctx), base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('op') });
  const a = production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title: '已有片段', action: '门打开', camera: '固定', durationSeconds: 1, characterRefs: [], visualSubjectRefs: [], source }, ctx);
  const b = production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title: '待制作片段', action: '门停住', camera: '固定', durationSeconds: 1, characterRefs: [], visualSubjectRefs: [], source }, ctx);
  const prompt = production.videoPromptSave({ ...base(), shotRef: a.ref, positive: 'Fixture only', source }, ctx);
  const workflow = production.workflowRegister({ ...base(), name: 'fixture', fileName: 'fixture-api.json', apiJson: JSON.stringify({ '1': { class_type: 'Text', inputs: { text: 'fixture' } }, '2': { class_type: 'Save', inputs: { seconds: 2 } } }), promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, outputNodeId: '2', source }, ctx);
  const plan = production.videoPlanSave({ ...base(), generationMode: 'independent', shotRef: a.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 2 }, ctx);
  const job = await production.videoJobSubmit({ ...base(), planRef: plan.ref, expectedPlanVersion: 1 }, ctx);
  persistence.transaction(tx => { const state = structuredClone(tx.production.read(scopeRef)!); const row = state.jobs.find(row => row.jobRef === job.ref)!;
    row.status = 'succeeded'; row.output = { assetRef: 'fixture-video', sha256: 'a'.repeat(64), mimeType: 'video/mp4', sizeBytes: 20, createdAt: system.now() };
    const revision = state.revision; state.revision = system.newRef('production_rev'); tx.production.save(state, revision); });
  const sequence = production.sequenceSave({ ...base(), title: '正式顺序', entries: [{ kind: 'shot', shotRef: a.ref, jobRef: job.ref, sourceInSeconds: 0.5, durationSeconds: 1 },
    { kind: 'shot', shotRef: b.ref, sourceInSeconds: 0, durationSeconds: 1 }, { kind: 'black', durationSeconds: 0.5 }], soundCues: [], source,
    postProduction: { originalAudioGain: 0.2, subtitles: [], graphics: [], audioOverlays: [], subtitleStyle: { color: '#FFFFFF', fontSize: 22, position: 'bottom' } } }, ctx);
  const settings = { width: 320, height: 256, fps: 24 as const, fit: 'contain' as const };
  assert.throws(() => films.filmExportSubmit({ ...base(), sequenceRef: sequence.ref, expectedSequenceVersion: 1, settings }, ctx));
  const input = { ...base(), sequenceRef: sequence.ref, expectedSequenceVersion: 1, settings };
  assert.throws(() => films.filmPreviewSubmit(input, { ...ctx, permissions: ['read'] }));
  assert.throws(() => films.filmPreviewSubmit({ ...input, expectedSequenceVersion: 2 }, ctx));
  const preview = films.filmPreviewSubmit(input, ctx); assert.equal(films.filmPreviewSubmit(input, ctx).replayed, true);
  assert.equal(specs.length, 0); assert.equal(submitted, 0);
  let result = films.filmPreviewRead({ scopeRef }, ctx); assert.ok(Value.Check(FilmPreviewReadOutputSchema, result));
  assert.equal(result.previews[0]!.originalSources[0]!.jobRef, job.ref);
  assert.equal(result.previews[0]!.originalSources[0]!.sourceInSeconds, 0.5);
  assert.equal(result.previews[0]!.missingEntries.length, 1); assert.equal(result.previews[0]!.missingEntries[0]!.atSeconds, 1);
  assert.equal(result.previews[0]!.missingEntries[0]!.reason, 'unselected');
  persistence.close(); persistence = createSqlitePersistence(options); app = application(); production = app.production!; films = production.films!;
  await films.advanceExport(scopeRef, preview.ref); assert.equal(specs.length, 1);
  assert.deepEqual(specs[0]!.entries.map(row => row.kind), ['video', 'black', 'black']); assert.equal(specs[0]!.postProduction, undefined);
  assert.deepEqual(specs[0]!.audioFiles, []); assert.equal((specs[0]!.entries[1] as { label?: string }).label, '待制作：待制作片段');
  result = films.filmPreviewRead({ scopeRef }, ctx); assert.equal(result.previews[0]!.status, 'succeeded'); assert.match(result.previews[0]!.stage, /缺 1 段/);
  assert.equal(submitted, 0); assert.equal(persistence.read.production.read(scopeRef)!.videoAdoptions?.length ?? 0, 0);
  assert.equal(read().sequences.length, 1); assert.equal(read().filmExports[0]!.title, '讨论预览 · 正式顺序');
  assert.throws(() => films.filmPreviewRead({ scopeRef }, { ...ctx, allowedProjectRefs: ['other'] }));
  const waiting = await production.videoJobSubmit({ ...base(), planRef: plan.ref, expectedPlanVersion: 1 }, ctx);
  await production.advanceJob(scopeRef, waiting.ref);
  const paused = read().jobs.find(row => row.jobRef === waiting.ref)!;
  assert.equal(paused.status, 'queued'); assert.match(paused.stage, /等待实例开机/); assert.equal(submitted, 0);
  const revision = read().revision; await production.advanceJob(scopeRef, waiting.ref); assert.equal(read().revision, revision, 'unchanged pause reason does not churn revisions');
});
