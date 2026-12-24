// Disposable browser fixture, isolated from the installed service and generators.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { createAccountStore, loadOntology } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-development-web-'));
const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
const ontologyPath = resolve('ontologies/filmmaking/versions/0.4.0/manifest.json');
const db = createSqlitePersistence(options);
const ctx: ExecutionContext = { clientId: 'fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const app = createApplication({ persistence: db, system, ontology: loadOntology(ontologyPath) });
const project = app.projectCreate({ name: '小说改编与剧情研发（隔离验收）', idempotencyKey: 'project' }, ctx);
await app.changesCommit({ scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '用于关联的试写', operations: [
  { action: 'entity_create', localRef: 'new:episode', payload: { entityType: 'Episode', data: { title: '师父归来', number: 1 } } },
  { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '门口反差', episodeRef: 'new:episode', body: '她抱着牌位。师父推门进来，取走牌位。' } } },
] }, ctx); db.close();
const accountPath = join(directory, 'account.json'); await createAccountStore(accountPath).create('development-ui-probe-2026');
const configPath = join(directory, 'config.json'); await writeFile(configPath, JSON.stringify(defaultApplicationConfig()), { mode: 0o600 });
const server = bootstrap({ ...options, ontologyPath, accountPath, configPath, webDirectory: resolve('apps/web/dist'), instanceId: 'development-browser-fixture', credentials: [{ token: 'fixture-only', context: ctx }] });
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
const fixture = { url: `${origin}/?project=${project.project.projectRef}`, directory, scopeRef: project.scope.scopeRef };
await writeFile('/tmp/narrativeos-development-browser.json', JSON.stringify(fixture)); console.log(JSON.stringify(fixture));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.close(); await rm(directory, { recursive: true, force: true }); });
