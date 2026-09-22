// Disposable local UI fixture, not an actual client or Jev acceptance test.
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology, ensureApplicationConfig } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ChangesCommitInput } from '@narrativeos/contracts/changes';
import { bootstrap } from '@narrativeos/server/bootstrap';
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-reader-'));
const databasePath = join(directory, 'data.sqlite');
const migrationsDirectory = resolve('packages/adapters/src/sqlite/migrations');
const ontologyPath = resolve('ontologies/filmmaking/versions/0.1.0/manifest.json');
const configPath = join(directory, 'config.json'); await ensureApplicationConfig(configPath);
const token = randomBytes(32).toString('hex');
const ctx: ExecutionContext = { clientId: 'reader-ui-fixture', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null };
const db = createSqlitePersistence({ databasePath, migrationsDirectory });
const app = createApplication({ persistence: db, system, ontology: loadOntology(ontologyPath), decisionProvider: { identity: 'reader-fixture-only', async evaluate() {
  return { status: 'answered', model: 'ui-fixture-not-real-jev', answer: { choice: 'confirmed', probabilities: { confirmed: 1 }, confidence: 1 }, usage: { inputTokens: 0, outputTokens: 0 }, elapsedMs: 0, attempts: 0 };
} } });
const project = app.projectCreate({ name: '关店之后 · 阅读验收', idempotencyKey: 'reader' }, ctx);
const empty = app.projectCreate({ name: '尚未开始 · 空白验收', idempotencyKey: 'empty' }, ctx);
const operations: ChangesCommitInput['operations'] = [
  { action: 'entity_create', localRef: 'new:story', payload: { entityType: 'StoryPlan', data: { title: '关店之后', premise: '旧书店关门的最后一晚，女儿回来帮父亲收拾，却发现他把钥匙藏了起来。', synopsis: '他们从搬纸箱聊到旧事。结尾暂留两种方向，继续和用户讨论后再定。' } } },
  { action: 'entity_create', localRef: 'new:father', payload: { entityType: 'Character', data: { name: '陈禾', description: '经营旧书店多年的父亲，话少，习惯修理东西。', motivation: '想给女儿留一个可以回来的地方。' } } },
  { action: 'entity_create', localRef: 'new:daughter', payload: { entityType: 'Character', data: { name: '陈穗', description: '已经离家工作的女儿，回来协助关店。', motivation: '想让父亲休息，也希望他能理解自己的离开。' } } },
  { action: 'entity_create', localRef: 'new:shop', payload: { entityType: 'Location', data: { name: '旧书店' } } },
  { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '收起招牌', locationRef: 'new:shop', timeLabel: '夜', characterRefs: ['new:father', 'new:daughter'], blocks: [
    { blockRef: 'new:arrive', kind: 'action', text: '陈穗把最后一箱书推到门边。陈禾还坐在柜台后，用旧报纸包一只缺口杯。', characterRefs: ['new:father', 'new:daughter'] },
    { blockRef: 'new:ask', kind: 'dialogue', speakerRef: 'new:daughter', text: '这个还留？' },
    { blockRef: 'new:answer', kind: 'dialogue', speakerRef: 'new:father', delivery: '没有抬头', text: '还能用。' },
    { blockRef: 'new:key', kind: 'action', text: '她伸手去够墙上的钥匙。挂钩空着。' },
    { blockRef: 'new:unknown', kind: 'dialogue', text: '钥匙呢？（说话人留待讨论）' },
    { blockRef: 'new:pause', kind: 'action', text: '此处停住，钥匙是否交出仍待用户决定。' },
  ] } } },
  { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '钥匙最后怎么处理？', status: 'open', options: ['父亲把钥匙交给女儿，允许她自己决定是否回来。', '女儿把钥匙留在柜台，两人先一起离开。'] } } },
  { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '本轮用户原话', kind: 'user', excerpt: '先保留两种结尾，不要替我决定。父亲不是要控制女儿。' } } },
  { action: 'entity_create', localRef: 'new:decision', payload: { entityType: 'UserDecision', data: { title: '父亲的动机', text: '不把父亲写成控制女儿的人。', sourceRef: 'new:source' } } },
  { action: 'entity_create', localRef: 'new:plot', payload: { entityType: 'Plotline', data: { title: '从收拾东西到说出不舍', description: '收拾物品 → 发现钥匙不见 → 聊起离家 → 结尾待定。' } } },
  ...Array.from({ length: 15 }, (_, index) => ({ action: 'entity_create' as const, localRef: `new:note_${index}`, payload: { entityType: 'CreativeIntent' as const, data: { title: `阅读分页夹具 ${index + 1}`, text: '仅用于分页验收，不属于实际创作建议。' } } })),
  { action: 'claim_create', localRef: 'new:belief', claim: { subjectRef: 'new:father', predicate: 'state', object: { kind: 'text', value: '以为女儿不会再回来' }, text: '陈禾以为陈穗离开后不会再回来。', perspective: { kind: 'belief', characterRef: 'new:father' }, narrativeScope: { sceneRef: 'new:scene' }, evidenceRefs: ['new:source'], status: 'proposed' } },
];
const saved = await app.changesCommit({ scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'seed', summary: '阅读夹具，不代表实际共创验收', operations }, ctx);
const sourceRef = saved.created.find(e => e.localRef === 'new:source')!.ref;
const sceneRef = saved.created.find(e => e.localRef === 'new:scene')!.ref;
await app.changesCommit({ scopeRef: saved.scopeRef, expectedRevision: saved.revision, idempotencyKey: 'change-source', summary: '用于验证旧来源可追溯', operations: [{ action: 'entity_update', entityRef: sourceRef, changes: { entityType: 'Source', data: { excerpt: '现在倾向把钥匙留下，但结尾还没确认。' } } }] }, ctx);
db.close();
const server = bootstrap({ databasePath, migrationsDirectory, ontologyPath, configPath, instanceId: 'reader-preview', webDirectory: resolve('apps/web/dist'), credentials: [{ token, context: ctx }] });
const address = await server.listen({ host: '127.0.0.1', port: 0 });
const response = await fetch(address + '/api/session/bootstrap', { method: 'POST', headers: { authorization: `Bearer ${token}` } });
const login = await response.json() as { code: string };
await mkdir('.narrativeos/reader-probe', { recursive: true, mode: 0o700 });
await writeFile('.narrativeos/reader-probe/runtime.json', JSON.stringify({ address, token, project, empty, sourceRef, sceneRef }), { mode: 0o600 });
console.log(address + '/#bootstrap=' + login.code);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void server.close().then(() => rm(directory, { recursive: true, force: true })); });
