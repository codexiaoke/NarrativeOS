import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, createReferenceMediaFiles, loadOntology } from '@narrativeos/adapters/files';
import { createApplication } from '@narrativeos/core/application';
import { createServer } from '@narrativeos/server/http';
import { system } from '@narrativeos/adapters/system';
test('预演与参考音频支持有权限的字节范围、后缀及越界响应，便于浏览器跳转', async t => {
  const root = mkdtempSync(join(tmpdir(), 'nos-audio-range-'));
  const db = createSqlitePersistence({ databasePath: join(root, 'db.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  const ctx = { clientId: 'range-test', permissions: ['read','write'] as const, allowedProjectRefs: null };
  const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')), mediaFiles: createMediaFiles(join(root, 'media')), videoFiles: createVideoFiles(join(root, 'video')), referenceMediaFiles: createReferenceMediaFiles(join(root, 'reference')),
    comfy: { async submit() { throw new Error('No generation'); }, async inspect() { return { status: 'running' as const }; }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } }, getComfyUrl: async () => '' });
  const project = app.projectCreate({ name: '音频范围测试', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  const wav = Buffer.alloc(44 + 48000 * 2); wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  const asset = await app.production!.referenceMediaImport({ scopeRef, expectedProductionRevision: 'production:empty', idempotencyKey: 'audio', kind: 'audio', label: '测试静音，不是对白', declaredMimeType: 'audio/wav', dataBase64: wav.toString('base64'), source: { kind: 'user_import' } }, ctx);
  const server = createServer({ application: app, instanceId: 'range-test', credentials: [{ token: 'writer', context: ctx }, { token: 'other', context: { ...ctx, allowedProjectRefs: [] } }] }); t.after(() => server.close());
  const url = `/api/production/reference/${asset.ref}?scopeRef=${scopeRef}`, headers = { host: '127.0.0.1', authorization: 'Bearer writer' };
  const full = await server.inject({ method: 'GET', url, headers }); assert.equal(full.statusCode, 200); assert.equal(full.headers['accept-ranges'], 'bytes'); assert.deepEqual(full.rawPayload, wav);
  for (const [range, start, end] of [['bytes=20-39', 20, 39], ['bytes=-32', wav.length - 32, wav.length - 1], ['bytes=44-', 44, wav.length - 1]] as const) {
    const response = await server.inject({ method: 'GET', url, headers: { ...headers, range } }); assert.equal(response.statusCode, 206); assert.equal(response.headers['content-range'], `bytes ${start}-${end}/${wav.length}`); assert.deepEqual(response.rawPayload, wav.subarray(start, end + 1));
  }
  assert.equal((await server.inject({ method: 'GET', url, headers: { ...headers, range: 'bytes=9999999-' } })).statusCode, 416);
  assert.equal((await server.inject({ method: 'GET', url, headers: { ...headers, authorization: 'Bearer other', range: 'bytes=0-10' } })).statusCode, 403);
});
