// Disposable director UI fixture: synthetic images/video, no external generator or user database.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from '@narrativeos/server/http';
import { createAccountStore, createConfigurationStore, createMediaFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { VideoJobRecord } from '@narrativeos/contracts/production';
import type { ComfyClient } from '@narrativeos/core/ports';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';

const directory = await mkdtemp(join(tmpdir(), 'narrativeos-director-web-'));
const configPath = join(directory, 'config.json'); await writeFile(configPath, JSON.stringify(defaultApplicationConfig()), { mode: 0o600 });
const db = createSqlitePersistence({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
const videos = createVideoFiles(join(directory, 'video'));
const fail = async (): Promise<never> => { throw new Error('This isolated fixture cannot connect to a generator.'); };
const comfy: ComfyClient = { submit: fail, inspect: fail, reconcile: fail, cancel: fail, collect: fail };
const app = createApplication({ persistence: db, system, configuration: createConfigurationStore(configPath), mediaFiles: createMediaFiles(join(directory, 'media')), videoFiles: videos, comfy, getComfyUrl: async () => 'http://127.0.0.1:1', ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')) });
const ctx: ExecutionContext = { clientId: 'director-ui-fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const project = app.projectCreate({ name: '导演台验收 · 隔离合成素材', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'story', summary: '隔离网页测试结构', operations: [
  { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: '测试人物' } } },
  { action: 'entity_create', localRef: 'new:location', payload: { entityType: 'Location', data: { name: '测试房间' } } },
  { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '窗边转身', locationRef: 'new:location', characterRefs: ['new:person'], blocks: [{ blockRef: 'new:action', kind: 'action', text: '测试人物转身，停在窗边。', characterRefs: ['new:person'] }] } } },
] }, ctx);
const personRef = saved.created.find(row => row.localRef === 'new:person')!.ref, locationRef = saved.created.find(row => row.localRef === 'new:location')!.ref;
const sceneRef = saved.created.find(row => row.localRef === 'new:scene')!.ref;
const blockRef = (app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!.payload.data as { blocks: { blockRef: string }[] }).blocks[0]!.blockRef;
const source = { kind: 'user' as const, note: '隔离合成测试，未进行外部生成或画面质量验收。' };
const ffmpeg = createRequire(resolve('packages/adapters/package.json'))('ffmpeg-static') as string;
async function synthetic(name: string, filter: string, video = false, duration = 4) {
  const path = join(directory, name);
  await new Promise<void>((done, reject) => {
    const child = spawn(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', filter, ...(video ? ['-t', String(duration), '-c:v', 'libx264', '-pix_fmt', 'yuv420p'] : ['-frames:v', '1']), '-y', path], { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = ''; child.stderr.on('data', chunk => { error += String(chunk); }); child.once('error', reject); child.once('exit', code => code === 0 ? done() : reject(new Error(error)));
  });
  return readFile(path);
}
const media = app.media!, studio = app.studio!, production = app.production!;
const mediaRead = () => media.mediaRead({ scopeRef, characterRef: personRef, detail: 'full' }, ctx);
const look = media.lookSave({ scopeRef, expectedMediaRevision: mediaRead().revision, idempotencyKey: 'look', characterRef: personRef, name: '日常', description: '测试造型', source }, ctx);
const need = media.requirementSave({ scopeRef, expectedMediaRevision: mediaRead().revision, idempotencyKey: 'need', lookRef: look.ref, purpose: 'full_body', brief: '隔离人物预览测试图', source }, ctx);
const personImage = await media.assetImport({ scopeRef, expectedMediaRevision: mediaRead().revision, idempotencyKey: 'person-image', requirementRef: need.ref, declaredMimeType: 'image/png', dataBase64: (await synthetic('person.png', 'testsrc2=s=320x240:r=1')).toString('base64'), source: { kind: 'user_import', note: '合成图案，只验收预览绑定。' } }, ctx);
const subject = studio.visualSubjectSave({ scopeRef, expectedStudioRevision: studio.studioRead({ scopeRef, detail: 'full' }, ctx).revision, idempotencyKey: 'room', kind: 'scene', anchorRef: locationRef, name: '房间空间四宫格', description: '隔离场景预览测试图', source }, ctx);
const roomImage = await studio.visualImport({ scopeRef, expectedStudioRevision: studio.studioRead({ scopeRef, detail: 'full' }, ctx).revision, idempotencyKey: 'room-image', subjectRef: subject.ref, declaredMimeType: 'image/png', dataBase64: (await synthetic('room.png', 'smptebars=s=320x240:r=1')).toString('base64'), source: { kind: 'user_import', note: '合成图案，只验收预览绑定。' } }, ctx);
let serial = 0;
const read = () => production.productionRead({ scopeRef }, ctx), base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: `fixture-${serial++}` });
const shot = (title: string, durationSeconds: number) => production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title, action: '测试人物转身，停在窗边。', camera: '固定机位，保持场景方向。', durationSeconds, characterRefs: [personRef], visualSubjectRefs: [subject.ref], source }, ctx);
const first = shot('窗边转身', 1.5), second = shot('停下回望', 2.5);
const draft = shot('当前编排里尚未生成的分镜', 3), legacy = shot('旧制作方案，不应混入当前目录', 4);
shot('未编入当前安排的分镜', 3);
const oldText = 'subject_definitions:\n<Subject 1> is a person from <Picture 5>.\nsummary:\nA synthetic preview in the room from <Picture 1>.\ndetailed_description:\n[Shot 1] <Subject 1> turns toward the window in <Picture 1>. ' + 'Keep the movement and room layout readable throughout this synthetic preview. '.repeat(30) + '\n[Shot 2] <Subject 1> pauses and looks back.\noverall_soundscape:\nQuiet test fixture.';
const prompt = production.videoPromptSave({ ...base(), shotRef: first.ref, positive: oldText, source }, ctx);
const graph = { 'person': { class_type: 'LoadImage', inputs: { image: '' } }, 'room': { class_type: 'LoadImage', inputs: { image: '' } },
  'h3': { class_type: 'MiniMaxH3ReferenceToVideo', inputs: { prompt: '', duration: 4, 'ref_images.ref_image_0': ['room', 0], 'ref_images.ref_image_4': ['person', 0] } }, 'save': { class_type: 'SaveVideo', inputs: { video: ['h3', 0] } } };
const workflow = production.workflowRegister({ ...base(), name: '隔离多镜头输入流', fileName: 'synthetic.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: 'h3', inputName: 'prompt' }, durationControl: { port: { nodeId: 'h3', inputName: 'duration' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false },
  imageSlots: [{ slotId: 'person', label: '人物图', role: 'character', port: { nodeId: 'person', inputName: 'image' } }, { slotId: 'room', label: '空间图', role: 'scene', port: { nodeId: 'room', inputName: 'image' } }], outputNodeId: 'save', source }, ctx);
const planInput = () => ({ ...base(), generationMode: 'independent' as const, shotRef: first.ref, promptRef: prompt.ref, workflowRef: workflow.ref, generationDuration: 4, references: [{ slotId: 'person', source: 'character' as const, candidateRef: personImage.ref }, { slotId: 'room', source: 'studio' as const, candidateRef: roomImage.ref }], nativeTimeline: [{ shotRef: first.ref, startSeconds: 0, durationSeconds: 1.5 }, { shotRef: second.ref, startSeconds: 1.5, durationSeconds: 2.5 }] });
const plan = production.videoPlanSave(planInput(), ctx);
const video = await videos.put(await synthetic('video.mp4', 'testsrc2=s=640x360:r=24', true));
const output = { ...video, assetRef: 'fixture-video', createdAt: '2026-10-23T00:00:00Z' };
function updateJob(job: VideoJobRecord) { db.transaction(tx => { const state = tx.production.read(scopeRef)!; tx.production.save({ ...state, revision: `fixture-job-${serial++}`, jobs: [...state.jobs.filter(row => row.jobRef !== job.jobRef), job] }, state.revision); }); }
updateJob({ jobRef: 'fixture-playable', planRef: plan.ref, planVersion: 1, status: 'succeeded', stage: '合成片已保存', providerUrl: 'http://127.0.0.1:1', output, createdAt: '2026-10-23T00:00:00Z', updatedAt: '2026-10-23T00:01:00Z' });
production.videoPromptSave({ ...base(), promptRef: prompt.ref, shotRef: first.ref, positive: oldText.replace('turns toward', 'turns quickly toward'), source }, ctx);
production.videoPlanSave({ ...planInput(), planRef: plan.ref }, ctx);
const waiting: VideoJobRecord = { jobRef: 'fixture-new-result', planRef: plan.ref, planVersion: 2, status: 'queued', stage: '隔离等待样例，不连接算力', providerUrl: 'http://127.0.0.1:1', createdAt: '2026-10-23T00:02:00Z', updatedAt: '2026-10-23T00:02:00Z' };
updateJob(waiting);
const legacyPrompt = production.videoPromptSave({ ...base(), shotRef: legacy.ref, positive: 'Historical synthetic preview.', source }, ctx);
const { nativeTimeline: _legacyTimeline, ...legacyInput } = planInput();
const legacyPlan = production.videoPlanSave({ ...legacyInput, shotRef: legacy.ref, promptRef: legacyPrompt.ref }, ctx);
updateJob({ jobRef: 'fixture-historical', planRef: legacyPlan.ref, planVersion: 1, status: 'succeeded', stage: '历史样例', providerUrl: 'http://127.0.0.1:1', output, createdAt: '2026-10-20T00:00:00Z', updatedAt: '2026-10-25T00:00:00Z' });
production.sequenceSave({ ...base(), title: '旧剪辑安排', entries: [{ kind: 'shot', shotRef: legacy.ref, jobRef: 'fixture-historical', sourceInSeconds: 0, durationSeconds: 4 }], soundCues: [], source }, ctx);
production.sequenceSave({ ...base(), title: '当前剪辑安排', entries: [{ kind: 'shot', shotRef: first.ref, jobRef: 'fixture-playable', sourceInSeconds: 0, durationSeconds: 4 }, { kind: 'shot', shotRef: draft.ref, sourceInSeconds: 0, durationSeconds: 3 }], soundCues: [], source }, ctx);
const secondPerson = await media.assetImport({ scopeRef, expectedMediaRevision: mediaRead().revision, idempotencyKey: 'second-person-image', requirementRef: need.ref, declaredMimeType: 'image/png', dataBase64: (await synthetic('person-second.png', 'color=c=blue:s=320x240:r=1')).toString('base64'), source: { kind: 'user_import', note: '第二段使用独立蓝色图，验收跨段输入切换。' } }, ctx);
const continuationEntries = [];
for (const [index, label, filter, actualDuration] of [[2, '第二段蓝色窗边', 'color=c=blue:s=640x360:r=24', 5], [3, '第三段绿色门口', 'color=c=green:s=640x360:r=24', 3]] as const) {
  const start = shot(`${label}起身`, 2), end = shot(`${label}停步`, 2);
  const text = `subject_definitions:\n<Subject 1> is from <Picture 5>.\nsummary:\nSegment ${index} synthetic preview.\ndetailed_description:\n[Shot 1] Segment ${index}: <Subject 1> stands up in <Picture 1>.\n[Shot 2] Segment ${index}: <Subject 1> stops at the doorway.\noverall_soundscape:\nQuiet fixture.`;
  const prompt = production.videoPromptSave({ ...base(), shotRef: start.ref, positive: text, source }, ctx);
  const input = planInput();
  const plan = production.videoPlanSave({ ...input, shotRef: start.ref, promptRef: prompt.ref, references: input.references.map(reference => reference.slotId === 'person' && index === 2 ? { ...reference, candidateRef: secondPerson.ref } : reference), nativeTimeline: [{ shotRef: start.ref, startSeconds: 0, durationSeconds: 2 }, { shotRef: end.ref, startSeconds: 2, durationSeconds: 2 }] }, ctx);
  const video = await videos.put(await synthetic(`segment-${index}.mp4`, filter, true, actualDuration));
  updateJob({ jobRef: `fixture-segment-${index}`, planRef: plan.ref, planVersion: 1, status: 'succeeded', stage: '连续预览合成片', providerUrl: 'http://127.0.0.1:1', output: { ...video, assetRef: `fixture-video-${index}`, createdAt: '2026-10-23T00:01:00Z' }, createdAt: '2026-10-23T00:01:00Z', updatedAt: '2026-10-23T00:01:00Z' });
  continuationEntries.push({ kind: 'shot' as const, shotRef: start.ref, jobRef: `fixture-segment-${index}`, sourceInSeconds: 0, durationSeconds: actualDuration });
}
const completeEntries = [{ kind: 'shot' as const, shotRef: first.ref, jobRef: 'fixture-playable', sourceInSeconds: 0, durationSeconds: 4 }, ...continuationEntries];
const continuousSequence = production.sequenceSave({ ...base(), title: '连续预览当前安排', entries: [...completeEntries, { kind: 'shot', shotRef: draft.ref, sourceInSeconds: 0, durationSeconds: 3 }], soundCues: [], source }, ctx);
const accounts = createAccountStore(join(directory, 'account.json')); await accounts.create('director-ui-probe-2026');
const server = createServer({ application: app, accounts, webDirectory: resolve('apps/web/dist'), instanceId: 'director-browser-fixture', credentials: [{ token: 'director-fixture-only', context: ctx }] });
process.stdin.setEncoding('utf8'); process.stdin.on('data', input => {
  const command = String(input).trim();
  if (command === 'stop') { void server.close(); return; }
  if (command === 'without-gap') production.sequenceSave({ ...base(), sequenceRef: continuousSequence.ref, title: '连续预览当前安排', entries: completeEntries, soundCues: [], source }, ctx);
  if (command === 'complete-latest') updateJob({ ...waiting, status: 'succeeded', stage: '合成新片已保存', output, updatedAt: '2026-10-23T00:03:00Z' });
  if (command === 'late-old') updateJob({ jobRef: 'fixture-late-old', planRef: plan.ref, planVersion: 1, status: 'succeeded', stage: '旧任务晚返回', providerUrl: 'http://127.0.0.1:1', output, createdAt: '2026-10-22T00:00:00Z', updatedAt: '2026-10-23T00:04:00Z' });
  if (command === 'fail-latest') updateJob({ ...waiting, status: 'failed', stage: '隔离失败样例', updatedAt: '2026-10-23T00:03:00Z' });
  console.log(JSON.stringify({ simulation: command, videos: read().jobs.map(row => ({ ref: row.jobRef, status: row.status })), feedbacks: read().videoFeedbacks }));
});
server.addHook('onClose', async () => { process.stdin.pause(); db.close(); await rm(directory, { recursive: true, force: true }); });
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
console.log(JSON.stringify({ url: `${origin.replace('127.0.0.1', 'localhost')}/?page=production&project=${project.project.projectRef}`, scopeRef, directory, syntheticOnly: true }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void server.close(); });
