import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, createReferenceMediaFiles, createOutputArtifactFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ComfyClient } from '@narrativeos/core/ports';
import { BusinessError } from '@narrativeos/contracts/common';

const ctx: ExecutionContext = { clientId: 'codex', permissions: ['read', 'write'], allowedProjectRefs: null };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from('ftypisom0000')]);
const wav = Buffer.alloc(44); wav.write('RIFF', 0); wav.write('WAVE', 8);
const imported = { kind: 'user' as const, note: '用户提供的 API JSON 文件。' };
const ai = { kind: 'ai' as const, note: 'Codex 根据已保存内容提出。' };
const errorCode = (code: string) => (e: unknown) => e instanceof BusinessError && e.detail.code === code;

test('多图镜头任务提交即返回；后台跨重启收回视频，剧本修改后旧方案需复核', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-production-'));
  const db = createSqlitePersistence({ databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const calls = { submit: 0, inspect: 0, collect: 0, cancel: 0 };
  const collectedFiles: string[] = [];
  let submittedDuration: number | undefined;
  let uncertain = false, corruptArtifact = true;
  const packId = 'a'.repeat(32);
  const auxiliary: Record<string, Buffer> = { 'frame-000000.png': png, 'native-audio.wav': wav, 'executed-api.json': Buffer.from('{}') };
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 1, status: 'auxiliary_files_saved', packId,
    files: Object.entries(auxiliary).map(([file, bytes]) => ({ file, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })) }));
  const comfy: ComfyClient = {
    async submit(input) { calls.submit++; submittedDuration = input.generationDuration;
      if (uncertain) throw Object.assign(new Error('response lost'), { uncertain: true }); return { promptId: 'remote-1' }; },
    async inspect(input) { calls.inspect++; return { status: 'complete', filename: 'shot.mp4', subfolder: '', type: 'output', ...(input.outputPackNodeId ? { pack: { filename: 'manifest.json', subfolder: `narrativeos_packs/${packId}`, type: 'output' } } : {}) }; },
    async reconcile() { return { promptId: 'remote-2' }; },
    async cancel() { calls.cancel++; return true; },
    async collect(input) { calls.collect++; collectedFiles.push(input.filename); if (input.filename === 'manifest.json') return manifest; if (input.filename === 'native-audio.wav' && corruptArtifact) return Buffer.from('incomplete'); return auxiliary[input.filename] ?? mp4; },
  };
  const ports = { persistence: db, system, mediaFiles: createMediaFiles(join(dir, 'media')),
    outputArtifactFiles: createOutputArtifactFiles(join(dir, 'video')), videoFiles: createVideoFiles(join(dir, 'video')), referenceMediaFiles: createReferenceMediaFiles(join(dir, 'references')),
    comfy, getComfyUrl: async () => 'https://comfy.example.test',
    ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) };
  const app = createApplication(ports), production = app.production!, media = app.media!, studio = app.studio!;
  const project = app.projectCreate({ name: '小礼婚礼', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'script', summary: '保存开场', operations: [
    { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: '小礼' } } },
    { action: 'entity_create', localRef: 'new:hall', payload: { entityType: 'Location', data: { name: '婚礼厅' } } },
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '开场', locationRef: 'new:hall', characterRefs: ['new:person'], blocks: [{ blockRef: 'new:action', kind: 'action', text: '小礼把工具包推到椅子底下。', characterRefs: ['new:person'] }] } } },
  ] }, ctx);
  const personRef = saved.created.find(row => row.localRef === 'new:person')!.ref;
  const hallRef = saved.created.find(row => row.localRef === 'new:hall')!.ref;
  const sceneRef = saved.created.find(row => row.localRef === 'new:scene')!.ref;
  const scene = app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!;
  const blockRef = (scene.payload.data as { blocks: { blockRef: string }[] }).blocks[0]!.blockRef;
  const pacing = (durationSeconds: number) => ({ beats: [{ kind: 'action' as const, blockRef, startSeconds: 0, durationSeconds, description: '推工具包到椅子下，松手并转身看门。' }] });
  const mediaRead = () => media.mediaRead({ scopeRef, characterRef: personRef, detail: 'full' }, ctx);
  const look = media.lookSave({ scopeRef, expectedMediaRevision: mediaRead().revision, idempotencyKey: 'look', characterRef: personRef,
    name: '婚礼', description: '深蓝色礼服。', source: ai }, ctx);
  const need = media.requirementSave({ scopeRef, expectedMediaRevision: mediaRead().revision, idempotencyKey: 'need', lookRef: look.ref,
    purpose: 'full_body', brief: '完整人物。', source: ai }, ctx);
  const imagePrompt = media.imagePromptSave({ scopeRef, expectedMediaRevision: mediaRead().revision, idempotencyKey: 'image-prompt',
    requirementRef: need.ref, framing: 'head_to_toe', focus: '全身', text: '小礼完整全身。', source: ai }, ctx);
  const characterImage = await media.assetImport({ scopeRef, expectedMediaRevision: mediaRead().revision, idempotencyKey: 'person-image',
    requirementRef: need.ref, promptRef: imagePrompt.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'),
    source: { kind: 'client_generated', client: 'Codex' } }, ctx);
  const studioRead = () => studio.studioRead({ scopeRef, detail: 'full' }, ctx);
  const subject = studio.visualSubjectSave({ scopeRef, expectedStudioRevision: studioRead().revision, idempotencyKey: 'storyboard',
    kind: 'storyboard', anchorRef: sceneRef, blockRef, name: '第一镜', description: '将工具包推到椅子底下。', source: ai }, ctx);
  const visualPrompt = studio.visualPromptSave({ scopeRef, expectedStudioRevision: studioRead().revision, idempotencyKey: 'visual-prompt',
    subjectRef: subject.ref, purpose: '分镜图', text: '小礼在婚礼厅推工具包。', source: ai }, ctx);
  const boardImage = await studio.visualImport({ scopeRef, expectedStudioRevision: studioRead().revision, idempotencyKey: 'board-image',
    subjectRef: subject.ref, promptRef: visualPrompt.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'),
    source: { kind: 'client_generated', client: 'Codex' } }, ctx);
  const read = () => production.productionRead({ scopeRef }, ctx);
  const layout = production.spatialLayoutSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'hall-layout',
    locationRef: hallRef, name: '婚礼厅固定空间', fixedFacts: ['入口在座椅右侧。', '工具包放在座椅下方。'], source: ai }, ctx);
  const shot = production.shotSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'shot', sceneRef, blockRefs: [blockRef],
    title: '工具包', action: '小礼收起工具包。', camera: '中景固定镜头。', durationSeconds: 3,
    characterRefs: [personRef], spatialLayoutRef: layout.ref, visualSubjectRefs: [subject.ref], source: ai }, ctx);
  const videoPrompt = production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'video-prompt',
    shotRef: shot.ref, positive: 'The robot moves its tool bag under the chair.', modelContext: {
      modelId: 'MiniMax H3', inputMode: 'Ref2VA', guidelineUrl: 'https://github.com/MiniMax-AI/MiniMax-H3',
      guidelineRevision: 'd21241f0a4b3acbb34c97dae47fa417b7065e438',
    }, source: ai }, ctx);
  assert.equal(read().prompts.find(item => item.promptRef === videoPrompt.ref)?.modelContext?.inputMode, 'Ref2VA');
  const graph = { '1': { class_type: 'LoadImage', inputs: { image: 'first.png' } },
    '2': { class_type: 'LoadImage', inputs: { image: 'second.png' } },
    '3': { class_type: 'Text', inputs: { text: 'draft' } }, '4': { class_type: 'VideoOutput', inputs: { frames: ['3', 0] } },
    '5': { class_type: 'INTConstant', inputs: { value: 10 } }, '6': { class_type: 'NarrativeOSOutputPack', inputs: {} } };
  const workflow = production.workflowRegister({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'workflow',
    name: '两图测试流', fileName: 'two-images.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '3', inputName: 'text' },
    durationControl: { port: { nodeId: '5', inputName: 'value' }, unit: 'seconds', minimum: 1, maximum: 10, integer: true }, imageSlots: [
      { slotId: 'person', label: '人物', role: 'character', port: { nodeId: '1', inputName: 'image' } },
      { slotId: 'board', label: '分镜', role: 'storyboard', port: { nodeId: '2', inputName: 'image' } },
    ], outputNodeId: '4', outputPackNodeId: '6', source: imported }, ctx);
  const directorGraph = { '12': { class_type: 'MiniMaxH3Director', inputs: {
    global_prompt: 'old', frame_rate: 24, total_frames: 72, timeline_data: JSON.stringify({ global: { prompt: 'old', refs: [{ imageFile: 'old.png' }] } }),
  } }, '20': { class_type: 'SaveVideo', inputs: { video: ['12', 0] } } };
  const director = production.workflowRegister({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'director-workflow',
    name: '一图导演台', fileName: 'director.json', apiJson: JSON.stringify(directorGraph), promptPort: { nodeId: '12', inputName: 'global_prompt' },
    promptMirrors: [{ nodeId: '12', inputName: 'timeline_data', jsonPath: ['global', 'prompt'] }],
    imageSlots: [{ slotId: 'face', label: '人物', role: 'character',
      port: { nodeId: '12', inputName: 'timeline_data', jsonPath: ['global', 'refs', 0, 'imageFile'] } }],
    frameRatePort: { nodeId: '12', inputName: 'frame_rate' }, totalFramesPort: { nodeId: '12', inputName: 'total_frames' },
    outputNodeId: '20', source: imported }, ctx);
  const directorPlan = production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'director-plan', pacing: pacing(3),
    shotRef: shot.ref, promptRef: videoPrompt.ref, workflowRef: director.ref,
    references: [{ slotId: 'face', source: 'character', candidateRef: characterImage.ref }] }, ctx);
  assert.equal(read().plans.find(row => row.planRef === directorPlan.ref)?.references.length, 1);
  const beforeInvalidMapping = read().revision;
  assert.throws(() => production.workflowRegister({ scopeRef, expectedProductionRevision: beforeInvalidMapping,
    idempotencyKey: 'bad-director-workflow', name: '错误映射', fileName: 'bad-mapping.json', apiJson: JSON.stringify(directorGraph),
    promptPort: { nodeId: '12', inputName: 'global_prompt' },
    promptMirrors: [{ nodeId: '12', inputName: 'timeline_data', jsonPath: ['global', 'missing'] }],
    imageSlots: [], outputNodeId: '20', source: imported }, ctx), errorCode('INVALID_INPUT'));
  assert.equal(read().revision, beforeInvalidMapping);
  const plan = production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'plan', pacing: pacing(3),
    shotRef: shot.ref, promptRef: videoPrompt.ref, workflowRef: workflow.ref, generationDuration: 3, references: [
      { slotId: 'person', source: 'character', candidateRef: characterImage.ref },
      { slotId: 'board', source: 'studio', candidateRef: boardImage.ref },
    ] }, ctx);
  const submitted = await production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'job', planRef: plan.ref, expectedPlanVersion: plan.version! }, ctx);
  assert.equal(read().jobs[0]?.status, 'queued'); assert.equal(calls.submit, 0);
  const resumed = createApplication(ports).production!;
  assert.deepEqual(resumed.pendingJobs(), [{ scopeRef, jobRef: submitted.ref }]);
  await resumed.advanceJob(scopeRef, submitted.ref); assert.equal(calls.submit, 1); assert.equal(submittedDuration, 3); assert.equal(read().jobs[0]?.status, 'running');
  await resumed.advanceJob(scopeRef, submitted.ref); assert.equal(read().jobs[0]?.status, 'collecting');
  await resumed.advanceJob(scopeRef, submitted.ref); assert.equal(read().jobs[0]?.status, 'collecting');
  assert.equal(read().jobs[0]?.outputArtifacts, undefined, '不能把部分下载称为保存完成');
  collectedFiles.length = 0;
  await createApplication(ports).production!.advanceJob(scopeRef, submitted.ref);
  assert.equal(read().jobs[0]?.status, 'collecting');
  assert.deepEqual(collectedFiles, ['shot.mp4', 'manifest.json', 'native-audio.wav'], '跨重启重试复用已校验的图片');
  const frameHash = createHash('sha256').update(png).digest('hex'), cachedFrame = join(dir, 'video', frameHash.slice(0, 2), frameHash);
  writeFileSync(cachedFrame, Buffer.alloc(png.length)); // Same size, incorrect checksum.
  collectedFiles.length = 0;
  await createApplication(ports).production!.advanceJob(scopeRef, submitted.ref);
  assert.deepEqual(collectedFiles, ['shot.mp4', 'manifest.json', 'frame-000000.png', 'native-audio.wav'], '损坏缓存重新下载，损坏远端仍不能冒充完成');
  assert.deepEqual(readFileSync(cachedFrame), png);
  assert.equal(read().jobs[0]?.status, 'collecting');
  corruptArtifact = false;
  await createApplication(ports).production!.advanceJob(scopeRef, submitted.ref);
  assert.equal(read().jobs[0]?.status, 'succeeded');
  assert.equal(calls.submit, 1, '恢复回收不重新生成');
  assert.equal(read().jobs[0]?.outputArtifacts?.length, 4);
  assert.deepEqual((await resumed.outputArtifactRead(scopeRef, submitted.ref, 'native-audio.wav', ctx)).bytes, wav);
  await assert.rejects(resumed.outputArtifactRead(scopeRef, submitted.ref, 'native-audio.wav', { ...ctx, allowedProjectRefs: [] }), errorCode('FORBIDDEN'));

  assert.deepEqual((await resumed.videoFileRead(scopeRef, submitted.ref, ctx)).bytes, mp4);
  const feedback = production.videoFeedbackSave({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'feedback-slow-opening', jobRef: submitted.ref, dimension: 'pacing', atSeconds: 1.2,
    description: '开场停顿太长，敲门声应更早出现。', source: { kind: 'user', note: '用户观看候选后反馈。' } }, ctx);
  assert.equal(read().videoFeedbacks?.find(item => item.feedbackRef === feedback.ref)?.atSeconds, 1.2);
  const adopted = production.videoAdopt({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'adopt-video', jobRef: submitted.ref, note: '保留此片段的动作与机位；节奏问题留待剪辑。' }, ctx);
  assert.equal(read().videoAdoptions?.find(item => item.adoptionRef === adopted.ref)?.jobRef, submitted.ref);
  assert.throws(() => production.videoAdopt({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'duplicate-adopt', jobRef: submitted.ref, note: '重复采用。' }, ctx), errorCode('INVALID_INPUT'));
  const sequence = production.sequenceSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'sequence',
    title: '两秒预演', entries: [
      { kind: 'shot', shotRef: shot.ref, jobRef: submitted.ref, sourceInSeconds: 0.4, durationSeconds: 1.5 },
      { kind: 'black', durationSeconds: 0.5 },
    ], soundCues: [{ kind: 'effect', atSeconds: 0, description: '工具包落地声' }], source: ai }, ctx);
  assert.equal(read().sequences[0]?.sequenceRef, sequence.ref);
  assert.equal(read().sequences[0]?.entries[0]?.kind, 'shot');
  assert.equal(calls.submit, 1, '保存剪辑方案不能触发云端生成');
  assert.throws(() => production.sequenceSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'invalid-sequence',
    title: '越界声音线索', entries: [{ kind: 'black', durationSeconds: 1 }],
    soundCues: [{ kind: 'effect', atSeconds: 1.2, description: '门外重拍' }], source: ai }, ctx), errorCode('INVALID_INPUT'));
  media.imagePromptSave({ scopeRef, expectedMediaRevision: mediaRead().revision, idempotencyKey: 'image-prompt-revised',
    promptRef: imagePrompt.ref, requirementRef: need.ref, framing: 'head_to_toe', focus: '全身与鞋', text: '小礼完整全身，蓝色鞋子清晰。', source: ai }, ctx);
  assert.ok(read().planReviews.find(row => row.ref === plan.ref)?.reasons.includes('reference_changed'));
  media.assetReview({ scopeRef, expectedMediaRevision: mediaRead().revision, idempotencyKey: 'person-image-review',
    candidateRef: characterImage.ref, note: '对照新提示词检查旧图，蓝色鞋子可辨认，继续作为人物参考。' }, ctx);
  assert.equal(read().planReviews.some(row => row.ref === plan.ref), false);
  production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'reviewed-plan', pacing: pacing(3),
    shotRef: shot.ref, promptRef: videoPrompt.ref, workflowRef: director.ref,
    references: [{ slotId: 'face', source: 'character', candidateRef: characterImage.ref }] }, ctx);
  await production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'reviewed-reference-job', planRef: plan.ref, expectedPlanVersion: plan.version! }, ctx);
  studio.visualPromptSave({ scopeRef, expectedStudioRevision: studioRead().revision, idempotencyKey: 'visual-prompt-revised',
    promptRef: visualPrompt.ref, subjectRef: subject.ref, purpose: '分镜图', text: '小礼在婚礼厅侧身推工具包。', source: ai }, ctx);
  assert.ok(read().planReviews.find(row => row.ref === plan.ref)?.reasons.includes('reference_changed'));
  studio.visualReview({ scopeRef, expectedStudioRevision: studioRead().revision, idempotencyKey: 'board-image-review',
    candidateRef: boardImage.ref, note: '对照更新的分镜图说明，旧图仍能清楚呈现侧身动作。' }, ctx);
  assert.equal(read().planReviews.some(row => row.ref === plan.ref), false);
  production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'reviewed-board-plan', pacing: pacing(3),
    shotRef: shot.ref, promptRef: videoPrompt.ref, workflowRef: workflow.ref, generationDuration: 3,
    references: [{ slotId: 'person', source: 'character', candidateRef: characterImage.ref },
      { slotId: 'board', source: 'studio', candidateRef: boardImage.ref }] }, ctx);
  const secondShot = production.shotSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'second-shot',
    sceneRef, blockRefs: [blockRef], title: '回头看门', action: '小礼转向门。', camera: '肩后中景。', durationSeconds: 3,
    characterRefs: [personRef], visualSubjectRefs: [], source: ai }, ctx);
  const secondPrompt = production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'second-video-prompt',
    shotRef: secondShot.ref, positive: 'He turns toward the closed door when a woman speaks from the hallway.',
    negative: 'No visible woman.', source: ai }, ctx);
  const audioReference = await production.referenceMediaImport({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'three-knocks-reference', kind: 'audio', label: '三下敲门参考', declaredMimeType: 'audio/wav',
    dataBase64: wav.toString('base64'), source: { kind: 'user_import', note: '测试导入的节奏参考。' } }, ctx);
  assert.deepEqual((await production.referenceMediaFileRead(scopeRef, audioReference.ref, ctx)).bytes, wav);
  assert.equal(read().referenceMedia?.length, 1);
  const graphicAsset = mediaRead().assets.find(row => row.assetRef === mediaRead().candidates.find(row => row.candidateRef === characterImage.ref)!.assetRef)!;
  const postProduction = { subtitles: [{ subtitleRef: 'subtitle-one', atSeconds: 0.25, durationSeconds: 1.25, text: '这张可以，$100。' }],
    subtitleStyle: { fontSize: 36, color: '#FFFFFF', position: 'bottom' as const }, originalAudioGain: 0.8,
    graphics: [{ kind: 'image' as const, graphicRef: 'graphic-one', source: 'character' as const, assetRef: graphicAsset.assetRef, atSeconds: 0, durationSeconds: 1, x: 0.1, y: 0.2, width: 0.3 }],
    audioOverlays: [{ audioRef: 'audio-one', assetRef: audioReference.ref, atSeconds: 0, sourceInSeconds: 0, durationSeconds: 1, gain: 0.5 }] };
  const postInput = { scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'post-production', title: '字幕与图文', entries: [{ kind: 'black' as const, durationSeconds: 2 }], soundCues: [], postProduction, source: ai };
  const post = production.sequenceSave(postInput, ctx);
  assert.equal(read().sequences.find(row => row.sequenceRef === post.ref)!.postProduction!.graphics[0]!.kind, 'image');
  assert.equal((read().sequences.find(row => row.sequenceRef === post.ref)!.postProduction!.graphics[0] as { sha256: string }).sha256, graphicAsset.sha256);
  assert.deepEqual(production.sequenceSave(postInput, ctx), { ...post, replayed: true });
  const postRevision = read().revision;
  for (const invalidPost of [
    { ...postProduction, subtitles: [{ ...postProduction.subtitles[0]!, durationSeconds: 3 }] },
    { ...postProduction, audioOverlays: [{ ...postProduction.audioOverlays[0]!, assetRef: 'other-project-audio' }] },
    { ...postProduction, subtitles: [{ ...postProduction.subtitles[0]!, subtitleRef: 'graphic-one' }] },
    { ...postProduction, graphics: [{ ...postProduction.graphics[0]!, assetRef: 'other-project-image' }] },
  ]) assert.throws(() => production.sequenceSave({ ...postInput, expectedProductionRevision: postRevision, idempotencyKey: system.newRef('invalid'), postProduction: invalidPost }, ctx), errorCode('INVALID_INPUT'));
  assert.equal(read().revision, postRevision, '无效后期素材与时间不能留下半份剪辑方案');
  const rehearsalInput = { scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'rehearsal', title: '生成前声画预演', entries: [{ kind: 'shot' as const, shotRef: shot.ref, sourceInSeconds: 0, durationSeconds: 2, previewImage: { source: 'character' as const, assetRef: graphicAsset.assetRef } }], soundCues: [], source: ai,
    rehearsal: { timingBasis: 'trial_audio' as const, note: '隔离测试音频，只核对技术绑定，不是实际对白试读', audioClips: [{ audioRef: 'trial-one', assetRef: audioReference.ref, purpose: 'trial_dialogue' as const, atSeconds: 0, sourceInSeconds: 0, durationSeconds: 1, gain: 1 }] } };
  const rehearsal = production.sequenceSave(rehearsalInput, ctx), rehearsalRow = read().sequences.find(row => row.sequenceRef === rehearsal.ref)!;
  assert.equal(rehearsalRow.entries[0]!.kind, 'shot'); if (rehearsalRow.entries[0]!.kind === 'shot') assert.equal(rehearsalRow.entries[0]!.previewImage!.sha256, graphicAsset.sha256);
  assert.equal(rehearsalRow.rehearsal!.audioClips[0]!.sha256, read().referenceMedia![0]!.sha256);
  assert.equal(rehearsalRow.postProduction, undefined, '试读音频不混入正式成片音轨');
  assert.deepEqual(production.sequenceSave(rehearsalInput, ctx), { ...rehearsal, replayed: true });
  for (const invalidRehearsal of [
    { ...rehearsalInput.rehearsal, audioClips: [] },
    { ...rehearsalInput.rehearsal, audioClips: [{ ...rehearsalInput.rehearsal.audioClips[0]!, assetRef: 'other-project-audio' }] },
    { ...rehearsalInput.rehearsal, audioClips: [{ ...rehearsalInput.rehearsal.audioClips[0]!, durationSeconds: 3 }] },
  ]) assert.throws(() => production.sequenceSave({ ...rehearsalInput, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('invalid'), rehearsal: invalidRehearsal }, ctx), errorCode('INVALID_INPUT'));
  assert.throws(() => production.sequenceSave({ ...rehearsalInput, expectedProductionRevision: read().revision, idempotencyKey: 'missing-preview', entries: [{ ...rehearsalInput.entries[0]!, previewImage: { source: 'studio', assetRef: 'missing' } }] }, ctx), errorCode('INVALID_INPUT'));
  production.sequenceSave({ ...rehearsalInput, expectedProductionRevision: read().revision, idempotencyKey: 'remove-rehearsal', sequenceRef: rehearsal.ref, rehearsal: null }, ctx);
  assert.equal(read().sequences.filter(row => row.sequenceRef === rehearsal.ref).at(-1)!.rehearsal, undefined);
  const timeline = JSON.stringify({ totalFrames: 146, frameRate: 24, output: { audioMode: 'generate' }, segments: [
    { start: 0, length: 73, prompt: 'first', refs: [{ imageFile: 'first.png' }], refAudios: [{ fileName: 'old.wav' }] },
    { start: 73, length: 73, prompt: 'second', negativePrompt: 'old negative', refs: [{ imageFile: 'second.png' }], refAudios: [] },
  ] });
  const timelinePort = (jsonPath: (string | number)[]) => ({ nodeId: '12', inputName: 'timeline_data', jsonPath });
  const twoShotWorkflow = production.workflowRegister({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'two-shot-workflow', name: '双镜头原生声画导演台', fileName: 'two-shot.json', apiJson: JSON.stringify({
      '12': { class_type: 'MiniMaxH3Director', inputs: { global_prompt: 'global', local_prompts: 'first | second', timeline_data: timeline } },
      '20': { class_type: 'SaveVideo', inputs: { frames: ['12', 0], audio: ['12', 1] } },
    }), promptPort: { nodeId: '12', inputName: 'global_prompt' },
    shotPromptJoin: { port: { nodeId: '12', inputName: 'local_prompts' }, separator: '|' },
    shotPromptSlots: [
      { slotId: 'first', label: '第一镜', port: timelinePort(['segments', 0, 'prompt']),
        startFramesPort: timelinePort(['segments', 0, 'start']), lengthFramesPort: timelinePort(['segments', 0, 'length']) },
      { slotId: 'second', label: '第二镜', port: timelinePort(['segments', 1, 'prompt']),
        negativePort: timelinePort(['segments', 1, 'negativePrompt']),
        startFramesPort: timelinePort(['segments', 1, 'start']), lengthFramesPort: timelinePort(['segments', 1, 'length']) },
    ], frameRatePort: timelinePort(['frameRate']), totalFramesPort: timelinePort(['totalFrames']),
    imageSlots: [
      { slotId: 'first-image', label: '第一镜人物', role: 'character', shotSlotId: 'first', port: timelinePort(['segments', 0, 'refs', 0, 'imageFile']) },
      { slotId: 'second-image', label: '第二镜人物', role: 'character', shotSlotId: 'second', port: timelinePort(['segments', 1, 'refs', 0, 'imageFile']) },
    ], referenceMediaSlots: [{ slotId: 'knocks', label: '第一镜三下敲门节奏', kind: 'audio', shotSlotId: 'first',
      port: timelinePort(['segments', 0, 'refAudios', 0, 'fileName']) }], outputNodeId: '20', source: imported }, ctx);
  assert.throws(() => production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'missing-second-shot',
    shotRef: shot.ref, promptRef: videoPrompt.ref, workflowRef: twoShotWorkflow.ref,
    references: [{ slotId: 'first-image', source: 'character', candidateRef: characterImage.ref },
      { slotId: 'second-image', source: 'character', candidateRef: characterImage.ref }] }, ctx), errorCode('INVALID_INPUT'));
  const twoShotPlan = production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'two-shot-plan', pacing: pacing(6),
    shotRef: shot.ref, promptRef: videoPrompt.ref, workflowRef: twoShotWorkflow.ref,
    shotPrompts: [{ slotId: 'first', shotRef: shot.ref, promptRef: videoPrompt.ref },
      { slotId: 'second', shotRef: secondShot.ref, promptRef: secondPrompt.ref }],
    references: [{ slotId: 'first-image', source: 'character', candidateRef: characterImage.ref },
      { slotId: 'second-image', source: 'character', candidateRef: characterImage.ref }],
    mediaReferences: [{ slotId: 'knocks', assetRef: audioReference.ref }] }, ctx);
  assert.equal(read().plans.find(row => row.planRef === twoShotPlan.ref)?.shotPrompts?.length, 2);
  assert.equal(read().plans.find(row => row.planRef === twoShotPlan.ref)?.mediaReferences?.[0]?.assetRef, audioReference.ref);
  const sharedPrompt = production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'shared-director-prompt', shotRef: shot.ref,
    positive: 'The same room, actor and natural sound continue across both shots.', source: ai }, ctx);
  const separateGlobalPlan = production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'separate-global-and-local-prompts', pacing: pacing(6), shotRef: shot.ref, promptRef: sharedPrompt.ref,
    workflowRef: twoShotWorkflow.ref,
    shotPrompts: [{ slotId: 'first', shotRef: shot.ref, promptRef: videoPrompt.ref },
      { slotId: 'second', shotRef: secondShot.ref, promptRef: secondPrompt.ref }],
    references: [{ slotId: 'first-image', source: 'character', candidateRef: characterImage.ref },
      { slotId: 'second-image', source: 'character', candidateRef: characterImage.ref }],
    mediaReferences: [{ slotId: 'knocks', assetRef: audioReference.ref }] }, ctx);
  assert.equal(read().plans.find(row => row.planRef === separateGlobalPlan.ref)?.promptRef, sharedPrompt.ref);
  assert.equal(read().plans.find(row => row.planRef === separateGlobalPlan.ref)?.shotPrompts?.[0]?.promptRef, videoPrompt.ref,
    '导演台共享约束与首镜动作应能分别绑定，避免首镜动作统领全片');
  const twoShotJob = await production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'two-shot-job', planRef: twoShotPlan.ref, expectedPlanVersion: twoShotPlan.version! }, ctx);
  assert.equal(calls.submit, 1, '双镜头任务提交只落库，不等待云端执行');
  production.videoJobCancel({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'cancel-before-upload', jobRef: twoShotJob.ref }, ctx);
  assert.equal(read().jobs.find(item => item.jobRef === twoShotJob.ref)?.status, 'cancelled');
  await resumed.advanceJob(scopeRef, twoShotJob.ref);
  assert.equal(calls.submit, 1, '取消排队任务不会上传或调用云端');
  const retried = await production.videoJobRetry({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'retry-cancelled', jobRef: twoShotJob.ref }, ctx);
  assert.equal(read().jobs.find(item => item.jobRef === retried.ref)?.retryOfJobRef, twoShotJob.ref);
  production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'second-video-prompt-revised',
    promptRef: secondPrompt.ref, shotRef: secondShot.ref, positive: 'He snaps toward the closed door at the first word.', source: ai }, ctx);
  assert.ok(read().planReviews.find(row => row.ref === twoShotPlan.ref)?.reasons.includes('video_prompt_changed'));
  const refreshedTwoShotPlan = production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'two-shot-plan-with-current-prompt', pacing: pacing(6), planRef: twoShotPlan.ref,
    shotRef: shot.ref, promptRef: videoPrompt.ref, workflowRef: twoShotWorkflow.ref,
    shotPrompts: [{ slotId: 'first', shotRef: shot.ref, promptRef: videoPrompt.ref },
      { slotId: 'second', shotRef: secondShot.ref, promptRef: secondPrompt.ref }],
    references: [{ slotId: 'first-image', source: 'character', candidateRef: characterImage.ref },
      { slotId: 'second-image', source: 'character', candidateRef: characterImage.ref }],
    mediaReferences: [{ slotId: 'knocks', assetRef: audioReference.ref }] }, ctx);
  assert.equal(refreshedTwoShotPlan.version, 2);
  assert.equal(read().plans.filter(row => row.planRef === twoShotPlan.ref).length, 2, '历史方案仍保留');
  assert.equal(read().planReviews.some(row => row.ref === twoShotPlan.ref), false,
    '旧版提示词过期不能使已更新的同一方案继续显示待复核');
  uncertain = true;
  const uncertainJob = await production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'job-with-lost-response', planRef: plan.ref, expectedPlanVersion: plan.version! }, ctx);
  await resumed.advanceJob(scopeRef, uncertainJob.ref); assert.equal(read().jobs.at(-1)?.status, 'reconciling');
  await resumed.advanceJob(scopeRef, uncertainJob.ref); assert.equal(read().jobs.at(-1)?.status, 'running');
  assert.equal(calls.submit, 2);
  production.videoJobCancel({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'cancel-running', jobRef: uncertainJob.ref }, ctx);
  await resumed.advanceJob(scopeRef, uncertainJob.ref);
  assert.equal(calls.cancel, 1);
  assert.equal(read().jobs.find(item => item.jobRef === uncertainJob.ref)?.status, 'cancelled');
  const samePlanNewVersion = production.videoPlanSave({ generationMode: 'independent', scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'same-plan-new-version', pacing: pacing(3), planRef: plan.ref, shotRef: shot.ref, promptRef: videoPrompt.ref,
    workflowRef: workflow.ref, generationDuration: 3, references: [
      { slotId: 'person', source: 'character', candidateRef: characterImage.ref },
      { slotId: 'board', source: 'studio', candidateRef: boardImage.ref },
    ] }, ctx);
  assert.equal(samePlanNewVersion.version, 2);
  await assert.rejects(production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'old-plan-version-submit', planRef: plan.ref, expectedPlanVersion: plan.version! }, ctx), errorCode('INVALID_INPUT'));
  await assert.rejects(production.videoJobRetry({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'old-plan-version-retry', jobRef: uncertainJob.ref }, ctx), errorCode('INVALID_INPUT'));
  assert.equal(read().jobs.length, 5, '旧版提交和重试不得创建收费任务');
  const currentVersionJob = await production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'current-plan-version-submit', planRef: plan.ref, expectedPlanVersion: samePlanNewVersion.version! }, ctx);
  assert.equal(read().jobs.find(item => item.jobRef === currentVersionJob.ref)?.planVersion, 2);
  production.videoJobCancel({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'cancel-current-version-before-cloud', jobRef: currentVersionJob.ref }, ctx);
  assert.equal(read().jobs.find(item => item.jobRef === currentVersionJob.ref)?.status, 'cancelled');
  const current = app.projectOpen({ projectRef: project.project.projectRef }, ctx).scope.revision;
  await app.changesCommit({ scopeRef, expectedRevision: current, idempotencyKey: 'edit', summary: '改动作', operations: [
    { action: 'scene_edit', sceneRef, edits: [{ action: 'update', blockRef, changes: { kind: 'action', text: '小礼犹豫后才把工具包推到椅子底下。' } }] },
  ] }, ctx);
  assert.ok(read().planReviews.find(row => row.ref === plan.ref)?.reasons.includes('script_changed'));
  assert.ok(read().planReviews.find(row => row.ref === twoShotPlan.ref)?.reasons.includes('script_changed'));
  assert.ok(read().sequenceReviews.find(row => row.ref === sequence.ref)?.reasons.includes('script_changed'));
  production.spatialLayoutSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'hall-layout-revised',
    layoutRef: layout.ref, locationRef: hallRef, name: '婚礼厅固定空间', fixedFacts: ['入口仍在座椅右侧。', '工具包放在座椅下方。'], source: ai }, ctx);
  assert.ok(read().shotReviews.find(row => row.ref === shot.ref)?.reasons.includes('space_changed'));
  assert.ok(read().planReviews.find(row => row.ref === plan.ref)?.reasons.includes('space_changed'));
  assert.equal(read().videoAdoptions?.find(item => item.adoptionRef === adopted.ref)?.jobRef, submitted.ref,
    '历史采用记录保留来源版本，不会覆盖新方案');
  assert.throws(() => production.videoAdopt({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'adopt-stale-video', jobRef: submitted.ref, note: '旧版不应继续采用。' }, ctx), errorCode('INVALID_INPUT'));
  await assert.rejects(production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'stale', planRef: plan.ref, expectedPlanVersion: samePlanNewVersion.version! }, ctx), errorCode('INVALID_INPUT'));
  assert.equal(read().jobs.length, 6);
  production.shotSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'shot-after-script-change',
    shotRef: shot.ref, sceneRef, blockRefs: [blockRef], title: '工具包', action: '小礼犹豫后收起工具包。',
    camera: '中景固定镜头。', durationSeconds: 3, characterRefs: [personRef], spatialLayoutRef: layout.ref,
    visualSubjectRefs: [subject.ref], source: ai }, ctx);
  const refreshedSequence = production.sequenceSave({ scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'sequence-after-script-change', sequenceRef: sequence.ref, title: '两秒预演',
    entries: [{ kind: 'shot', shotRef: shot.ref, sourceInSeconds: 0, durationSeconds: 1.5 },
      { kind: 'black', durationSeconds: 0.5 }],
    soundCues: [{ kind: 'effect', atSeconds: 0, description: '工具包落地声' }], source: ai }, ctx);
  assert.equal(refreshedSequence.version, 2);
  assert.equal(read().sequences.filter(row => row.sequenceRef === sequence.ref).length, 2, '历史剪辑方案仍保留');
  assert.equal(read().sequenceReviews.some(row => row.ref === sequence.ref), false,
    '旧版剪辑方案过期不能使已更新的同一方案继续显示待复核');
});

test('原生多镜头复用单提示入口：覆盖时长、跨镜头参考、一次生成和来源失效', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-native-timeline-'));
  const db = createSqlitePersistence({ databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const submitted: Parameters<ComfyClient['submit']>[0][] = [];
  const comfy: ComfyClient = {
    async submit(input) { submitted.push(input); return { promptId: 'native-15' }; },
    async inspect() { return { status: 'complete', filename: 'native.mp4', subfolder: '', type: 'output' }; },
    async reconcile() { return undefined; }, async cancel() { return true; }, async collect() { return mp4; },
  };
  let clock = '2026-09-30T12:00:00.000Z';
  const ports = { persistence: db, system: { ...system, now: () => clock }, mediaFiles: createMediaFiles(join(dir, 'media')),
    videoFiles: createVideoFiles(join(dir, 'video')), comfy, getComfyUrl: async () => 'https://comfy.example.test',
    ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) };
  const app = createApplication(ports), production = app.production!, media = app.media!;
  const project = app.projectCreate({ name: '原生十五秒', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'story', summary: '两个连续动作', operations: [
    { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: '访客' } } },
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '门口', characterRefs: ['new:person'], blocks: [
      { blockRef: 'new:a', kind: 'action', text: '门把手转动。' },
      { blockRef: 'new:b', kind: 'action', text: '访客走进房间。', characterRefs: ['new:person'] },
    ] } } },
  ] }, ctx);
  const personRef = saved.created.find(x => x.localRef === 'new:person')!.ref;
  const sceneRef = saved.created.find(x => x.localRef === 'new:scene')!.ref;
  const scene = app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!;
  const blocks = (scene.payload.data as { blocks: { blockRef: string }[] }).blocks;
  const read = () => production.productionRead({ scopeRef }, ctx);
  const shotInput = (i: number) => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'shot-' + i,
    sceneRef, blockRefs: [blocks[i]!.blockRef], title: i ? '访客' : '门', action: i ? '访客走进房间。' : '门把手转动。',
    camera: '固定镜头', durationSeconds: i ? 10 : 5, characterRefs: i ? [personRef] : [], visualSubjectRefs: [], source: ai });
  const first = production.shotSave(shotInput(0), ctx), second = production.shotSave(shotInput(1), ctx);
  const mr = () => media.mediaRead({ scopeRef, characterRef: personRef, detail: 'full' }, ctx);
  const look = media.lookSave({ scopeRef, expectedMediaRevision: mr().revision, idempotencyKey: 'look', characterRef: personRef, name: '日常', description: '灰衣', source: ai }, ctx);
  const need = media.requirementSave({ scopeRef, expectedMediaRevision: mr().revision, idempotencyKey: 'need', lookRef: look.ref, purpose: 'full_body', brief: '访客三视图', source: ai }, ctx);
  const pic = await media.assetImport({ scopeRef, expectedMediaRevision: mr().revision, idempotencyKey: 'pic', requirementRef: need.ref,
    declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } }, ctx);
  const positive = '[Shot 1] Door handle turns. [Shot 2] At 00:05.000, the visitor enters.';
  const prompt = production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'prompt', shotRef: first.ref, positive, source: ai }, ctx);
  const graph = { '1': { class_type: 'Text', inputs: { text: 'old' } }, '2': { class_type: 'Float', inputs: { value: 15 } },
    '3': { class_type: 'LoadImage', inputs: { image: 'old.png' } }, '4': { class_type: 'SaveVideo', inputs: { video: ['1', 0] } } };
  const workflow = production.workflowRegister({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'workflow', name: '单次采样', fileName: 'native.json', apiJson: JSON.stringify(graph),
    promptPort: { nodeId: '1', inputName: 'text' }, durationControl: { port: { nodeId: '2', inputName: 'value' }, unit: 'seconds', minimum: 4, maximum: 15, integer: false },
    imageSlots: [{ slotId: 'person', label: '人物', role: 'character', port: { nodeId: '3', inputName: 'image' } }], outputNodeId: '4', source: imported }, ctx);
  const timeline = [{ shotRef: first.ref, startSeconds: 0, durationSeconds: 5 }, { shotRef: second.ref, startSeconds: 5, durationSeconds: 10 }];
  const planInput = () => ({ generationMode: 'independent' as const, scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'native-plan', shotRef: first.ref, promptRef: prompt.ref,
    workflowRef: workflow.ref, generationDuration: 15, references: [{ slotId: 'person', source: 'character' as const, candidateRef: pic.ref }], nativeTimeline: timeline, pacing: { beats: [
      { kind: 'action' as const, blockRef: blocks[0]!.blockRef, startSeconds: 0, durationSeconds: 5, description: '转动门把手并把门推开。' },
      { kind: 'action' as const, blockRef: blocks[1]!.blockRef, startSeconds: 5, durationSeconds: 10, description: '访客跨入房间后走到目标位置。' },
    ] } });
  for (const nativeTimeline of [
    [{ ...timeline[0]!, startSeconds: 1 }, timeline[1]!],
    [timeline[0]!, { ...timeline[1]!, startSeconds: 4 }],
    [timeline[0]!, { ...timeline[1]!, startSeconds: 6 }],
    [timeline[0]!, { ...timeline[1]!, durationSeconds: 9 }],
    [{ ...timeline[0]!, shotRef: second.ref }, timeline[1]!],
  ]) assert.throws(() => production.videoPlanSave({ ...planInput(), nativeTimeline }, ctx), errorCode('INVALID_INPUT'));
  const { nativeTimeline: _timeline, ...singlePlanInput } = planInput();
  assert.throws(() => production.videoPlanSave(singlePlanInput, ctx), errorCode('INVALID_INPUT'), '单镜不能使用另一镜的人物参考');
  assert.throws(() => production.videoPlanSave({ ...planInput(), shotPrompts: [
    { slotId: 'a', shotRef: first.ref, promptRef: prompt.ref }, { slotId: 'b', shotRef: second.ref, promptRef: prompt.ref },
  ] }, ctx), errorCode('INVALID_INPUT'));
  const shorter = production.videoPlanSave({ ...planInput(), idempotencyKey: 'native-shorter', generationDuration: 8.5, pacing: { beats: [
      { kind: 'action', blockRef: blocks[0]!.blockRef, startSeconds: 0, durationSeconds: 3, description: '转动门把手并推门。' },
      { kind: 'action', blockRef: blocks[1]!.blockRef, startSeconds: 3, durationSeconds: 5.5, description: '访客跨入并站定。' },
    ] },
    nativeTimeline: [{ shotRef: first.ref, startSeconds: 0, durationSeconds: 3 },
      { shotRef: second.ref, startSeconds: 3, durationSeconds: 5.5 }] }, ctx);
  assert.equal(read().plans.find(x => x.planRef === shorter.ref)?.generationDuration, 8.5, '片长不固定十五秒，单镜头也不平均分时');
  const plan = production.videoPlanSave(planInput(), ctx);
  assert.equal(read().plans.find(x => x.planRef === plan.ref)?.nativeTimeline?.[1]?.shotVersion, 1);
  const restarted = createApplication(ports).production!;
  assert.equal(restarted.productionRead({ scopeRef }, ctx).plans.at(-1)?.nativeTimeline?.length, 2);
  const job = await restarted.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'job', planRef: plan.ref, expectedPlanVersion: 1 }, ctx);
  clock = '2026-09-30T12:00:05.000Z'; await restarted.advanceJob(scopeRef, job.ref);
  clock = '2026-09-30T12:01:05.000Z'; await restarted.advanceJob(scopeRef, job.ref);
  clock = '2026-09-30T12:01:15.000Z'; await restarted.advanceJob(scopeRef, job.ref);
  const timed = createApplication(ports).production!.productionRead({ scopeRef }, ctx).jobs.find(row => row.jobRef === job.ref)!;
  assert.deepEqual(timed.statusHistory?.map(row => row.status), ['queued', 'submitting', 'running', 'collecting', 'succeeded']);
  assert.equal(timed.statusHistory?.[3]?.enteredAt, '2026-09-30T12:01:05.000Z');
  assert.equal(timed.statusHistory?.[4]?.enteredAt, '2026-09-30T12:01:15.000Z');
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0]?.prompt, positive);
  assert.equal(submitted[0]?.generationDuration, 15);
  assert.equal(submitted[0]?.shotPrompts, undefined, '原生时间线不变成导演台分段采样');
  assert.deepEqual(submitted[0]?.workflow.graph, graph);
  production.sequenceSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'native-edit', title: '后镜头剪辑',
    entries: [{ kind: 'shot', shotRef: second.ref, jobRef: job.ref, sourceInSeconds: 5, durationSeconds: 10 }], soundCues: [], source: ai }, ctx);
  production.shotSave({ ...shotInput(1), idempotencyKey: 'second-revised', shotRef: second.ref, camera: '近景' }, ctx);
  assert.ok(read().planReviews.find(x => x.ref === plan.ref)?.reasons.includes('shot_changed'));
  await assert.rejects(() => production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'stale', planRef: plan.ref, expectedPlanVersion: 1 }, ctx), errorCode('INVALID_INPUT'));
});

test('用户API原图不可改写；片长按剧情选择且秒数、帧数和历史任务均执行十五秒上限', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-workflow-policy-'));
  const db = createSqlitePersistence({ databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  let submissions = 0, compatibilityChecks = 0;
  const comfy: ComfyClient = {
    async checkWorkflow() { compatibilityChecks++; return { status: 'ready', issues: [], truncated: false, message: '测试服务器清单检查' }; },
    async submit() { submissions++; return { promptId: 'remote' }; },
    async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { return mp4; },
  };
  const app = createApplication({ persistence: db, system, mediaFiles: createMediaFiles(join(dir, 'images')),
    videoFiles: createVideoFiles(join(dir, 'video')), comfy, getComfyUrl: async () => 'https://comfy.example.test',
    ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  const production = app.production!;
  const project = app.projectCreate({ name: '片长策略', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '动作草稿', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '开门', blocks: [
      { blockRef: 'new:block', kind: 'action', text: '门开了。', characterRefs: [] },
    ] } } },
  ] }, ctx);
  const sceneRef = saved.created.find(x => x.localRef === 'new:scene')!.ref;
  const scene = app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!;
  assert.equal(scene.payload.entityType, 'Scene');
  if (scene.payload.entityType !== 'Scene') throw new Error('Expected scene');
  const read = () => production.productionRead({ scopeRef }, ctx);
  let key = 0;
  const base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'policy-' + key++ });
  const policyBlockRef = scene.payload.data.blocks![0]!.blockRef;
  const shot = production.shotSave({ ...base(), sceneRef, blockRefs: [policyBlockRef], title: '开门', action: '门打开。', camera: '固定',
    durationSeconds: 6.5, characterRefs: [], visualSubjectRefs: [], source: ai }, ctx);
  const prompt = production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: 'The door opens promptly.', source: ai }, ctx);
  const graph = { '1': { class_type: 'Text', inputs: { text: 'original' } },
    '2': { class_type: 'Settings', inputs: { seconds: 8, frames: 240, fps: 24, seed: 123, sampler: 'original' } },
    '3': { class_type: 'SaveVideo', inputs: { video: ['2', 0] } } };
  const control = { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds' as const, minimum: 1, maximum: 30, integer: false };
  const registration = () => ({ ...base(), fileName: 'user-api.json', apiJson: JSON.stringify(graph), name: '用户API图',
    promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '3', source: imported });
  assert.throws(() => production.workflowRegister({ ...registration(), apiJson: '{"nodes":[],"links":[]}' }, ctx), errorCode('INVALID_INPUT'));
  assert.throws(() => production.workflowRegister({ ...registration(), apiJson: 'broken' }, ctx), errorCode('INVALID_INPUT'));
  assert.throws(() => production.workflowRegister({ ...registration(), source: ai }, ctx), errorCode('INVALID_INPUT'));
  assert.throws(() => production.workflowRegister({ ...registration(), promptPort: { nodeId: '3', inputName: 'video', jsonPath: [0] } }, ctx), errorCode('INVALID_INPUT'));
  const seconds = production.workflowRegister({ ...registration(), durationControl: control }, ctx);
  const beforeCheck = structuredClone(read());
  const checked = await production.workflowCheck({ scopeRef, workflowRef: seconds.ref, expectedWorkflowVersion: 1 }, { ...ctx, permissions: ['read'] });
  assert.equal(checked.status, 'ready'); assert.equal(checked.checkedWorkflowVersion, 1);
  assert.deepEqual(read(), beforeCheck, '检查不改变作品或生产记录');
  assert.equal(compatibilityChecks, 1); assert.equal(submissions, 0);
  await assert.rejects(() => production.workflowCheck({ scopeRef, workflowRef: seconds.ref, expectedWorkflowVersion: 2 }, ctx), errorCode('INVALID_INPUT'));
  await assert.rejects(() => production.workflowCheck({ scopeRef, workflowRef: seconds.ref, expectedWorkflowVersion: 1 }, { ...ctx, allowedProjectRefs: [] }), errorCode('FORBIDDEN'));
  const stored = db.read.production.read(scopeRef)!.workflows.at(-1)!;
  assert.deepEqual(stored.graph, graph); assert.deepEqual(stored.sourceDefinition, graph);
  assert.equal(stored.sourceHash, system.fingerprint(JSON.stringify(graph)));
  const altered = structuredClone(graph); altered['2'].inputs.seed++;
  assert.throws(() => production.workflowRegister({ ...registration(), workflowRef: seconds.ref, apiJson: JSON.stringify(altered), durationControl: control }, ctx), errorCode('INVALID_INPUT'));
  const plan = (workflowRef: string, generationDuration?: number) => production.videoPlanSave({ generationMode: 'independent', ...base(), shotRef: shot.ref, promptRef: prompt.ref,
    workflowRef, references: [], ...(generationDuration === undefined ? {} : { generationDuration }),
    ...(workflowRef === seconds.ref && generationDuration !== undefined && generationDuration <= 15 ? { pacing: { beats: [{ kind: 'action' as const, blockRef: policyBlockRef, startSeconds: 0, durationSeconds: generationDuration, description: '门从关闭到推开，显露门后空间。' }] } } : {}) }, ctx);
  for (const duration of [6.5, 9, 12, 15]) assert.ok(plan(seconds.ref, duration).ref);
  const beforeInvalid = read().revision;
  assert.throws(() => plan(seconds.ref, 15.01), errorCode('INVALID_INPUT'));
  assert.throws(() => plan(seconds.ref, 30), errorCode('INVALID_INPUT'));
  assert.equal(read().revision, beforeInvalid);
  const fps = { nodeId: '2', inputName: 'fps' }, frames = { nodeId: '2', inputName: 'frames' };
  const frameWorkflow = production.workflowRegister({ ...registration(), durationControl: { port: frames, unit: 'frames', minimum: 24, maximum: 480, integer: true },
    frameRatePort: fps, totalFramesPort: frames }, ctx);
  assert.ok(plan(frameWorkflow.ref, 360).ref);
  assert.throws(() => plan(frameWorkflow.ref, 361), errorCode('INVALID_INPUT'));
  const fixed = production.workflowRegister({ ...registration(), frameRatePort: fps, totalFramesPort: frames }, ctx);
  assert.ok(plan(fixed.ref).ref);
  const tooLong = structuredClone(graph); tooLong['2'].inputs.frames = 480;
  const fixedLong = production.workflowRegister({ ...registration(), apiJson: JSON.stringify(tooLong), frameRatePort: fps, totalFramesPort: frames }, ctx);
  assert.throws(() => plan(fixedLong.ref), errorCode('INVALID_INPUT'));
  const referenceGraph = { ...graph, '6': { class_type: 'OptionalReferences', inputs: { image: '', audio: '', audio_copy: '', video: '' } } };
  const mediaSlots = [
    { slotId: 'audio', label: '声音', kind: 'audio' as const, port: { nodeId: '6', inputName: 'audio' }, mirrorPorts: [{ nodeId: '6', inputName: 'audio_copy' }] },
    { slotId: 'video', label: '视频', kind: 'video' as const, port: { nodeId: '6', inputName: 'video' } },
  ];
  const required = production.workflowRegister({ ...registration(), apiJson: JSON.stringify(referenceGraph), durationControl: control, referenceMediaSlots: mediaSlots }, ctx);
  assert.throws(() => plan(required.ref, 8), errorCode('INVALID_INPUT'), '旧映射省略 optional 仍要求参考');
  const optional = production.workflowRegister({ ...registration(), apiJson: JSON.stringify(referenceGraph), durationControl: control,
    imageSlots: [{ slotId: 'image', label: '参考图', role: 'other', port: { nodeId: '6', inputName: 'image' }, optional: true }],
    referenceMediaSlots: mediaSlots.map(slot => ({ ...slot, optional: true })) }, ctx);
  assert.ok(plan(optional.ref, 8).ref, '空参考保留原图，由原节点处理');
  const optionalState = db.read.production.read(scopeRef)!.workflows.find(row => row.workflowRef === optional.ref)!;
  assert.deepEqual(optionalState.graph, referenceGraph);
  const nonEmpty = structuredClone(referenceGraph); nonEmpty['6'].inputs.audio_copy = 'old.wav';
  assert.throws(() => production.workflowRegister({ ...registration(), apiJson: JSON.stringify(nonEmpty),
    referenceMediaSlots: mediaSlots.map(slot => ({ ...slot, optional: true })) }, ctx), errorCode('INVALID_INPUT'), '镜像不可偷偷沿用旧音频');
  assert.throws(() => production.videoPlanSave({ generationMode: 'independent', ...base(), workflowRef: optional.ref, shotRef: shot.ref, promptRef: prompt.ref,
    references: [], generationDuration: 8, mediaReferences: [{ slotId: 'unknown', assetRef: 'unknown' }] }, ctx), errorCode('INVALID_INPUT'));
  const unknown = production.workflowRegister(registration(), ctx);
  assert.throws(() => plan(unknown.ref), errorCode('INVALID_INPUT'));
  assert.throws(() => production.workflowRegister({ ...registration(), frameRatePort: fps, totalFramesPort: frames,
    durationControl: { ...control, port: fps } }, ctx), errorCode('INVALID_INPUT'));
  const blockedPlan = plan(seconds.ref, 8);
  comfy.checkWorkflow = async () => ({ status: 'issues', message: '服务器缺少模型', truncated: false,
    issues: [{ kind: 'model', nodeId: '2', nodeType: 'Settings', description: '缺少固定模型' }] });
  const blockedJob = await production.videoJobSubmit({ ...base(), planRef: blockedPlan.ref, expectedPlanVersion: 1 }, ctx);
  await production.advanceJob(scopeRef, blockedJob.ref);
  assert.equal(read().jobs.find(row => row.jobRef === blockedJob.ref)?.errorCode, 'workflow_check_failed');
  assert.equal(submissions, 0, '兼容检查未过时，不上传参考或提交云端');
  comfy.checkWorkflow = async () => { throw new Error('offline'); };
  const offline = await production.videoJobRetry({ ...base(), jobRef: blockedJob.ref }, ctx);
  await production.advanceJob(scopeRef, offline.ref);
  assert.equal(read().jobs.find(row => row.jobRef === offline.ref)?.status, 'queued');
  assert.equal(read().jobs.find(row => row.jobRef === offline.ref)?.errorCode, undefined);
  assert.equal(submissions, 0, '连接失败不能当作检查通过；未提交的任务保留队列等服务恢复');
  // Simulate a queued plan written by an earlier release: the worker must not spend on it.
  const oldPlan = plan(seconds.ref, 12);
  const job = await production.videoJobSubmit({ ...base(), planRef: oldPlan.ref, expectedPlanVersion: 1 }, ctx);
  db.transaction(tx => {
    const state = tx.production.read(scopeRef)!;
    const priorRevision = state.revision;
    state.plans.find(x => x.planRef === oldPlan.ref)!.generationDuration = 30;
    state.revision = system.newRef('production_rev'); tx.production.save(state, priorRevision);
  });
  assert.ok(read().planReviews.find(x => x.ref === oldPlan.ref)?.reasons.includes('workflow_execution_policy'));
  await assert.rejects(() => production.videoJobSubmit({ ...base(), planRef: oldPlan.ref, expectedPlanVersion: 1 }, ctx), errorCode('INVALID_INPUT'));
  await production.advanceJob(scopeRef, job.ref);
  assert.equal(submissions, 0); assert.equal(read().jobs.find(x => x.jobRef === job.ref)?.status, 'failed');
  await assert.rejects(() => production.videoJobRetry({ ...base(), jobRef: job.ref }, ctx), errorCode('INVALID_INPUT'));
});
