import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { Value } from '@narrativeos/contracts/common';
import { ProjectCreateOutputSchema } from '@narrativeos/contracts/projects';
import { ChangesCommitOutputSchema, ContentReadOutputSchema, type ChangesCommitInput } from '@narrativeos/contracts/changes';
import { VersionsListOutputSchema } from '@narrativeos/contracts/versions';

function message(child: ChildProcess, event: string): Promise<Record<string, unknown>> {
  return new Promise((resolveMessage, reject) => {
    const timer = setTimeout(() => finish(new Error(`Test server did not report ${event}.`)), 15000);
    const onExit = () => finish(new Error(`Test server exited before ${event}.`));
    const onMessage = (value: unknown) => {
      if (value && typeof value === 'object' && 'event' in value && value.event === event) finish(undefined, value as Record<string, unknown>);
    };
    function finish(error?: Error, value?: Record<string, unknown>) {
      clearTimeout(timer); child.off('message', onMessage); child.off('exit', onExit); child.off('error', finish);
      if (error) reject(error); else resolveMessage(value!);
    }
    child.on('message', onMessage); child.once('exit', onExit); child.once('error', finish);
  });
}

test('提交落库后响应丢失且进程被强制终止；重启后 MCP 对账重放不产生重复实体、关系或版本', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-response-loss-'));
  const children: ChildProcess[] = [];
  const clients: Client[] = [];
  t.after(async () => {
    await Promise.all(clients.map(client => client.close()));
    for (const child of children) if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited;
    }
    await rm(directory, { recursive: true, force: true });
  });
  async function start() {
    const child = fork(resolve('tests/fixtures/runtime/commit-response-server.ts'), [join(directory, 'data.sqlite')], {
      execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    children.push(child);
    const ready = await message(child, 'ready');
    return { child, address: String(ready.address) };
  }
  const first = await start();
  const headers = { authorization: 'Bearer test-writer', 'content-type': 'application/json' };
  const created = await fetch(first.address + '/api/projects/create', { method: 'POST', headers, body: JSON.stringify({ name: '断线仍保留的候船室', idempotencyKey: 'project' }) });
  assert.equal(created.status, 200);
  const project: unknown = await created.json(); assert.ok(Value.Check(ProjectCreateOutputSchema, project));
  const input: ChangesCommitInput = {
    scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'save-before-response-loss', summary: '保存候船室草稿和人物出场关联',
    operations: [
      { action: 'entity_create', localRef: 'new:mother', payload: { entityType: 'Character', data: { name: '母亲' } } },
      { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '候船室', body: '母亲抱着收音机坐在窗边。' } } },
      { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '当前创作原话', kind: 'user', excerpt: '母亲抱着收音机坐在候船室窗边。' } } },
      { action: 'claim_create', localRef: 'new:appearance', claim: { subjectRef: 'new:mother', predicate: 'appears_in', object: { kind: 'reference', entityRef: 'new:scene' }, text: '母亲出现在候船室。', perspective: { kind: 'world' }, narrativeScope: {}, status: 'proposed', evidenceRefs: ['new:source'] } },
    ],
  };
  const committed = message(first.child, 'committed');
  const pending = fetch(first.address + '/api/changes/commit', { method: 'POST', headers: { ...headers, 'x-test-hold-response': '1' }, body: JSON.stringify(input), signal: AbortSignal.timeout(15000) })
    .then(response => ({ received: true, status: response.status }), () => ({ received: false }));
  const acknowledged = await committed;
  assert.equal(acknowledged.statusCode, 200); assert.ok(Value.Check(ChangesCommitOutputSchema, acknowledged.result));
  const original = acknowledged.result;
  const exited = once(first.child, 'exit'); first.child.kill('SIGKILL');
  const [code, signal] = await exited; assert.equal(code, null); assert.equal(signal, 'SIGKILL');
  assert.deepEqual(await pending, { received: false });

  const restarted = await start();
  async function connect(token: string) {
    const client = new Client({ name: 'response-loss-probe', version: '1' }); clients.push(client);
    await client.connect(new StreamableHTTPClientTransport(new URL(restarted.address + '/mcp'), { requestInit: { headers: { authorization: `Bearer ${token}`, 'x-narrativeos-read-format': 'compact-v1' } } }) as unknown as Transport);
    return client;
  }
  const writer = await connect('test-writer'); const reader = await connect('test-reader');
  const before = await reader.callTool({ name: 'context_read', arguments: { scopeRef: input.scopeRef } });
  assert.ok(Value.Check(ContentReadOutputSchema, before.structuredContent));
  assert.equal(before.structuredContent.revision, original.revision); assert.equal(before.structuredContent.total, 3); assert.equal(before.structuredContent.claims.length, 1);
  assert.deepEqual(new Set([...before.structuredContent.entities.map(e => e.entityRef), ...before.structuredContent.claims.map(c => c.claimRef)]), new Set(original.created.map(e => e.ref)));
  const ref = (localRef: string) => original.created.find(e => e.localRef === localRef)!.ref;
  for (const operation of input.operations) if (operation.action === 'entity_create') {
    assert.deepEqual(before.structuredContent.entities.find(e => e.entityRef === ref(operation.localRef))!.payload, operation.payload);
  }
  assert.equal(before.structuredContent.claims[0]!.claim.subjectRef, ref('new:mother'));
  assert.deepEqual(before.structuredContent.claims[0]!.claim.object, { kind: 'reference', entityRef: ref('new:scene') });
  assert.deepEqual(before.structuredContent.claims[0]!.claim.evidenceRefs, [ref('new:source')]);
  const replay = await writer.callTool({ name: 'changes_commit', arguments: input });
  assert.ok(Value.Check(ChangesCommitOutputSchema, replay.structuredContent)); assert.deepEqual(replay.structuredContent, { ...original, replayed: true });
  const after = await reader.callTool({ name: 'context_read', arguments: { scopeRef: input.scopeRef } });
  assert.deepEqual(after.structuredContent, before.structuredContent);
  const versions = await reader.callTool({ name: 'versions_list', arguments: { scopeRef: input.scopeRef } });
  assert.ok(Value.Check(VersionsListOutputSchema, versions.structuredContent)); assert.equal(versions.structuredContent.versions.length, 2);
  const initial = await reader.callTool({ name: 'context_read', arguments: { scopeRef: input.scopeRef, revision: input.expectedRevision } });
  assert.ok(Value.Check(ContentReadOutputSchema, initial.structuredContent)); assert.equal(initial.structuredContent.total, 0); assert.deepEqual(initial.structuredContent.claims, []);
  const mismatch = await writer.callTool({ name: 'changes_commit', arguments: { ...input, summary: '同一标识却换了内容' } });
  assert.equal(mismatch.isError, true); assert.match(JSON.stringify(mismatch.content), /IDEMPOTENCY_CONFLICT/);
  assert.deepEqual((await reader.callTool({ name: 'context_read', arguments: { scopeRef: input.scopeRef } })).structuredContent, before.structuredContent);
});
