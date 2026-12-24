import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ProductionReadOutputSchema, type VideoPacing } from '@narrativeos/contracts/production';
const ctx: ExecutionContext = { clientId: 'pacing', permissions: ['read', 'write'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '隔离时序检查，不提交云端。' };
test('秒点仅记录创作安排，缺省或局部标注不阻止单次、批量与旧任务重试；保留数据合法性', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-pacing-'));
  const db = createSqlitePersistence({ databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  let remoteCalls = 0;
  const ports = { persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json')),
    mediaFiles: createMediaFiles(join(dir, 'media')), videoFiles: createVideoFiles(join(dir, 'video')),
    comfy: { async submit() { remoteCalls++; throw new Error('not authorized'); }, async inspect() { remoteCalls++; return { status: 'running' as const }; },
      async reconcile() { remoteCalls++; return undefined; }, async collect() { remoteCalls++; throw new Error('not authorized'); } },
    getComfyUrl: async () => 'https://fixture.example.test' };
  const app = createApplication(ports), production = app.production!, project = app.projectCreate({ name: '时序隔离作品', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '保存原文', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '钥匙', blocks: [
      { blockRef: 'new:move', kind: 'action', text: '递出钥匙并接住。' }, { blockRef: 'new:line', kind: 'dialogue', text: '这一次，我们一起走。' },
    ] } } },
  ] }, ctx);
  const ref = (name: string) => saved.created.find(row => row.localRef === `new:${name}`)!.ref;
  const read = () => production.productionRead({ scopeRef }, ctx), base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('op') });
  const shots = [0, 1].map(i => production.shotSave({ ...base(), sceneRef: ref('scene'), blockRefs: [ref('move'), ref('line')],
    title: i ? '接住' : '递出', action: i ? '接住钥匙。' : '递出钥匙。', camera: '固定', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source }, ctx));
  const prompt = production.videoPromptSave({ ...base(), shotRef: shots[0]!.ref, positive: '递出钥匙，同时说原文，对方接住。', source }, ctx);
  const graph = { '1': { class_type: 'Text', inputs: { text: '' } }, '2': { class_type: 'Duration', inputs: { seconds: 6 } }, '3': { class_type: 'Output', inputs: {} } };
  const workflow = production.workflowRegister({ ...base(), name: '用户原图', fileName: 'user-api.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' },
    durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, imageSlots: [], outputNodeId: '3', source }, ctx);
  const input = () => ({ generationMode: 'independent' as const, ...base(), shotRef: shots[0]!.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 6,
    nativeTimeline: [{ shotRef: shots[0]!.ref, startSeconds: 0, durationSeconds: 3 }, { shotRef: shots[1]!.ref, startSeconds: 3, durationSeconds: 3 }] });
  const draft = production.videoPlanSave(input(), ctx);
  assert.deepEqual(read().pacingSummaries, []); assert.equal(read().planReviews.length, 0);
  const submit = (planRef: string) => production.videoJobSubmit({ ...base(), planRef, expectedPlanVersion: 1 }, ctx);
  await submit(draft.ref);
  const revision = read().revision;
  for (const beat of [
    { kind: 'action' as const, blockRef: 'unrelated', startSeconds: 0, durationSeconds: 1, description: '无关来源' },
    { kind: 'dialogue' as const, blockRef: ref('move'), startSeconds: 0, durationSeconds: 1 },
    { kind: 'action' as const, blockRef: ref('move'), startSeconds: 5, durationSeconds: 2, description: '超出片长' },
  ]) {
    assert.throws(() => production.videoPlanSave({ ...input(), pacing: { beats: [beat] } }, ctx),
      (error: unknown) => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT');
    assert.equal(read().revision, revision);
  }
  // The Agent can leave most of a clip unannotated, omit dialogue cues, repeat
  // dialogue, or deliberately hold a long pause. No creative approval flag.
  const partial = production.videoPlanSave({ ...input(), pacing: { beats: [
    { kind: 'action', blockRef: ref('move'), startSeconds: 0, durationSeconds: 1, description: '递出钥匙。' },
  ] } }, ctx);
  assert.deepEqual(read().pacingSummaries!.find(row => row.planRef === partial.ref)!.unannotatedRanges,
    [{ startSeconds: 1, durationSeconds: 5 }]);
  await submit(partial.ref);
  const beats: VideoPacing['beats'] = [
    { kind: 'action', blockRef: ref('move'), startSeconds: 0, durationSeconds: 5, description: '一边说话一边接住钥匙。' },
    { kind: 'dialogue', blockRef: ref('line'), startSeconds: 0, durationSeconds: 1 },
    { kind: 'dialogue', blockRef: ref('line'), startSeconds: 2, durationSeconds: 1 },
    { kind: 'pause', startSeconds: 0, durationSeconds: 6, reason: '门外的脚步逐渐逼近。' },
  ];
  const annotated = production.videoPlanSave({ ...input(), pacing: { beats } }, ctx);
  await production.videoBatchSubmit({ ...base(), name: 'Agent安排', source, items: [
    { planRef: annotated.ref, expectedPlanVersion: 1 }, { planRef: partial.ref, expectedPlanVersion: 1 },
    { planRef: draft.ref, expectedPlanVersion: 1 },
  ] }, ctx);
  db.transaction(tx => { const state = tx.production.read(scopeRef)!; state.jobs.push({ jobRef: 'legacy-failed', planRef: draft.ref, planVersion: 1,
    status: 'failed', providerUrl: 'https://fixture.example.test', stage: '旧任务', createdAt: system.now(), updatedAt: system.now() }); tx.production.save(state, state.revision); });
  assert.equal(app.taskRead({}, ctx).tasks.find(row => row.taskRef === 'legacy-failed')!.canRetry, true);
  await production.videoJobRetry({ ...base(), jobRef: 'legacy-failed' }, ctx);
  const restarted = createApplication(ports).production!;
  const restored = restarted.productionRead({ scopeRef }, ctx);
  assert.deepEqual(restored.plans.find(row => row.planRef === annotated.ref)!.pacing, { beats });
  assert.deepEqual(restored.pacingSummaries, read().pacingSummaries);
  assert.ok(Value.Check(ProductionReadOutputSchema, restored));
  assert.equal(restored.jobs.length, 7); assert.equal(restored.batches!.length, 1);
  assert.equal(remoteCalls, 0); assert.deepEqual(db.read.production.read(scopeRef)!.workflows[0]!.graph, graph);
});
