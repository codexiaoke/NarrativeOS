// Disposable browser fixture. All videos and AV tensors below are synthetic;
// it does not connect to a generator or read/write the user's project database.
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { createAccountStore, createMediaFiles, createOutputArtifactFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ComfyClient } from '@narrativeos/core/ports';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
import type { VideoJobRecord } from '@narrativeos/contracts/production';
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-continuation-web-'));
const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
const ontologyPath = resolve('ontologies/filmmaking/versions/0.4.0/manifest.json');
const db = createSqlitePersistence(options), videos = createVideoFiles(join(directory, 'video')), artifacts = createOutputArtifactFiles(join(directory, 'video'));
const fail = async (): Promise<never> => { throw new Error('This isolated browser fixture never generates video.'); };
const comfy: ComfyClient = { submit: fail, inspect: fail, reconcile: fail, cancel: fail, collect: fail };
const ctx: ExecutionContext = { clientId: 'fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const app = createApplication({ persistence: db, system, ontology: loadOntology(ontologyPath), mediaFiles: createMediaFiles(join(directory, 'media')), videoFiles: videos, outputArtifactFiles: artifacts, comfy, getComfyUrl: async () => 'http://127.0.0.1:1' });
const project = app.projectCreate({ name: '潜空间导演台验收（隔离合成素材）', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
const changed = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '隔离场次', operations: [
  { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '隔离灯光样例', blocks: [{ blockRef: 'new:action', kind: 'action', text: '测试图案继续移动。' }] } } },
] }, ctx);
const sceneRef = changed.created.find(row => row.localRef === 'new:scene')!.ref;
const scene = app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!;
const blockRef = (scene.payload.data as { blocks: { blockRef: string }[] }).blocks[0]!.blockRef;
const production = app.production!, read = () => production.productionRead({ scopeRef }, ctx);
let counter = 0;
const base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: `fixture-${counter++}` });
const source = { kind: 'user' as const, note: '仅用于隔离网页验收，合成素材，不是GPU采样结果。' };
const shot = production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title: '合成运动图案', action: '测试图案继续移动。', camera: '固定测试机位', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source }, ctx);
const prompt = production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: 'Synthetic browser acceptance fixture only.', source }, ctx);
const graph = { '1': { class_type: 'Text', inputs: { text: 'Synthetic only' } }, '2': { class_type: 'Timing', inputs: { seconds: 73 / 24 } }, '3': { class_type: 'SaveVideo', inputs: { video: ['2', 0] } } };
const original = production.workflowRegister({ ...base(), name: '普通视频图（无潜空间）', fileName: 'synthetic-original-api.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' },
  durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, imageSlots: [], outputNodeId: '3', source }, ctx);
const first = production.videoPlanSave({ generationMode: 'independent', ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: original.ref, references: [], generationDuration: 73 / 24 }, ctx);
const require = createRequire(resolve('packages/adapters/package.json')), ffmpeg = require('ffmpeg-static') as string;
async function makeVideo(frames: number) {
  const path = join(directory, `synthetic-${frames}.mp4`);
  await new Promise<void>((done, reject) => {
    const child = spawn(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=32x32:r=24', '-frames:v', String(frames), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', path], { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = ''; child.stderr.on('data', bytes => { error += String(bytes); }); child.once('error', reject); child.once('exit', code => code === 0 ? done() : reject(new Error(error)));
  });
  return videos.put(await readFile(path));
}
function latent(frames: number) {
  const temporal = ((frames - 5) / 17) * 5 + 2, audioFrames = Math.round(frames * 40 / 24), videoBytes = 24 * temporal * 2 * 2 * 4, audioBytes = 32 * 2 * audioFrames * 4;
  const header = Buffer.from(JSON.stringify({ 'latent.0.0': { dtype: 'F32', shape: [1, 24, temporal, 2, 2], data_offsets: [0, videoBytes] }, 'latent.0.1': { dtype: 'F32', shape: [1, 32, 2, audioFrames], data_offsets: [videoBytes, videoBytes + audioBytes] } }));
  const size = Buffer.alloc(8); size.writeBigUInt64LE(BigInt(header.length)); return Buffer.concat([size, header, Buffer.alloc(videoBytes + audioBytes)]);
}
async function seedJob(planRef: string, jobRef: string, frames: number, withArchive = true, status: VideoJobRecord['status'] = 'succeeded') {
  const output = await makeVideo(frames), archived = await artifacts.put(latent(frames), 'latent.safetensors');
  const job: VideoJobRecord = { jobRef, planRef, planVersion: 1, status, stage: status === 'failed' ? '隔离失败诊断样例：已保存原片，未验证续接报告' : '隔离合成样例，未执行GPU采样', providerUrl: 'http://127.0.0.1:1',
    output: { assetRef: `synthetic-${frames}`, ...output, createdAt: '2026-10-09T00:00:00Z' }, ...(withArchive ? { outputArtifacts: [{ filename: 'latent.safetensors', ...archived }] } : {}), createdAt: '2026-10-09T00:00:00Z', updatedAt: '2026-10-09T00:01:00Z' };
  db.transaction(tx => { const state = tx.production.read(scopeRef)!; tx.production.save({ ...state, revision: `fixture-seeded-${counter++}`, jobs: [...state.jobs, job] }, state.revision); });
  return archived;
}
const archive = await seedJob(first.ref, 'fixture-source-job', 73);
await seedJob(first.ref, 'fixture-no-latent-job', 73, false);
const targetPrompt = production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: 'Independent target prompt for source-dependency review fixture.', source }, ctx);
const continuationGraph = { ...graph, '4': { class_type: 'NarrativeOSH3LatentLoader', inputs: { filename: '', sha256: '' } }, '5': { class_type: 'NarrativeOSH3Continuation', inputs: { source_end_frames: 73, context_frames: 22, strategy: 'guide', redraw_strength: 0 } } };
const continuationWorkflow = production.workflowRegister({ ...base(), name: '原图已声明续接（隔离）', fileName: 'synthetic-continuation-api.json', apiJson: JSON.stringify(continuationGraph), promptPort: { nodeId: '1', inputName: 'text' },
  durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, imageSlots: [], outputNodeId: '3',
  latentSlots: [{ slotId: 'previous-latent', label: '上段音画潜空间', format: 'narrativeos-h3-av-v1', port: { nodeId: '4', inputName: 'filename' }, sha256Port: { nodeId: '4', inputName: 'sha256' } }],
  continuationControls: { strategy: 'guide', unit: 'frames', sourceEndPort: { nodeId: '5', inputName: 'source_end_frames' }, contextPort: { nodeId: '5', inputName: 'context_frames' }, strategyPort: { nodeId: '5', inputName: 'strategy' } }, source }, ctx);
const next = production.videoPlanSave({ generationMode: 'latent_continuation', ...base(), shotRef: shot.ref, promptRef: targetPrompt.ref, workflowRef: continuationWorkflow.ref, references: [], generationDuration: 107 / 24,
  continuation: { slotId: 'previous-latent', sourceJobRef: 'fixture-source-job', artifactFilename: 'latent.safetensors', sha256: archive.sha256, sourceEndSeconds: 73 / 24, contextSeconds: 22 / 24, newContentStartSeconds: 22 / 24, newContentDurationSeconds: 85 / 24, note: '隔离合成样例，只验收来源、保存与预览；未验证GPU续接。' },
  connectionIntent: { kind: 'continuous', note: '测试同动作延续的保存与范围播放。' } }, ctx);
await seedJob(next.ref, 'fixture-target-job', 107);
await seedJob(next.ref, 'fixture-failed-with-video', 107, true, 'failed');
const legacy = production.videoPlanSave({ ...base(), shotRef: shot.ref, promptRef: targetPrompt.ref, workflowRef: original.ref, references: [], generationDuration: 73 / 24 }, ctx);
const waiting = production.videoPlanSave({ ...base(), generationMode: 'latent_continuation', shotRef: shot.ref, promptRef: targetPrompt.ref, workflowRef: continuationWorkflow.ref, references: [], generationDuration: 107 / 24 }, ctx);
db.close();
const config = defaultApplicationConfig(); config.comfyui = { apiUrl: 'http://127.0.0.1:1' };
const password = crypto.randomUUID();
const configPath = join(directory, 'config.json'), accountPath = join(directory, 'account.json'); await writeFile(configPath, JSON.stringify(config), { mode: 0o600 }); await createAccountStore(accountPath).create(password);
const server = bootstrap({ ...options, ontologyPath, configPath, accountPath, webDirectory: resolve('apps/web/dist'), instanceId: 'continuation-browser-fixture', credentials: [{ token: 'fixture-only', context: ctx }] });
let loseNextPlanResponse = false;
server.addHook('onSend', async (request, _reply, payload) => { if (loseNextPlanResponse && request.url === '/api/production/plan/save') { loseNextPlanResponse = false; return '{"unexpected":"isolated response-loss simulation"}'; } return payload; });
process.stdin.setEncoding('utf8'); process.stdin.on('data', async data => {
  if (String(data).trim() === 'lose-next-plan-response') { loseNextPlanResponse = true; console.log(JSON.stringify({ isolatedSimulation: 'next committed plan response becomes invalid; exact request must be replayed' })); }
  if (String(data).trim() === 'change-source-prompt') {
    const headers = { authorization: 'Bearer fixture-only' };
    const current = (await server.inject({ method: 'POST', url: '/api/production/read', headers, payload: { scopeRef } })).json();
    const response = await server.inject({ method: 'POST', url: '/api/production/prompt/save', headers, payload: { scopeRef, expectedProductionRevision: current.revision, idempotencyKey: `source-change-${counter++}`, promptRef: prompt.ref, shotRef: shot.ref, positive: 'Changed isolated source prompt; fixed old candidate must be explicitly reviewed.', source } });
    console.log(JSON.stringify({ isolatedSimulation: 'source prompt dependency changed through typed business API', status: response.statusCode }));
  }
});
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
console.log(JSON.stringify({ url: `${origin}/?page=production&project=${project.project.projectRef}`, directory, scopeRef, sourceJobRef: 'fixture-source-job', targetJobRef: 'fixture-target-job', legacyPlanRef: legacy.ref, waitingPlanRef: waiting.ref, syntheticOnly: true, password }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.close(); await rm(directory, { recursive: true, force: true }); process.exit(0); });
