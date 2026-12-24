// Manual browser QA fixture. Run after build:web; it never uses the installed
// instance, user credentials, a generation server or a paid model.
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { initializeRuntime } from '@narrativeos/adapters/files';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { bootstrap } from '@narrativeos/server/bootstrap';
const root = await mkdtemp(join(tmpdir(), 'narrativeos-job-close-web-'));
const paths = await initializeRuntime(root), token = randomUUID();
const server = bootstrap({ databasePath: paths.database, accountPath: paths.account, configPath: paths.config, migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'), ontologyPath: resolve('ontologies/filmmaking/versions/0.4.0/manifest.json'),
  instanceId: 'job-close-browser-isolation', webDirectory: resolve('apps/web/dist'), version: 'job-close-browser-fixture', credentials: [{ token, context: { clientId: 'browser-isolation', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null } }] });
async function post(path: string, payload: unknown) {
  const response = await server.inject({ method: 'POST', url: path, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  if (response.statusCode !== 200) throw new Error(`${path}: ${response.body}`); return response.json();
}
const project = await post('/api/projects/create', { name: '离线取消与结束跟踪验收', idempotencyKey: 'project' }), scopeRef = project.scope.scopeRef;
const saved = await post('/api/changes/commit', { scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'seed', summary: '隔离网页夹具', operations: [
  { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: '小陈', description: '仅供删除恢复测试' } } },
  { action: 'entity_create', localRef: 'new:place', payload: { entityType: 'Location', data: { name: '厨房' } } },
  { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '错放的钥匙', characterRefs: ['new:person'], locationRef: 'new:place', blocks: [{ kind: 'action', blockRef: 'new:block', text: '小陈把钥匙放在桌上。', characterRefs: ['new:person'] }] } } },
] });
const ref = (localRef: string) => saved.created.find((row: { localRef: string }) => row.localRef === `new:${localRef}`).ref;
const context = await post('/api/context/read', { scopeRef, entityRef: ref('scene') }), blockRef = context.entities[0].payload.data.blocks[0].blockRef;
const source = { kind: 'user', note: '固定隔离夹具，不是实际创作委托。' };
const shot = await post('/api/production/shot/save', { scopeRef, expectedProductionRevision: 'production:empty', idempotencyKey: 'shot', sceneRef: ref('scene'), blockRefs: [blockRef], title: '放下钥匙', action: '放下钥匙。', camera: '固定中景', durationSeconds: 3, characterRefs: [ref('person')], visualSubjectRefs: [], source });
await post('/api/production/prompt/save', { scopeRef, expectedProductionRevision: shot.revision, idempotencyKey: 'prompt', shotRef: shot.ref, positive: '放下钥匙，收手。', source });
const current = await post('/api/production/read', { scopeRef });
const workflow = await post('/api/production/workflow/register', { scopeRef, expectedProductionRevision: current.revision, idempotencyKey: 'workflow', name: '隔离原图', fileName: 'offline-api.json', apiJson: JSON.stringify({ '1': { class_type: 'Text', inputs: { text: 'fixture' } }, '2': { class_type: 'VideoOutput', inputs: { frames: ['1', 0] } }, '3': { class_type: 'Seconds', inputs: { value: 3 } } }), promptPort: { nodeId: '1', inputName: 'text' }, durationControl: { port: { nodeId: '3', inputName: 'value' }, unit: 'seconds', minimum: 1, maximum: 15, integer: true }, imageSlots: [], outputNodeId: '2', source });
const plan = await post('/api/production/plan/save', { scopeRef, expectedProductionRevision: workflow.revision, idempotencyKey: 'plan', shotRef: shot.ref, promptRef: current.prompts[0].promptRef, workflowRef: workflow.ref, references: [], generationDuration: 3, generationMode: 'independent' });
// Fixed offline fixture only: no provider submit and no cloud credentials.
const database = createSqlitePersistence({ databasePath: paths.database, migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
database.transaction(tx => { const state = structuredClone(tx.production.read(scopeRef)!); const revision = state.revision, now = new Date().toISOString();
  state.revision = 'offline-fixture';
  state.jobs.push({ jobRef: 'offline-job', planRef: plan.ref, planVersion: 1, status: 'running', providerUrl: 'http://127.0.0.1:1', providerPromptId: 'offline-prompt', cancelRequestedAt: now, cancelAttemptedAt: now, stage: '云端未确认取消，继续核对结果', createdAt: now, updatedAt: now });
  tx.production.save(state, revision);
}); database.close();
const address = await server.listen({ host: '127.0.0.1', port: 0 });
async function issue() {
  const session = await post('/api/session/bootstrap', {});
  await writeFile(join(root, 'browser-session.json'), JSON.stringify({ address, code: session.code, projectRef: project.project.projectRef, scopeRef }), { mode: 0o600 });
}
await issue(); const timer = setInterval(() => void issue(), 30_000);
console.log(JSON.stringify({ root, address, pid: process.pid }));
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => { clearInterval(timer); void server.close().then(() => process.exit(0)); });
