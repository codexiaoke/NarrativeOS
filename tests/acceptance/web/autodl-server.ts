/** Isolated browser fixture. All AutoDL operations are simulated; no external requests. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createConfigurationStore, createAccountStore, ensureApplicationConfig, createMediaFiles, createVideoFiles, loadRecommendedWorkflows } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createServer } from '@narrativeos/server/http';
const root = await mkdtemp(join(tmpdir(), 'narrativeos-autodl-web-'));
const path = join(root, 'config.json'); await ensureApplicationConfig(path);
const configuration = createConfigurationStore(path), persistence = createSqlitePersistence({ databasePath: join(root, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
let status = 'stopped';
const app = createApplication({ persistence, configuration, system,
  mediaFiles: createMediaFiles(join(root, 'media')), videoFiles: createVideoFiles(join(root, 'video')),
  getComfyUrl: async () => 'http://127.0.0.1:1', recommendedWorkflows: loadRecommendedWorkflows(resolve('integrations/autodl/recommended')),
  autodl: { async list() { return { instances: [{ instanceUuid: 'pro-ui-test', name: '隔离网页测试实例', status, region: '测试区', gpu: '4090', application: 'ComfyUI 测试', chargeType: 'payg', startedAt: null }], page: 1, totalPages: 1 }; }, async status() { return status; }, async power(_token, _id, action) { status = action === 'start' ? 'running' : 'stopped'; } },
  comfy: { async queueEmpty() { return true; }, async submit() { throw new Error('unused'); }, async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } } });
const ctx: ExecutionContext = { clientId: 'fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
await app.configuration!.configurationUpdate({ expectedRevision: (await configuration.read()).revision, changes: { comfyui: { apiUrl: 'http://127.0.0.1:1' } } }, ctx);
const accounts = createAccountStore(join(root, 'account.json')); await accounts.create('autodl-ui-test-2026');
const server = createServer({ application: app, accounts, instanceId: 'autodl-fixture', webDirectory: resolve('apps/web/dist'), credentials: [{ token: 'fixture-only', context: ctx }] });
const url = await server.listen({ host: '127.0.0.1', port: 0 }); console.log(`${url}/?page=settings`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.close(); persistence.close(); await rm(root, { recursive: true, force: true }); });
