import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import type { SceneData } from '@narrativeos/contracts/script';
import type { ComfyClient } from '@narrativeos/core/ports';

test('同场回忆可显式选择另一已有地点布局和场景图，版本变化仍阻止旧方案执行', async t => {
  const root = mkdtempSync(join(tmpdir(), 'nos-memory-location-'));
  const persistence = createSqlitePersistence({ databasePath: join(root, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { persistence.close(); rmSync(root, { recursive: true, force: true }); });
  const comfy: ComfyClient = { async submit() { throw new Error('No GPU submission in this test'); }, async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } };
  const app = createApplication({ persistence, system, comfy, mediaFiles: createMediaFiles(join(root, 'media')), videoFiles: createVideoFiles(join(root, 'videos')),
    getComfyUrl: async () => 'http://example.test', ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  const ctx: ExecutionContext = { clientId: 'test', permissions: ['read', 'write'], allowedProjectRefs: null };
  const source = { kind: 'ai' as const, note: '根据本场记忆段明确选择婚宴地点，不改剧本正文。' };
  const project = app.projectCreate({ name: '回忆空间', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '保存带回忆的场次', operations: [
    { action: 'entity_create', localRef: 'new:site', payload: { entityType: 'Location', data: { name: '工地' } } },
    { action: 'entity_create', localRef: 'new:wedding', payload: { entityType: 'Location', data: { name: '婚宴厅' } } },
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '工地回神', locationRef: 'new:site', blocks: [{ blockRef: 'new:memory', kind: 'action', text: '他记起婚宴上举杯的自己。' }] } } },
  ] }, ctx);
  const ref = (name: string) => saved.created.find(x => x.localRef === name)!.ref;
  const sceneRef = ref('new:scene'), placeRef = ref('new:wedding');
  const scene = app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0]!;
  const blockRef = (scene.payload.data as SceneData).blocks![0]!.blockRef;
  const production = app.production!, studio = app.studio!, read = () => production.productionRead({ scopeRef }, ctx);
  const subject = studio.visualSubjectSave({ scopeRef, expectedStudioRevision: studio.studioRead({ scopeRef }, ctx).revision, idempotencyKey: 'room',
    kind: 'scene', anchorRef: placeRef, name: '婚宴厅无人空间', description: '中央过道，北侧低台。', source }, ctx);
  const image = await studio.visualImport({ scopeRef, expectedStudioRevision: studio.studioRead({ scopeRef }, ctx).revision, idempotencyKey: 'image', subjectRef: subject.ref,
    declaredMimeType: 'image/png', dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', source: { kind: 'user_import' } }, ctx);
  const layout = production.spatialLayoutSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'layout', locationRef: placeRef, name: '婚宴厅布局', fixedFacts: ['过道在中央。'], source }, ctx);
  const base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'shot', sceneRef, blockRefs: [blockRef], title: '婚宴回忆', action: '举杯', camera: '中景', durationSeconds: 4, characterRefs: [], visualSubjectRefs: [subject.ref], source });
  assert.throws(() => production.shotSave(base(), ctx), /其他场次/);
  const shot = production.shotSave({ ...base(), spatialLayoutRef: layout.ref }, ctx);
  const prompt = production.videoPromptSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'prompt', shotRef: shot.ref, positive: 'A wedding hall memory.', source }, ctx);
  const raw = readFileSync('integrations/autodl/recommended/h3-v8-guide/versions/1.0.0/workflow-api.json', 'utf8');
  const mapping = JSON.parse(readFileSync('integrations/autodl/recommended/h3-v8-guide/versions/1.0.0/input-mapping.json', 'utf8'));
  const workflow = production.workflowRegister({ ...mapping, imageSlots: mapping.imageSlots.map((s: object) => ({ ...s, optional: true })), scopeRef, expectedProductionRevision: read().revision,
    idempotencyKey: 'workflow', apiJson: raw, fileName: 'user.json', source: { kind: 'user', note: '明确允许可选H3图片跳过' } }, ctx);
  const plan = production.videoPlanSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'plan', shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref,
    generationMode: 'independent', generationDuration: 5.875, references: [{ slotId: 'reference_1', source: 'studio', candidateRef: image.ref }] }, ctx);
  assert.equal(read().planReviews.some(x => x.ref === plan.ref), false);
  assert.deepEqual(app.contentRead({ scopeRef, entityRef: sceneRef }, ctx).entities[0], scene, '源场次、段落及版本不变');
  production.spatialLayoutSave({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'layout-v2', layoutRef: layout.ref, locationRef: placeRef, name: '婚宴厅布局', fixedFacts: ['过道更宽。'], source }, ctx);
  assert.ok(read().shotReviews.find(x => x.ref === shot.ref)); assert.ok(read().planReviews.find(x => x.ref === plan.ref)?.reasons.includes('space_changed'));
  await assert.rejects(production.videoJobSubmit({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: 'stale', planRef: plan.ref, expectedPlanVersion: 1 }, ctx));
});
