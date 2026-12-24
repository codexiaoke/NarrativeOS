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
if (process.argv.includes('--overview')) {
  const scopeRef = project.scope.scopeRef;
  const current = latest.contentRead({ scopeRef }, ctx);
  await latest.changesCommit({ scopeRef, expectedRevision: current.revision, idempotencyKey: 'upgrade-overview', summary: '启用测试系列', operations: [{ action: 'ontology_upgrade', namespace: 'narrativeos.filmmaking', version: '0.3.0' }] }, ctx);
  const state = latest.contentRead({ scopeRef }, ctx), characterRef = state.entities.find(row => row.payload.entityType === 'Character')!.entityRef, episodeRef = state.entities.find(row => row.payload.entityType === 'Episode')!.entityRef;
  await latest.changesCommit({ scopeRef, expectedRevision: state.revision, idempotencyKey: 'overview-fixture', summary: '总览测试记录', operations: [
    { action: 'entity_create', localRef: 'new:season', payload: { entityType: 'Season', data: { title: '饭堂风波', number: 1, progression: '从被当杂役到谈条件。', ending: '身世留下未知。' } } },
    { action: 'entity_update', entityRef: episodeRef, changes: { entityType: 'Episode', data: { seasonRef: 'new:season', opening: '少主夺走她的饭。', change: '口头命令让少主跪下。', ending: '老祖叫她祖宗。' } } },
    ...Array.from({ length: 21 }, (_, i) => ({ action: 'entity_create' as const, localRef: `new:ep-${i + 2}`, payload: { entityType: 'Episode' as const, data: { title: `测试集${i + 2}`, number: i + 2, seasonRef: 'new:season' } } })),
    { action: 'entity_create', localRef: 'new:early', payload: { entityType: 'CharacterState', data: { title: '还不知道身世', characterRef, episodeRef: 'new:ep-2', knowledge: '不知道身世，也不知道老祖认得她。', goals: '吃饱饭。', timeLabel: '回忆中的饭堂' } } },
    { action: 'entity_create', localRef: 'new:later', payload: { entityType: 'CharacterState', data: { title: '老祖叫她祖宗之后', characterRef, episodeRef, previousStateRef: 'new:early', knowledge: '知道老祖认识她；身世仍未知。', goals: '拿回饭。' } } },
    { action: 'entity_create', localRef: 'new:thread', payload: { entityType: 'StoryThread', data: { title: '为何被叫祖宗', kind: 'mystery', status: 'active', milestones: [{ phase: 'plant', episodeRef, description: '老祖下跪。' }, { phase: 'reveal', episodeRef: 'new:ep-2', description: '展示信物，只揭示一部分。' }] } } },
  ] }, ctx);
}
db.close();
const accountPath = join(directory, 'account.json'); await createAccountStore(accountPath).create('series-ui-probe-2026');
const configPath = join(directory, 'config.json'); await writeFile(configPath, JSON.stringify(defaultApplicationConfig()), { mode: 0o600 });
const server = bootstrap({ ...options, ontologyPath: resolve('ontologies/filmmaking/versions/0.3.0/manifest.json'), accountPath, configPath,
  webDirectory: resolve('apps/web/dist'), instanceId: 'series-browser-fixture', credentials: [{ token: 'fixture-only', context: ctx }] });
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
await writeFile('/tmp/narrativeos-series-browser.json', JSON.stringify({ url: `${origin}/?project=${project.project.projectRef}`, directory, scopeRef: project.scope.scopeRef }));
console.log(JSON.stringify({ url: `${origin}/?project=${project.project.projectRef}`, directory }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.close(); await rm(directory, { recursive: true, force: true }); });
