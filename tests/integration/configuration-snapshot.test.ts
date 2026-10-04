import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createConfigurationStore } from '@narrativeos/adapters/files';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';

test('旧配置仅迁移技术设置，废弃凭证不被验证或返回；保存后删除废弃字段', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'narrativeos-config-migrate-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'config.json'); const base = defaultApplicationConfig();
  await writeFile(path, JSON.stringify({ ...base, schemaVersion: 1, jev: { apiKey: 'retired-secret', apiUrl: 'bad-provider-url', model: null } }), { mode: 0o600 });
  const store = createConfigurationStore(path); const first = await store.read();
  assert.deepEqual(first.config, base); assert.ok(!JSON.stringify(first).includes('retired-secret'));
  await store.replace(first.revision, first.config);
  const raw = JSON.parse(await readFile(path, 'utf8')); assert.equal(raw.schemaVersion, 2); assert.ok(!('jev' in raw));
  await assert.rejects(store.replace('obsolete', base), /配置已被其他窗口修改/);
});
