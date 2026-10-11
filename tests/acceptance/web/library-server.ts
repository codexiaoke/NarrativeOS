// Disposable asset/voice/film UI fixture; --films generates real local test media, never cloud/user media.
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { createAccountStore, createMediaFiles, createReferenceMediaFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createFilmRenderer } from '@narrativeos/adapters/rendering';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-library-web-'));
const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
const db = createSqlitePersistence(options);
const withFilms = process.argv.includes('--films');
const reviewUi = process.argv.includes('--review-ui');
if (reviewUi && !withFilms) throw new Error('--review-ui requires --films');
let filmBytes: Buffer | undefined, audioBytes: Buffer | undefined;
if (withFilms) {
  const ffmpeg = createRequire(resolve('packages/adapters/package.json'))('ffmpeg-static') as string;
  async function run(args: string[]) { await new Promise<void>((done, reject) => { const child = spawn(ffmpeg, ['-v', 'error', '-y', ...args], { stdio: 'inherit' }); child.once('error', reject); child.once('exit', code => code === 0 ? done() : reject(new Error('Local fixture media failed'))); }); }
  await run(['-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=24:d=6', '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(directory, 'fixture.mp4')]);
  await run(['-f', 'lavfi', '-i', 'sine=frequency=2000:sample_rate=48000:duration=6', join(directory, 'fixture.wav')]);
  filmBytes = await readFile(join(directory, 'fixture.mp4')); audioBytes = await readFile(join(directory, 'fixture.wav'));
}
const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json')), mediaFiles: createMediaFiles(join(directory, 'media')), referenceMediaFiles: createReferenceMediaFiles(join(directory, 'references')), videoFiles: createVideoFiles(join(directory, 'video')),
  ...(withFilms ? { filmRenderer: createFilmRenderer({ root: join(directory, 'films'), videoRoot: join(directory, 'video'), imageRoot: join(directory, 'media'), referenceRoot: join(directory, 'references'), fontPath: resolve('packaging/fonts/NotoSansSC-Regular.otf') }) } : {}),
  getComfyUrl: async () => 'http://127.0.0.1:1', comfy: { async submit() { if (withFilms) return { promptId: 'local-fixture' }; throw new Error('No external generation in UI fixture'); }, async inspect() { return withFilms ? { status: 'complete', filename: 'fixture.mp4', subfolder: '', type: 'output' } : { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { if (filmBytes) return filmBytes; throw new Error('No external collection'); } } });
const ctx: ExecutionContext = { clientId: 'fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '隔离网页验收。' };
const withTasks = process.argv.includes('--tasks') || process.argv.includes('--batches') || withFilms || process.argv.includes('--pacing');
async function seed(name: string) {
  const project = app.projectCreate({ name, idempotencyKey: name }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: name + '-seed', summary: '隔离人物', operations: [
    { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: name === '来源作品' ? '阿禾' : '阿树' } } },
  ] }, ctx);
  const characterRef = saved.created[0]!.ref;
  const read = () => app.media!.mediaRead({ scopeRef, characterRef }, ctx);
  const look = app.media!.lookSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: name + '-look', characterRef, name: '日常灰衣', description: '全身灰衣比例参考', source }, ctx);
  const need = app.media!.requirementSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: name + '-need', lookRef: look.ref, purpose: 'full_body', brief: '核对全身比例', source }, ctx);
  if (name === '来源作品' || withFilms) await app.media!.assetImport({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: name + '-test-image', requirementRef: need.ref, declaredMimeType: 'image/png', dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', source: { kind: 'user_import', note: '1×1 PNG 传输测试，非视觉质量材料' } }, ctx);
  const wav = Buffer.alloc(2044); wav.write('RIFF', 0); wav.writeUInt32LE(2036, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(2000, 40);
  await app.production!.referenceMediaImport({ scopeRef, expectedProductionRevision: app.production!.productionRead({ scopeRef }, ctx).revision, idempotencyKey: name + '-audio', kind: 'audio', label: name + (withFilms ? '本机测试音轨' : '静音传输样本'), declaredMimeType: 'audio/wav', dataBase64: (audioBytes ?? wav).toString('base64'), source: { kind: 'user_import', note: '静音样本，仅验证文件传输与预览。' } }, ctx);
  if (withTasks) {
    const production = app.production!, read = () => production.productionRead({ scopeRef }, ctx), base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('op') });
    const scene = await app.changesCommit({ scopeRef, expectedRevision: app.projectOpen({ projectRef: project.project.projectRef }, ctx).scope.revision, idempotencyKey: name + '-scene', summary: '隔离任务场次', operations: [{ action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '窗边', ...(reviewUi ? { characterRefs: [characterRef] } : {}), blocks: [{ blockRef: 'new:block', kind: 'action', text: '窗帘被风吹起。' }] } } }] }, ctx);
    const shot = production.shotSave({ ...base(), sceneRef: scene.created.find(row => row.localRef === 'new:scene')!.ref, blockRefs: [scene.created.find(row => row.localRef === 'new:block')!.ref], title: '隔离窗帘测试', action: '窗帘被风吹起。', camera: '固定中景', durationSeconds: 3, characterRefs: reviewUi ? [characterRef] : [], visualSubjectRefs: [], source }, ctx);
    const prompt = production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: '窗帘被风吹起。', source }, ctx);
    const graph = { '1': { class_type: 'FixtureText', inputs: { text: '' } }, '2': { class_type: 'FixtureDuration', inputs: { seconds: 3 } }, '3': { class_type: 'FixtureOutput', inputs: {} },
      ...(reviewUi ? { '4': { class_type: 'FixtureImage', inputs: { image: 'test.png' } }, '5': { class_type: 'FixtureAudio', inputs: { audio: 'test.wav' } } } : {}) };
    const workflow = production.workflowRegister({ ...base(), name: '隔离人工API样本', fileName: 'fixture-api.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' },
      imageSlots: reviewUi ? [{ slotId: 'person', label: '人物全身参考', role: 'character', port: { nodeId: '4', inputName: 'image' } }] : [],
      ...(reviewUi ? { referenceMediaSlots: [{ slotId: 'audio', label: '参考声音', kind: 'audio' as const, port: { nodeId: '5', inputName: 'audio' } }] } : {}),
      outputNodeId: '3', durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, source }, ctx);
    const plan = production.videoPlanSave({ generationMode: 'independent', ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref,
      references: reviewUi ? [{ slotId: 'person', source: 'character', candidateRef: app.media!.mediaRead({ scopeRef, characterRef }, ctx).candidates[0]!.candidateRef }] : [],
      ...(reviewUi ? { mediaReferences: [{ slotId: 'audio', assetRef: read().referenceMedia![0]!.assetRef }] } : {}),
      generationDuration: 3, pacing: { beats: [{ kind: 'action', blockRef: scene.created.find(row => row.localRef === 'new:block')!.ref, startSeconds: 0, durationSeconds: 3, description: '窗帘扬起后露出窗外景色。' }] } }, ctx);
    if (process.argv.includes('--batches')) production.videoPlanSave({ generationMode: 'independent', ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 4, pacing: { beats: [{ kind: 'action', blockRef: scene.created.find(row => row.localRef === 'new:block')!.ref, startSeconds: 0, durationSeconds: 4, description: '窗帘扬起后露出窗外景色。' }] } }, ctx);
    if (process.argv.includes('--pacing')) {
      production.videoPlanSave({ generationMode: 'independent', ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 6 }, ctx);
      production.videoPlanSave({ generationMode: 'independent', ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 6, pacing: { beats: [{ kind: 'action', blockRef: scene.created.find(row => row.localRef === 'new:block')!.ref, startSeconds: 1, durationSeconds: 2, description: '窗帘扬起后露出窗外景色。' }] } }, ctx);
    }
    for (let index = 0; index < (name === '来源作品' || reviewUi ? 2 : 1); index++) {
      const job = await production.videoJobSubmit({ ...base(), planRef: plan.ref, expectedPlanVersion: 1 }, ctx);
      if (withFilms) { await production.advanceJob(scopeRef, job.ref); await production.advanceJob(scopeRef, job.ref); await production.advanceJob(scopeRef, job.ref); }
      else if (name === '来源作品') production.videoJobCancel({ ...base(), jobRef: job.ref }, ctx);
      else await production.advanceJob(scopeRef, job.ref);
      if (reviewUi && index === 0) {
        production.videoFeedbackSave({ ...base(), jobRef: job.ref, dimension: 'action', atSeconds: 2, description: '隔离问题：2秒处动作', source }, ctx);
        production.videoFeedbackSave({ ...base(), jobRef: job.ref, dimension: 'pacing', atSeconds: 9, description: '隔离问题：整片时间误写为片段时间', source }, ctx);
      }
    }
  }
  return project;
}
await seed('来源作品'); const target = await seed('目标作品');
if (process.argv.includes('--film-tasks')) {
  if (!withFilms) throw new Error('--film-tasks requires --films');
  const production = app.production!, films = production.films!, scopeRef = target.scope.scopeRef, read = () => production.productionRead({ scopeRef }, ctx);
  const base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('op') }), shot = read().shots[0]!, job = read().jobs[0]!;
  const sequence = production.sequenceSave({ ...base(), title: '任务中心本机导出验收', entries: [{ kind: 'shot', shotRef: shot.shotRef, jobRef: job.jobRef, sourceInSeconds: 0.5, durationSeconds: 2.5 }, { kind: 'black', durationSeconds: 0.5 }], soundCues: [], source }, ctx);
  const settings = { width: 1280, height: 720, fps: 24 as const, fit: 'contain' as const };
  const mp4 = films.filmExportSubmit({ ...base(), sequenceRef: sequence.ref, expectedSequenceVersion: 1, settings }, ctx); await films.advanceExport(scopeRef, mp4.ref);
  const cancelled = films.filmExportSubmit({ ...base(), sequenceRef: sequence.ref, expectedSequenceVersion: 1, settings, format: 'otio_bundle' }, ctx); films.filmExportCancel({ ...base(), exportRef: cancelled.ref }, ctx);
}
db.close();
const accountPath = join(directory, 'account.json'); await createAccountStore(accountPath).create('script-ui-probe-2026');
const configPath = join(directory, 'config.json'); const config = defaultApplicationConfig(); if (withTasks) config.comfyui = { apiUrl: 'http://127.0.0.1:1' }; await writeFile(configPath, JSON.stringify(config), { mode: 0o600 });
const server = bootstrap({ ...options, ontologyPath: resolve('ontologies/filmmaking/versions/0.2.0/manifest.json'), accountPath, configPath,
  webDirectory: resolve('apps/web/dist'), instanceId: 'library-browser-fixture', credentials: [{ token: 'fixture-only', context: ctx }] });
if (process.argv.includes('--response-loss')) {
  const paths = new Set(['/api/assets/adopt', '/api/studio/adopt', '/api/production/video/feedback', '/api/production/video/adopt', '/api/production/reference/import']);
  const dropped = new Set<string>();
  server.addHook('onSend', async (request, reply, payload) => {
    if (!paths.has(request.url) || reply.statusCode !== 200 || typeof payload !== 'string') return payload;
    const result = JSON.parse(payload), first = !dropped.has(request.url); dropped.add(request.url);
    console.log(JSON.stringify({ path: request.url, idempotencyKey: (request.body as { idempotencyKey: string }).idempotencyKey, replayed: result.replayed, responseDropped: first }));
    return first ? '{"acknowledgement":"deliberately lost in isolated fixture"}' : payload;
  });
}
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
console.log(JSON.stringify({ url: `${origin}/?project=${target.project.projectRef}`, directory, scopeRef: target.scope.scopeRef }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.close(); await rm(directory, { recursive: true, force: true }); });
