// Isolated manual browser fixture. Never connects to a real generator or user database.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { createAccountStore } from '@narrativeos/adapters/files';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-workflow-web-'));
const metadata = { Text: { input: { required: { text: ['STRING'] } }, output: ['STRING'] }, Timing: { input: { required: { seconds: ['FLOAT'] } }, output: ['VIDEO'] },
  OptionalRef: { input: { optional: { audio: [['other.wav']] } }, output: ['AUDIO'] }, SaveVideo: { input: { required: { video: ['VIDEO'] } }, output: [], output_node: true } };
const remote = createServer((request, response) => {
  response.setHeader('content-type', 'application/json');
  if (request.url === '/object_info') response.end(JSON.stringify(metadata));
  else { response.statusCode = 405; response.end('{"error":"This fixture never generates video"}'); }
});
await new Promise<void>(done => remote.listen(0, '127.0.0.1', done));
const remoteAddress = remote.address(); if (!remoteAddress || typeof remoteAddress === 'string') throw new Error('No address');
const config = defaultApplicationConfig(); config.comfyui = { apiUrl: `http://127.0.0.1:${remoteAddress.port}` };
const configPath = join(directory, 'config.json'); await writeFile(configPath, JSON.stringify(config), { mode: 0o600 });
const accountPath = join(directory, 'account.json'); await createAccountStore(accountPath).create('workflow-ui-probe-2026');
const server = bootstrap({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'),
  ontologyPath: resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'), config, configPath, accountPath,
  webDirectory: resolve('apps/web/dist'), instanceId: 'workflow-web-fixture', credentials: [{ token: 'fixture-only', context: { clientId: 'fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null } }] });
const origin = await server.listen({ host: '127.0.0.1', port: 0 });
const request = async (path: string, body: unknown) => {
  const response = await server.inject({ method: 'POST', url: path, headers: { authorization: 'Bearer fixture-only' }, payload: body as object });
  if (response.statusCode !== 200) throw new Error(response.body); return response.json();
};
const project = await request('/api/projects/create', { name: '工作流网页验收（隔离）', idempotencyKey: 'fixture-project' });
await request('/api/changes/commit', { scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'fixture-scene', summary: '隔离草稿', operations: [{ action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '门口', blocks: [{ blockRef: 'new:block', kind: 'action', text: '门打开。' }] } } }] });
const graph = { '1': { class_type: 'Text', inputs: { text: '原始提示词' }, _meta: { title: '正向提示词' } },
  '2': { class_type: 'Timing', inputs: { seconds: 8 }, _meta: { title: '片长' } }, '3': { class_type: 'OptionalRef', inputs: { audio: '' }, _meta: { title: '音频参考' } },
  '4': { class_type: 'SaveVideo', inputs: { video: ['2', 0] }, _meta: { title: '保存视频' } } };
await writeFile(join(directory, 'user-api.json'), JSON.stringify(graph, null, 2));
await writeFile(join(directory, 'editor-workflow.json'), '{"nodes":[],"links":[]}');
console.log(JSON.stringify({ url: `${origin}/?project=${project.project.projectRef}`, directory, apiFile: join(directory, 'user-api.json'), scopeRef: project.scope.scopeRef }));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await server.close(); await new Promise<void>(done => remote.close(() => done())); await rm(directory, { recursive: true, force: true }); });
