import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { bootstrap } from '@narrativeos/server/bootstrap';
test('维护模式不接受 MCP、业务提交和配置写入，健康检查仍可验证身份，解除后恢复', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-maintenance-'));
  let maintenance = true;
  const server = bootstrap({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'), instanceId: 'test-instance',
    credentials: [{ token: 'test-maintenance-token', context: { clientId: 'test', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null } }], isMaintaining: async () => maintenance });
  const headers = { authorization: 'Bearer test-maintenance-token' };
  try {
    for (const url of ['/mcp', '/api/projects/create', '/api/configuration/update', '/api/session/bootstrap']) {
      const result = await server.inject({ method: 'POST', url, headers, payload: {} });
      assert.equal(result.statusCode, 503); assert.equal(result.json().error.code, 'MAINTENANCE');
    }
    const health = await server.inject({ method: 'GET', url: '/health', headers });
    assert.equal(health.statusCode, 200); assert.equal(health.json().maintenance, true);
    maintenance = false;
    const result = await server.inject({ method: 'POST', url: '/api/projects/create', headers, payload: { name: '维护后新作品', idempotencyKey: 'one' } });
    assert.equal(result.statusCode, 200);
  } finally { await server.close(); await rm(directory, { recursive: true, force: true }); }
});
