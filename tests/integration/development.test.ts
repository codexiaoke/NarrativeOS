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
import { ChangesCommitInputSchema, type ChangesCommitInput, type EntityPayload } from '@narrativeos/contracts/changes';
const ctx: ExecutionContext = { clientId: 'development-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const create = (name: string, payload: EntityPayload): ChangesCommitInput['operations'][number] => ({ action: 'entity_create', localRef: 'new:' + name, payload });
function fixture(t: { after(fn: () => void): void }) {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-development-'));
  const db = createSqlitePersistence({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')) });
  const project = app.projectCreate({ name: '隔离改编验收', idempotencyKey: 'create' }, ctx); const scopeRef = project.scope.scopeRef;
  const read = () => app.contentRead({ scopeRef }, ctx);
  const input = (operations: ChangesCommitInput['operations']): ChangesCommitInput => ({ scopeRef, expectedRevision: read().revision, idempotencyKey: system.newRef('op'), summary: '记录改编与研发', operations });
  return { app, scopeRef, project, read, input };
}
async function seed(f: ReturnType<typeof fixture>) {
  const input = f.input([
    create('text', { entityType: 'Source', data: { title: '原小说第一章片段', kind: 'document', locator: '第一章，第1段', excerpt: '她以为师父已经死了。门开了，师父还活着。' } }),
    create('scene', { entityType: 'Scene', data: { title: '师父归来', body: '她抱着牌位。门开，师父伸手取走牌位。' } }),
    create('adapt', { entityType: 'AdaptationPlan', data: { title: '首章改编', medium: '动画短剧', scope: '只读过第一章片段', sourceRefs: ['new:text'], changes: '把内心判断变成抱牌位的行动。', mappings: [{ sourceRef: 'new:text', targetRefs: ['new:scene'], approach: '保留师父生死反差，改写外显动作。' }] } }),
    create('idea_a', { entityType: 'DevelopmentProposal', data: { title: '师父装死', status: 'proposed', description: '以为是追杀，实际是在躲债。', consequences: '师徒要共同面对债主。', contextRefs: ['new:adapt'], resultRefs: ['new:scene'] } }),
    create('idea_b', { entityType: 'DevelopmentProposal', data: { title: '假师父', status: 'rejected', description: '来人其实是冒牌者。' } }),
  ]);
  assert.ok(Value.Check(ChangesCommitInputSchema, input));
  const saved = await f.app.changesCommit(input, ctx);
  assert.deepEqual(await f.app.changesCommit(input, ctx), { ...saved, replayed: true });
  return (name: string) => saved.created.find(row => row.localRef === 'new:' + name)!.ref;
}
test('改编原文、对应场次、研发候选原子保存，保持出处与独立状态', async t => {
  const f = fixture(t); const ref = await seed(f);
  const plans = f.app.contentRead({ scopeRef: f.scopeRef, entityTypes: ['AdaptationPlan', 'DevelopmentProposal'], limit: 1 }, ctx);
  assert.equal(plans.total, 3); assert.ok(plans.nextCursor);
  const graph = f.app.graphRead({ scopeRef: f.scopeRef, entityRef: ref('scene') }, ctx);
  assert.ok(graph.claims.some(row => row.claim.predicate === 'adapted_into'));
  assert.ok(graph.claims.some(row => row.claim.predicate === 'developed_into'));
  assert.ok(graph.claims.some(row => row.claim.subjectRef === ref('scene') && row.claim.object.kind === 'reference' && row.claim.object.entityRef === ref('adapt') && row.claim.predicate === 'depends_on'));
  const proposal = f.app.contentRead({ scopeRef: f.scopeRef, entityRef: ref('idea_a') }, ctx).entities[0]!;
  assert.ok(proposal.payload.entityType === 'DevelopmentProposal'); assert.equal(proposal.payload.data.status, 'proposed');
  const before = f.app.contentRead({ scopeRef: f.scopeRef, entityRef: ref('scene') }, ctx).entities[0]!.payload;
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: ref('idea_a'), changes: { entityType: 'DevelopmentProposal', data: { status: 'adopted' } } }]), ctx);
  assert.deepEqual(f.app.contentRead({ scopeRef: f.scopeRef, entityRef: ref('scene') }, ctx).entities[0]!.payload, before);
  await f.app.changesCommit(f.input([create('draft', { entityType: 'AdaptationPlan', data: { title: '后半部尚未阅读' } })]), ctx);
});
test('原文变化保留旧出处、标记方案复核，影响沿改编与研发关联传播到剧本', async t => {
  const f = fixture(t); const ref = await seed(f); const original = f.read();
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: ref('text'), changes: { entityType: 'Source', data: { excerpt: '师父确实死了，回来的是兄弟。' } } }]), ctx);
  assert.ok(f.read().reviewRefs.includes(ref('adapt')));
  const affected = f.app.impactAssess({ scopeRef: f.scopeRef, entityRef: ref('text') }, ctx).affected.map(row => row.entityRef);
  for (const name of ['adapt', 'idea_a', 'scene']) assert.ok(affected.includes(ref(name)));
  const old = f.app.contentRead({ scopeRef: f.scopeRef, revision: original.revision, entityRef: ref('text') }, ctx).entities[0]!;
  assert.ok(old.payload.entityType === 'Source'); assert.equal(old.payload.data.excerpt, '她以为师父已经死了。门开了，师父还活着。');
  const plan = f.app.contentRead({ scopeRef: f.scopeRef, entityRef: ref('adapt') }, ctx).entities[0]!;
  assert.equal(plan.contextVersions!.find(row => row.entityRef === ref('text'))!.recordRevision, old.recordRevision);
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: ref('adapt'), changes: { entityType: 'AdaptationPlan', data: { mappings: [] } } }]), ctx);
  assert.ok(!f.app.graphRead({ scopeRef: f.scopeRef, entityRef: ref('scene') }, ctx).claims.some(row => row.origin?.kind === 'entity_structure' && row.origin.entityRef === ref('adapt')));
});
test('错类型、跨作品原文、导入文本冒充用户原话和越权都整笔拒绝', async t => {
  const f = fixture(t); const ref = await seed(f); const before = f.read();
  const other = f.app.projectCreate({ name: '另一作品', idempotencyKey: 'other' }, ctx);
  const bad = [
    create('bad', { entityType: 'AdaptationPlan', data: { title: '错出处', sourceRefs: [ref('scene')] } }),
    create('bad', { entityType: 'AdaptationPlan', data: { title: '错结果', mappings: [{ sourceRef: ref('text'), targetRefs: [ref('idea_a')] }] } }),
    create('bad', { entityType: 'UserDecision', data: { title: '冒充同意', text: '采用假师父。', sourceRef: ref('text') } }),
  ];
  for (const operation of bad) {
    await assert.rejects(f.app.changesCommit(f.input([operation]), ctx), e => e instanceof BusinessError && e.detail.code === 'INVALID_INPUT');
    assert.deepEqual(f.read(), before);
  }
  await assert.rejects(f.app.changesCommit({ ...f.input([create('cross', { entityType: 'AdaptationPlan', data: { title: '跨作品', sourceRefs: [ref('text')] } })]), scopeRef: other.scope.scopeRef, expectedRevision: other.scope.revision }, ctx));
  await assert.rejects(f.app.changesCommit(f.input([create('locked', { entityType: 'DevelopmentProposal', data: { title: '越权' } })]), { ...ctx, permissions: ['read'] }), e => e instanceof BusinessError && e.detail.code === 'FORBIDDEN');
  assert.deepEqual(f.read(), before);
});
