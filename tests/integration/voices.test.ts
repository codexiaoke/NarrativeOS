import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, createReferenceMediaFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { VoiceIdentityReadOutputSchema } from '@narrativeos/contracts/production';
import type { ComfyClient } from '@narrativeos/core/ports';
const ctx: ExecutionContext = { clientId: 'voices-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '隔离声音身份测试。' };
const code = (value: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === value;
test('声音身份与音频复用保留来源及版本，显式槽位绑定校验人物，修改后方案需复核', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-voices-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const comfy: ComfyClient = { async submit() { throw new Error('No generation authorized by this test'); }, async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } };
  const ports = { persistence: db, system, mediaFiles: createMediaFiles(join(directory, 'media')), videoFiles: createVideoFiles(join(directory, 'videos')), referenceMediaFiles: createReferenceMediaFiles(join(directory, 'references')),
    ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json')), comfy, getComfyUrl: async () => 'https://fixture.example.test' };
  const app = createApplication(ports), production = app.production!;
  async function seed(name: string) {
    const project = app.projectCreate({ name, idempotencyKey: name }, ctx), scopeRef = project.scope.scopeRef;
    const result = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: name + '-scene', summary: '隔离场次', operations: [
      { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: '阿禾' } } },
      { action: 'entity_create', localRef: 'new:other', payload: { entityType: 'Character', data: { name: '阿树' } } },
      { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '门口', characterRefs: ['new:person'], blocks: [{ blockRef: 'new:block', kind: 'dialogue', speakerRef: 'new:person', text: '雨停了。' }] } } },
    ] }, ctx);
    const ref = (name: string) => result.created.find(row => row.localRef === `new:${name}`)!.ref;
    const read = () => production.productionRead({ scopeRef }, ctx);
    return { project, scopeRef, ref, read };
  }
  const origin = await seed('来源'), target = await seed('目标');
  const wav = Buffer.alloc(2044); wav.write('RIFF', 0); wav.writeUInt32LE(2036, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(2000, 40);
  const audio = await production.referenceMediaImport({ scopeRef: origin.scopeRef, expectedProductionRevision: origin.read().revision, idempotencyKey: 'wav', kind: 'audio', label: '隔离静音样本', declaredMimeType: 'audio/wav', dataBase64: wav.toString('base64'), source: { kind: 'user_import' } }, ctx);
  const reuseInput = { scopeRef: target.scopeRef, expectedProductionRevision: target.read().revision, idempotencyKey: 'reuse-audio', sourceScopeRef: origin.scopeRef, sourceAssetRef: audio.ref, expectedSourceRevision: origin.read().revision, label: '阿禾参考', note: '参考音频传输，非音色验收' };
  await assert.rejects(production.referenceMediaReuse(reuseInput, { ...ctx, allowedProjectRefs: [target.project.project.projectRef] }), code('FORBIDDEN'));
  const reused = await production.referenceMediaReuse(reuseInput, ctx);
  assert.deepEqual(await production.referenceMediaReuse(reuseInput, ctx), { ...reused, replayed: true });
  assert.deepEqual((await production.referenceMediaFileRead(target.scopeRef, reused.ref, ctx)).bytes, wav);
  assert.equal(target.read().referenceMedia![0]!.reusedFrom?.assetRef, audio.ref);
  production.voiceIdentitySave({ scopeRef: origin.scopeRef, expectedProductionRevision: origin.read().revision, expectedNarrativeRevision: origin.read().narrativeRevision, idempotencyKey: 'source-voice', characterRef: origin.ref('person'), label: '待选择声音', referenceAudioRefs: [], source }, ctx);
  assert.deepEqual(await production.referenceMediaReuse(reuseInput, ctx), { ...reused, replayed: true });
  await assert.rejects(production.referenceMediaReuse({ ...reuseInput, expectedProductionRevision: target.read().revision, idempotencyKey: 'stale-source' }, ctx), code('REVISION_CONFLICT'));
  const save = () => ({ scopeRef: target.scopeRef, expectedProductionRevision: target.read().revision, expectedNarrativeRevision: target.read().narrativeRevision, idempotencyKey: system.newRef('op'), characterRef: target.ref('person'), label: '阿禾低声', description: '平稳、短句；由用户选择参考。', referenceAudioRefs: [reused.ref], source });
  const firstInput = save(), voice = production.voiceIdentitySave(firstInput, ctx);
  assert.deepEqual(production.voiceIdentitySave(firstInput, ctx), { ...voice, replayed: true });
  const voices = production.voiceIdentityRead({ scopeRef: target.scopeRef }, ctx); assert.ok(Value.Check(VoiceIdentityReadOutputSchema, voices)); assert.equal(voices.identities.length, 1); assert.deepEqual(voices.reviewRefs, []);
  assert.throws(() => production.voiceIdentitySave({ ...save(), referenceAudioRefs: [audio.ref] }, ctx), code('INVALID_INPUT'));
  assert.throws(() => production.voiceIdentitySave({ ...save(), voiceRef: voice.ref, characterRef: target.ref('other') }, ctx), code('INVALID_INPUT'));
  const shot = production.shotSave({ scopeRef: target.scopeRef, expectedProductionRevision: target.read().revision, idempotencyKey: 'shot', sceneRef: target.ref('scene'), blockRefs: [target.ref('block')], title: '雨停', action: '阿禾说雨停了。', camera: '固定中景', durationSeconds: 3, characterRefs: [target.ref('person')], visualSubjectRefs: [], source }, ctx);
  const prompt = production.videoPromptSave({ scopeRef: target.scopeRef, expectedProductionRevision: target.read().revision, idempotencyKey: 'prompt', shotRef: shot.ref, positive: '阿禾说雨停了。', source }, ctx);
  const graph = { '1': { class_type: 'Text', inputs: { text: 'old' } }, '2': { class_type: 'Audio', inputs: { audio: '' } }, '3': { class_type: 'Duration', inputs: { seconds: 3 } }, '4': { class_type: 'Output', inputs: { video: ['1', 0] } } };
  const workflow = production.workflowRegister({ scopeRef: target.scopeRef, expectedProductionRevision: target.read().revision, idempotencyKey: 'workflow', name: '测试人工导入API图', fileName: 'voice.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '4', durationControl: { port: { nodeId: '3', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, referenceMediaSlots: [{ slotId: 'speaker', label: '人物声音', kind: 'audio', optional: true, port: { nodeId: '2', inputName: 'audio' } }], source }, ctx);
  const planInput = () => ({ generationMode: 'independent' as const, scopeRef: target.scopeRef, expectedProductionRevision: target.read().revision, idempotencyKey: system.newRef('op'), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], mediaReferences: [{ slotId: 'speaker', assetRef: reused.ref, voiceRef: voice.ref }], generationDuration: 3 });
  const plan = production.videoPlanSave(planInput(), ctx); assert.equal(target.read().plans[0]!.mediaReferences![0]!.voiceVersion, 1);
  const mp4 = Buffer.alloc(32); mp4.writeUInt32BE(32, 0); mp4.write('ftypisom', 4);
  const video = await ports.videoFiles.put(mp4);
  db.transaction(tx => { const state = structuredClone(tx.production.read(target.scopeRef)!); const revision = state.revision; state.revision = system.newRef('production');
    state.jobs.push({ jobRef: 'generated-transport-sample', providerUrl: 'https://fixture.example.test', planRef: plan.ref, planVersion: 1, status: 'succeeded', stage: '传输测试', createdAt: system.now(), updatedAt: system.now(),
      output: { assetRef: 'generated-asset', createdAt: system.now(), ...video } }); tx.production.save(state, revision); });
  const generatedInput = { scopeRef: origin.scopeRef, expectedProductionRevision: origin.read().revision, sourceScopeRef: target.scopeRef, sourceAssetRef: 'generated-asset', sourceJobRef: 'generated-transport-sample', sourceCollection: 'generated' as const,
    expectedSourceRevision: target.read().revision, label: '生成视频作为参考', note: '只验证跨作品文件复用', idempotencyKey: 'generated-reuse' };
  await assert.rejects(production.referenceMediaReuse(generatedInput, { ...ctx, allowedProjectRefs: [origin.project.project.projectRef] }), code('FORBIDDEN'));
  const generatedReuse = await production.referenceMediaReuse(generatedInput, ctx);
  assert.deepEqual(await production.referenceMediaReuse(generatedInput, ctx), { ...generatedReuse, replayed: true });
  assert.deepEqual((await production.referenceMediaFileRead(origin.scopeRef, generatedReuse.ref, ctx)).bytes, mp4);
  assert.equal(origin.read().referenceMedia!.at(-1)!.reusedFrom!.jobRef, 'generated-transport-sample'); assert.equal(target.read().videoAdoptions!.length, 0);
  await assert.rejects(production.referenceMediaReuse({ ...generatedInput, expectedProductionRevision: origin.read().revision, idempotencyKey: 'missing-job', sourceJobRef: 'wrong' }, ctx), code('NOT_FOUND'));
  production.voiceIdentitySave({ ...save(), voiceRef: voice.ref, label: '阿禾轻声' }, ctx);
  const historical = await production.referenceMediaReuse({ ...generatedInput, expectedProductionRevision: origin.read().revision, expectedSourceRevision: target.read().revision, idempotencyKey: 'stale-video', note: '只借用历史视频中可用的构图，不采用旧声音方案。' }, ctx);
  assert.equal(origin.read().referenceMedia!.find(row => row.assetRef === historical.ref)!.reusedFrom!.sourceNeedsReview, true);
  assert.equal(target.read().videoAdoptions!.length, 0);
  assert.deepEqual(await production.referenceMediaReuse(generatedInput, ctx), { ...generatedReuse, replayed: true });
  assert.ok(target.read().planReviews.find(row => row.ref === plan.ref)?.reasons.includes('voice_changed'));
  await assert.rejects(production.videoJobSubmit({ scopeRef: target.scopeRef, expectedProductionRevision: target.read().revision, idempotencyKey: 'reject-stale', planRef: plan.ref, expectedPlanVersion: 1 }, ctx), code('INVALID_INPUT'));
  production.videoPlanSave({ ...planInput(), planRef: plan.ref }, ctx);
  const before = production.voiceIdentityRead({ scopeRef: target.scopeRef }, ctx);
  await app.changesCommit({ scopeRef: target.scopeRef, expectedRevision: before.narrativeRevision, idempotencyKey: 'change-person', summary: '人物变更', operations: [{ action: 'entity_update', entityRef: target.ref('person'), changes: { entityType: 'Character', data: { description: '说话习惯改为急促。' } } }] }, ctx);
  assert.deepEqual(production.voiceIdentityRead({ scopeRef: target.scopeRef }, ctx).reviewRefs, [voice.ref]);
  assert.throws(() => production.voiceIdentitySave({ ...save(), expectedNarrativeRevision: before.narrativeRevision, voiceRef: voice.ref }, ctx), code('REVISION_CONFLICT'));
  production.voiceIdentitySave({ ...save(), voiceRef: voice.ref }, ctx);
  assert.deepEqual(production.voiceIdentityRead({ scopeRef: target.scopeRef }, ctx).reviewRefs, []);
  assert.deepEqual(target.read().workflows[0]!.graphHash, system.fingerprint(graph));
  assert.equal(target.read().jobs.length, 1, '仅一份明确传输样本，没有云端提交');
  const reopened = createSqlitePersistence(options);
  try { assert.deepEqual(createApplication({ ...ports, persistence: reopened }).production!.voiceIdentityRead({ scopeRef: target.scopeRef }, ctx), production.voiceIdentityRead({ scopeRef: target.scopeRef }, ctx)); } finally { reopened.close(); }
});
