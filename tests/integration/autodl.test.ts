import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createConfigurationStore, ensureApplicationConfig, readApplicationConfig } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import type { AutoDLClient, ComfyClient } from '@narrativeos/core/ports';
import { system } from '@narrativeos/adapters/system';
import { createServer } from '@narrativeos/server/http';

const admin: ExecutionContext = { clientId: 'admin', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const writer: ExecutionContext = { clientId: 'writer', permissions: ['read', 'write'], allowedProjectRefs: null };
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-autodl-'));
  const path = join(root, 'config.json'); await ensureApplicationConfig(path);
  const configuration = createConfigurationStore(path), persistence = createSqlitePersistence({ databasePath: join(root, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  let current = 'stopped', now = Date.parse('2026-10-07T00:00:00Z'), empty = true, failQueue = false, failPower = false;
  const powers: string[] = []; 
  const provider: AutoDLClient = { async list() { return { instances: [], page: 1, totalPages: 0 }; }, async status(token) { assert.equal(token, 'private-test-token'); return current; }, async power(_token, _uuid, action) { powers.push(action); if (failPower) throw new Error('unknown response'); } };
  const comfy: ComfyClient = { async queueEmpty() { if (failQueue) throw new Error('offline'); return empty; }, async submit() { throw new Error('unused'); }, async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } };
  const ports = { persistence, configuration, system: { ...system, now: () => new Date(now).toISOString() }, autodl: provider, comfy };
  const app = createApplication(ports);
  const service = app.autodl!;
  const initial = await configuration.read(); await app.configuration!.configurationUpdate({ expectedRevision: initial.revision, changes: { comfyui: { apiUrl: 'http://comfy.test:8188' } } }, admin);
  const server = createServer({ application: app, instanceId: 'test', credentials: [{ token: 'admin', context: admin }, { token: 'writer', context: writer }] });
  t.after(async () => { await server.close(); persistence.close(); await rm(root, { recursive: true, force: true }); });
  async function setup(autoStop: number | null = 1) { const read = await service.settingsRead(admin); return service.settingsSave({ expectedRevision: read.revision, token: 'private-test-token', binding: { instanceUuid: 'pro-test', serverRef: 'comfy:legacy' }, idleShutdownMinutes: autoStop }, admin); }
  return { app, service, configuration, path, persistence, powers, server, setup, reopen: () => createApplication(ports).autodl!, setStatus: (value: string) => { current = value; }, advance: (minutes: number) => { now += minutes * 60000; }, setQueue: (value: boolean) => { empty = value; }, failQueue: (value: boolean) => { failQueue = value; }, failPower: (value: boolean) => { failPower = value; } };
}
test('AutoDL Token 私有保存；网页与 MCP 权限、并发版本和公开配置不泄露凭证', async t => {
  const f = await fixture(t); const saved = await f.setup(null);
  assert.equal(saved.tokenConfigured, true); assert.ok(!JSON.stringify(saved).includes('private-test-token'));
  assert.ok(!JSON.stringify(await f.app.configuration!.configurationRead(admin)).includes('private-test-token'));
  assert.equal((await readApplicationConfig(f.path)).autodl?.token, 'private-test-token');
  if (process.platform !== 'win32') assert.equal((await stat(f.path)).mode & 0o777, 0o600);
  await assert.rejects(f.service.settingsSave({ expectedRevision: (await f.service.settingsRead(admin)).revision, clearToken: true }, writer));
  await assert.rejects(f.service.power({ expectedRevision: (await f.service.settingsRead(admin)).revision, instanceUuid: 'pro-test', action: 'start' }, { ...writer, allowedProjectRefs: ['project-one'] }));
  const headers = { host: '127.0.0.1', authorization: 'Bearer admin' };
  const read = await f.server.inject({ method: 'POST', url: '/api/autodl/settings/read', headers, payload: {} }); assert.equal(read.statusCode, 200); assert.ok(!read.body.includes('private-test-token'));
  const rejected = await f.server.inject({ method: 'POST', url: '/api/autodl/settings/save', headers: { ...headers, authorization: 'Bearer writer' }, payload: { expectedRevision: (await f.service.settingsRead(admin)).revision, token: 'another' } }); assert.equal(rejected.statusCode, 403);
  const stale = await f.server.inject({ method: 'POST', url: '/api/autodl/settings/save', headers, payload: { expectedRevision: 'stale', clearToken: true } }); assert.equal(stale.statusCode, 409);
  await assert.rejects(f.app.configuration!.configurationUpdate({ expectedRevision: (await f.service.settingsRead(admin)).revision, changes: { comfyui: { apiUrl: 'http://other.test' } } }, admin));
  const clear = await f.service.settingsSave({ expectedRevision: (await f.service.settingsRead(admin)).revision, clearToken: true }, admin); assert.equal(clear.binding, null); assert.equal(clear.tokenConfigured, false);
});
test('开机需显式调用，确认前不重复；停机时排队任务不提交，关机需空队列', async t => {
  const f = await fixture(t); const saved = await f.setup();
  let submissions = 0; await f.service.withSubmissionGate('http://comfy.test:8188/', async () => { submissions++; }); assert.equal(submissions, 0); assert.deepEqual(f.powers, []);
  const result = await f.service.power({ expectedRevision: (await f.service.settingsRead(admin)).revision, instanceUuid: 'pro-test', action: 'start' }, writer); assert.equal(result.status, 'confirmation_pending');
  await assert.rejects(f.service.power({ expectedRevision: (await f.service.settingsRead(admin)).revision, instanceUuid: 'pro-test', action: 'start' }, writer)); assert.deepEqual(f.powers, ['start']);
  f.setStatus('running'); await f.service.refresh(writer); await f.service.withSubmissionGate('http://comfy.test:8188', async () => { submissions++; }); assert.equal(submissions, 1);
  f.setQueue(false); await assert.rejects(f.service.power({ expectedRevision: (await f.service.settingsRead(admin)).revision, instanceUuid: 'pro-test', action: 'stop' }, writer));
  f.setQueue(true); await f.service.power({ expectedRevision: (await f.service.settingsRead(admin)).revision, instanceUuid: 'pro-test', action: 'stop' }, writer); assert.deepEqual(f.powers, ['start', 'stop']);
  await f.service.withSubmissionGate('http://comfy.test:8188', async () => { submissions++; }); assert.equal(submissions, 1);
  f.setStatus('stopped'); assert.equal((await f.service.refresh(writer)).monitor.status, 'stopped');
});
test('空闲自动关机需持续成功检查，断网重置计时', async t => {
  const f = await fixture(t); await f.setup(); f.setStatus('running');
  await f.service.tick(); f.advance(2); f.failQueue(true); await f.service.tick(); assert.deepEqual(f.powers, []);
  f.failQueue(false); await f.service.tick(); f.advance(0.5); await f.service.tick(); assert.deepEqual(f.powers, []);
  f.advance(0.5); await f.service.tick(); assert.deepEqual(f.powers, ['stop']);
  await f.service.tick(); assert.deepEqual(f.powers, ['stop']);
  f.setStatus('stopped'); await f.service.tick(); assert.equal((await f.service.settingsRead(admin)).monitor.status, 'stopped');
});

test('跨作品排队、提交不确定和下载中均阻止关机；任务完成后才计空闲', async t => {
  const f = await fixture(t); const saved = await f.setup(); f.setStatus('running');
  const { scope } = f.app.projectCreate({ name: '隔离任务', idempotencyKey: 'job-fixture' }, admin);
  let revision = 'production:empty';
  for (const status of ['queued', 'submitting', 'running', 'reconciling', 'collecting', 'succeeded'] as const) {
    const next = system.newRef('production_rev');
    f.persistence.transaction(tx => tx.production.save({ scopeRef: scope.scopeRef, revision: next, shots: [], prompts: [], plans: [], workflows: [], sequences: [],
      jobs: [{ jobRef: 'job-one', planRef: 'plan-one', planVersion: 1, status, providerUrl: 'http://comfy.test:8188/', stage: 'fixture', createdAt: system.now(), updatedAt: system.now() }] }, revision));
    revision = next;
    await f.service.tick(); f.advance(2);
    if (status !== 'succeeded') {
      await f.service.tick(); assert.deepEqual(f.powers, []);
      await assert.rejects(f.service.power({ expectedRevision: (await f.service.settingsRead(admin)).revision, instanceUuid: 'pro-test', action: 'stop' }, writer));
    }
  }
  await f.service.tick(); assert.deepEqual(f.powers, ['stop']);
});
test('有未完成任务时可保存相同绑定的空闲时间，但仍禁止改连接；完成后连续空闲十分钟才关机', async t => {
  const f = await fixture(t); await f.setup(5); f.setStatus('running');
  const { scope } = f.app.projectCreate({ name: '空闲设置回归', idempotencyKey: 'idle-settings-fixture' }, admin);
  let revision = 'production:empty';
  for (const status of ['queued', 'submitting', 'running', 'reconciling', 'collecting', 'succeeded'] as const) {
    const next = system.newRef('production_rev');
    f.persistence.transaction(tx => tx.production.save({ scopeRef: scope.scopeRef, revision: next, shots: [], prompts: [], plans: [], workflows: [], sequences: [],
      jobs: [{ jobRef: 'job-idle-settings', planRef: 'plan-one', planVersion: 1, status, providerUrl: 'http://comfy.test:8188', stage: 'fixture', createdAt: system.now(), updatedAt: system.now() }] }, revision));
    revision = next;
    if (status !== 'succeeded') {
      const read = await f.service.settingsRead(admin);
      const result = await f.server.inject({ method: 'POST', url: '/api/autodl/settings/save', headers: { host: '127.0.0.1', authorization: 'Bearer admin' },
        payload: { expectedRevision: read.revision, binding: { instanceUuid: 'pro-test', serverRef: 'comfy:legacy' }, idleShutdownMinutes: 10 } });
      assert.equal(result.statusCode, 200, result.body);
      const saved = result.json(); assert.equal(saved.idleShutdownMinutes, 10); assert.equal(saved.monitor.pendingJobs, 1); assert.deepEqual(saved.binding, read.binding);
      for (const changes of [{ binding: { instanceUuid: 'pro-other', serverRef: 'comfy:legacy' } }, { binding: null }, { clearToken: true }, { token: 'replacement' }]) {
        await assert.rejects(f.service.settingsSave({ expectedRevision: (await f.service.settingsRead(admin)).revision, ...changes }, admin), /还有排队/);
      }
      await f.service.tick(); f.advance(11); await f.service.tick(); assert.deepEqual(f.powers, []);
    }
  }
  await f.service.tick(); f.advance(9); await f.service.tick(); assert.deepEqual(f.powers, []);
  f.advance(1); await f.service.tick(); assert.deepEqual(f.powers, ['stop']);
});
test('仅调整空闲时间不会丢失未确认开关机记录或重发请求', async t => {
  const f = await fixture(t); await f.setup(5); f.failPower(true);
  await assert.rejects(f.service.power({ expectedRevision: (await f.service.settingsRead(admin)).revision, instanceUuid: 'pro-test', action: 'start' }, writer));
  const request = (await readApplicationConfig(f.path)).autodl?.powerRequest;
  const saved = await f.service.settingsSave({ expectedRevision: (await f.service.settingsRead(admin)).revision,
    binding: { instanceUuid: 'pro-test', serverRef: 'comfy:legacy' }, idleShutdownMinutes: 10 }, admin);
  assert.equal(saved.idleShutdownMinutes, 10); assert.deepEqual((await readApplicationConfig(f.path)).autodl?.powerRequest, request);
  await f.service.tick(); f.advance(11); await f.service.tick(); assert.deepEqual(f.powers, ['start']);
});
test('关机等待正在提交的操作结束；其他服务器不受绑定实例的锁阻塞', async t => {
  const f = await fixture(t); const saved = await f.setup(); f.setStatus('running');
  let release!: () => void, entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const inFlight = f.service.withSubmissionGate('http://comfy.test:8188', async () => { entered(); await new Promise<void>(resolve => { release = resolve; }); });
  await started;
  const stopping = f.service.power({ expectedRevision: (await f.service.settingsRead(admin)).revision, instanceUuid: 'pro-test', action: 'stop' }, writer);
  let other = false; await f.service.withSubmissionGate('http://other.test:8188', async () => { other = true; }); assert.equal(other, true); assert.deepEqual(f.powers, []);
  release(); await inFlight; await stopping; assert.deepEqual(f.powers, ['stop']);
});
test('未知关机响应不自动重发，Token 可以更新以恢复状态核对', async t => {
  const f = await fixture(t); const saved = await f.setup(); f.setStatus('running'); f.failPower(true);
  await assert.rejects(f.service.power({ expectedRevision: (await f.service.settingsRead(admin)).revision, instanceUuid: 'pro-test', action: 'stop' }, writer));
  f.advance(5); await f.service.tick(); assert.deepEqual(f.powers, ['stop']);
  const reopened = f.reopen(); await reopened.tick(); f.advance(5); await reopened.tick(); assert.deepEqual(f.powers, ['stop']);
  await f.service.settingsSave({ expectedRevision: (await f.service.settingsRead(admin)).revision, token: 'private-test-token' }, admin);
  f.failPower(false); f.setStatus('stopped'); await f.service.refresh(writer); assert.equal((await f.service.settingsRead(writer)).monitor.status, 'stopped');
});
