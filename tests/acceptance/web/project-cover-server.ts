// Isolated cover UI fixture. No user data, external generation or live service writes.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from '@narrativeos/server/http';
import { createAccountStore, createConfigurationStore, createMediaFiles, loadOntology } from '@narrativeos/adapters/files';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { system } from '@narrativeos/adapters/system';
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-cover-web-'));
const configPath = join(directory, 'config.json'); await writeFile(configPath, JSON.stringify(defaultApplicationConfig()), { mode: 0o600 });
const db = createSqlitePersistence({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
const application = createApplication({ persistence: db, system, configuration: createConfigurationStore(configPath), mediaFiles: createMediaFiles(join(directory, 'media')), ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')) });
const ctx: ExecutionContext = { clientId: 'cover-ui-fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const project = application.projectCreate({ name: '封面功能演示（隔离）', idempotencyKey: 'project' }, ctx);
const empty = application.projectCreate({ name: '尚未设置封面的作品', idempotencyKey: 'empty' }, ctx);
const scopeRef = project.scope.scopeRef;
const saved = await application.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'story', summary: '封面界面测试素材', operations: [
  { action: 'entity_create', localRef: 'new:plan', payload: { entityType: 'StoryPlan', data: { title: '从一张画面开始', premise: '保存作品专用封面，让每一次回到作品都有熟悉的画面。' } } },
  { action: 'entity_create', localRef: 'new:location', payload: { entityType: 'Location', data: { name: '窗边的房间' } } },
] }, ctx);
const locationRef = saved.created.find(row => row.localRef === 'new:location')!.ref;
const source = { kind: 'user' as const, note: '隔离网页测试素材' };
const subject = application.studio!.visualSubjectSave({ scopeRef, expectedStudioRevision: 'studio:empty', idempotencyKey: 'subject', kind: 'scene', anchorRef: locationRef, name: '窗边空间测试图', description: '仅用于网页图片传输与预览测试', source }, ctx);
const image = process.env.NARRATIVEOS_COVER_TEST_IMAGE ? await readFile(process.env.NARRATIVEOS_COVER_TEST_IMAGE) : Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6hmAAAAAASUVORK5CYII=', 'base64');
await application.studio!.visualImport({ scopeRef, expectedStudioRevision: subject.revision, idempotencyKey: 'image', subjectRef: subject.ref, dataBase64: image.toString('base64'), declaredMimeType: 'image/png', source: { kind: 'user_import', note: '隔离网页测试图案，不是创作或质量材料' } }, ctx);
const accounts = createAccountStore(join(directory, 'account.json')); await accounts.create('cover-ui-probe-2026');
const server = createServer({ application, accounts, webDirectory: resolve('apps/web/dist'), instanceId: 'cover-browser-fixture', credentials: [{ token: 'cover-fixture-only', context: ctx }] });
if (process.argv.includes('--response-loss')) {
  const dropped = new Set<string>();
  server.addHook('onSend', async (request, reply, payload) => {
    if (!['/api/projects/cover/import', '/api/projects/cover/set'].includes(request.url) || reply.statusCode !== 200 || dropped.has(request.url)) return payload;
    dropped.add(request.url); return '{"acknowledgement":"deliberately lost in isolated fixture"}';
  });
}
server.addHook('onClose', async () => { db.close(); await rm(directory, { recursive: true, force: true }); });
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
console.log(JSON.stringify({ origin, projectRef: project.project.projectRef, emptyProjectRef: empty.project.projectRef, directory }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void server.close(); });
