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
import { AssetLibraryReadOutputSchema } from '@narrativeos/contracts/library';
const ctx: ExecutionContext = { clientId: 'library-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
const source = { kind: 'user' as const, note: '隔离测试用途。' };
test('统一素材检索过滤权限，跨作品复用有来源、用途、幂等和原子边界且不自动采用', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-library-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options), files = createMediaFiles(join(directory, 'media'));
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json'));
  const app = createApplication({ persistence: db, system, mediaFiles: files, ontology }); const media = app.media!, studio = app.studio!, library = app.library!;
  async function seed(name: string) {
    const project = app.projectCreate({ name, idempotencyKey: name }, ctx), scopeRef = project.scope.scopeRef;
    const created = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, summary: '人物与地点', idempotencyKey: name + '-seed', operations: [
      { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: name + '人物' } } },
      { action: 'entity_create', localRef: 'new:location', payload: { entityType: 'Location', data: { name: '旧店' } } },
      { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '门口' } } },
    ] }, ctx);
    const characterRef = created.created.find(row => row.localRef === 'new:person')!.ref;
    const locationRef = created.created.find(row => row.localRef === 'new:location')!.ref;
    const sceneRef = created.created.find(row => row.localRef === 'new:scene')!.ref;
    const read = () => media.mediaRead({ scopeRef, characterRef }, ctx);
    const look = media.lookSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: name + '-look', characterRef, name: '日常', description: '灰色外套', source }, ctx);
    const need = media.requirementSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: name + '-need', lookRef: look.ref, purpose: 'full_body', brief: '全身参考', source }, ctx);
    const face = media.requirementSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: name + '-face', lookRef: look.ref, purpose: 'face_closeup', brief: '脸部参考', source }, ctx);
    const subject = studio.visualSubjectSave({ scopeRef, expectedStudioRevision: studio.studioRead({ scopeRef }, ctx).revision, idempotencyKey: name + '-location', kind: 'scene', anchorRef: locationRef, name: '旧店四宫格', description: '同一地点，无人物', source }, ctx);
    const prop = studio.visualSubjectSave({ scopeRef, expectedStudioRevision: studio.studioRead({ scopeRef }, ctx).revision, idempotencyKey: name + '-prop', kind: 'prop', anchorRef: sceneRef, name: '钥匙', description: '独立道具图', source }, ctx);
    return { project, scopeRef, characterRef, read, need, face, subject, prop };
  }
  const origin = await seed('来源作品'), target = await seed('目标作品');
  const imported = await media.assetImport({ scopeRef: origin.scopeRef, expectedMediaRevision: origin.read().revision, idempotencyKey: 'origin-image', requirementRef: origin.need.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } }, ctx);
  const visual = await studio.visualImport({ scopeRef: origin.scopeRef, expectedStudioRevision: studio.studioRead({ scopeRef: origin.scopeRef }, ctx).revision, idempotencyKey: 'origin-location', subjectRef: origin.subject.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } }, ctx);
  const read = library.assetLibraryRead({}, ctx); assert.ok(Value.Check(AssetLibraryReadOutputSchema, read)); assert.equal(read.total, 2);
  assert.equal(library.assetLibraryRead({ query: '旧店', kind: 'scene' }, ctx).total, 1);
  assert.equal(library.assetLibraryRead({ scopeRef: origin.scopeRef, collections: ['studio'] }, ctx).total, 1);
  assert.throws(() => library.assetLibraryRead({ scopeRef: origin.scopeRef }, { ...ctx, allowedProjectRefs: [target.project.project.projectRef] }), error => error instanceof BusinessError && error.detail.code === 'FORBIDDEN');
  const imageDirectory = library.assetLibraryRead({ scopeRef: origin.scopeRef, collections: ['character', 'studio'] }, ctx);
  db.transaction(tx => tx.production.save({ scopeRef: origin.scopeRef, revision: 'background-task-revision', shots: [], prompts: [], plans: [], workflows: [], jobs: [], sequences: [] }, 'production:empty'));
  assert.equal(library.assetLibraryRead({ scopeRef: origin.scopeRef, collections: ['studio', 'character'] }, ctx).catalogVersion, imageDirectory.catalogVersion, '仅图片目录不因后台任务进度而变化，集合顺序也不影响版本');
  assert.equal(library.assetLibraryRead({}, { ...ctx, allowedProjectRefs: [target.project.project.projectRef] }).total, 0);
  const page = library.assetLibraryRead({ limit: 1 }, ctx); assert.ok(page.nextCursor);
  assert.equal(library.assetLibraryRead({ limit: 1, after: page.nextCursor, catalogVersion: page.catalogVersion }, ctx).assets.length, 1);
  const request = { scopeRef: target.scopeRef, targetKind: 'character' as const, requirementRef: target.need.ref, expectedMediaRevision: target.read().revision, sourceScopeRef: origin.scopeRef,
    sourceCollection: 'character' as const, sourceCandidateRef: imported.ref, expectedSourceRevision: origin.read().revision, note: '用于目标人物全身比例候选', idempotencyKey: 'reuse' };
  await assert.rejects(library.assetLibraryReuse(request, { ...ctx, allowedProjectRefs: [target.project.project.projectRef] }), error => error instanceof BusinessError && error.detail.code === 'FORBIDDEN');
  const result = await library.assetLibraryReuse(request, ctx);
  assert.deepEqual(await library.assetLibraryReuse(request, ctx), { ...result, replayed: true });
  assert.equal(target.read().candidates.length, 1); assert.equal(target.read().adoptions.length, 0);
  const asset = target.read().assets[0]!; assert.equal(asset.sha256, origin.read().assets[0]!.sha256); assert.equal(asset.reusedFrom?.candidateRef, imported.ref); assert.equal(asset.reusedFrom?.stateRevision, request.expectedSourceRevision);
  assert.deepEqual((await media.mediaFileRead(target.scopeRef, asset.assetRef, ctx)).bytes, png);
  await assert.rejects(library.assetLibraryReuse({ ...request, idempotencyKey: 'wrong-purpose', expectedMediaRevision: target.read().revision, requirementRef: target.face.ref }, ctx), error => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT');
  const beforeVisual = studio.studioRead({ scopeRef: target.scopeRef }, ctx);
  const reuseVisual = { scopeRef: target.scopeRef, targetKind: 'studio' as const, subjectRef: target.subject.ref, expectedStudioRevision: beforeVisual.revision, sourceScopeRef: origin.scopeRef, sourceCollection: 'studio' as const, sourceCandidateRef: visual.ref, expectedSourceRevision: studio.studioRead({ scopeRef: origin.scopeRef }, ctx).revision, note: '同一地点参考', idempotencyKey: 'reuse-location' };
  await assert.rejects(library.assetLibraryReuse({ ...reuseVisual, subjectRef: target.prop.ref, idempotencyKey: 'wrong-kind' }, ctx), error => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT');
  assert.deepEqual(studio.studioRead({ scopeRef: target.scopeRef }, ctx), beforeVisual);
  const reused = await library.assetLibraryReuse(reuseVisual, ctx); assert.equal(studio.studioRead({ scopeRef: target.scopeRef }, ctx).candidates[0]!.candidateRef, reused.ref);
  assert.equal(studio.studioRead({ scopeRef: target.scopeRef }, ctx).adoptions.length, 0);
  assert.throws(() => library.assetLibraryRead({ after: page.nextCursor!, catalogVersion: page.catalogVersion }, ctx), error => error instanceof BusinessError && error.detail.code === 'REVISION_CONFLICT');
  const revision = app.projectOpen({ projectRef: origin.project.project.projectRef }, ctx).scope.revision;
  await app.changesCommit({ scopeRef: origin.scopeRef, expectedRevision: revision, summary: '修改人物', idempotencyKey: 'change-origin', operations: [{ action: 'entity_update', entityRef: origin.characterRef, changes: { entityType: 'Character', data: { description: '换了蓝外套' } } }] }, ctx);
  assert.equal(library.assetLibraryRead({ kind: 'character', projectRef: origin.project.project.projectRef }, ctx).assets[0]!.needsReview, true);
  await assert.rejects(library.assetLibraryReuse({ ...request, expectedMediaRevision: target.read().revision, idempotencyKey: 'stale-origin' }, ctx), error => error instanceof BusinessError && error.detail.code === 'SEMANTIC_REVIEW_REQUIRED');
  const reopened = createSqlitePersistence(options);
  try { assert.deepEqual(createApplication({ persistence: reopened, system, ontology, mediaFiles: files }).library!.assetLibraryRead({}, ctx), library.assetLibraryRead({}, ctx)); } finally { reopened.close(); }
});
