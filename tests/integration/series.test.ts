import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createCapabilities } from '@narrativeos/core/capabilities';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { ChangesCommitInput, EntityPayload } from '@narrativeos/contracts/changes';
import { SeriesContextOutputSchema } from '@narrativeos/contracts/series/read';
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.3.0/manifest.json'));
const ctx: ExecutionContext = { clientId: 'serial-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const create = (name: string, payload: EntityPayload): ChangesCommitInput['operations'][number] => ({ action: 'entity_create', localRef: 'new:' + name, payload });
const code = (expected: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === expected;
function fixture(t: { after(fn: () => void): void }, version = '0.3.0') {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-series-'));
  const db = createSqlitePersistence({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve(`ontologies/filmmaking/versions/${version}/manifest.json`)) });
  const project = app.projectCreate({ name: '连续剧', idempotencyKey: 'create' }, ctx); const scopeRef = project.scope.scopeRef;
  const read = () => app.contentRead({ scopeRef }, ctx);
  const input = (operations: ChangesCommitInput['operations']): ChangesCommitInput => ({ scopeRef, expectedRevision: read().revision, idempotencyKey: system.newRef('op'), summary: '系列创作', operations });
  return { app, db, scopeRef, project, read, input };
}
async function seed(f: ReturnType<typeof fixture>) {
  const result = await f.app.changesCommit(f.input([
    create('source', { entityType: 'Source', data: { title: '外部 LLM 提案', kind: 'inference', excerpt: '人物不知身世；第二集只揭示信物。' } }),
    create('hero', { entityType: 'Character', data: { name: '小满' } }),
    create('bible', { entityType: 'IPBible', data: { title: '宗门系列', worldRules: '一句话改变物体行动。', canonRefs: ['new:hero'], sourceRefs: ['new:source'] } }),
    create('season1', { entityType: 'Season', data: { title: '宗门', number: 1, ipBibleRef: 'new:bible', progression: '身份逐步揭示。' } }),
    create('season2', { entityType: 'Season', data: { title: '仙界', number: 2, ipBibleRef: 'new:bible' } }),
    create('ep1', { entityType: 'Episode', data: { title: '吃饭', number: 1, seasonRef: 'new:season1', change: '敌人跪下。' } }),
    create('ep2', { entityType: 'Episode', data: { title: '信物', number: 2, seasonRef: 'new:season1' } }),
    create('sequel', { entityType: 'Episode', data: { title: '上仙界', number: 1, seasonRef: 'new:season2' } }),
    create('state1', { entityType: 'CharacterState', data: { title: '初次命令后', characterRef: 'new:hero', episodeRef: 'new:ep1', knowledge: '不知道身世。', sourceRefs: ['new:source'] } }),
    create('state2', { entityType: 'CharacterState', data: { title: '看到信物后', characterRef: 'new:hero', episodeRef: 'new:ep2', previousStateRef: 'new:state1', knowledge: '只知道自己与老祖有关。' } }),
    create('thread', { entityType: 'StoryThread', data: { title: '为何叫祖宗', kind: 'mystery', status: 'active', characterRefs: ['new:hero'], ipBibleRef: 'new:bible', milestones: [
      { phase: 'plant', episodeRef: 'new:ep1', description: '老祖跪下。' }, { phase: 'reveal', episodeRef: 'new:ep2', description: '亮出信物；真正身份未兑现。' },
    ] } }),
  ]), ctx);
  return (name: string) => result.created.find(row => row.localRef === 'new:' + name)!.ref;
}
test('系列引用原子保存、接入知识图谱，人物状态与兑现不会被软件补写', async t => {
  const f = fixture(t); const ref = await seed(f);
  assert.equal(f.app.scriptOutlineRead({ scopeRef: f.scopeRef, seasonRef: ref('season2') }, ctx).episodes[0]!.number, 1);
  const result = f.app.seriesContextRead({ scopeRef: f.scopeRef, focusRef: ref('ep1') }, ctx);
  assert.ok(Value.Check(SeriesContextOutputSchema, result));
  assert.ok(result.entities.some(row => row.entityRef === ref('bible')));
  assert.ok(result.entities.some(row => row.entityRef === ref('state1')));
  assert.ok(!result.entities.some(row => row.entityRef === ref('state2')));
  assert.ok(!result.entities.some(row => row.entityRef === ref('sequel')));
  assert.equal(result.entities.find(row => row.entityRef === ref('thread'))!.payload.entityType, 'StoryThread');
  const state = f.app.contentRead({ scopeRef: f.scopeRef, entityRef: ref('state1') }, ctx).entities[0]!;
  assert.ok(state.payload.entityType === 'CharacterState'); assert.equal(state.payload.data.knowledge, '不知道身世。'); assert.equal(state.payload.data.goals, undefined);
  const predicates = f.app.graphRead({ scopeRef: f.scopeRef, entityRef: ref('state1') }, ctx).claims.map(row => row.claim.predicate);
  assert.ok(predicates.includes('state_of')); assert.ok(predicates.includes('state_in_episode')); assert.ok(predicates.includes('continues_state'));
  const request = f.input([create('draft', { entityType: 'Season', data: { number: 3, title: '待定' } })]);
  const saved = await f.app.changesCommit(request, ctx); assert.deepEqual(await f.app.changesCommit(request, ctx), { ...saved, replayed: true });
});
test('人物定义和来源修改产生复核、沿依赖传播；旧上下文分页固定版本', async t => {
  const f = fixture(t); const ref = await seed(f);
  const page = f.app.seriesContextRead({ scopeRef: f.scopeRef, focusRef: ref('ep2'), limit: 1 }, ctx);
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: ref('hero'), changes: { entityType: 'Character', data: { description: '改变了初始身份。' } } }]), ctx);
  const current = f.app.seriesContextRead({ scopeRef: f.scopeRef }, ctx);
  assert.ok(current.reviewRefs.includes(ref('state1'))); assert.ok(current.reviewRefs.includes(ref('bible')));
  assert.ok(f.app.impactAssess({ scopeRef: f.scopeRef, entityRef: ref('hero') }, ctx).affected.some(row => row.entityRef === ref('state2')));
  const seen = [...page.entities]; let cursor = page.nextCursor;
  while (cursor) { const next = f.app.seriesContextRead({ scopeRef: f.scopeRef, revision: page.revision, focusRef: ref('ep2'), after: cursor, limit: 1 }, ctx); seen.push(...next.entities); cursor = next.nextCursor; }
  const old = seen.find(row => row.entityRef === ref('hero'))!; assert.ok(old.payload.entityType === 'Character'); assert.equal(old.payload.data.description, undefined);
  assert.throws(() => f.app.seriesContextRead({ scopeRef: f.scopeRef, after: page.entities[0]!.entityRef }, ctx), code('INVALID_INPUT'));
});
test('错误引用、状态循环、错误季度集数和跨集场次引用均整笔拒绝；草稿不需要固定剧情槽位', async t => {
  const f = fixture(t); const ref = await seed(f); const before = f.read();
  const bad: ChangesCommitInput['operations'][] = [
    [create('bad', { entityType: 'CharacterState', data: { title: '错人物', characterRef: ref('ep1') } })],
    [{ action: 'entity_update', entityRef: ref('state1'), changes: { entityType: 'CharacterState', data: { previousStateRef: ref('state2') } } }],
    [create('bad', { entityType: 'Episode', data: { title: '重复', number: 1, seasonRef: ref('season1') } })],
    [create('bad', { entityType: 'Season', data: { title: '重复', number: 1, ipBibleRef: ref('bible') } })],
    [create('scene', { entityType: 'Scene', data: { title: '场次', episodeRef: ref('ep1') } }), create('bad', { entityType: 'StoryThread', data: { title: '跨集错误', kind: 'promise', status: 'planned', milestones: [{ phase: 'plant', episodeRef: ref('ep2'), sceneRef: 'new:scene', description: '错误定位' }] } })],
  ];
  for (const operations of bad) { await assert.rejects(f.app.changesCommit(f.input(operations), ctx), code('INVALID_INPUT')); assert.deepEqual(f.read(), before); }
  await f.app.changesCommit(f.input([create('open', { entityType: 'StoryThread', data: { title: '还没想好', kind: 'conflict', status: 'planned' } })]), ctx);
});
test('旧本体可显式升级至系列本体，历史不变且恢复不会降版本', async t => {
  for (const version of ['0.1.0', '0.2.0']) {
    const f = fixture(t, version);
    const saved = await f.app.changesCommit(f.input([create('scene', { entityType: 'Scene', data: { title: '旧场次', body: '她抬头。' } })]), ctx);
    const old = f.read(); const app = createApplication({ persistence: f.db, system, ontology });
    assert.equal(app.ontologyUpgradePreview({ scopeRef: f.scopeRef, expectedRevision: old.revision }, ctx).canUpgrade, true);
    await assert.rejects(app.changesCommit(f.input([create('new', { entityType: 'IPBible', data: { title: '不能隐式升级' } })]), ctx), code('INVALID_INPUT'));
    await app.changesCommit(f.input([{ action: 'ontology_upgrade', namespace: ontology.namespace, version: '0.3.0' }]), ctx);
    assert.deepEqual(app.contentRead({ scopeRef: f.scopeRef, revision: saved.revision }, ctx), old);
    await app.changesCommit(f.input([create('bible', { entityType: 'IPBible', data: { title: '新设定' } })]), ctx);
    await app.changesCommit(f.input([{ action: 'restore_revision', revision: saved.revision }]), ctx);
    const restored = app.contentRead({ scopeRef: f.scopeRef }, ctx); assert.equal(restored.ontology.version, '0.3.0'); assert.deepEqual(restored.entities.map(row => row.payload), old.entities.map(row => row.payload));
  }
});
test('续作引用固定 IP 版本，权限不能借共享链接扩大，HTTP/MCP 共用显式能力', async t => {
  const f = fixture(t); const ref = await seed(f); const sourceRevision = f.read().revision;
  const other = f.app.projectCreate({ name: '外传', idempotencyKey: 'sequel-project' }, ctx);
  const target = { scopeRef: other.scope.scopeRef, expectedRevision: other.scope.revision, idempotencyKey: 'link', summary: '引用原作设定', operations: [create('shared', { entityType: 'IPBible', data: { title: '外传设定', sharedBible: { scopeRef: f.scopeRef, revision: sourceRevision, entityRef: ref('bible') } } })] };
  const limited = { ...ctx, allowedProjectRefs: [other.project.projectRef] };
  await assert.rejects(f.app.changesCommit(target, limited), code('FORBIDDEN'));
  assert.equal(f.app.contentRead({ scopeRef: other.scope.scopeRef }, ctx).total, 0);
  await f.app.changesCommit(target, ctx);
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: ref('bible'), changes: { entityType: 'IPBible', data: { worldRules: '新版世界设定。' } } }]), ctx);
  const pinned = f.app.seriesContextRead({ scopeRef: f.scopeRef, revision: sourceRevision, focusRef: ref('bible') }, ctx).entities.find(row => row.entityRef === ref('bible'))!;
  assert.ok(pinned.payload.entityType === 'IPBible'); assert.equal(pinned.payload.data.worldRules, '一句话改变物体行动。');
  const capability = createCapabilities(f.app).find(row => row.name === 'series_context_read')!;
  assert.equal(capability.path, '/api/series/context'); assert.equal(capability.readOnly, true);
  assert.ok(Value.Check(SeriesContextOutputSchema, await capability.invoke({ scopeRef: f.scopeRef }, ctx)));
  await assert.rejects(capability.invoke({ scopeRef: f.scopeRef, autoContinue: true }, ctx), code('INVALID_INPUT'));
  await assert.rejects(capability.invoke({ scopeRef: f.scopeRef }, limited), code('FORBIDDEN'));
});

test('补充正文上下文读取明确角色、地点与用户决定原话，不推断额外故事', async t => {
  const f = fixture(t); const ref = await seed(f);
  const result = await f.app.changesCommit(f.input([
    create('user', { entityType: 'Source', data: { title: '用户要求', kind: 'user', excerpt: '采用已有世界设定。' } }),
    create('decision', { entityType: 'UserDecision', data: { title: '世界方向', text: '采用已有世界设定。', sourceRef: 'new:user' } }),
    create('place', { entityType: 'Location', data: { name: '饭堂' } }),
    create('scene', { entityType: 'Scene', data: { title: '场次', episodeRef: ref('ep1'), locationRef: 'new:place', blocks: [{ blockRef: 'new:line', kind: 'dialogue', speakerRef: ref('hero'), text: '先添饭。' }] } }),
  ]), ctx);
  const get = (name: string) => result.created.find(row => row.localRef === 'new:' + name)!.ref;
  const context = f.app.seriesContextRead({ scopeRef: f.scopeRef, focusRef: ref('ep1'), includeRefs: [get('scene'), get('decision')] }, ctx);
  for (const name of ['scene', 'decision', 'user', 'place']) assert.ok(context.entities.some(row => row.entityRef === get(name)));
  assert.ok(context.entities.some(row => row.entityRef === ref('hero')));
  assert.ok(!context.entities.some(row => row.entityRef === ref('state2')));
});
