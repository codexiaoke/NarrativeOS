/** Isolated real FFmpeg preview fixture; never accesses user data or a generation provider. */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createAccountStore, createConfigurationStore, createMediaFiles, createVideoFiles, ensureApplicationConfig, loadOntology } from '@narrativeos/adapters/files';
import { createFilmRenderer } from '@narrativeos/adapters/rendering';
import { system } from '@narrativeos/adapters/system';
import { createServer } from '@narrativeos/server/http';
const root = await mkdtemp(join(tmpdir(), 'narrativeos-preview-web-')), configPath = join(root, 'config.json');
await ensureApplicationConfig(configPath);
const persistence = createSqlitePersistence({ databasePath: join(root, 'db.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
const videos = createVideoFiles(join(root, 'video'));
const renderer = createFilmRenderer({ root: join(root, 'films'), videoRoot: join(root, 'video'), imageRoot: join(root, 'images'), referenceRoot: join(root, 'references'), fontPath: resolve('packaging/fonts/NotoSansSC-Regular.otf') });
const ctx: ExecutionContext = { clientId: 'preview-browser', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const app = createApplication({ persistence, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')), configuration: createConfigurationStore(configPath),
  mediaFiles: createMediaFiles(join(root, 'media')), videoFiles: videos, filmRenderer: renderer, getComfyUrl: async () => 'http://127.0.0.1:1',
  comfy: { async submit() { throw new Error('This fixture never generates video'); }, async inspect() { throw new Error('unused'); }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } } });
await app.configuration!.configurationUpdate({ expectedRevision: (await app.configuration!.configurationRead(ctx)).revision, changes: { comfyui: { apiUrl: 'http://127.0.0.1:1' } } }, ctx);
const project = app.projectCreate({ name: '预览组装验收（隔离合成素材）', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '合成测试', operations: [
  { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '隔离房间', blocks: [{ blockRef: 'new:action', kind: 'action', text: '测试图案移动。' }] } } },
] }, ctx);
const sceneRef = saved.created[0]!.ref, scene = app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!;
const blockRef = (scene.payload.data as { blocks: { blockRef: string }[] }).blocks[0]!.blockRef;
const production = app.production!, films = production.films!;
const base = () => ({ scopeRef, expectedProductionRevision: production.productionRead({ scopeRef }, ctx).revision, idempotencyKey: system.newRef('op') });
const source = { kind: 'user' as const, note: '隔离合成素材，没有GPU生成或真实客户作品。' };
const a = production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title: '合成图案与原声', action: '图案移动', camera: '固定测试机位', durationSeconds: 1, characterRefs: [], visualSubjectRefs: [], source }, ctx);
const b = production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title: '门口待制作片段', action: '门打开', camera: '固定测试机位', durationSeconds: 1, characterRefs: [], visualSubjectRefs: [], source }, ctx);
const prompt = production.videoPromptSave({ ...base(), shotRef: a.ref, positive: 'Synthetic fixture only', source }, ctx);
const workflow = production.workflowRegister({ ...base(), name: 'synthetic', fileName: 'fixture-api.json', apiJson: JSON.stringify({ '1': { class_type: 'Text', inputs: { text: 'fixture' } }, '2': { class_type: 'Timing', inputs: { seconds: 2 } } }),
  promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, outputNodeId: '2', source }, ctx);
const plan = production.videoPlanSave({ ...base(), generationMode: 'independent', shotRef: a.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 2 }, ctx);
const job = await production.videoJobSubmit({ ...base(), planRef: plan.ref, expectedPlanVersion: 1 }, ctx);
const require = createRequire(resolve('packages/adapters/package.json')), ffmpeg = require('ffmpeg-static') as string, sourcePath = join(root, 'synthetic.mp4');
await new Promise<void>((done, reject) => { const child = spawn(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x256:r=24:d=3', '-f', 'lavfi', '-i', 'sine=frequency=800:sample_rate=48000:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', sourcePath], { stdio: ['ignore', 'ignore', 'pipe'] });
  let errors = ''; child.stderr.on('data', part => { errors += String(part); }); child.once('error', reject); child.once('exit', code => code === 0 ? done() : reject(new Error(errors))); });
const file = await videos.put(await readFile(sourcePath));
persistence.transaction(tx => { const state = structuredClone(tx.production.read(scopeRef)!); const row = state.jobs.find(row => row.jobRef === job.ref)!;
  row.status = 'succeeded'; row.output = { ...file, assetRef: 'synthetic-source', createdAt: system.now() }; const revision = state.revision; state.revision = system.newRef('production_rev'); tx.production.save(state, revision); });
production.sequenceSave({ ...base(), title: '正式顺序讨论样例', entries: [{ kind: 'shot', shotRef: a.ref, jobRef: job.ref, sourceInSeconds: 0.5, durationSeconds: 1 }, { kind: 'shot', shotRef: b.ref, sourceInSeconds: 0, durationSeconds: 1 }], soundCues: [], source }, ctx);
const accounts = createAccountStore(join(root, 'account.json')); await accounts.create('preview-browser-test-2026');
const server = createServer({ application: app, accounts, instanceId: 'preview-test', webDirectory: resolve('apps/web/dist'), credentials: [{ token: 'fixture-only', context: ctx }] });
let advancing: Promise<void> | undefined;
const timer = setInterval(() => { const pending = !advancing && films.pendingExports()[0]; if (pending) advancing = films.advanceExport(pending.scopeRef, pending.exportRef).finally(() => { advancing = undefined; }); }, 100);
const url = await server.listen({ host: '127.0.0.1', port: 0 }); console.log(JSON.stringify({ url: `${url}/?project=${project.project.projectRef}&page=production`, root }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { clearInterval(timer); renderer.shutdown(); await advancing; await server.close(); persistence.close(); await rm(root, { recursive: true, force: true }); });
