import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { ChangesCommitInput, EntityPayload } from '@narrativeos/contracts/changes';
import { ScriptOutlineOutputSchema } from '@narrativeos/contracts/script';
import { OntologyUpgradePreviewOutputSchema } from '@narrativeos/contracts/ontology';
import { createCapabilities } from '@narrativeos/core/capabilities';

const oldOntology = loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'));
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json'));
const ctx: ExecutionContext = { clientId: 'episode-protocol-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const reader = { ...ctx, clientId: 'episode-read-test', permissions: ['read'] as const };
const code = (expected: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === expected;
const create = (localRef: string, payload: EntityPayload): ChangesCommitInput['operations'][number] => ({ action: 'entity_create', localRef, payload });
function fixture(t: { after(fn: () => void): void }, legacy = false) {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-episodes-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, ontology: legacy ? oldOntology : ontology });
  const project = app.projectCreate({ name: '分集验收', idempotencyKey: 'project' }, ctx);
  const scopeRef = project.scope.scopeRef;
  const read = () => app.contentRead({ scopeRef }, ctx);
  const input = (operations: ChangesCommitInput['operations']): ChangesCommitInput => ({ scopeRef, expectedRevision: read().revision,
    operations, summary: '保存已明确分集', idempotencyKey: system.newRef('op') });
  return { app, project, db, options, scopeRef, read, input };
}
async function seed(f: ReturnType<typeof fixture>) {
  const result = await f.app.changesCommit(f.input([
    create('new:episode2', { entityType: 'Episode', data: { number: 2, title: '回家', synopsis: '外部客户端已保存的概要。' } }),
    create('new:episode1', { entityType: 'Episode', data: { number: 1, title: '出门' } }),
    create('new:person', { entityType: 'Character', data: { name: '叶舟' } }),
    create('new:scene2', { entityType: 'Scene', data: { title: '第二场', episodeRef: 'new:episode1', orderInEpisode: 2, body: '父亲关掉最后一盏灯。' } }),
    create('new:scene1', { entityType: 'Scene', data: { title: '第一场', episodeRef: 'new:episode1', orderInEpisode: 1,
      blocks: [{ blockRef: 'new:line', kind: 'dialogue', text: '钥匙带了吗？', speakerRef: 'new:person' }] } }),
    create('new:unsorted', { entityType: 'Scene', data: { title: '尚未排序', episodeRef: 'new:episode1' } }),
    create('new:unassigned', { entityType: 'Scene', data: { title: '未分集', body: '下雨了。' } }),
  ]), ctx);
  return { result, ref: (name: string) => result.created.find(row => row.localRef === 'new:' + name)!.ref };
}
test('旧作品显式采用已安装本体，升级幂等且不改正文、旧快照或调用语义模型', async t => {
  const f = fixture(t, true);
  await f.app.changesCommit(f.input([create('new:scene', { entityType: 'Scene', data: { title: '旧稿', body: '门仍开着。' } })]), ctx);
  const before = f.read();
  const app = createApplication({ persistence: f.db, system, ontology, decisionProvider: {
    identity: 'must-not-call', async evaluate() { throw new Error('Additive upgrade must not invoke a model.'); },
  } });
  const preview = app.ontologyUpgradePreview({ scopeRef: f.scopeRef, expectedRevision: before.revision }, reader);
  assert.ok(Value.Check(OntologyUpgradePreviewOutputSchema, preview));
  assert.equal(preview.canUpgrade, true); assert.deepEqual(preview.addedEntities, ['Episode']);
  assert.deepEqual(f.read(), before);
  await assert.rejects(app.changesCommit(f.input([create('new:episode', { entityType: 'Episode', data: { number: 1, title: '不能暗中升级' } })]), ctx), code('INVALID_INPUT'));
  const request = f.input([{ action: 'ontology_upgrade', namespace: ontology.namespace, version: '0.2.0' }]);
  const upgraded = await app.changesCommit(request, ctx);
  assert.deepEqual(await app.changesCommit(request, ctx), { ...upgraded, replayed: true });
  const current = app.contentRead({ scopeRef: f.scopeRef }, reader);
  assert.equal(current.ontology.version, '0.2.0'); assert.deepEqual(current.entities, before.entities); assert.deepEqual(current.claims, before.claims);
  assert.deepEqual(app.contentRead({ scopeRef: f.scopeRef, revision: before.revision }, reader), before);
  await assert.rejects(app.changesCommit({ ...request, idempotencyKey: 'stale-upgrade' }, ctx), code('REVISION_CONFLICT'));
  await assert.rejects(app.changesCommit({ ...request, expectedRevision: upgraded.revision, idempotencyKey: 'duplicate-upgrade' }, ctx), code('INVALID_INPUT'));
  await assert.rejects(app.changesCommit({ ...request, expectedRevision: upgraded.revision, idempotencyKey: 'readonly' }, reader), code('FORBIDDEN'));
  const limited = { ...reader, allowedProjectRefs: ['other-project'] };
  assert.throws(() => app.ontologyUpgradePreview({ scopeRef: f.scopeRef, expectedRevision: upgraded.revision }, limited), code('FORBIDDEN'));
});
test('分集目录和场次按播放顺序分页，正文与人物关联筛选共用同版本图谱', async t => {
  const f = fixture(t); const { ref, result } = await seed(f);
  const outline = f.app.scriptOutlineRead({ scopeRef: f.scopeRef, limit: 1 }, reader);
  assert.ok(Value.Check(ScriptOutlineOutputSchema, outline));
  assert.equal(outline.total, 2); assert.equal(outline.unassignedSceneCount, 1);
  assert.equal(outline.episodes[0]!.episodeRef, ref('episode1'));
  assert.equal(outline.episodes[0]!.sceneCount, 3); assert.equal(outline.episodes[0]!.orderedSceneCount, 2);
  const second = f.app.scriptOutlineRead({ scopeRef: f.scopeRef, revision: outline.revision, after: outline.nextCursor! }, reader);
  assert.equal(second.episodes[0]!.number, 2); assert.equal(second.episodes[0]!.synopsis, '外部客户端已保存的概要。');
  const firstScene = f.app.contentRead({ scopeRef: f.scopeRef, episodeRef: ref('episode1'), limit: 1 }, reader);
  assert.equal(firstScene.entities[0]!.entityRef, ref('scene1'));
  assert.equal(firstScene.references.find(row => row.entityRef === ref('episode1'))!.title, '出门');
  const rest = f.app.contentRead({ scopeRef: f.scopeRef, episodeRef: ref('episode1'), revision: firstScene.revision, after: firstScene.nextCursor! }, reader);
  assert.deepEqual(rest.entities.map(row => row.entityRef), [ref('scene2'), ref('unsorted')]);
  assert.equal(f.app.contentRead({ scopeRef: f.scopeRef, episodeRef: null }, reader).entities[0]!.entityRef, ref('unassigned'));
  assert.equal(f.app.contentRead({ scopeRef: f.scopeRef, entityTypes: ['Scene'], query: '钥匙带了吗' }, reader).entities[0]!.entityRef, ref('scene1'));
  assert.deepEqual(f.app.contentRead({ scopeRef: f.scopeRef, relatedToRef: ref('person'), entityTypes: ['Scene'] }, reader).entities.map(row => row.entityRef), [ref('scene1')]);
  const claims = f.app.graphRead({ scopeRef: f.scopeRef, entityRef: ref('episode1') }, reader).claims;
  assert.equal(claims.filter(row => row.claim.predicate === 'belongs_to_episode').length, 3);
  assert.equal(f.app.impactAssess({ scopeRef: f.scopeRef, entityRef: ref('episode1') }, reader).affected.length, 3);
  assert.equal(firstScene.revision, result.revision);
});
test('错误集数、场次顺序、跨项目引用和分页组合原子拒绝，交换顺序与清除归属可明确提交', async t => {
  const f = fixture(t); const { ref } = await seed(f); const before = f.read();
  const change = (entityRef: string, data: { episodeRef?: string | null; orderInEpisode?: number | null }): ChangesCommitInput['operations'][number] => ({ action: 'entity_update', entityRef, changes: { entityType: 'Scene', data } });
  for (const operations of [
    [create('new:duplicate', { entityType: 'Episode', data: { number: 1, title: '重复集数' } })],
    [change(ref('scene1'), { orderInEpisode: 2 })],
    [change(ref('scene1'), { episodeRef: ref('person') })],
    [change(ref('scene1'), { episodeRef: 'foreign-episode' })],
    [change(ref('unassigned'), { orderInEpisode: 1 })],
    [change(ref('scene1'), { episodeRef: null })],
    [{ action: 'claim_replace' as const, claimRef: before.claims.find(row => row.claim.predicate === 'belongs_to_episode')!.claimRef,
      claim: before.claims.find(row => row.claim.predicate === 'belongs_to_episode')!.claim }],
  ]) { await assert.rejects(f.app.changesCommit(f.input(operations), ctx), code('INVALID_INPUT')); assert.deepEqual(f.read(), before); }
  assert.throws(() => f.app.contentRead({ scopeRef: f.scopeRef, episodeRef: ref('episode1'), after: ref('scene1') }, reader), code('INVALID_INPUT'));
  assert.throws(() => f.app.contentRead({ scopeRef: f.scopeRef, entityRef: ref('scene1'), query: '钥匙' }, reader), code('INVALID_INPUT'));
  assert.throws(() => f.app.scriptOutlineRead({ scopeRef: f.scopeRef, after: ref('episode1') }, reader), code('INVALID_INPUT'));
  await f.app.changesCommit(f.input([change(ref('scene1'), { orderInEpisode: 2 }), change(ref('scene2'), { orderInEpisode: 1 })]), ctx);
  assert.deepEqual(f.app.contentRead({ scopeRef: f.scopeRef, episodeRef: ref('episode1') }, reader).entities.map(row => row.entityRef), [ref('scene2'), ref('scene1'), ref('unsorted')]);
  await f.app.changesCommit(f.input([change(ref('scene1'), { episodeRef: null, orderInEpisode: null })]), ctx);
  assert.equal(f.app.scriptOutlineRead({ scopeRef: f.scopeRef }, reader).unassignedSceneCount, 2);
  assert.ok(!f.app.graphRead({ scopeRef: f.scopeRef, entityRef: ref('episode1') }, reader).claims.some(row => row.claim.subjectRef === ref('scene1')));
  assert.deepEqual(f.app.contentRead({ scopeRef: f.scopeRef, revision: before.revision }, reader), before);
});
test('重开数据库保留分集，历史分页不混入新版；恢复旧本体正文沿用已升级本体且旧稿不变', async t => {
  const f = fixture(t, true);
  const old = f.read();
  const app = createApplication({ persistence: f.db, system, ontology });
  await app.changesCommit(f.input([{ action: 'ontology_upgrade', namespace: ontology.namespace, version: '0.2.0' }]), ctx);
  const { ref } = await seed({ ...f, app });
  const page = app.scriptOutlineRead({ scopeRef: f.scopeRef, limit: 1 }, reader);
  await app.changesCommit(f.input([
    { action: 'entity_update', entityRef: ref('episode1'), changes: { entityType: 'Episode', data: { number: 3, title: '新版标题' } } },
  ]), ctx);
  const reopened = createSqlitePersistence(f.options);
  try {
    const resumed = createApplication({ persistence: reopened, system, ontology });
    assert.equal(resumed.scriptOutlineRead({ scopeRef: f.scopeRef }, reader).episodes[1]!.title, '新版标题');
    assert.equal(resumed.scriptOutlineRead({ scopeRef: f.scopeRef, revision: page.revision, after: page.nextCursor! }, reader).episodes[0]!.number, 2);
    await resumed.changesCommit(f.input([{ action: 'restore_revision', revision: old.revision }]), ctx);
    assert.equal(resumed.contentRead({ scopeRef: f.scopeRef }, reader).ontology.version, '0.2.0');
    assert.equal(resumed.scriptOutlineRead({ scopeRef: f.scopeRef }, reader).total, 0);
    assert.deepEqual(resumed.contentRead({ scopeRef: f.scopeRef, revision: old.revision }, reader), old);
  } finally { reopened.close(); }
});
test('新读取能力有显式契约和只读权限，能力层拒绝额外参数与越权项目', async t => {
  const f = fixture(t); const { ref } = await seed(f);
  const capabilities = createCapabilities(f.app);
  const outline = capabilities.find(row => row.name === 'script_outline_read')!;
  assert.equal(outline.readOnly, true); assert.equal(outline.permission, 'read');
  assert.ok(Value.Check(ScriptOutlineOutputSchema, await outline.invoke({ scopeRef: f.scopeRef }, reader)));
  await assert.rejects(outline.invoke({ scopeRef: f.scopeRef, generateSummary: true }, reader), code('INVALID_INPUT'));
  await assert.rejects(outline.invoke({ scopeRef: f.scopeRef }, { ...reader, allowedProjectRefs: ['other'] }), code('FORBIDDEN'));
  assert.throws(() => f.app.contentRead({ scopeRef: f.scopeRef, episodeRef: ref('episode1') }, { ...reader, allowedProjectRefs: ['other'] }), code('FORBIDDEN'));
});
