import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ChangesCommitInput, ContentReadOutput } from '@narrativeos/contracts/changes';
import type { SceneData, SceneEditOperation } from '@narrativeos/contracts/script';
import { BusinessError } from '@narrativeos/contracts/common';
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'));
// Protocol identities only; these tests do not represent actual client conversations.
const ctx: ExecutionContext = { clientId: 'scene-first-protocol', permissions: ['read', 'write'], allowedProjectRefs: null };
const other = { ...ctx, clientId: 'scene-second-protocol' };
const code = (expected: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === expected;
function fixture(t: { after(fn: () => void): void }) {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-scenes-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, ontology });
  const project = app.projectCreate({ name: '场次结构测试', idempotencyKey: 'project' }, ctx);
  const scopeRef = project.scope.scopeRef;
  const read = () => app.contentRead({ scopeRef }, ctx);
  const input = (operations: ChangesCommitInput['operations']): ChangesCommitInput => ({ scopeRef, expectedRevision: read().revision, operations, summary: '保存场次修改', idempotencyKey: system.newRef('op') });
  return { db, options, app, project, scopeRef, read, input };
}
const operations: ChangesCommitInput['operations'] = [
  { action: 'entity_create', localRef: 'new:father', payload: { entityType: 'Character', data: { name: '陈禾' } } },
  { action: 'entity_create', localRef: 'new:daughter', payload: { entityType: 'Character', data: { name: '陈穗' } } },
  { action: 'entity_create', localRef: 'new:shop', payload: { entityType: 'Location', data: { name: '旧店' } } },
  { action: 'entity_create', localRef: 'new:event', payload: { entityType: 'Event', data: { title: '收起招牌' } } },
  { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: {
    title: '最后一晚', locationRef: 'new:shop', timeLabel: '夜', characterRefs: ['new:father'], eventRefs: ['new:event'], blocks: [
      { blockRef: 'new:action', kind: 'action', text: '陈禾把杯子包起来。', characterRefs: ['new:father'] },
      { blockRef: 'new:line', kind: 'dialogue', speakerRef: 'new:daughter', text: '这个还留？', delivery: '隔着电话' },
      { blockRef: 'new:unknown', kind: 'dialogue', text: '还能用。' },
    ],
  } } },
];
function scene(state: ContentReadOutput): SceneData {
  const payload = state.entities.find(e => e.payload.entityType === 'Scene')!.payload;
  assert.ok(payload.entityType === 'Scene'); return payload.data;
}
async function seed(f: ReturnType<typeof fixture>) {
  const saved = await f.app.changesCommit(f.input(operations), ctx);
  const ref = (name: string) => saved.created.find(r => r.localRef === `new:${name}`)!.ref;
  const edit = (edits: SceneEditOperation['edits']) => f.input([{ action: 'scene_edit', sceneRef: ref('scene'), edits }]);
  return { saved, ref, edit };
}
test('结构化场次保存显式人物、地点和事件引用；重开 SQLite 后另一身份读取同一正文和图谱', async t => {
  const f = fixture(t); const { saved, ref } = await seed(f); const first = f.read();
  assert.equal(saved.created.length, 8);
  assert.equal(scene(first).blocks![1]!.blockRef, ref('line'));
  assert.equal(scene(first).blocks![1]!.kind, 'dialogue');
  assert.equal(first.claims.length, 6);
  assert.ok(first.claims.every(c => c.origin?.kind === 'scene_structure' && c.origin.sceneRef === ref('scene') && c.claim.status === 'draft' && c.decisionRefs.length === 0));
  assert.deepEqual(first.claims.filter(c => c.claim.predicate === 'appears_in').map(c => c.claim.subjectRef), [ref('father')]);
  assert.ok(!JSON.stringify(first).includes('new:'));
  const db = createSqlitePersistence(f.options);
  try {
    const resumed = createApplication({ persistence: db, system, ontology });
    assert.deepEqual(resumed.contentRead({ scopeRef: saved.scopeRef }, other), first);
    assert.deepEqual(resumed.impactAssess({ scopeRef: saved.scopeRef, entityRef: ref('daughter') }, other).affected.map(e => e.entityRef), [ref('scene')]);
  } finally { db.close(); }
});
test('局部改一句对白保留其他段落和关联引用；幂等重放稳定，历史不可变，过期客户端不能覆盖', async t => {
  const f = fixture(t); const { saved, ref, edit } = await seed(f); const initial = f.read();
  const request = edit([{ action: 'update', blockRef: ref('line'), changes: { kind: 'dialogue', text: '这只杯子也要带走？' } }]);
  const changed = await f.app.changesCommit(request, other);
  assert.deepEqual(await f.app.changesCommit(request, other), { ...changed, replayed: true });
  const current = f.read(); const blocks = scene(current).blocks!;
  assert.deepEqual(blocks[0], scene(initial).blocks![0]); assert.deepEqual(blocks[2], scene(initial).blocks![2]);
  assert.equal(blocks[1]!.blockRef, ref('line'));
  assert.ok(blocks[1]!.kind === 'dialogue' && blocks[1]!.speakerRef === ref('daughter'));
  assert.deepEqual(new Set(current.claims.map(c => c.claimRef)), new Set(initial.claims.map(c => c.claimRef)));
  assert.deepEqual(f.app.contentRead({ scopeRef: saved.scopeRef, revision: saved.revision }, ctx), initial);
  await assert.rejects(f.app.changesCommit({ ...request, idempotencyKey: 'stale-client' }, ctx), code('REVISION_CONFLICT'));
  assert.deepEqual(f.read(), current);
});
test('插入、移动、删除和替换按序执行；移除说话人后同步撤销依赖，原关联仍可历史追溯', async t => {
  const f = fixture(t); const { saved, ref, edit } = await seed(f);
  const result = await f.app.changesCommit(edit([
    { action: 'insert', localRef: 'new:pause', afterBlockRef: ref('action'), block: { kind: 'action', text: '电话那头安静下来。' } },
    { action: 'move', blockRef: ref('unknown'), afterBlockRef: null },
    { action: 'move', blockRef: ref('action') },
    { action: 'remove', blockRef: ref('line') },
    { action: 'replace', blockRef: ref('unknown'), block: { kind: 'action', text: '他看了一眼杯沿。' } },
  ]), other);
  const pause = result.created.find(r => r.localRef === 'new:pause')!.ref;
  assert.deepEqual(scene(f.read()).blocks!.map(b => b.blockRef), [ref('unknown'), pause, ref('action')]);
  assert.deepEqual(f.app.impactAssess({ scopeRef: f.scopeRef, entityRef: ref('daughter') }, ctx).affected, []);
  assert.ok(f.app.contentRead({ scopeRef: f.scopeRef, revision: saved.revision }, ctx).claims.some(c => c.claim.object.kind === 'reference' && c.claim.object.entityRef === ref('daughter')));
  await f.app.changesCommit(f.input([{ action: 'entity_replace', entityRef: ref('scene'), payload: { entityType: 'Scene', data: { title: '只保留一个动作', blocks: [{ blockRef: ref('action'), kind: 'action', text: '陈禾转身。' }] } } }]), ctx);
  assert.deepEqual(f.read().claims, []);
});
test('自由文本需要显式转换；未知说话人允许保留，正文不会出现双份', async t => {
  const f = fixture(t);
  const saved = await f.app.changesCommit(f.input([{ action: 'entity_create', localRef: 'new:draft', payload: { entityType: 'Scene', data: { title: '草稿', body: '雨停了。' } } }]), ctx);
  const sceneRef = saved.created[0]!.ref; const before = f.read();
  await assert.rejects(f.app.changesCommit(f.input([{ action: 'scene_edit', sceneRef, edits: [{ action: 'insert', localRef: 'new:first', block: { kind: 'action', text: '门开了。' } }] }]), ctx), code('INVALID_INPUT'));
  await assert.rejects(f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: sceneRef, changes: { entityType: 'Scene', data: { blocks: [] } } }]), ctx), code('INVALID_INPUT'));
  assert.deepEqual(f.read(), before);
  await f.app.changesCommit(f.input([{ action: 'entity_replace', entityRef: sceneRef, payload: { entityType: 'Scene', data: { title: '草稿', blocks: [{ blockRef: 'new:first', kind: 'dialogue', text: '雨停了。' }] } } }]), ctx);
  assert.equal(scene(f.read()).body, undefined); assert.equal(f.read().claims.length, 0);
});
test('错误位置、类型、重复写入、跨场次段落和伪造图谱关联均原子拒绝', async t => {
  const f = fixture(t); const { ref, edit } = await seed(f); const before = f.read();
  const badRequests = [
    edit([{ action: 'update', blockRef: ref('line'), changes: { kind: 'dialogue', text: '不应该保存' } }, { action: 'move', blockRef: ref('line'), afterBlockRef: 'missing' }]),
    edit([{ action: 'move', blockRef: ref('line'), afterBlockRef: ref('line') }]),
    edit([{ action: 'update', blockRef: ref('line'), changes: { kind: 'action', text: '类型错误' } }]),
    edit([{ action: 'update', blockRef: ref('line'), changes: { kind: 'dialogue', speakerRef: ref('shop') } }]),
    f.input([{ action: 'entity_create', localRef: 'new:other', payload: { entityType: 'Scene', data: { title: '另一场', blocks: scene(before).blocks! } } }]),
    f.input([{ action: 'entity_update', entityRef: ref('scene'), changes: { entityType: 'Scene', data: { locationRef: 'foreign-location' } } }]),
    f.input([{ action: 'claim_replace', claimRef: before.claims[0]!.claimRef, claim: before.claims[0]!.claim }]),
    f.input([...edit([{ action: 'remove', blockRef: ref('line') }]).operations, ...edit([{ action: 'remove', blockRef: ref('unknown') }]).operations]),
    edit([{ action: 'insert', localRef: 'new:duplicate', block: { kind: 'action', text: '一' } }, { action: 'insert', localRef: 'new:duplicate', block: { kind: 'action', text: '二' } }]),
  ];
  for (const request of badRequests) {
    await assert.rejects(f.app.changesCommit(request, ctx), code('INVALID_INPUT'));
    assert.deepEqual(f.read(), before);
  }
});
test('局部编辑同样执行场次总长度和段落数量限制，不能靠拆分操作绕过', async t => {
  const f = fixture(t); const { edit } = await seed(f); const before = f.read();
  await assert.rejects(f.app.changesCommit(edit(Array.from({ length: 4 }, (_, i) => ({ action: 'insert', localRef: `new:long_${i}`, block: { kind: 'action', text: '甲'.repeat(8000) } }))), ctx), code('INVALID_INPUT'));
  assert.deepEqual(f.read(), before);
  for (let batch = 0; batch < 3; batch++) await f.app.changesCommit(edit(Array.from({ length: 64 }, (_, i) => ({ action: 'insert', localRef: `new:block_${i}`, block: { kind: 'action', text: '停顿。' } }))), ctx);
  const full = f.read(); assert.equal(scene(full).blocks!.length, 195);
  await assert.rejects(f.app.changesCommit(edit(Array.from({ length: 6 }, (_, i) => ({ action: 'insert', localRef: `new:extra_${i}`, block: { kind: 'action', text: '停顿。' } }))), ctx), code('INVALID_INPUT'));
  assert.deepEqual(f.read(), full);
});
test('分页与单场次阅读带同版本关联名称；人物改名后历史摘要不混入新名字', async t => {
  const f = fixture(t); const { saved, ref } = await seed(f);
  const readScene = () => f.app.contentRead({ scopeRef: f.scopeRef, entityRef: ref('scene') }, other);
  const first = readScene();
  assert.deepEqual(new Set(first.references.map(r => r.title)), new Set(['陈禾', '陈穗', '旧店', '收起招牌', '最后一晚']));
  assert.equal(first.entities.length, 1);
  const graph = f.app.graphRead({ scopeRef: f.scopeRef, entityRef: ref('scene'), limit: 1 }, other);
  assert.ok(graph.references.length > 0);
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: ref('daughter'), changes: { entityType: 'Character', data: { name: '陈小穗' } } }]), ctx);
  assert.equal(readScene().references.find(r => r.entityRef === ref('daughter'))!.title, '陈小穗');
  assert.deepEqual(f.app.contentRead({ scopeRef: f.scopeRef, entityRef: ref('scene'), revision: saved.revision }, other), first);
  assert.ok(f.read().reviewRefs.some(r => first.claims.some(c => c.claimRef === r)));
});
