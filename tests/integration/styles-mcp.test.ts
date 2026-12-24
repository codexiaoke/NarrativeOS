import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { Value, type Static, type TSchema } from '@narrativeos/contracts/common';
import { ProjectCreateOutputSchema } from '@narrativeos/contracts/projects';
import { ChangesCommitOutputSchema } from '@narrativeos/contracts/changes';
import { StyleListOutputSchema, StyleReadOutputSchema, StyleWriteOutputSchema, StyleProjectReadOutputSchema } from '@narrativeos/contracts/styles';

test('纯 MCP 完成风格浏览、预览、另存、收藏、应用、编辑和取消，两个客户端与网页读取同一结果', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-style-mcp-'));
  const server = bootstrap({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'),
    ontologyPath: resolve('ontologies/filmmaking/versions/0.4.0/manifest.json'), styleDirectory: resolve('styles'), instanceId: 'style-mcp-test',
    credentials: ['codex', 'workbuddy'].map(clientId => ({ token: clientId + '-fixture', context: { clientId, permissions: ['read', 'write'] as const, allowedProjectRefs: null } })) });
  const clients: Client[] = [];
  try {
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    for (const name of ['codex', 'workbuddy']) {
      const client = new Client({ name, version: '1' }); clients.push(client);
      await client.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp'), { requestInit: { headers: { authorization: 'Bearer ' + name + '-fixture' } } }) as unknown as Transport);
      const tools = (await client.listTools()).tools;
      assert.equal(tools.filter(tool => tool.name.startsWith('style_')).length, 8);
    }
    const [writer, reader] = clients as [Client, Client];
    async function call<T extends TSchema>(client: Client, name: string, args: Record<string, unknown>, schema: T): Promise<Static<T>> {
      const result = await client.callTool({ name, arguments: args });
      assert.equal(result.isError, undefined, name); assert.ok(Value.Check(schema, result.structuredContent), name);
      return result.structuredContent as Static<T>;
    }
    const list = await call(writer, 'style_library_read', { limit: 100 }, StyleListOutputSchema);
    const visual = list.styles.find(row => row.kind === 'visual')!, creative = list.styles.find(row => row.kind === 'creative')!;
    const details = await call(writer, 'style_read', { styleRef: visual.styleRef, version: visual.version }, StyleReadOutputSchema);
    const personal = await call(writer, 'style_save', { expectedLibraryRevision: list.revision, idempotencyKey: 'copy',
      definition: { ...details.style.definition, name: '对话里的个人风格' }, copyFrom: { styleRef: visual.styleRef, version: visual.version } }, StyleWriteOutputSchema);
    const favorite = await call(reader, 'style_favorite_set', { expectedLibraryRevision: personal.revision, idempotencyKey: 'favorite', styleRef: personal.styleRef, favorite: true }, StyleWriteOutputSchema);
    const favorites = await call(writer, 'style_library_read', { view: 'favorites' }, StyleListOutputSchema);
    assert.equal(favorites.styles[0]!.styleRef, personal.styleRef);
    const preview = await reader.callTool({ name: 'style_preview', arguments: { styleRef: personal.styleRef, version: 1 } });
    assert.ok(Array.isArray(preview.content)); const image = preview.content.find(item => item.type === 'image'); assert.ok(image);
    assert.equal(createHash('sha256').update(Buffer.from(image.data, 'base64')).digest('hex'), details.style.cover!.sha256);
    const project = await call(writer, 'project_create', { name: '纯 MCP 隔离作品', idempotencyKey: 'project' }, ProjectCreateOutputSchema);
    const scopeRef = project.scope.scopeRef;
    const apply = { scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'visual', kind: 'visual', selection: { styleRef: personal.styleRef, version: 1, adjustment: '人物衣服亮一点。' } };
    const visualChoice = await call(writer, 'style_apply', apply, ChangesCommitOutputSchema);
    const creativeChoice = await call(reader, 'style_apply', { scopeRef, expectedRevision: visualChoice.revision, idempotencyKey: 'creative', kind: 'creative', selection: { styleRef: creative.styleRef, version: creative.version, adjustment: '' } }, ChangesCommitOutputSchema);
    const both = await call(reader, 'style_project_read', { scopeRef }, StyleProjectReadOutputSchema);
    assert.equal(both.selections.length, 2);
    assert.equal(both.selections.find(row => row.selection.style.definition.kind === 'visual')!.selection.adjustment, '人物衣服亮一点。');
    const edited = await call(writer, 'style_save', { expectedLibraryRevision: favorite.revision, idempotencyKey: 'edit', styleRef: personal.styleRef,
      definition: { ...details.style.definition, name: '个人风格新版' } }, StyleWriteOutputSchema);
    assert.equal(edited.version, 2);
    assert.deepEqual(await call(reader, 'style_project_read', { scopeRef }, StyleProjectReadOutputSchema), both);
    assert.deepEqual(await call(writer, 'style_apply', apply, ChangesCommitOutputSchema), { ...visualChoice, replayed: true });
    const archived = await call(reader, 'style_archive_set', { expectedLibraryRevision: edited.revision, idempotencyKey: 'archive', styleRef: personal.styleRef, archived: true }, StyleWriteOutputSchema);
    assert.equal((await call(writer, 'style_library_read', { view: 'mine' }, StyleListOutputSchema)).total, 0);
    await call(reader, 'style_archive_set', { expectedLibraryRevision: archived.revision, idempotencyKey: 'restore', styleRef: personal.styleRef, archived: false }, StyleWriteOutputSchema);
    assert.equal((await call(writer, 'style_library_read', { view: 'mine' }, StyleListOutputSchema)).total, 1);
    const cancelled = await call(writer, 'style_apply', { scopeRef, expectedRevision: creativeChoice.revision, idempotencyKey: 'cancel', kind: 'visual', selection: null }, ChangesCommitOutputSchema);
    const remaining = await call(reader, 'style_project_read', { scopeRef }, StyleProjectReadOutputSchema);
    assert.equal(remaining.revision, cancelled.revision); assert.equal(remaining.selections.length, 1);
    assert.equal(remaining.selections[0]!.selection.style.styleRef, creative.styleRef);
    const webRead = await fetch(address + '/api/styles/project/read', { method: 'POST', headers: { authorization: 'Bearer codex-fixture', 'content-type': 'application/json' }, body: JSON.stringify({ scopeRef }) });
    assert.equal(webRead.status, 200); assert.deepEqual(await webRead.json(), remaining);
  } finally {
    for (const client of clients) await client.close();
    await server.close(); await rm(directory, { recursive: true, force: true });
  }
});
