// Disposable browser probe. stdin "updated" / "current" changes only the
// response version signal; it never upgrades or writes to the user's instance.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { createAccountStore, loadOntology } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
import { WEB_ENTRY_HEADER } from '@narrativeos/contracts/runtime';
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-web-version-browser-'));
const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
const ontologyPath = resolve('ontologies/filmmaking/versions/0.4.0/manifest.json');
const db = createSqlitePersistence(options), app = createApplication({ persistence: db, system, ontology: loadOntology(ontologyPath) });
const ctx: ExecutionContext = { clientId: 'fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const project = app.projectCreate({ name: '网页更新验收（隔离）', idempotencyKey: 'project' }, ctx);
await app.changesCommit({ scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '隔离场次',
  operations: [{ action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '隔离场次', body: '门打开。' } } }] }, ctx);
db.transaction(tx => tx.production.save({ scopeRef: project.scope.scopeRef, revision: 'fixture-production', shots: [], prompts: [], workflows: [], plans: [], sequences: [], jobs: [{
  jobRef: 'fixture-job', planRef: 'fixture-plan', planVersion: 1, providerUrl: 'http://127.0.0.1:1', status: 'succeeded', stage: '隔离样例已生成', createdAt: '2026-10-08T14:00:00Z', updatedAt: '2026-10-08T14:01:00Z',
  outputArtifacts: [{ filename: 'manifest.json', sha256: 'a'.repeat(64), sizeBytes: 1, mimeType: 'application/json' }],
}] }, 'production:empty')); db.close();
const configPath = join(directory, 'config.json'), accountPath = join(directory, 'account.json');
await writeFile(configPath, JSON.stringify(defaultApplicationConfig()), { mode: 0o600 });
await createAccountStore(accountPath).create('web-version-probe-2026');
const server = bootstrap({ ...options, ontologyPath, configPath, accountPath, webDirectory: resolve('apps/web/dist'), instanceId: 'web-version-browser-fixture', credentials: [{ token: 'fixture-only', context: ctx }] });
let updated = false;
server.addHook('onSend', async (_request, reply, payload) => { if (updated) reply.header(WEB_ENTRY_HEADER, '/assets/simulated-upgrade.js'); return payload; });
process.stdin.setEncoding('utf8');
process.stdin.on('data', data => { updated = String(data).trim() === 'updated'; console.log(JSON.stringify({ simulatedUpgrade: updated })); });
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
console.log(JSON.stringify({ url: origin.replace('127.0.0.1', 'localhost') + '/?page=tasks', directory }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.close(); await rm(directory, { recursive: true, force: true }); process.exit(0); });
