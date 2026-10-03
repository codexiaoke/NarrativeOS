// Disposable browser fixture: a legacy project, no generator and no user data.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { createAccountStore, loadOntology } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-script-web-'));
const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
const db = createSqlitePersistence(options);
const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
const ctx: ExecutionContext = { clientId: 'fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const project = app.projectCreate({ name: '分集网页验收（隔离）', idempotencyKey: 'project' }, ctx);
const saved = await app.changesCommit({ scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'seed', summary: '旧版场次草稿', operations:
  Array.from({ length: 22 }, (_, index) => ({ action: 'entity_create' as const, localRef: `new:scene${index}`, payload: {
    entityType: 'Scene' as const, data: { title: index === 0 ? '门口' : index === 1 ? '雨停' : `旧场次${index + 1}`, body: index === 0 ? '她带上钥匙。' : '门外的雨停了。' },
  } })),
}, ctx);
db.close();
const accountPath = join(directory, 'account.json'); await createAccountStore(accountPath).create('script-ui-probe-2026');
const configPath = join(directory, 'config.json'); await writeFile(configPath, JSON.stringify(defaultApplicationConfig()), { mode: 0o600 });
const server = bootstrap({ ...options, ontologyPath: resolve('ontologies/filmmaking/versions/0.2.0/manifest.json'), accountPath, configPath,
  webDirectory: resolve('apps/web/dist'), instanceId: 'script-browser-fixture', credentials: [{ token: 'fixture-only', context: ctx }] });
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
console.log(JSON.stringify({ url: `${origin}/?project=${project.project.projectRef}`, directory, scopeRef: saved.scopeRef, legacyRevision: saved.revision }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.close(); await rm(directory, { recursive: true, force: true }); });
