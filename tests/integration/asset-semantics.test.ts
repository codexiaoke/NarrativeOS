import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, loadOntology } from '@narrativeos/adapters/files';
import { createApplication } from '@narrativeos/core/application';
import { system } from '@narrativeos/adapters/system';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { AssetSemanticSearchOutputSchema } from '@narrativeos/contracts/library/semantics';
import { createServer } from '@narrativeos/server/http';
const ctx = { clientId: 'semantic-test', permissions: ['read', 'write'] as const, allowedProjectRefs: null };
const source = { kind: 'ai' as const, note: '检索算法测试描述，不代表对夹具原图的画质判断。' }, png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
const code = (wanted: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === wanted;
test('外部语义索引与真实向量契约，权限先过滤、稳定分页、过期覆盖、版本及原子幂等', async t => {
  const root = mkdtempSync(join(tmpdir(), 'nos-semantic-')), options = { databasePath: join(root, 'db.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options); t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  const ports = { persistence: db, system, mediaFiles: createMediaFiles(join(root, 'media')), ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')) }, app = createApplication(ports), studio = app.studio!, library = app.library!;
  async function asset(name: string) {
    const project = app.projectCreate({ name, idempotencyKey: name }, ctx), scopeRef = project.scope.scopeRef;
    const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, summary: '种子', idempotencyKey: 'seed', operations: [{ action: 'entity_create', localRef: 'new:place', payload: { entityType: 'Location', data: { name: '地点' } } }] }, ctx);
    const locationRef = saved.created[0]!.ref, subject = studio.visualSubjectSave({ scopeRef, expectedStudioRevision: 'studio:empty', idempotencyKey: 'subject', kind: 'scene', anchorRef: locationRef, name: 'A', description: 'B', source }, ctx);
    const input = () => ({ scopeRef, expectedStudioRevision: studio.studioRead({ scopeRef }, ctx).revision, idempotencyKey: system.newRef('op'), subjectRef: subject.ref, declaredMimeType: 'image/png' as const, dataBase64: png.toString('base64'), source: { kind: 'user_import' as const } });
    const imported = await studio.visualImport(input(), ctx); return { project, scopeRef, candidateRef: imported.ref, locationRef, input };
  }
  const first = await asset('一'), second = await asset('二'), hidden = await asset('三'); await studio.visualImport(first.input(), ctx);
  function save(row: typeof first, description: string, concepts: string[], values: number[]) {
    const asset = library.assetLibraryRead({ scopeRef: row.scopeRef }, ctx).assets.find(asset => asset.candidateRef === row.candidateRef)!;
    const input = { scopeRef: row.scopeRef, expectedLibraryRevision: library.assetSemanticsRead({ scopeRef: row.scopeRef }, ctx).revision, expectedSourceRevision: asset.sourceStateRevision,
      idempotencyKey: system.newRef('op'), collection: 'studio' as const, candidateRef: row.candidateRef, description, concepts, embedding: { modelId: 'test-fixture', modelRevision: 'v1', values }, source };
    const result = library.assetSemanticsSave(input, ctx); assert.deepEqual(library.assetSemanticsSave(input, ctx), { ...result, replayed: true }); return { input, result };
  }
  const firstIndex = save(first, '不反光的手绘动画环境', ['哑光', '动漫', '非写实'], [1, 0]); save(second, '有高光的写实场景', ['写实', '高光'], [0, 1]); save(hidden, '隐藏作品', ['哑光'], [1, 0]);
  const allowed = { ...ctx, allowedProjectRefs: [first.project.project.projectRef, second.project.project.projectRef] };
  const concepts = library.assetSemanticSearch({ method: 'concepts', concepts: ['哑光', '动漫'], query: '不要反光的动画素材' }, allowed);
  assert.ok(Value.Check(AssetSemanticSearchOutputSchema, concepts)); assert.equal(concepts.total, 1); assert.equal(concepts.assets[0]?.candidateRef, first.candidateRef); assert.equal(concepts.coverage.totalAssets, 3); assert.equal(concepts.coverage.unindexedAssets, 1);
  assert.deepEqual(concepts.assets[0]?.match.matchedConcepts, ['哑光', '动漫']); assert.equal(concepts.assets[0]?.match.similarity, undefined);
  assert.equal(library.assetLibraryRead({ query: '哑光' }, allowed).total, 1, '文字检索亦可读已保存描述，不自行理解自然语言');
  const vector = { method: 'embedding' as const, embedding: { modelId: 'test-fixture', modelRevision: 'v1', values: [0.9, 0.1] }, limit: 1 };
  const page = library.assetSemanticSearch(vector, allowed); assert.equal(page.assets[0]?.candidateRef, first.candidateRef); assert.ok(page.assets[0]!.match.similarity! > 0.99); assert.ok(page.nextCursor); assert.equal(page.total, 2);
  const next = library.assetSemanticSearch({ ...vector, after: page.nextCursor!, catalogVersion: page.catalogVersion }, allowed); assert.equal(next.assets[0]?.candidateRef, second.candidateRef);
  const noSpace = library.assetSemanticSearch({ ...vector, embedding: { ...vector.embedding, modelRevision: 'other' } }, allowed); assert.equal(noSpace.total, 0); assert.equal(noSpace.coverage.searchableAssets, 0);
  assert.throws(() => library.assetSemanticSearch({ ...vector, embedding: { ...vector.embedding, values: [0, 0] } }, allowed), code('INVALID_INPUT'));
  assert.throws(() => library.assetSemanticsRead({ scopeRef: hidden.scopeRef }, allowed), code('FORBIDDEN'));
  assert.throws(() => library.assetSemanticsSave({ ...firstIndex.input, idempotencyKey: 'forbidden' }, { ...ctx, permissions: ['read'] }), code('FORBIDDEN'));
  assert.throws(() => library.assetSemanticsSave({ ...firstIndex.input, description: '改写' }, ctx), code('IDEMPOTENCY_CONFLICT'));
  const before = structuredClone(db.read.library.read(first.scopeRef));
  assert.throws(() => library.assetSemanticsSave({ ...firstIndex.input, expectedSourceRevision: 'missing', idempotencyKey: 'bad-source' }, ctx), code('REVISION_CONFLICT')); assert.deepEqual(db.read.library.read(first.scopeRef), before);
  const updated = save(first, '手绘画面，低反光材质', ['哑光', '动漫'], [0.98, 0.02]); assert.equal(updated.result.ref, firstIndex.result.ref); assert.equal(updated.result.version, 2);
  assert.throws(() => library.assetSemanticSearch({ ...vector, after: page.nextCursor!, catalogVersion: page.catalogVersion }, allowed), code('REVISION_CONFLICT'));
  assert.equal(library.assetSemanticsRead({ scopeRef: first.scopeRef }, ctx).indexes[0]?.embedding?.dimensions, 2); assert.equal('values' in library.assetSemanticsRead({ scopeRef: first.scopeRef }, ctx).indexes[0]!.embedding!, false);
  await app.changesCommit({ scopeRef: first.scopeRef, expectedRevision: app.projectOpen({ projectRef: first.project.project.projectRef }, ctx).scope.revision, summary: '地点变化', idempotencyKey: 'change', operations: [{ action: 'entity_update', entityRef: first.locationRef, changes: { entityType: 'Location', data: { description: '地点设计已经改变' } } }] }, ctx);
  assert.equal(library.assetSemanticsRead({ scopeRef: first.scopeRef }, ctx).indexes[0]?.stale, true);
  const stale = library.assetSemanticSearch({ method: 'concepts', concepts: ['哑光'] }, allowed); assert.equal(stale.total, 0); assert.equal(stale.coverage.staleIndexes, 1); assert.equal(stale.coverage.unindexedAssets, 1);
  const server = createServer({ application: app, credentials: [{ token: 'test-token', context: allowed }], instanceId: 'test' }); t.after(() => server.close());
  const response = await server.inject({ method: 'POST', url: '/api/assets/library/search', headers: { authorization: 'Bearer test-token' }, payload: vector }); assert.equal(response.statusCode, 200); assert.deepEqual(response.json(), library.assetSemanticSearch(vector, allowed));
  const invalid = await server.inject({ method: 'POST', url: '/api/assets/library/search', headers: { authorization: 'Bearer test-token' }, payload: { ...vector, concepts: ['wrong mode'] } }); assert.equal(invalid.statusCode, 400);
  const reopened = createSqlitePersistence(options); try { assert.deepEqual(createApplication({ ...ports, persistence: reopened }).library!.assetSemanticSearch(vector, allowed), library.assetSemanticSearch(vector, allowed)); } finally { reopened.close(); }
});
