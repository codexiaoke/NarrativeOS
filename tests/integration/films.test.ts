import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { FilmRenderer } from '@narrativeos/core/ports';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { FilmExportReadOutputSchema } from '@narrativeos/contracts/films';
import { createServer } from '@narrativeos/server/http';
const ctx: ExecutionContext = { clientId: 'films', permissions: ['read', 'write'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '独立导出测试。' };
const errorCode = (code: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === code;
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; };
test('成片持久队列固定剪辑版本，全局单渲染、定向取消、重启回收、幂等和权限；HTTP流式范围读取', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-films-')), options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options); t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  let time = '2026-10-03T12:00:00.000Z', renderingCalls = 0, holding = true, failNext = false, reuse = false;
  const entered = deferred(), release = deferred(), file = Buffer.from('this is a bounded streaming output');
  const artifact = { sha256: 'a'.repeat(64), mimeType: 'video/mp4' as const, sizeBytes: file.length, durationSeconds: 2, width: 320, height: 256, fps: 24, hasAudio: true };
  const renderer: FilmRenderer = { shutdown() {}, async check() { return { ready: true, message: 'test' }; }, async lookup() { return reuse ? artifact : undefined; },
    async render(input) { renderingCalls++; assert.equal(input.spec.entries[0]!.durationSeconds, 2); input.onProgress(0.4, '处理素材');
      if (holding) { entered.resolve(); await release.promise; if (input.isCancelled()) throw { cancelled: true }; }
      if (failNext) { failNext = false; throw { code: 'test_failed', message: '测试媒体失败' }; } return { ...artifact, mimeType: input.spec.format === 'otio_bundle' ? 'application/zip' : 'video/mp4' }; },
    async fileSize() { return file.length; }, async file(_hash, range) { return { sizeBytes: file.length, stream: (async function*() { yield range ? file.subarray(range.start, range.end + 1) : file; })() }; } };
  const ports = { persistence: db, system: { ...system, now: () => time }, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json')),
    mediaFiles: createMediaFiles(join(directory, 'media')), videoFiles: createVideoFiles(join(directory, 'video')), filmRenderer: renderer,
    comfy: { async submit() { throw new Error('film cannot call video provider'); }, async inspect() { return { status: 'running' as const }; }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } }, getComfyUrl: async () => '' };
  const app = createApplication(ports), production = app.production!, films = production.films!, project = app.projectCreate({ name: '成片测试', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const read = () => production.productionRead({ scopeRef }, ctx), base = () => ({ scopeRef, expectedProductionRevision: read().revision, idempotencyKey: system.newRef('op') });
  const sequence = production.sequenceSave({ ...base(), title: '两秒黑场', entries: [{ kind: 'black', durationSeconds: 2 }], soundCues: [], source }, ctx), settings = { width: 320, height: 256, fps: 24 as const, fit: 'contain' as const };
  assert.throws(() => films.filmExportSubmit({ ...base(), sequenceRef: sequence.ref, expectedSequenceVersion: 99, settings }, ctx), errorCode('INVALID_INPUT'));
  assert.equal(films.filmExportRead({ scopeRef }, ctx).exports.length, 0);
  const input = { ...base(), sequenceRef: sequence.ref, expectedSequenceVersion: 1, settings }, first = films.filmExportSubmit(input, ctx), second = films.filmExportSubmit({ ...base(), sequenceRef: sequence.ref, expectedSequenceVersion: 1, settings }, ctx);
  assert.equal(renderingCalls, 0); assert.deepEqual(films.filmExportSubmit(input, ctx), { ...first, replayed: true });
  const advancing = films.advanceExport(scopeRef, first.ref); await entered.promise;
  await films.advanceExport(scopeRef, second.ref); assert.equal(renderingCalls, 1); assert.equal(films.filmExportRead({ scopeRef }, ctx).exports[0]!.progress, 0.4);
  const cancelledInput = { ...base(), exportRef: first.ref }, cancelled = films.filmExportCancel(cancelledInput, ctx); assert.deepEqual(films.filmExportCancel(cancelledInput, ctx), { ...cancelled, replayed: true });
  release.resolve(); await advancing; holding = false;
  assert.equal(films.filmExportRead({ scopeRef }, ctx).exports[0]!.status, 'cancelled');
  await films.advanceExport(scopeRef, second.ref); assert.equal(films.filmExportRead({ scopeRef }, ctx).exports[1]!.status, 'succeeded');
  const retry = films.filmExportRetry({ ...base(), exportRef: first.ref }, ctx); failNext = true; await films.advanceExport(scopeRef, retry.ref); assert.equal(films.filmExportRead({ scopeRef }, ctx).exports[2]!.status, 'failed');
  const recovery = films.filmExportRetry({ ...base(), exportRef: retry.ref }, ctx);
  db.transaction(tx => { const state = structuredClone(tx.production.read(scopeRef)!); const row = state.filmExports!.find(row => row.exportRef === recovery.ref)!; row.status = 'rendering'; row.attemptRef = 'interrupted'; row.leaseUntil = '2026-10-03T12:01:30.000Z'; const revision = state.revision; state.revision = system.newRef('prod'); tx.production.save(state, revision); });
  const reopened = createSqlitePersistence(options); try {
    const resumed = createApplication({ ...ports, persistence: reopened }).production!.films!; assert.equal(resumed.pendingExports().length, 0);
    time = '2026-10-03T12:02:00.000Z'; assert.equal(resumed.pendingExports()[0]!.exportRef, recovery.ref); reuse = true; const priorCalls = renderingCalls;
    await resumed.advanceExport(scopeRef, recovery.ref); assert.equal(renderingCalls, priorCalls); assert.equal(resumed.filmExportRead({ scopeRef }, ctx).exports[3]!.status, 'succeeded');
  } finally { reopened.close(); }
  const reader = { ...ctx, permissions: ['read'] as const }, denied = { ...reader, allowedProjectRefs: ['another'] };
  assert.throws(() => films.filmExportRead({ scopeRef }, denied), errorCode('FORBIDDEN'));
  assert.throws(() => films.filmExportSubmit({ ...base(), sequenceRef: sequence.ref, expectedSequenceVersion: 1, settings }, reader), errorCode('FORBIDDEN'));
  await assert.rejects(films.filmFileRead(scopeRef, second.ref, denied), errorCode('FORBIDDEN'));
  assert.ok(Value.Check(FilmExportReadOutputSchema, films.filmExportRead({ scopeRef }, ctx)));
  reuse = false;
  const packageInput = { ...base(), sequenceRef: sequence.ref, expectedSequenceVersion: 1, settings, format: 'otio_bundle' as const };
  const packageExport = films.filmExportSubmit(packageInput, ctx); assert.equal(db.read.production.read(scopeRef)!.filmExports!.find(row => row.exportRef === packageExport.ref)!.spec.format, 'otio_bundle');
  const packageCancel = films.filmExportCancel({ ...base(), exportRef: packageExport.ref }, ctx), packageRetry = films.filmExportRetry({ ...base(), exportRef: packageCancel.ref }, ctx);
  await films.advanceExport(scopeRef, packageRetry.ref); assert.equal(films.filmExportRead({ scopeRef }, ctx).exports.at(-1)!.artifact!.mimeType, 'application/zip');
  const taskRead = app.taskRead({ kinds: ['film'], query: '剪辑工程', statuses: ['succeeded'] }, ctx);
  assert.equal(taskRead.total, 1); assert.equal(taskRead.tasks[0]!.kind, 'film'); assert.equal(taskRead.tasks[0]!.canRetry, false);
  assert.equal(taskRead.tasks[0]!.timing.partial, true); assert.deepEqual(taskRead.tasks[0]!.timing.stages, []);
  assert.ok(!JSON.stringify(taskRead).includes('sequenceFingerprint')); assert.ok(!JSON.stringify(taskRead).includes('attemptRef'));
  assert.equal(app.taskRead({ kinds: ['video'] }, ctx).total, 0); assert.equal(app.taskRead({ serverRef: 'server' }, ctx).total, 0);
  assert.equal(app.taskRead({ batchRef: 'batch' }, ctx).total, 0); assert.equal(app.taskRead({}, denied).total, 0);
  const filmPage = app.taskRead({ kinds: ['film'], limit: 1 }, ctx); assert.ok(filmPage.nextCursor);
  assert.equal(app.taskRead({ kinds: ['film'], limit: 1, catalogVersion: filmPage.catalogVersion, after: filmPage.nextCursor! }, ctx).tasks.length, 1);
  production.sequenceSave({ ...base(), sequenceRef: sequence.ref, title: '改为三秒', entries: [{ kind: 'black', durationSeconds: 3 }], soundCues: [], source }, ctx);
  assert.ok(films.filmExportRead({ scopeRef }, ctx).exports.every(row => row.needsReview));
  assert.deepEqual(films.filmExportSubmit(input, ctx), { ...first, replayed: true });
  assert.throws(() => films.filmExportRetry({ ...base(), exportRef: first.ref }, ctx), errorCode('INVALID_INPUT'));
  const server = createServer({ application: app, instanceId: 'film', credentials: [{ token: 'test', context: reader }, { token: 'limited', context: denied }] }); t.after(() => server.close());
  const headers = { host: '127.0.0.1', authorization: 'Bearer test' }, url = `/api/films/files/${second.ref}?scopeRef=${scopeRef}`;
  const full = await server.inject({ method: 'GET', url, headers }); assert.equal(full.statusCode, 200); assert.deepEqual(full.rawPayload, file);
  for (const [range, start, end] of [['bytes=3-9', 3, 9], ['bytes=-5', file.length - 5, file.length - 1], ['bytes=4-', 4, file.length - 1]] as const) {
    const response = await server.inject({ method: 'GET', url, headers: { ...headers, range } }); assert.equal(response.statusCode, 206); assert.deepEqual(response.rawPayload, file.subarray(start, end + 1)); }
  const bad = await server.inject({ method: 'GET', url, headers: { ...headers, range: 'bytes=999-1000' } }); assert.equal(bad.statusCode, 416);
  const download = await server.inject({ method: 'GET', url: url + '&download=1', headers }); assert.match(download.headers['content-disposition'] as string, /attachment/);
  const packageDownload = await server.inject({ method: 'GET', url: `/api/films/files/${packageRetry.ref}?scopeRef=${scopeRef}&download=1`, headers });
  assert.equal(packageDownload.headers['content-type'], 'application/zip'); assert.match(packageDownload.headers['content-disposition'] as string, /NarrativeOS\.zip/); assert.deepEqual(packageDownload.rawPayload, file);
  assert.equal((await server.inject({ method: 'GET', url, headers: { ...headers, authorization: 'Bearer limited' } })).statusCode, 403);
});
