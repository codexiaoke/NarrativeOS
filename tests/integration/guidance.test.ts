import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, mkdir, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { loadGuidanceCatalog } from '@narrativeos/adapters/files';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { CREATION_ACTIONS } from '@narrativeos/core/capabilities';
import { GuidanceReadOutputSchema } from '@narrativeos/contracts/guidance';
import { Value } from '@narrativeos/contracts/common';

test('发行指导复用专业技能单一源，所有嵌套引用均可从 MCP 继续读取', async () => {
  const catalog = loadGuidanceCatalog('skills', 'integrations/guidance/catalog.json');
  const integration = JSON.parse(await readFile('integrations/codex/integration.json', 'utf8'));
  const refs = new Set<string>(['narrativeos', ...integration.skills]);
  for (const topic of catalog.catalog.topics) refs.add(topic.guideRef);
  for (const ref of refs) {
    const row = catalog.read(ref); assert.ok(row, ref); assert.ok(row.content.length);
    for (const nested of row.relatedGuides) { refs.add(nested.guideRef); assert.ok(catalog.read(nested.guideRef)); }
  }
  assert.ok(refs.size > integration.skills.length);
  const source = await readFile('skills/storycraft/SKILL.md', 'utf8');
  assert.ok(catalog.read('storycraft')!.content.includes(source.split('\n').find(line => line.startsWith('# '))!));
  assert.equal(catalog.read('../../config/instance.json'), undefined);
  assert.equal(catalog.read('/etc/passwd'), undefined);
});

async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-guidance-'));
  const server = bootstrap({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'),
    ontologyPath: resolve('ontologies/filmmaking/versions/0.4.0/manifest.json'), instanceId: 'guidance-probe', credentials: [
      { token: 'writer', context: { clientId: 'workbuddy', permissions: ['read', 'write'], allowedProjectRefs: null } },
      { token: 'reader', context: { clientId: 'read-only', permissions: ['read'], allowedProjectRefs: [] } },
    ] });
  const address = await server.listen({ host: '127.0.0.1', port: 0 });
  const clients: Client[] = [];
  t.after(async () => { await Promise.all(clients.map(c => c.close())); await server.close(); await rm(directory, { recursive: true, force: true }); });
  async function connect(profile: 'creation' | 'full', token = 'writer') {
    const client = new Client({ name: 'guidance-test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp'), { requestInit: { headers: { authorization: 'Bearer ' + token,
      'x-narrativeos-read-format': 'compact-v3', 'x-narrativeos-profile': profile } } }) as unknown as Transport);
    clients.push(client); return client;
  }
  return { server, address, connect };
}

test('常用工具集合固定，读取任意指导后不扩张；隐藏的管理动作同样不能执行', async t => {
  const f = await fixture(t), creation = await f.connect('creation'), full = await f.connect('full');
  const before = (await creation.listTools()).tools;
  assert.deepEqual(new Set(before.map(row => row.name)), CREATION_ACTIONS);
  assert.ok(before.length < (await full.listTools()).tools.length);
  for (const topic of ['script', 'shots', 'assets', 'recycle', 'operations'] as const) {
    const result = await creation.callTool({ name: 'narrativeos_guide', arguments: { topic } });
    assert.ok(Value.Check(GuidanceReadOutputSchema, result.structuredContent));
    assert.equal(result.structuredContent.topic, topic); assert.equal(result.structuredContent.profile, 'creation');
    assert.equal(result.structuredContent.actions.find(row => row.name === 'compute_power')?.inCurrentProfile, topic === 'operations' ? false : undefined);
  }
  assert.deepEqual((await creation.listTools()).tools, before);
  await assert.rejects(creation.callTool({ name: 'global_workflow_register', arguments: {} }), /不存在|权限/);
  assert.ok((await full.listTools()).tools.some(row => row.name === 'global_workflow_register'));
});

test('指导按界限分页，与 HTTP 同源；只读连接不因指导获得写入权限', async t => {
  const f = await fixture(t), client = await f.connect('full', 'reader');
  const first = await client.callTool({ name: 'narrativeos_guide', arguments: { topic: 'script', limit: 1000 } });
  assert.ok(Value.Check(GuidanceReadOutputSchema, first.structuredContent));
  const response = await fetch(f.address + '/api/guidance/read', { method: 'POST', headers: { authorization: 'Bearer reader', 'content-type': 'application/json' }, body: JSON.stringify({ topic: 'script', limit: 1000 }) });
  assert.deepEqual(await response.json(), first.structuredContent);
  let text = first.structuredContent.content, next = first.structuredContent.nextOffset;
  while (next !== null) {
    const part = await client.callTool({ name: 'narrativeos_guide', arguments: { topic: 'script', offset: next, limit: 1000, resourceVersion: first.structuredContent.resourceVersion } });
    assert.ok(Value.Check(GuidanceReadOutputSchema, part.structuredContent));
    assert.equal(part.structuredContent.offset, next); text += part.structuredContent.content; next = part.structuredContent.nextOffset;
  }
  assert.equal(text, loadGuidanceCatalog('skills', 'integrations/guidance/catalog.json').read('storycraft')!.content);
  assert.ok(!(await client.listTools()).tools.some(row => row.name === 'changes_commit'));
  await assert.rejects(client.callTool({ name: 'changes_commit', arguments: {} }), /不存在|权限/);
});

test('入口读取附对应方法导航但不伪称指导已加载，不改变正式结构或阻止合法业务写入', async t => {
  const f = await fixture(t), client = await f.connect('creation');
  const project = await client.callTool({ name: 'project_create', arguments: { name: '指导隔离作品', idempotencyKey: 'guide-project' } });
  assert.ok(project.structuredContent);
  const record = project.structuredContent as { project: { projectRef: string }; scope: { scopeRef: string; revision: string } };
  const opened = await client.callTool({ name: 'project_open', arguments: { projectRef: record.project.projectRef } });
  assert.ok((opened.content as { type: string; text?: string }[]).some(row => row.text?.includes('narrativeos_guide')));
  assert.equal('guidance' in (opened.structuredContent as Record<string, unknown>), false);
  const write = await client.callTool({ name: 'changes_commit', arguments: { scopeRef: record.scope.scopeRef, expectedRevision: record.scope.revision,
    idempotencyKey: 'guide-write', summary: '草稿可直接保存，不以技能阅读作质量门槛', operations: [{ action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: '小周' } } }] } });
  assert.notEqual(write.isError, true);
  const read = await client.callTool({ name: 'context_read', arguments: { scopeRef: record.scope.scopeRef } });
  const hint = (read.content as { type: string; text?: string }[]).map(row => row.text).find(row => row?.includes('"guidance"'))!;
  assert.equal(JSON.parse(hint).guidance.topic, 'script');
  assert.match(JSON.parse(hint).guidance.message, /尚不代表/);
});

test('无效主题、越界引用、错字段及未知工具集合被显式拒绝', async t => {
  const f = await fixture(t), client = await f.connect('creation');
  for (const args of [{ topic: 'arbitrary' }, { topic: 'script', guideRef: '../../config/instance' }, { topic: 'script', execute: {} }, { topic: 'script', offset: 99999999 }, { topic: 'script', resourceVersion: 'old' }]) {
    const result = await client.callTool({ name: 'narrativeos_guide', arguments: args }); assert.equal(result.isError, true);
  }
  const response = await fetch(f.address + '/mcp', { method: 'POST', headers: { authorization: 'Bearer writer', 'content-type': 'application/json', 'x-narrativeos-profile': 'dynamic' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'invalid', version: '1' } } }) });
  assert.equal(response.status, 400);
});

test('发行指导不接受链接文件或缺失主题，不读取目录外资料', async t => {
  const root = await mkdtemp(join(tmpdir(), 'guidance-files-')); t.after(async () => { await rm(root, { recursive: true, force: true }); });
  await mkdir(join(root, 'skills')); await writeFile(join(root, 'catalog.json'), JSON.stringify({ resourceVersion: 'test', topics: [{ topic: 'start', title: 'test', purpose: 'test', guideRef: 'entry', actions: [] }] }));
  assert.throws(() => loadGuidanceCatalog(join(root, 'skills'), join(root, 'catalog.json')), /入口缺失/);
  await symlink(resolve('skills/storycraft/SKILL.md'), join(root, 'skills', 'entry.md'));
  assert.throws(() => loadGuidanceCatalog(join(root, 'skills'), join(root, 'catalog.json')), /符号链接/);
});
