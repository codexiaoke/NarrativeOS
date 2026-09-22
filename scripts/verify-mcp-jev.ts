import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { applicationConfigPath, readApplicationConfig } from '@narrativeos/adapters/files';
import { Value } from '@narrativeos/contracts/common';
import { ProjectCreateOutputSchema } from '@narrativeos/contracts/projects';
import { DecisionOutputSchema } from '@narrativeos/contracts/decisions';
const config = await readApplicationConfig(applicationConfigPath());
if (!config.jev.apiKey) throw new Error('请先填写应用配置中的 jev.apiKey。');
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-live-'));
const token = randomBytes(32).toString('hex');
const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'), config, instanceId: 'live-probe', credentials: [{ token, context: { clientId: 'live-sdk-probe', permissions: ['read', 'write'] as const, allowedProjectRefs: null } }] };
let server = bootstrap(options);
let client: Client | undefined;
async function connect() {
  const address = await server.listen({ host: '127.0.0.1', port: 0 });
  client = new Client({ name: 'live-mcp-jev-probe', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp'), { requestInit: { headers: { authorization: `Bearer ${token}` } } }) as unknown as Transport);
  await client.listTools();
  return client;
}
try {
  const first = await connect();
  const created = await first.callTool({ name: 'project_create', arguments: { name: '真实接口验收：关店之后', idempotencyKey: 'live-create' } });
  assert.ok(Value.Check(ProjectCreateOutputSchema, created.structuredContent));
  const { scope } = created.structuredContent;
  const evaluated = await first.callTool({ name: 'decision_evaluate', arguments: { scopeRef: scope.scopeRef, expectedRevision: scope.revision, request: { scenario: 'intent', message: '先别写整个故事，我们先聊聊父女为什么吵架。' } } });
  assert.ok(Value.Check(DecisionOutputSchema, evaluated.structuredContent));
  const output = evaluated.structuredContent;
  assert.equal(output.record.status, 'decided');
  assert.equal(output.record.provider.status === 'answered' && output.record.provider.answer.choice, 'discuss');
  await first.close(); await server.close();
  server = bootstrap(options);
  const resumed = await connect();
  const reread = await resumed.callTool({ name: 'decision_read', arguments: { scopeRef: scope.scopeRef, decisionRef: output.record.decisionRef } });
  assert.ok(Value.Check(DecisionOutputSchema, reread.structuredContent));
  assert.deepEqual(reread.structuredContent.record, output.record);
  const evidence = { checkedAt: new Date().toISOString(), transport: 'Streamable HTTP via MCP SDK 1.30.0', actualClientAppsTested: false, restartedService: true, persistedRecordMatches: true, output };
  await mkdir('.narrativeos/evidence', { recursive: true });
  await writeFile('.narrativeos/evidence/mcp-jev.json', JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify({ status: output.record.status, model: output.record.provider.status === 'answered' ? output.record.provider.model : null, persistedAfterRestart: true }));
} finally {
  await client?.close(); await server.close(); await rm(directory, { recursive: true, force: true });
}
