import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { initializeRuntime, readPrivateJson, atomicJson } from '@narrativeos/adapters/files';
import { IdentitySchema } from '@narrativeos/contracts/runtime';
import { bootstrap } from '@narrativeos/server/bootstrap';

test('stdio 图片大小请求送达业务校验后，同一连接仍能继续调用', { timeout: 30_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-stdio-'));
  const paths = await initializeRuntime(root);
  const identity = await readPrivateJson(paths.identity, IdentitySchema);
  const app = bootstrap({
    databasePath: paths.database, migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'),
    ontologyPath: resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'), instanceId: identity.instanceId,
    credentials: [identity.adminToken, identity.clientTokens.codex].map(token => ({
      token, context: { clientId: 'probe', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null },
    })),
  });
  const client = new Client({ name: 'stdio-regression', version: '1' });
  t.after(async () => { await client.close(); await app.close(); await rm(root, { recursive: true, force: true }); });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  await atomicJson(paths.state, { instanceId: identity.instanceId, pid: process.pid, address, version: 'development', startedAt: new Date().toISOString() });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', resolve('apps/cli/src/main.ts'), 'mcp', '--stdio', '--client', 'codex', '--root', root],
    stderr: 'pipe',
  });
  transport.stderr?.on('data', chunk => t.diagnostic(String(chunk)));
  await client.connect(transport as unknown as Transport);
  const before = await client.callTool({ name: 'project_list', arguments: {} });
  assert.equal(before.isError, undefined);
  // Reproduce a 1.78 MB PNG's base64 request, then exercise the largest allowed
  // base64 field. Missing metadata must yield a business error, not kill stdio.
  for (const size of [2_379_304, 22_000_000]) {
    const result = await client.callTool({ name: 'asset_import', arguments: { dataBase64: 'A'.repeat(size) } });
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result.content), /INVALID_INPUT/);
    assert.deepEqual(await client.callTool({ name: 'project_list', arguments: {} }), before);
  }
});
