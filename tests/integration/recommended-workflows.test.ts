import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, loadRecommendedWorkflows } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ComfyClient } from '@narrativeos/core/ports';
import { createServer } from '@narrativeos/server/http';
import { Value } from '@narrativeos/contracts/common';
import { RecommendedWorkflowReadOutputSchema } from '@narrativeos/contracts/production/recommended-workflows';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const ctx: ExecutionContext = { clientId: 'preset-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const catalogRoot = resolve('integrations/autodl/recommended');
const comfy: ComfyClient = { async submit() { throw new Error('unexpected paid submission'); }, async inspect() { return { status: 'running' }; }, async reconcile() { return undefined; }, async collect() { throw new Error('unused'); } };
function fixture(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), 'narrativeos-preset-'));
  const options = { databasePath: join(root, 'db.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  let persistence = createSqlitePersistence(options);
  const catalog = loadRecommendedWorkflows(catalogRoot);
  const application = () => createApplication({ persistence, system, recommendedWorkflows: catalog, comfy,
    mediaFiles: createMediaFiles(join(root, 'media')), videoFiles: createVideoFiles(join(root, 'video')), getComfyUrl: async () => '' });
  t.after(() => { persistence.close(); rmSync(root, { recursive: true, force: true }); });
  return { get persistence() { return persistence; }, app: application(), reopen() { persistence.close(); persistence = createSqlitePersistence(options); return application(); } };
}
test('推荐资源明确选择、原图不变、权限、幂等与准确默认持久化', t => {
  const f = fixture(t), library = f.app.production!.globalWorkflows;
  const manifest = library.recommendedRead({}, ctx).presets[0]!;
  const input = { presetRef: manifest.presetRef, expectedPresetVersion: manifest.version,
    expectedLibraryRevision: library.read({}, ctx).revision, idempotencyKey: 'choose', setDefault: true };
  assert.equal(library.read({}, ctx).workflows.length, 0, 'reading does not import or select');
  assert.throws(() => library.recommendedSelect(input, { ...ctx, permissions: ['read'] }));
  assert.throws(() => library.recommendedSelect(input, { ...ctx, allowedProjectRefs: ['limited-project'] }));
  assert.throws(() => library.recommendedSelect({ ...input, expectedPresetVersion: '9.9.9' }, ctx));
  const result = library.recommendedSelect(input, ctx);
  assert.equal(library.recommendedSelect(input, ctx).replayed, true);
  assert.throws(() => library.recommendedSelect({ ...input, setDefault: false }, ctx));
  const stored = f.persistence.read.globalWorkflows.read()!.workflows[0]!;
  assert.equal(stored.graphHash, manifest.graphHash);
  assert.deepEqual(stored.graph, JSON.parse(readFileSync(join(catalogRoot, 'h3-v8-guide/versions/1.0.0/workflow-api.json'), 'utf8')));
  assert.equal(stored.presetSource?.apiSha256, manifest.apiSha256);
  assert.equal(library.read({}, ctx).defaultWorkflowRef, result.ref);
  assert.throws(() => library.recommendedSelect({ ...input, idempotencyKey: 'stale' }, ctx));
  library.recommendedSelect({ ...input, expectedLibraryRevision: library.read({}, ctx).revision, idempotencyKey: 'choose-again', setDefault: false }, ctx);
  assert.equal(library.read({}, ctx).workflows.length, 1, 'a second selection reuses the exact release');
  assert.equal(f.reopen().production!.globalWorkflows.read({}, ctx).defaultWorkflowRef, result.ref);
});
test('推荐原图及映射下载经鉴权，字节哈希与清单一致，HTTP和业务读取一致', async t => {
  const f = fixture(t), library = f.app.production!.globalWorkflows;
  const server = createServer({ application: f.app, instanceId: 'preset-test', credentials: [{ token: 'writer', context: ctx }] });
  t.after(() => { void server.close(); });
  const headers = { host: 'localhost', authorization: 'Bearer writer' };
  const read = await server.inject({ method: 'POST', url: '/api/workflows/recommended/read', headers, payload: {} });
  assert.ok(Value.Check(RecommendedWorkflowReadOutputSchema, read.json()));
  assert.deepEqual(read.json(), library.recommendedRead({}, ctx));
  for (const file of ['api', 'mapping'] as const) {
    const input = { presetRef: 'h3-v8-guide', version: '1.0.0', file };
    const expected = library.recommendedFile(input, ctx), response = await server.inject({ url: `/api/workflows/recommended/files/h3-v8-guide/1.0.0/${file}`, headers });
    assert.equal(response.statusCode, 200); assert.equal(response.body, expected.content);
    assert.equal(createHash('sha256').update(response.rawPayload).digest('hex'), expected.sha256);
    const denied = await server.inject({ url: `/api/workflows/recommended/files/h3-v8-guide/1.0.0/${file}`, headers: { host: 'localhost' } });
    assert.equal(denied.statusCode, 401);
  }
  library.recommendedSelect({ presetRef: 'h3-v8-guide', expectedPresetVersion: '1.0.0', expectedLibraryRevision: library.read({}, ctx).revision, idempotencyKey: 'http-choice', setDefault: false }, ctx);
  const address = await server.listen({ host: '127.0.0.1', port: 0 });
  for (const format of ['compact-v2', 'compact-v3']) {
    const client = new Client({ name: 'preset-test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp'), { requestInit: { headers: { authorization: 'Bearer writer', 'x-narrativeos-read-format': format } } }) as unknown as Transport);
    try {
      const result = await client.callTool({ name: 'global_workflow_read', arguments: {} });
      assert.equal(result.isError, undefined);
      const workflows = (result.structuredContent as { workflows: { presetSource?: unknown }[] }).workflows;
      assert.equal(!!workflows[0]!.presetSource, format === 'compact-v3');
      const recommended = await client.callTool({ name: 'recommended_workflow_read', arguments: {} });
      assert.deepEqual(recommended.structuredContent, read.json());
    } finally { await client.close(); }
  }
});
test('发布资源篡改拒绝加载，目录读取和返回值不能修改原图', t => {
  const root = mkdtempSync(join(tmpdir(), 'narrativeos-preset-integrity-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(catalogRoot, root, { recursive: true });
  const catalog = loadRecommendedWorkflows(root), original = catalog.get('h3-v8-guide', '1.0.0')!;
  catalog.list()[0]!.version = '9.9.9'; original.mapping.imageSlots.splice(0); original.apiJson = '{}';
  assert.equal(catalog.list()[0]!.version, '1.0.0'); assert.equal(catalog.get('h3-v8-guide', '1.0.0')!.mapping.imageSlots.length, 7);
  writeFileSync(join(root, 'h3-v8-guide/versions/1.0.0/workflow-api.json'), '{}');
  assert.throws(() => loadRecommendedWorkflows(root), /指纹/);
});
