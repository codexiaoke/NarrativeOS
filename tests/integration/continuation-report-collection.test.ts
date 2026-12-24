import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, createOutputArtifactFiles, createH3LatentFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ComfyClient } from '@narrativeos/core/ports';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ContinuationRuntimeReportSchema, ProductionReadOutputSchema, type ContinuationRuntimeReport, type WorkflowGraph } from '@narrativeos/contracts/production';

const ctx: ExecutionContext = { clientId: 'codex', permissions: ['read', 'write'], allowedProjectRefs: null };
const ai = { kind: 'ai' as const, note: '外部客户端明确的制作决定；隔离测试。' };
const user = { kind: 'user' as const, note: '用户提供原始API文件。' };
const invalid = (error: unknown) => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT';
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
function latentBytes() {
  const videoBytes = 24 * 57 * 2 * 2 * 4, audioBytes = 32 * 2 * 320 * 4;
  const header = Buffer.from(JSON.stringify({
    'latent.0.0': { dtype: 'F32', shape: [1, 24, 57, 2, 2], data_offsets: [0, videoBytes] },
    'latent.0.1': { dtype: 'F32', shape: [1, 32, 2, 320], data_offsets: [videoBytes, videoBytes + audioBytes] },
  }));
  const size = Buffer.alloc(8); size.writeBigUInt64LE(BigInt(header.length));
  return Buffer.concat([size, header, Buffer.alloc(videoBytes + audioBytes)]);
}
const report: ContinuationRuntimeReport = { schemaVersion: 1, strategy: 'guide', implementation: 'native-guide',
  sourceEndFrames: 192, sourceStartFrames: 170, contextFrames: 22, contextVideoTokens: 7,
  sourceAudioStart: 283, sourceAudioEnd: 320, contextAudioTokens: 37, targetFrameCount: 192,
  newContentStartSeconds: 22 / 24, newContentDurationSeconds: 170 / 24, redrawStrength: 0,
  modelModified: false, samplerModified: false, pixelFallbackUsed: false, qualityAccepted: false };

for (const reportState of ['valid', 'missing', 'invalid', 'mismatch'] as const) test(`续接报告${reportState}：回收原始视频与latent，跨重启保留报告或失败证据且不重提`, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-report-collection-'));
  const databasePath = join(dir, 'data.sqlite'), migrationsDirectory = resolve('packages/adapters/src/sqlite/migrations');
  let persistence = createSqlitePersistence({ databasePath, migrationsDirectory });
  t.after(() => { persistence.close(); rmSync(dir, { recursive: true, force: true }); });
  const latent = latentBytes(), mp4 = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from('ftypisom0000-original-raw-window')]);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
  const wav = Buffer.alloc(44); wav.write('RIFF', 0); wav.write('WAVE', 8);
  const files: Record<string, Buffer> = { 'frame-000000.png': png, 'native-audio.wav': wav, 'latent.safetensors': latent, 'executed-api.json': Buffer.from('{}') };
  if (reportState === 'valid') for (let frame = 1; frame <= 60; frame++) files[`frame-${String(frame).padStart(6, '0')}.png`] = png;
  const packId = 'e'.repeat(32), pack = { filename: 'manifest.json', subfolder: `narrativeos_packs/${packId}`, type: 'output' };
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 1, status: 'auxiliary_files_saved', packId,
    files: Object.entries(files).map(([file, bytes]) => ({ file, sha256: hash(bytes), sizeBytes: bytes.length })) }));
  let submissions = 0, reconciliations = 0, failCollectionOnce = false;
  const inspections: Parameters<ComfyClient['inspect']>[0][] = [];
  const expectedError = reportState === 'missing' ? 'continuation_report_missing' : 'continuation_report_invalid';
  const comfy: ComfyClient = {
    async submit() { submissions++; return { promptId: `remote-${submissions}` }; },
    async inspect(input) {
      inspections.push(input);
      const output = { filename: 'window.mp4', subfolder: '', type: 'output', pack };
      if (input.continuationReportNodeId && ['missing', 'invalid'].includes(reportState)) return { status: 'failed', code: expectedError, output };
      return { status: 'complete', ...output, ...(input.continuationReportNodeId ? { continuationReport: reportState === 'mismatch' ? { ...report, contextFrames: 39 } : report } : {}) };
    },
    async reconcile() { reconciliations++; return undefined; },
    async collect(input) {
      if (failCollectionOnce && input.filename === 'window.mp4') { failCollectionOnce = false; throw new Error('Temporary media collection failure'); }
      return input.filename === 'window.mp4' ? mp4 : input.filename === 'manifest.json' ? manifest : files[input.filename]!;
    },
  };
  const application = () => createApplication({ persistence, system, mediaFiles: createMediaFiles(join(dir, 'media')), videoFiles: createVideoFiles(join(dir, 'video')),
    outputArtifactFiles: createOutputArtifactFiles(join(dir, 'video')), h3LatentFiles: createH3LatentFiles(join(dir, 'video')),
    comfy, getComfyUrl: async () => 'https://comfy.example.test', ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  let app = application(), production = app.production!;
  const project = app.projectCreate({ name: '续接回收测试', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'story', summary: '保存准确场次', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '桌旁', blocks: [{ blockRef: 'new:block', kind: 'action', text: '手继续翻书。' }] } } },
  ] }, ctx);
  const sceneRef = saved.created[0]!.ref, blockRef = (app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!.payload.data as { blocks: { blockRef: string }[] }).blocks[0]!.blockRef;
  const read = () => production.productionRead({ scopeRef }, ctx);
  const graph: WorkflowGraph = { '1': { class_type: 'Text', inputs: { text: 'draft' } }, '2': { class_type: 'Duration', inputs: { value: 8 } },
    '3': { class_type: 'Output', inputs: { frames: ['1', 0] } }, '4': { class_type: 'NarrativeOSOutputPack', inputs: {} } };
  const workflow = (continuing: boolean) => production.workflowRegister({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('workflow'),
    name: continuing ? '用户续接流' : '用户源流', fileName: 'user-api.json', apiJson: JSON.stringify(continuing ? { ...graph,
      '5': { class_type: 'NarrativeOSH3LatentLoader', inputs: { filename: '', sha256: '' } },
      '6': { class_type: 'NarrativeOSH3Continuation', inputs: { previous: ['5', 0], source_end_frames: 192, context_frames: 22, strategy: 'guide', redraw_strength: 0 } },
    } : graph), promptPort: { nodeId: '1', inputName: 'text' },
    durationControl: { port: { nodeId: '2', inputName: 'value' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, imageSlots: [], outputNodeId: '3', outputPackNodeId: '4', source: user,
    ...(continuing ? { latentSlots: [{ slotId: 'av', label: '源AV', format: 'narrativeos-h3-av-v1' as const, port: { nodeId: '5', inputName: 'filename' }, sha256Port: { nodeId: '5', inputName: 'sha256' } }],
      continuationControls: { strategy: 'guide' as const, unit: 'frames' as const, sourceEndPort: { nodeId: '6', inputName: 'source_end_frames' }, contextPort: { nodeId: '6', inputName: 'context_frames' }, reportNodeId: '6' } } : {}) }, ctx);
  const shotPrompt = (name: string) => {
    const shot = production.shotSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('shot'), sceneRef, blockRefs: [blockRef],
      title: name, action: '继续翻书', camera: '侧面近景', durationSeconds: 8, characterRefs: [], visualSubjectRefs: [], source: ai }, ctx);
    const prompt = production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('prompt'), shotRef: shot.ref, positive: name, source: ai }, ctx);
    return { shot, prompt };
  };
  const firstWorkflow = workflow(false), source = shotPrompt('第一段');
  const sourcePlan = production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'source-plan', shotRef: source.shot.ref,
    promptRef: source.prompt.ref, workflowRef: firstWorkflow.ref, generationDuration: 8, references: [] }, ctx);
  const sourceJob = await production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'source-submit', planRef: sourcePlan.ref, expectedPlanVersion: 1 }, ctx);
  for (let step = 0; step < 3; step++) await production.advanceJob(scopeRef, sourceJob.ref);
  assert.equal(read().jobs.find(row => row.jobRef === sourceJob.ref)!.status, 'succeeded');
  const nextWorkflow = workflow(true), next = shotPrompt('第二段');
  const continuation = { slotId: 'av', sourceJobRef: sourceJob.ref, artifactFilename: 'latent.safetensors' as const, sha256: hash(latent), sourceEndSeconds: 8,
    contextSeconds: 22 / 24, newContentStartSeconds: 22 / 24, newContentDurationSeconds: 170 / 24, note: '精确保留原始采样窗口，显式记净新增区间。' };
  const plan = production.videoPlanSave({ generationMode: 'latent_continuation', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'next-plan', shotRef: next.shot.ref,
    promptRef: next.prompt.ref, workflowRef: nextWorkflow.ref, generationDuration: 8, references: [], continuation }, ctx);
  const job = await production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'next-submit', planRef: plan.ref, expectedPlanVersion: 1 }, ctx);
  await production.advanceJob(scopeRef, job.ref); await production.advanceJob(scopeRef, job.ref);
  assert.equal(inspections.at(-1)!.continuationReportNodeId, '6', '只读取用户显式声明的报告节点');
  assert.equal(read().jobs.find(row => row.jobRef === job.ref)!.status, 'collecting');
  if (reportState === 'valid') assert.deepEqual(read().jobs.find(row => row.jobRef === job.ref)!.remoteContinuationReport, report);
  else if (reportState === 'mismatch') {
    const returnedReport = read().jobs.find(row => row.jobRef === job.ref)!.remoteContinuationReport;
    assert.ok(returnedReport && returnedReport.strategy !== 'independent');
    assert.equal(returnedReport.contextFrames, 39, 'schema合法但与计划不符的真实报告仍保留诊断数值');
  }
  else assert.equal(read().jobs.find(row => row.jobRef === job.ref)!.remoteContinuationReportError, expectedError);
  failCollectionOnce = true;
  await production.advanceJob(scopeRef, job.ref);
  assert.equal(read().jobs.find(row => row.jobRef === job.ref)!.status, 'collecting', '失败报告也须继续保全云端已有媒体');
  persistence.close(); persistence = createSqlitePersistence({ databasePath, migrationsDirectory }); app = application(); production = app.production!;
  assert.equal(read().jobs.find(row => row.jobRef === job.ref)!.status, 'collecting');
  if (reportState === 'valid') assert.deepEqual(read().jobs.find(row => row.jobRef === job.ref)!.remoteContinuationReport, report);
  else assert.equal(read().jobs.find(row => row.jobRef === job.ref)!.remoteContinuationReportError, expectedError, '暂时回收失败和重启不能丢失真实报告错误');
  await production.advanceJob(scopeRef, job.ref);
  const completed = read().jobs.find(row => row.jobRef === job.ref)!;
  assert.equal(Value.Check(ProductionReadOutputSchema, read()), true, '最大归档加运行报告也须符合网页/MCP共用输出契约');
  assert.equal(completed.status, reportState === 'valid' ? 'succeeded' : 'failed');
  assert.equal(completed.output!.sha256, hash(mp4)); assert.equal(completed.output!.sizeBytes, mp4.length);
  assert.deepEqual((await production.videoFileRead(scopeRef, job.ref, ctx)).bytes, mp4, '包括失败任务在内保留并可审看原始视频，不裁掉context');
  assert.deepEqual((await production.outputArtifactRead(scopeRef, job.ref, 'latent.safetensors', ctx)).bytes, latent, 'latent也保留完整原始窗口');
  assert.equal(submissions, 2, '重启回收与报告错误不重复提交'); assert.equal(reconciliations, 0);
  assert.equal(production.pendingJobs().some(row => row.jobRef === job.ref), false);
  if (reportState === 'valid') {
    assert.equal(completed.outputArtifacts!.length, 66, '64份合法归档、原manifest和运行报告全部保留');
    const archived = await production.outputArtifactRead(scopeRef, job.ref, 'continuation-report.json', ctx);
    assert.deepEqual(JSON.parse(archived.bytes.toString('utf8')), report);
    assert.equal(Value.Check(ContinuationRuntimeReportSchema, JSON.parse(archived.bytes.toString('utf8'))), true);
    assert.equal(report.qualityAccepted, false); assert.equal(read().videoAdoptions!.length, 0);
  } else {
    assert.equal(completed.errorCode, expectedError);
    if (reportState === 'mismatch') {
      const archived = await production.outputArtifactRead(scopeRef, job.ref, 'continuation-report.json', ctx);
      assert.deepEqual(JSON.parse(archived.bytes.toString('utf8')), { ...report, contextFrames: 39 }, '不能丢失实际错误context报告，也不能改写为预期值');
    }
    assert.throws(() => production.videoAdopt({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'failed-adopt', jobRef: job.ref, note: '不能采用报告失败任务。' }, ctx), invalid);
    assert.throws(() => production.videoPlanSave({ generationMode: 'latent_continuation', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'failed-source', shotRef: next.shot.ref,
      promptRef: next.prompt.ref, workflowRef: nextWorkflow.ref, generationDuration: 8, references: [], continuation: { ...continuation, sourceJobRef: job.ref } }, ctx), invalid);
  }
});
