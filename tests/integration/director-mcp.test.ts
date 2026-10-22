import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { Value, type Static, type TSchema } from '@narrativeos/contracts/common';
import { ProjectCreateOutputSchema } from '@narrativeos/contracts/projects';
import { ChangesCommitOutputSchema } from '@narrativeos/contracts/changes';
import { ProductionReadOutputSchema, ProductionWriteOutputSchema } from '@narrativeos/contracts/production';
import { VideoPlanReadOutputSchema, VideoInputsCompareOutputSchema } from '@narrativeos/contracts/production/director';

test('MCP selects, saves and reads a complete director plan; HTTP shares the same frozen inputs without generation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-director-'));
  const server = bootstrap({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'),
    ontologyPath: resolve('ontologies/filmmaking/versions/0.4.0/manifest.json'), instanceId: 'director-test',
    credentials: [{ token: 'writer-fixture', context: { clientId: 'writer', permissions: ['read', 'write'], allowedProjectRefs: null } },
      { token: 'denied-fixture', context: { clientId: 'denied', permissions: ['read'], allowedProjectRefs: [] } }] });
  const client = new Client({ name: 'director', version: '1' });
  try {
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    await client.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp'), { requestInit: { headers: { authorization: 'Bearer writer-fixture' } } }) as unknown as Transport);
    async function call<T extends TSchema>(name: string, args: Record<string, unknown>, schema: T): Promise<Static<T>> {
      const result = await client.callTool({ name, arguments: args });
      assert.equal(result.isError, undefined, JSON.stringify(result)); assert.ok(Value.Check(schema, result.structuredContent), name);
      return result.structuredContent as Static<T>;
    }
    const project = await call('project_create', { name: '导演接口隔离验证', idempotencyKey: 'project' }, ProjectCreateOutputSchema), scopeRef = project.scope.scopeRef;
    const saved = await call('changes_commit', { scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '钥匙交接', operations: [
      { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '交钥匙', blocks: [{ blockRef: 'new:action', kind: 'action', text: '递出钥匙，对方接稳后松手。' }] } } },
    ] }, ChangesCommitOutputSchema);
    const ref = (name: string) => saved.created.find(row => row.localRef === `new:${name}`)!.ref;
    let revision = (await call('production_read', { scopeRef }, ProductionReadOutputSchema)).revision, counter = 0;
    const source = { kind: 'user', note: '本机接口验证，无生成授权。' };
    async function write(name: string, args: Record<string, unknown>) {
      const result = await call(name, { scopeRef, expectedProductionRevision: revision, idempotencyKey: `write-${++counter}`, ...args }, ProductionWriteOutputSchema);
      revision = result.revision; return result;
    }
    const shots = [];
    for (const title of ['交接完成', '收好离开']) shots.push(await write('shot_save', { sceneRef: ref('scene'), blockRefs: [ref('action')], title, action: title, camera: '手和钥匙可见的双人中景', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source }));
    const prompt = await write('video_prompt_save', { shotRef: shots[0]!.ref, positive: '接稳钥匙之后才松手，随后转身离开。', source });
    const graph = { '1': { class_type: 'Text', inputs: { text: '' } }, '2': { class_type: 'Duration', inputs: { seconds: 6 } }, '3': { class_type: 'SaveVideo', inputs: {} } };
    const workflow = await write('workflow_register', { name: '原始用户图', fileName: 'fixture-api.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' },
      durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, imageSlots: [], outputNodeId: '3', source });
    const input = { shotRef: shots[0]!.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 6, generationMode: 'independent',
      nativeTimeline: [{ shotRef: shots[0]!.ref, startSeconds: 0, durationSeconds: 3 }, { shotRef: shots[1]!.ref, startSeconds: 3, durationSeconds: 3 }] };
    const plan = await write('video_plan_save', input), selection = { scopeRef, planRef: plan.ref, planVersion: 1 };
    const old = await call('video_plan_read', selection, VideoPlanReadOutputSchema);
    assert.equal(old.duration.newContentSeconds, 6); assert.equal(old.duration.contextSeconds, 0); assert.equal(old.timeline.length, 2);
    assert.equal(old.promptBindings[0]!.text, '接稳钥匙之后才松手，随后转身离开。');
    await write('shot_save', { shotRef: shots[1]!.ref, sceneRef: ref('scene'), blockRefs: [ref('action')], title: '换了拍法', action: '反应先入镜', camera: '近景', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source });
    await write('video_plan_save', { ...input, planRef: plan.ref });
    const comparisonArgs = { scopeRef, left: { planRef: plan.ref, planVersion: 1 }, right: { planRef: plan.ref, planVersion: 2 } };
    const compared = await call('video_inputs_compare', comparisonArgs, VideoInputsCompareOutputSchema);
    assert.deepEqual(compared.changes, ['镜头与时间线']);
    const frozen = await call('video_plan_read', selection, VideoPlanReadOutputSchema);
    assert.equal(frozen.timeline[1]!.shot!.title, '收好离开');
    for (const [path, args, expected] of [['/api/production/plan/read', selection, frozen], ['/api/production/inputs/compare', comparisonArgs, compared]] as const) {
      const http = await fetch(address + path, { method: 'POST', headers: { authorization: 'Bearer writer-fixture', 'content-type': 'application/json' }, body: JSON.stringify(args) });
      assert.equal(http.status, 200); assert.deepEqual(await http.json(), expected);
      const denied = await fetch(address + path, { method: 'POST', headers: { authorization: 'Bearer denied-fixture', 'content-type': 'application/json' }, body: JSON.stringify(args) });
      assert.equal(denied.status, 403);
    }
    const end = await call('production_read', { scopeRef }, ProductionReadOutputSchema);
    assert.equal(end.revision, revision); assert.equal(end.jobs.length, 0); assert.equal(end.videoAdoptions?.length, 0);
  } finally { await client.close(); await server.close(); await rm(directory, { recursive: true, force: true }); }
});
