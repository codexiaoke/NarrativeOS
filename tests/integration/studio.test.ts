import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { BusinessError } from '@narrativeos/contracts/common';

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
  const read = () => studio.studioRead({ scopeRef, detail: 'full' }, ctx);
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
  const focused = studio.studioRead({ scopeRef, candidateRef: imported.ref }, ctx);
  assert.deepEqual(focused.subjects.map(row => row.subjectRef), [subjects[2]!.ref]);
  assert.equal(focused.promptsIncluded, false); assert.equal(focused.promptCount, 1); assert.deepEqual(focused.prompts, []);
  assert.deepEqual(focused.candidateReviews, []); assert.equal(focused.adoptions[0]?.adoptionRef, adopted.ref);
  assert.equal(studio.studioRead({ scopeRef, subjectRef: subjects[2]!.ref, includePrompts: true }, ctx).prompts[0]?.promptRef, p.ref);
  assert.throws(() => studio.studioRead({ scopeRef, subjectRef: subjects[0]!.ref, candidateRef: imported.ref }, ctx), errorCode('NOT_FOUND'));
});
