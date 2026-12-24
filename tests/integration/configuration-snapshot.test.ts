import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createConfigurationStore } from '@narrativeos/adapters/files';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';

test('只接受当前配置；旧格式拒绝且不改写，当前配置保存仍执行版本对账', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'narrativeos-config-snapshot-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'config.json'); const base = defaultApplicationConfig();
  await writeFile(path, JSON.stringify({ ...base, schemaVersion: 1, jev: { apiKey: 'retired-secret', apiUrl: 'bad-provider-url', model: null } }), { mode: 0o600 });
  const store = createConfigurationStore(path), original = await readFile(path,'utf8');
  await assert.rejects(store.read(), error => error instanceof Error && !error.message.includes('retired-secret'));
  assert.equal(await readFile(path,'utf8'),original);
  await writeFile(path,JSON.stringify(base),{mode:0o600}); const first = await store.read();
  assert.deepEqual(first.config, base);
  await store.replace(first.revision, first.config);
  const raw = JSON.parse(await readFile(path, 'utf8')); assert.equal(raw.schemaVersion, 2); assert.ok(!('jev' in raw));
  await assert.rejects(store.replace('obsolete', base), /配置已被其他窗口修改/);
});
