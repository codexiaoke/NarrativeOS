import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { StudioReadOutputSchema, StudioWriteOutputSchema } from '@narrativeos/contracts/studio';

const ctx: ExecutionContext = { clientId: 'codex', permissions: ['read', 'write'], allowedProjectRefs: null };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
const errorCode = (code: string) => (e: unknown) => e instanceof BusinessError && e.detail.code === code;

test('道具、场景和分镜图关联剧本，候选图片可读取且上游修改后需复核', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-studio-'));
  const db = createSqlitePersistence({ databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, mediaFiles: createMediaFiles(join(dir, 'media')),
    ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  const studio = app.studio!;
  const project = app.projectCreate({ name: '小礼婚礼', idempotencyKey: 'project' }, ctx);
  const scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'script', summary: '保存地点和开场', operations: [
    { action: 'entity_create', localRef: 'new:hall', payload: { entityType: 'Location', data: { name: '婚礼厅', description: '温暖的室内婚礼现场。' } } },
    { action: 'entity_create', localRef: 'new:opening', payload: { entityType: 'Scene', data: { title: '开场', locationRef: 'new:hall', blocks: [
      { blockRef: 'new:bag', kind: 'action', text: '小礼把工具包推到椅子底下。' },
    ] } } },
  ] }, ctx);
  const locationRef = saved.created.find(row => row.localRef === 'new:hall')!.ref;
  const sceneRef = saved.created.find(row => row.localRef === 'new:opening')!.ref;
  const scene = app.contentRead({ scopeRef }, ctx).entities.find(row => row.entityRef === sceneRef)!;
  const blockRef = (scene.payload.data as { blocks: { blockRef: string }[] }).blocks[0]!.blockRef;
  const read = () => studio.studioRead({ scopeRef }, ctx);
  const ai = { kind: 'ai' as const, note: 'Codex 根据已保存剧本提出。' };
  const specs = [
    { kind: 'prop' as const, anchorRef: sceneRef, blockRef, name: '工具包', description: '蓝色工具包，有提手。' },
    { kind: 'scene' as const, anchorRef: locationRef, name: '婚礼厅', description: '温暖的婚礼内景。' },
    { kind: 'storyboard' as const, anchorRef: sceneRef, blockRef, name: '第一镜', description: '小礼将工具包推到椅子底下。' },
  ];
  const subjects = specs.map((spec, index) => studio.visualSubjectSave({ scopeRef, expectedStudioRevision: read().revision,
    idempotencyKey: `subject-${index}`, ...spec, source: ai }, ctx));
  assert.equal(read().subjects.length, 3);
  const p = studio.visualPromptSave({ scopeRef, expectedStudioRevision: read().revision, idempotencyKey: 'prompt',
    subjectRef: subjects[2]!.ref, purpose: '第一镜画面', text: '婚礼厅内，小礼正把蓝色工具包推向椅子底部，中景。', source: ai }, ctx);
  const imported = await studio.visualImport({ scopeRef, expectedStudioRevision: read().revision, idempotencyKey: 'image',
    subjectRef: subjects[2]!.ref, promptRef: p.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'),
    source: { kind: 'client_generated', client: 'Codex', note: '内置图片工具。' } }, ctx);
  const asset = read().assets[0]!;
  assert.deepEqual((await studio.studioFileRead(scopeRef, asset.assetRef, ctx)).bytes, png);
  const replay = await studio.visualImport({ scopeRef, expectedStudioRevision: read().revision, idempotencyKey: 'image',
    subjectRef: subjects[2]!.ref, promptRef: p.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'),
    source: { kind: 'client_generated', client: 'Codex', note: '内置图片工具。' } }, ctx).catch(e => e);
  assert.ok(replay instanceof BusinessError && replay.detail.code === 'IDEMPOTENCY_CONFLICT');
  const revised = await app.changesCommit({ scopeRef, expectedRevision: app.projectOpen({ projectRef: project.project.projectRef }, ctx).scope.revision,
    idempotencyKey: 'script-change', summary: '改动本镜动作', operations: [
      { action: 'scene_edit', sceneRef, edits: [{ action: 'update', blockRef, changes: { kind: 'action', text: '小礼慢慢把工具包推到椅子底下。' } }] },
    ] }, ctx);
  assert.ok(revised.revision);
  assert.deepEqual(read().candidateReviews.find(row => row.ref === imported.ref)?.reasons, ['source_changed']);
  assert.deepEqual(read().subjectReviews.map(row => row.ref).sort(), [subjects[0]!.ref, subjects[2]!.ref].sort());
  assert.throws(() => studio.visualAdopt({ scopeRef, expectedStudioRevision: read().revision, idempotencyKey: 'adopt-old',
    subjectRef: subjects[2]!.ref, candidateRef: imported.ref }, ctx), errorCode('SEMANTIC_REVIEW_REQUIRED'));
  studio.visualReview({ scopeRef, expectedStudioRevision: read().revision, idempotencyKey: 'review', candidateRef: imported.ref,
    note: '检查后旧图仍符合改动的动作。' }, ctx);
  assert.equal(read().candidateReviews.find(row => row.ref === imported.ref), undefined);
  const adopted = studio.visualAdopt({ scopeRef, expectedStudioRevision: read().revision, idempotencyKey: 'adopt',
    subjectRef: subjects[2]!.ref, candidateRef: imported.ref }, ctx);
  assert.equal(read().adoptions.at(-1)?.adoptionRef, adopted.ref);

  // Existing storyboard workflows still work; scene generation has a separate software contract.
  const baseline = read();
  assert.ok(Value.Check(StudioReadOutputSchema, baseline));
  assert.match(baseline.referenceStandard.scene, /无人物 2×2 四宫格/);
  const sceneDraftInput = { scopeRef, expectedStudioRevision: read().revision, idempotencyKey: 'scene-draft',
    subjectRef: subjects[1]!.ref, purpose: '婚礼厅场景基准', text: '温暖的室内婚礼厅，木地板和白色墙壁。', source: ai };
  const draft = studio.visualPromptSave(sceneDraftInput, ctx);
  assert.equal(draft.preparation?.status, 'draft');
  assert.equal(draft.preparation?.executionText, undefined);
  assert.ok(Value.Check(StudioWriteOutputSchema, draft));
  assert.deepEqual(studio.visualPromptSave(sceneDraftInput, ctx), { ...draft, replayed: true });
  const beforeBlockedImport = read();
  await assert.rejects(studio.visualImport({ scopeRef, expectedStudioRevision: read().revision, idempotencyKey: 'scene-draft-image',
    subjectRef: subjects[1]!.ref, promptRef: draft.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'),
    source: { kind: 'client_generated', client: 'Codex' } }, ctx), errorCode('INVALID_INPUT'));
  assert.deepEqual(read(), beforeBlockedImport);
  const sceneViews = { establishing: '朝北的全景，中央留通道。', entrance: '南侧入口朝北看，门旁有鞋架。',
    actionArea: '中央通道，两侧桌椅留出行动空间。', keyStructure: '东墙窗与木柜的连接关系。',
    spatialConsistency: '入口在南，窗户在东，木柜在窗下；顶灯不变。' };
  assert.throws(() => studio.visualPromptSave({ ...sceneDraftInput, expectedStudioRevision: read().revision,
    idempotencyKey: 'scene-views-on-prop', subjectRef: subjects[0]!.ref, sceneViews }, ctx), errorCode('INVALID_INPUT'));
  const prepared = studio.visualPromptSave({ ...sceneDraftInput, expectedStudioRevision: read().revision,
    idempotencyKey: 'scene-prepared', promptRef: draft.ref, sceneViews }, ctx);
  assert.equal(prepared.preparation?.status, 'prepared');
  assert.equal(prepared.preparation?.imageInspection, 'not_performed');
  assert.match(prepared.preparation!.executionText!, /2-by-2 FOUR-PANEL/);
  assert.match(prepared.preparation!.executionText!, /ALL FOUR PANELS MUST BE UNPOPULATED/);
  const fromOtherClient = studio.studioRead({ scopeRef }, { ...ctx, clientId: 'workbuddy' });
  assert.deepEqual(fromOtherClient.promptPreparations.find(row => row.promptRef === draft.ref && row.version === 2)?.preparation, prepared.preparation);
  assert.equal(fromOtherClient.prompts.find(row => row.promptRef === draft.ref && row.version === 2)?.text, sceneDraftInput.text);
  const sceneImage = await studio.visualImport({ scopeRef, expectedStudioRevision: read().revision, idempotencyKey: 'scene-image',
    subjectRef: subjects[1]!.ref, promptRef: prepared.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'),
    source: { kind: 'client_generated', client: 'Codex' } }, ctx);
  assert.equal(read().candidates.find(row => row.candidateRef === sceneImage.ref)?.promptVersion, 2);
  assert.equal(read().adoptions.some(row => row.candidateRef === sceneImage.ref), false);
  // A tiny fixture proves storage only. The service must never label its pixels inspected.
  assert.equal(read().prompts.find(row => row.promptRef === draft.ref && row.version === 2)?.preparation?.imageInspection, 'not_performed');
  const another = app.projectCreate({ name: '另一部剧', idempotencyKey: 'another-project' }, ctx);
  assert.deepEqual(studio.studioRead({ scopeRef: another.scope.scopeRef }, ctx).referenceStandard, baseline.referenceStandard);
});
