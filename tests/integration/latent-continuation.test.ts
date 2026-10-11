import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, createOutputArtifactFiles, createH3LatentFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ComfyClient, MediaInspector } from '@narrativeos/core/ports';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { LatentInspectOutputSchema, type VideoPlanSaveInput, type WorkflowGraph } from '@narrativeos/contracts/production';

const ctx: ExecutionContext = { clientId: 'codex', permissions: ['read', 'write'], allowedProjectRefs: null };
const imported = { kind: 'user' as const, note: '用户提供的原始API图；隔离测试，不生成真实作品。' };
const ai = { kind: 'ai' as const, note: '外部客户端保存明确制作决定。' };
const code = (error: unknown) => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT';
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
function latentBytes() {
  const videoSize = 1 * 24 * 57 * 2 * 2 * 4, audioSize = 1 * 32 * 2 * 320 * 4;
  const header = Buffer.from(JSON.stringify({
    'latent.0.0': { dtype: 'F32', shape: [1, 24, 57, 2, 2], data_offsets: [0, videoSize] },
    'latent.0.1': { dtype: 'F32', shape: [1, 32, 2, 320], data_offsets: [videoSize, videoSize + audioSize] },
  }));
  const length = Buffer.alloc(8); length.writeBigUInt64LE(BigInt(header.length));
  return Buffer.concat([length, header, Buffer.alloc(videoSize + audioSize)]);
}

test('潜变量续接固定来源与原始窗口，所有提交入口实际回读；源返修沿链提示复核', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-continuation-'));
  const db = createSqlitePersistence({ databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const latent = latentBytes(), packId = 'a'.repeat(32);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
  const wav = Buffer.alloc(44); wav.write('RIFF', 0); wav.write('WAVE', 8);
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from('ftypisom0000')]);
  const auxiliary: Record<string, Buffer> = { 'frame-000000.png': png, 'native-audio.wav': wav, 'executed-api.json': Buffer.from('{}'), 'latent.safetensors': latent };
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 1, status: 'auxiliary_files_saved', packId,
    files: Object.entries(auxiliary).map(([file, bytes]) => ({ file, sizeBytes: bytes.length, sha256: hash(bytes) })) }));
  const submissions: Parameters<ComfyClient['submit']>[0][] = [];
  const comfy: ComfyClient = {
    async submit(input) { submissions.push(input); if (input.latentReferences) assert.deepEqual(await input.readLatentArtifact!(input.latentReferences[0]!.sha256), latent); return { promptId: `remote-${submissions.length}` }; },
    async inspect() { return { status: 'complete', filename: 'shot.mp4', subfolder: '', type: 'output', pack: { filename: 'manifest.json', subfolder: `narrativeos_packs/${packId}`, type: 'output' } }; },
    async reconcile() { return undefined; },
    async collect(input) { return input.filename === 'manifest.json' ? manifest : auxiliary[input.filename] ?? mp4; },
  };
  let actualDuration = 8;
  const inspector: MediaInspector = {
    async inspect(sourceSha256, selection) { return { inspectionRef: 'b'.repeat(64), sourceSha256, processorVersion: '1', durationSeconds: actualDuration,
      fps: 24, width: 32, height: 32, hasAudio: true, selection, artifacts: [] }; },
    async lookup() { throw new Error('unused'); }, async file() { throw new Error('unused'); },
  };
  const app = createApplication({ persistence: db, system, mediaFiles: createMediaFiles(join(dir, 'media')), videoFiles: createVideoFiles(join(dir, 'video')),
    outputArtifactFiles: createOutputArtifactFiles(join(dir, 'video')), h3LatentFiles: createH3LatentFiles(join(dir, 'video')), mediaInspector: inspector,
    comfy, getComfyUrl: async () => 'https://comfy.example.test', ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  const production = app.production!, project = app.projectCreate({ name: '续接边界测试', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'story', summary: '准确场次', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '桌旁', blocks: [{ blockRef: 'new:block', kind: 'action', text: '翻开本子。' }] } } },
  ] }, ctx);
  const sceneRef = saved.created[0]!.ref, blockRef = (app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!.payload.data as { blocks: { blockRef: string }[] }).blocks[0]!.blockRef;
  const read = () => production.productionRead({ scopeRef }, ctx);
  const graph: WorkflowGraph = { '1': { class_type: 'Text', inputs: { text: 'draft' } },
    '2': { class_type: 'Duration', inputs: { value: 8 } }, '3': { class_type: 'Output', inputs: { frames: ['1', 0] } },
    '4': { class_type: 'NarrativeOSOutputPack', inputs: {} } };
  const register = (apiGraph: WorkflowGraph, latentFlow = false) => production.workflowRegister({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('workflow'),
    name: latentFlow ? '用户续接图' : '用户基准图', fileName: 'user-api.json', apiJson: JSON.stringify(apiGraph), promptPort: { nodeId: '1', inputName: 'text' },
    durationControl: { port: { nodeId: '2', inputName: 'value' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, imageSlots: [], outputNodeId: '3', outputPackNodeId: '4', source: imported,
    ...(latentFlow ? { latentSlots: [{ slotId: 'av', label: '源AV', format: 'narrativeos-h3-av-v1' as const, port: { nodeId: '5', inputName: 'filename' }, sha256Port: { nodeId: '5', inputName: 'sha256' } }],
      continuationControls: { strategy: 'guide' as const, unit: 'frames' as const, sourceEndPort: { nodeId: '6', inputName: 'source_end_frames' }, contextPort: { nodeId: '6', inputName: 'context_frames' }, strategyPort: { nodeId: '6', inputName: 'strategy' } } } : {}) }, ctx);
  const workflow = register(graph);
  const shotPrompt = (name: string) => {
    const shot = production.shotSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('shot'), sceneRef, blockRefs: [blockRef],
      title: name, action: '翻本子', camera: '侧面', durationSeconds: 8, characterRefs: [], visualSubjectRefs: [], source: ai }, ctx);
    const prompt = production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('prompt'), shotRef: shot.ref, positive: name, source: ai }, ctx);
    return { shot, prompt };
  };
  const source = shotPrompt('上段'), sourcePlan = production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'source-plan',
    shotRef: source.shot.ref, promptRef: source.prompt.ref, workflowRef: workflow.ref, generationDuration: 8, references: [] }, ctx);
  async function complete(planRef: string, version: number) {
    const job = await production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('submit'), planRef, expectedPlanVersion: version }, ctx);
    for (let step = 0; step < 3; step++) await production.advanceJob(scopeRef, job.ref);
    assert.equal(read().jobs.find(row => row.jobRef === job.ref)!.status, 'succeeded'); return job;
  }
  const sourceJob = await complete(sourcePlan.ref, sourcePlan.version!);
  const beforeInspect = read().revision;
  const inspected = await production.latentInspect({ scopeRef, jobRef: sourceJob.ref }, ctx);
  assert.equal(inspected.status, 'available'); assert.equal(inspected.metadata?.video.frameCount, 192);
  assert.equal(Value.Check(LatentInspectOutputSchema, inspected), true); assert.equal(JSON.stringify(inspected).includes('dataBase64'), false);
  assert.equal(inspected.sourceNeedsReview, false); assert.equal(inspected.actualVideo?.durationSeconds, 8);
  assert.equal(read().revision, beforeInspect, '只读归档核对不写采用、质量或制作修订');
  const next = shotPrompt('下一段');
  const latentGraph: WorkflowGraph = { ...graph, '5': { class_type: 'NarrativeOSH3LatentLoader', inputs: { filename: '', sha256: '' } },
    '6': { class_type: 'NarrativeOSH3Continuation', inputs: { previous: ['5', 0], context_frames: 22, source_end_frames: 192, strategy: 'guide' } } };
  const nextWorkflow = register(latentGraph, true);
  const selection = { slotId: 'av', sourceJobRef: sourceJob.ref, artifactFilename: 'latent.safetensors' as const, sha256: hash(latent), sourceEndSeconds: 8,
    contextSeconds: 22 / 24, newContentStartSeconds: 22 / 24, newContentDurationSeconds: 170 / 24, note: '准确源候选末尾，同一翻书动作继续；尚未画面验收。' };
  const declaredWorkflow = read().workflows.find(row => row.workflowRef === nextWorkflow.ref)!;
  const clockWorkflow = (fps: number | undefined, unit: 'seconds' | 'frames' | 'fixed', h3 = true) => production.workflowRegister({
    scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('clock_workflow'), name: '采样时钟核对', fileName: 'user-clock.json',
    apiJson: JSON.stringify({ ...(h3 ? latentGraph : graph), '2': { class_type: 'Duration', inputs: { value: unit === 'seconds' ? 8 : 192 } },
      ...(fps !== undefined ? { '7': { class_type: 'FrameRate', inputs: { value: fps } } } : {}) }),
    promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '3', source: imported,
    ...(unit !== 'fixed' ? { durationControl: { port: { nodeId: '2', inputName: 'value' }, unit, minimum: 1, maximum: unit === 'frames' ? 480 : 15, integer: unit === 'frames' } }
      : { totalFramesPort: { nodeId: '2', inputName: 'value' } }),
    ...(fps !== undefined ? { frameRatePort: { nodeId: '7', inputName: 'value' } } : {}),
    ...(h3 ? { latentSlots: declaredWorkflow.latentSlots!, continuationControls: declaredWorkflow.continuationControls! } : {}),
  }, ctx);
  for (const fps of [32, 120]) for (const unit of ['seconds', 'frames', 'fixed'] as const)
    assert.throws(() => clockWorkflow(fps, unit), code, 'H3输出重定时不能冒充原生24FPS采样时钟');
  assert.throws(() => clockWorkflow(undefined, 'frames'), code);
  assert.throws(() => clockWorkflow(undefined, 'fixed'), code);
  const nativeFrames = clockWorkflow(24, 'frames');
  assert.throws(() => production.videoPlanSave({ generationMode: 'latent_continuation', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'native-over-fifteen', shotRef: next.shot.ref,
    promptRef: next.prompt.ref, workflowRef: nativeFrames.ref, generationDuration: 480, references: [], continuation: selection }, ctx), code);
  const validFrames = production.videoPlanSave({ generationMode: 'latent_continuation', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'native-valid-frame-window', shotRef: next.shot.ref,
    promptRef: next.prompt.ref, workflowRef: nativeFrames.ref, generationDuration: 345, references: [], continuation: selection }, ctx);
  assert.equal(read().plans.find(row => row.planRef === validFrames.ref)!.generationDuration, 345);
  const nativeSeconds = clockWorkflow(24, 'seconds');
  for (const seconds of [15, 8.1]) assert.throws(() => production.videoPlanSave({ generationMode: 'latent_continuation', scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: system.newRef('native_invalid_seconds'), shotRef: next.shot.ref, promptRef: next.prompt.ref, workflowRef: nativeSeconds.ref,
    generationDuration: seconds, references: [], continuation: selection }, ctx), code);
  assert.doesNotThrow(() => production.videoPlanSave({ generationMode: 'latent_continuation', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'native-valid-seconds-window', shotRef: next.shot.ref,
    promptRef: next.prompt.ref, workflowRef: nativeSeconds.ref, generationDuration: 14.375, references: [], continuation: selection }, ctx));
  const ordinaryFrames = clockWorkflow(32, 'frames', false);
  assert.doesNotThrow(() => production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'ordinary-output-frame-clock', shotRef: next.shot.ref,
    promptRef: next.prompt.ref, workflowRef: ordinaryFrames.ref, generationDuration: 480, references: [] }, ctx), '普通API图仍按自己声明的时钟执行');
  const ordinarySeconds = clockWorkflow(undefined, 'seconds', false);
  assert.doesNotThrow(() => production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'ordinary-fifteen-seconds', shotRef: next.shot.ref,
    promptRef: next.prompt.ref, workflowRef: ordinarySeconds.ref, generationDuration: 15, references: [] }, ctx));
  const base: VideoPlanSaveInput = { generationMode: 'latent_continuation', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'next-plan', shotRef: next.shot.ref,
    promptRef: next.prompt.ref, workflowRef: nextWorkflow.ref, generationDuration: 8, references: [], continuation: selection,
    connectionIntent: { kind: 'continuous', note: '外部客户端决定同动作延续。' } };
  for (const invalid of [
    { ...selection, sha256: '0'.repeat(64) }, { ...selection, sourceJobRef: 'other-scope-job' },
    { ...selection, sourceEndSeconds: 191 / 24 }, { ...selection, contextSeconds: 2, newContentStartSeconds: 1 },
    { ...selection, newContentDurationSeconds: 8 }, { ...selection, redrawStrength: 0.1 },
  ]) assert.throws(() => production.videoPlanSave({ ...base, idempotencyKey: system.newRef('invalid'), continuation: invalid }, ctx), error => error instanceof BusinessError);
  assert.throws(() => production.videoPlanSave({ ...base, idempotencyKey: 'wrong-workflow', workflowRef: workflow.ref }, ctx), code);
  const { continuation: _continuation, ...withoutContinuation } = base;
  const pendingSource = production.videoPlanSave({ ...withoutContinuation, idempotencyKey: 'no-latent' }, ctx);
  assert.equal(read().plans.find(row => row.planRef === pendingSource.ref)!.generationMode, 'latent_continuation');
  await assert.rejects(production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'pending-source-submit', planRef: pendingSource.ref, expectedPlanVersion: 1 }, ctx), code);
  base.expectedProductionRevision = read().revision;
  const nextPlan = production.videoPlanSave(base, ctx);
  assert.deepEqual(production.videoPlanSave(base, ctx), { ...nextPlan, replayed: true });
  const record = read().plans.find(row => row.planRef === nextPlan.ref)!;
  assert.equal(record.continuation!.sourcePlanVersion, 1); assert.equal(record.continuation!.sourceVideoSha256, inspected.sourceVideoSha256);
  assert.equal(record.connectionIntent!.kind, 'continuous'); assert.equal(read().videoAdoptions!.length, 0);
  assert.throws(() => production.videoPlanSave({ ...base, expectedProductionRevision: read().revision, idempotencyKey: 'self', planRef: sourcePlan.ref,
    shotRef: source.shot.ref, promptRef: source.prompt.ref }, ctx), code);
  const jobInput = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('submit'), planRef: nextPlan.ref, expectedPlanVersion: nextPlan.version! });
  actualDuration = 7;
  assert.equal((await production.latentInspect({ scopeRef, jobRef: sourceJob.ref }, ctx)).status, 'unsupported');
  const jobsBefore = read().jobs.length, revisionBefore = read().revision;
  await assert.rejects(() => production.videoJobSubmit(jobInput(), ctx), code);
  await assert.rejects(() => production.videoBatchSubmit({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'bad-batch', name: '坏源', items: [{ planRef: nextPlan.ref, expectedPlanVersion: 1 }], source: ai }, ctx), code);
  assert.equal(read().jobs.length, jobsBefore); assert.equal(read().revision, revisionBefore);
  actualDuration = 8;
  const latentPath = join(dir, 'video', hash(latent).slice(0, 2), hash(latent));
  writeFileSync(latentPath, Buffer.from('corrupted archive'));
  assert.equal((await production.latentInspect({ scopeRef, jobRef: sourceJob.ref }, ctx)).status, 'corrupt');
  await assert.rejects(() => production.videoJobSubmit(jobInput(), ctx), code);
  writeFileSync(latentPath, latent);
  const nextJob = await complete(nextPlan.ref, nextPlan.version!);
  assert.equal(submissions[1]!.continuation!.sourceEndSeconds, 8); assert.equal(submissions[1]!.latentReferences![0]!.sha256, hash(latent));
  const nextInspect = await production.latentInspect({ scopeRef, jobRef: nextJob.ref }, ctx);
  assert.equal(nextInspect.lineage[0]!.jobRef, sourceJob.ref);
  const final = shotPrompt('第三段');
  const finalPlan = production.videoPlanSave({ ...base, expectedProductionRevision: read().revision, idempotencyKey: 'final-plan', shotRef: final.shot.ref, promptRef: final.prompt.ref,
    continuation: { ...selection, sourceJobRef: nextJob.ref } }, ctx);
  const queued = await production.videoJobSubmit({ ...jobInput(), planRef: finalPlan.ref, expectedPlanVersion: 1 }, ctx);
  const alternative = await complete(sourcePlan.ref, sourcePlan.version!);
  production.videoAdopt({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'different-source-adopted', jobRef: alternative.ref, note: '用户明确选择另一条源候选。' }, ctx);
  assert.ok(read().planReviews.find(row => row.ref === nextPlan.ref)!.reasons.includes('continuation_source_changed'), '源采用候选改变也须回查下游，不能替换其绑定');
  production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'source-repaired', promptRef: source.prompt.ref, shotRef: source.shot.ref, positive: '修正胶带动作。', source: ai }, ctx);
  const changed = read();
  assert.ok(changed.planReviews.find(row => row.ref === nextPlan.ref)!.reasons.includes('continuation_source_changed'));
  assert.ok(changed.planReviews.find(row => row.ref === finalPlan.ref)!.reasons.includes('continuation_source_changed'));
  assert.equal(changed.plans.find(row => row.planRef === nextPlan.ref)!.continuation!.sourceJobRef, sourceJob.ref, '源变化只提示复核，不能静默换成latest');
  await production.advanceJob(scopeRef, queued.ref);
  assert.equal(read().jobs.find(row => row.jobRef === queued.ref)!.status, 'failed'); assert.equal(submissions.length, 3, '排队后源变化不能继续调用供应商');
  await assert.rejects(() => production.videoJobRetry({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'unsafe-retry', jobRef: queued.ref }, ctx), code);
  await assert.rejects(() => production.latentInspect({ scopeRef, jobRef: sourceJob.ref }, { ...ctx, allowedProjectRefs: [] }), error => error instanceof BusinessError && error.detail.code === 'FORBIDDEN');

  const staleDraft = production.videoPlanSave({ ...base, expectedProductionRevision: read().revision, idempotencyKey: 'stale-source-draft' }, ctx);
  assert.ok(read().planReviews.find(row => row.ref === staleDraft.ref)!.reasons.includes('continuation_source_changed'), '旧源可保存草稿，不逼用户生成新源；执行前仍需明确决定');
  const reviewInput = { scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'reject-old-source', targetPlanRef: nextPlan.ref, expectedPlanVersion: 1,
    sourceJobRef: sourceJob.ref, artifactSha256: hash(latent), decision: 'reject' as const, note: '客户端复查后决定不在这版下一段中复用此源。', source: ai };
  assert.throws(() => production.continuationSourceReviewSave({ ...reviewInput, idempotencyKey: 'wrong-review-hash', artifactSha256: '0'.repeat(64) }, ctx), code);
  assert.throws(() => production.continuationSourceReviewSave({ ...reviewInput, idempotencyKey: 'wrong-review-version', expectedPlanVersion: 2 }, ctx), error => error instanceof BusinessError && error.detail.code === 'REVISION_CONFLICT');
  assert.throws(() => production.continuationSourceReviewSave(Object.assign({}, reviewInput, { idempotencyKey: 'fake-server-fingerprint', sourceDependencyFingerprint: '0'.repeat(64) }), ctx), code);
  const rejected = production.continuationSourceReviewSave(reviewInput, ctx);
  assert.deepEqual(production.continuationSourceReviewSave(reviewInput, ctx), { ...rejected, replayed: true });
  assert.ok(read().planReviews.find(row => row.ref === nextPlan.ref)!.reasons.includes('continuation_source_review_rejected'));
  await assert.rejects(() => production.videoJobSubmit(jobInput(), ctx), code);
  const adoptionsBeforeReview = read().videoAdoptions!.length;
  const reuse = production.continuationSourceReviewSave({ ...reviewInput, expectedProductionRevision: read().revision, idempotencyKey: 'explicit-reuse-old-source', decision: 'reuse',
    note: '客户端对照新版源提示与实片，明确保留这条旧源的翻书状态；只用于此目标版本，不宣称全片质量通过。' }, ctx);
  assert.equal(read().planReviews.some(row => row.ref === nextPlan.ref), false, '准确目标的显式reuse解除来源变化提示');
  assert.ok(read().planReviews.find(row => row.ref === staleDraft.ref)!.reasons.includes('continuation_source_changed'), '复核不解除别的目标准确绑定');
  assert.ok(read().planReviews.find(row => row.ref === finalPlan.ref)!.reasons.includes('continuation_source_changed'), '上游reuse不自动放行下游');
  assert.equal((await production.latentInspect({ scopeRef, jobRef: sourceJob.ref }, ctx)).sourceNeedsReview, true, '复核不把旧源候选全局通过');
  assert.equal(read().videoAdoptions!.length, adoptionsBeforeReview);
  const reviewedRecord = read().continuationSourceReviews!.find(row => row.reviewRef === reuse.ref)!;
  assert.match(reviewedRecord.sourceDependencyFingerprint, /^[a-f0-9]{64}$/);
  const reviewedRevision = read().revision;
  await production.latentInspect({ scopeRef, jobRef: sourceJob.ref }, ctx);
  assert.equal(read().revision, reviewedRevision); assert.equal(read().planReviews.some(row => row.ref === nextPlan.ref), false, '复核记录写入本身与只读inspect不使指纹失效');
  writeFileSync(latentPath, Buffer.from('corrupted after review'));
  await assert.rejects(() => production.videoJobSubmit(jobInput(), ctx), code);
  writeFileSync(latentPath, latent);
  const reusedJob = await complete(nextPlan.ref, 1);
  assert.equal(read().jobs.find(row => row.jobRef === reusedJob.ref)!.status, 'succeeded', '明确复核后可复用旧源，不必重新生成源段');
  assert.equal(read().plans.find(row => row.planRef === nextPlan.ref)!.continuation!.sourceJobRef, sourceJob.ref);
  shotPrompt('与此源链无关的镜头');
  production.continuationSourceReviewSave({ ...reviewInput, expectedProductionRevision: read().revision, targetPlanRef: staleDraft.ref,
    idempotencyKey: 'reject-other-target', note: '客户端只拒绝另一份草稿的准确旧源，不覆盖其他目标。' }, ctx);
  assert.equal(read().planReviews.some(row => row.ref === nextPlan.ref), false, '无关镜头、其他目标复核和生成结果回收不使本条源指纹失效');
  production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'source-repaired-again', promptRef: source.prompt.ref, shotRef: source.shot.ref,
    positive: '再次修改源镜头的翻书动作说明。', source: ai }, ctx);
  assert.ok(read().planReviews.find(row => row.ref === nextPlan.ref)!.reasons.includes('continuation_source_review_required'), '相同变化原因再次发生也使服务指纹失效');
  assert.ok(read().planReviews.find(row => row.ref === staleDraft.ref)!.reasons.includes('continuation_source_review_rejected'), '源再次变化不把客户端明确拒绝自动翻为复用');
  assert.equal(read().continuationSourceReviews!.find(row => row.reviewRef === reuse.ref)!.decision, 'reuse', '历史判断仅留追溯，不静默改写');
  await assert.rejects(() => production.videoJobSubmit(jobInput(), ctx), code);
  const nextVersion = production.videoPlanSave({ ...base, planRef: nextPlan.ref, expectedProductionRevision: read().revision, idempotencyKey: 'next-target-version' }, ctx);
  assert.equal(nextVersion.version, 2);
  assert.ok(read().planReviews.find(row => row.ref === nextPlan.ref)!.reasons.includes('continuation_source_changed'), '旧目标版本的reuse不能放行新版');
  assert.throws(() => production.continuationSourceReviewSave({ ...reviewInput, expectedProductionRevision: read().revision, idempotencyKey: 'stale-target-review' }, ctx), error => error instanceof BusinessError && error.detail.code === 'REVISION_CONFLICT');

  // Persist isolated recovered-candidate fixtures to exercise the real review
  // service across 202 segments without submitting 202 external generation jobs.
  let longTargetRef = '', longJobRef = '', originPlanRef = '';
  db.transaction(tx => {
    const state = structuredClone(tx.production.read(scopeRef)!);
    const priorRevision = state.revision;
    const originalPlan = state.plans.find(row => row.planRef === sourcePlan.ref && row.version === 1)!;
    const originalJob = state.jobs.find(row => row.jobRef === sourceJob.ref)!;
    let previousPlan = { ...originalPlan, planRef: system.newRef('long_plan') };
    let previousJob = { ...originalJob, jobRef: system.newRef('long_job'), planRef: previousPlan.planRef,
      output: { ...originalJob.output!, assetRef: system.newRef('long_asset') } };
    originPlanRef = previousPlan.planRef; state.plans.push(previousPlan); state.jobs.push(previousJob);
    for (let segment = 1; segment <= 201; segment++) {
      const previousWorkflow = state.workflows.find(row => row.workflowRef === previousPlan.workflowRef && row.version === previousPlan.workflowVersion)!;
      previousPlan = { ...record, planRef: system.newRef('long_plan'), continuation: { ...record.continuation!, sourceJobRef: previousJob.jobRef,
        sourcePlanRef: previousPlan.planRef, sourcePlanVersion: previousPlan.version, sourceWorkflowRef: previousWorkflow.workflowRef,
        sourceWorkflowVersion: previousWorkflow.version, sourceWorkflowGraphHash: previousWorkflow.graphHash } };
      previousJob = { ...originalJob, jobRef: system.newRef('long_job'), planRef: previousPlan.planRef,
        output: { ...originalJob.output!, assetRef: system.newRef('long_asset') } };
      state.plans.push(previousPlan); state.jobs.push(previousJob);
    }
    longTargetRef = previousPlan.planRef; longJobRef = previousJob.jobRef;
    state.revision = system.newRef('production_rev'); tx.production.save(state, priorRevision);
  });
  const longTarget = read().plans.find(row => row.planRef === longTargetRef)!;
  production.continuationSourceReviewSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'long-review', targetPlanRef: longTargetRef,
    expectedPlanVersion: 1, sourceJobRef: longTarget.continuation!.sourceJobRef, artifactSha256: longTarget.continuation!.sha256,
    decision: 'reuse', note: '外部客户端明确复核此目标的准确旧源；长链夹具仅作确定性测试，不代表GPU或画面通过。', source: ai }, ctx);
  assert.equal(read().planReviews.some(row => row.ref === longTargetRef), false);
  const longInspection = await production.latentInspect({ scopeRef, jobRef: longJobRef }, ctx);
  assert.equal(longInspection.lineage.length, 200); assert.equal(longInspection.lineageTruncated, true);
  assert.equal(Value.Check(LatentInspectOutputSchema, longInspection), true);
  production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'far-origin-changed', planRef: originPlanRef,
    shotRef: source.shot.ref, promptRef: source.prompt.ref, workflowRef: workflow.ref, generationDuration: 9, references: [] }, ctx);
  assert.ok(read().planReviews.find(row => row.ref === longTargetRef)!.reasons.includes('continuation_source_review_required'), '未列出的最远祖先新版本同样使既有reuse失效');
});
