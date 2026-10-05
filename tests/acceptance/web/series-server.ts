// Disposable real-browser fixture. No production database or generator connection.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { createAccountStore, loadOntology } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-series-web-'));
const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
const db = createSqlitePersistence(options);
const ctx: ExecutionContext = { clientId: 'fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json')) });
const project = app.projectCreate({ name: '系列创作网页验收（隔离）', idempotencyKey: 'project' }, ctx);
await app.changesCommit({ scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'seed', summary: '旧版剧本', operations: [
  { action: 'entity_create', localRef: 'new:character', payload: { entityType: 'Character', data: { name: '小满', description: '3D 动漫人物，喜欢吃饭。' } } },
  { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '客户端提案', kind: 'inference', excerpt: '世界设定和身世尚待确定。' } } },
  { action: 'entity_create', localRef: 'new:episode', payload: { entityType: 'Episode', data: { title: '先添饭', number: 1, synopsis: '饭堂的冲突。' } } },
  { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '饭堂', episodeRef: 'new:episode', orderInEpisode: 1, body: '她让少主先跪下。' } } },
] }, ctx);
const latest = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.3.0/manifest.json')) });
const source = latest.projectCreate({ name: '原作 IP（隔离）', idempotencyKey: 'source' }, ctx);
await latest.changesCommit({ scopeRef: source.scope.scopeRef, expectedRevision: source.scope.revision, idempotencyKey: 'bible', summary: '共享设定测试', operations: [
  { action: 'entity_create', localRef: 'new:hero', payload: { entityType: 'Character', data: { name: '原作人物', description: '共享人物的原始设定。' } } },
  { action: 'entity_create', localRef: 'new:bible', payload: { entityType: 'IPBible', data: { title: '宗门原作设定', worldRules: '口头命令驱动变化。', canonRefs: ['new:hero'] } } },
] }, ctx);
db.close();
const accountPath = join(directory, 'account.json'); await createAccountStore(accountPath).create('series-ui-probe-2026');
const configPath = join(directory, 'config.json'); await writeFile(configPath, JSON.stringify(defaultApplicationConfig()), { mode: 0o600 });
const server = bootstrap({ ...options, ontologyPath: resolve('ontologies/filmmaking/versions/0.3.0/manifest.json'), accountPath, configPath,
  webDirectory: resolve('apps/web/dist'), instanceId: 'series-browser-fixture', credentials: [{ token: 'fixture-only', context: ctx }] });
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
await writeFile('/tmp/narrativeos-series-browser.json', JSON.stringify({ url: `${origin}/?project=${project.project.projectRef}`, directory, scopeRef: project.scope.scopeRef }));
console.log(JSON.stringify({ url: `${origin}/?project=${project.project.projectRef}`, directory }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.close(); await rm(directory, { recursive: true, force: true }); });
