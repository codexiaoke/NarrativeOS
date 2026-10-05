import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, chmod, stat, symlink, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ensureApplicationConfig, readApplicationConfig } from './configuration.js';
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const dir = await mkdtemp(join(tmpdir(), 'narrativeos-config-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, 'config.json');
}
test('统一配置首次创建为私密文件；重复初始化保留用户配置，重读看到修改', async t => {
  const path = await fixture(t);
  await ensureApplicationConfig(path);
  const config = await readApplicationConfig(path);
  assert.equal(config.server.port, 43123);
  assert.equal(config.schemaVersion, 2); assert.ok(!('jev' in config));
  if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o777, 0o600);
  config.server.port = 43210;
  await writeFile(path, JSON.stringify(config));
  await ensureApplicationConfig(path);
  assert.deepEqual(await readApplicationConfig(path), config);
});
test('无效配置拒绝加载且诊断不泄露凭证，也不覆盖原文件', async t => {
  const path = await fixture(t);
  await ensureApplicationConfig(path);
  const base = await readApplicationConfig(path);
  const badValues = [
    JSON.stringify({ ...base, schemaVersion: 1 }),
    JSON.stringify({ ...base, schemaVersion: 1, jev: { enabled: false } }),
    '{"jev":{"apiKey":"test-only-secret"},',
    JSON.stringify({ ...base, schemaVersion: 3, jev: { apiKey: 'test-only-secret' } }),
    JSON.stringify({ ...base, jev: { apiUrl: 'https://test-only-secret@example.com/api' } }),
    JSON.stringify({ ...base, jev: { enabled: false } }),
  ];
  for (const value of badValues) {
    await writeFile(path, value);
    await assert.rejects(readApplicationConfig(path), error => error instanceof Error && !error.message.includes('test-only-secret'));
    assert.equal(await readFile(path, 'utf8'), value);
  }
});
test('拒绝可被其他用户读取的配置和符号链接', { skip: process.platform === 'win32' }, async t => {
  const path = await fixture(t);
  await ensureApplicationConfig(path);
  await chmod(path, 0o644);
  await assert.rejects(readApplicationConfig(path), /600/);
  await chmod(path, 0o600);
  const link = path + '.link';
  await symlink(path, link);
  await assert.rejects(readApplicationConfig(link), /无法读取/);
});
