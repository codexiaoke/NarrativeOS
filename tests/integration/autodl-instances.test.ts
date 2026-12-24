import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createConfigurationStore, ensureApplicationConfig, loadRecommendedWorkflows } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import type { AutoDLClient, ComfyClient } from '@narrativeos/core/ports';
import type { AutoDLCreateInput, AutoDLInstance } from '@narrativeos/contracts/configuration/autodl';
import { system } from '@narrativeos/adapters/system';
const admin: ExecutionContext = { clientId: 'create-test', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-autodl-create-'));
  const configPath = join(root, 'config.json'); await ensureApplicationConfig(configPath);
  const configuration = createConfigurationStore(configPath);
  const options = { databasePath: join(root, 'db.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  let persistence = createSqlitePersistence(options), fail = false, actualVersion: string | null = 'v9.43', listed: AutoDLInstance[] = [];
  const calls: Parameters<NonNullable<AutoDLClient['create']>>[1][] = [];
  const provider: AutoDLClient = { async status() { return 'shutdown'; }, async power() { throw new Error('unexpected power'); },
    async list() { return { instances: listed, page: 1, totalPages: 1 }; },
    async details(_token, instanceUuid) { return { instanceUuid, applicationUuid: 'spcwDDc6XW', applicationVersion: actualVersion }; },
    async create(token, input) { assert.equal(token, 'fixture-private-token'); assert.equal(persistence.read.autodlCreations.list()[0]?.status, 'confirmation_pending'); calls.push(input); if (fail) throw new Error('lost response'); return 'pro-created'; } };
  const comfy: ComfyClient = { async queueEmpty() { return true; }, async submit() { throw new Error('unexpected generation'); }, async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } };
  const application = () => createApplication({ persistence, system, configuration, autodl: provider, comfy, recommendedWorkflows: loadRecommendedWorkflows(resolve('integrations/autodl/recommended')) });
  let app = application();
  await app.autodl!.settingsSave({ expectedRevision: (await configuration.read()).revision, token: 'fixture-private-token' }, admin);
  t.after(async () => { persistence.close(); await rm(root, { recursive: true, force: true }); });
  const input: AutoDLCreateInput = { expectedRevision: (await configuration.read()).revision, presetRef: 'h3-v8-guide', expectedPresetVersion: '1.0.0', idempotencyKey: 'create', name: '隔离实例', gpuSpec: '5090-p', gpuAmount: 1, expandSystemDiskGb: 0, dataCenters: [], chargeType: 'payg' };
  return { get app() { return app; }, get persistence() { return persistence; }, configuration, input, calls,
    fail(value: boolean) { fail = value; }, version(value: string | null) { actualVersion = value; }, list(rows: AutoDLInstance[]) { listed = rows; },
    reopen() { persistence.close(); persistence = createSqlitePersistence(options); app = application(); },
  };
}
test('固定应用版本创建意图先持久化，重放、权限和配置冲突不重复计费', async t => {
  const f = await fixture(t), service = f.app.autodl!;
  await assert.rejects(service.instanceCreate(f.input, { ...admin, permissions: ['read'] }));
  await assert.rejects(service.instanceCreate(f.input, { ...admin, allowedProjectRefs: ['limited'] }));
  await assert.rejects(service.instanceCreate({ ...f.input, expectedRevision: 'stale' }, admin));
  await assert.rejects(service.instanceCreate({ ...f.input, expectedPresetVersion: '9.9.9' }, admin));
  assert.equal(f.calls.length, 0);
  const created = await service.instanceCreate(f.input, admin); assert.equal(created.instanceUuid, 'pro-created');
  assert.equal((await service.instanceCreate(f.input, admin)).replayed, true);
  await assert.rejects(service.instanceCreate({ ...f.input, gpuAmount: 2 }, admin));
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0]!.applicationVersion, 'v9.43');
  assert.equal(f.calls[0]!.applicationUuid, 'spcwDDc6XW');
  f.reopen(); assert.equal((await f.app.autodl!.instanceCreate(f.input, admin)).instanceUuid, created.instanceUuid); assert.equal(f.calls.length, 1);
  assert.ok(!JSON.stringify(f.app.autodl!.creationRequestsRead({}, admin)).includes('fixture-private-token'));
});
test('响应未知跨重启保留；不唯一或版本不符不认领，不换键再次创建', async t => {
  const f = await fixture(t); f.fail(true);
  const pending = await f.app.autodl!.instanceCreate(f.input, admin); assert.equal(pending.status, 'confirmation_pending');
  f.reopen();
  await f.app.autodl!.instanceCreate(f.input, admin); assert.equal(f.calls.length, 1);
  await assert.rejects(f.app.autodl!.instanceCreate({ ...f.input, idempotencyKey: 'another' }, admin));
  const row: AutoDLInstance = { instanceUuid: 'pro-found', name: f.calls[0]!.providerName, status: 'running', region: 'fixture', gpu: '5090-p', application: 'H3', applicationUuid: 'spcwDDc6XW', applicationVersion: 'v9.43', startedAt: null, chargeType: 'payg' };
  f.list([{ ...row, applicationVersion: 'v9.42' }]); assert.equal((await f.app.autodl!.creationStatus({ requestRef: pending.requestRef }, admin)).status, 'confirmation_pending');
  f.list([row, { ...row, instanceUuid: 'pro-second' }]); assert.equal((await f.app.autodl!.creationStatus({ requestRef: pending.requestRef }, admin)).status, 'confirmation_pending');
  f.list([{ ...row, applicationVersion: '9.43' }]); assert.equal((await f.app.autodl!.creationStatus({ requestRef: pending.requestRef }, admin)).instanceUuid, 'pro-found'); assert.equal(f.calls.length, 1);
});
test('推荐绑定要求真实应用版本一致，未知或不同版本只允许保持自定义路径', async t => {
  const f = await fixture(t);
  await f.app.configuration!.configurationUpdate({ expectedRevision: (await f.configuration.read()).revision, changes: { comfyui: { apiUrl: 'http://comfy.test' } } }, admin);
  const binding = { instanceUuid: 'pro-existing', serverRef: 'comfy:legacy', recommendedPreset: { presetRef: 'h3-v8-guide', presetVersion: '1.0.0' } };
  for (const version of ['v9.42', null]) { f.version(version); await assert.rejects(f.app.autodl!.settingsSave({ expectedRevision: (await f.configuration.read()).revision, binding }, admin)); }
  f.version('9.43');
  const saved = await f.app.autodl!.settingsSave({ expectedRevision: (await f.configuration.read()).revision, binding }, admin);
  assert.deepEqual(saved.binding?.recommendedPreset, binding.recommendedPreset);
  f.version('v9.42');
  const custom = await f.app.autodl!.settingsSave({ expectedRevision: saved.revision, binding: { instanceUuid: 'pro-existing', serverRef: 'comfy:legacy' } }, admin);
  assert.equal(custom.binding?.recommendedPreset, undefined); assert.equal(f.calls.length, 0);
});
