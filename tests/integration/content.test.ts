import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ChangesCommitInput, ClaimInput, ContentReadOutput } from '@narrativeos/contracts/changes';
import { BusinessError } from '@narrativeos/contracts/common';
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'));
const ctx: ExecutionContext = { clientId: 'codex-protocol-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const other = { ...ctx, clientId: 'workbuddy-protocol-test' };
const errorCode = (code: string) => (e: unknown) => e instanceof BusinessError && e.detail.code === code;
function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-content-'));
  const options = { databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, ontology });
  const project = app.projectCreate({ name: '关店之后', idempotencyKey: 'create' }, ctx);
  const input = (operations: ChangesCommitInput['operations'], idempotencyKey = system.newRef('op')): ChangesCommitInput => ({ scopeRef: project.scope.scopeRef, expectedRevision: app.projectOpen({ projectRef: project.project.projectRef }, ctx).scope.revision, idempotencyKey, summary: '保存本轮已确定方向与未知项', operations });
  const read = () => app.contentRead({ scopeRef: project.scope.scopeRef }, ctx);
  return { app, db, options, project, input, read };
}
const find = (state: ContentReadOutput, type: string) => state.entities.find(e => e.payload.entityType === type)!;
const questionData = (state: ContentReadOutput) => { const payload = find(state, 'OpenQuestion').payload; if (payload.entityType !== 'OpenQuestion') throw new Error('Expected question.'); return payload.data; };
const basic: ChangesCommitInput['operations'] = [
  { action: 'entity_create', localRef: 'new:story', payload: { entityType: 'StoryPlan', data: { title: '关店之后', premise: '父女在最后一晚收拾旧店。' } } },
  { action: 'entity_create', localRef: 'new:father', payload: { entityType: 'Character', data: { name: '陈禾' } } },
  { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '收起招牌' } } },
  { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '父亲最后要不要交出钥匙？', status: 'open' } } },
];
function assertion(subjectRef: string, evidenceRefs: string[], status: ClaimInput['status'] = 'adopted'): ClaimInput {
  return { subjectRef, predicate: 'state', object: { kind: 'text', value: '店铺营业至晚上九点。' }, text: '店铺营业至晚上九点。', perspective: { kind: 'world' }, narrativeScope: {}, status, evidenceRefs };
}
function evidenceOperations(): ChangesCommitInput['operations'] {
  return [
    { action: 'entity_create', localRef: 'new:shop', payload: { entityType: 'Location', data: { name: '巷口店铺' } } },
    { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '店铺营业说明（测试资料）', kind: 'web', excerpt: '巷口店铺营业至晚上九点。', url: 'https://example.org/shop', locator: '营业说明第一段', accessedAt: '2026-09-22T00:00:00Z' } } },
    { action: 'claim_create', localRef: 'new:fact', claim: assertion('new:shop', ['new:source']) },
  ];
}
test('不完整共创草稿原子保存；另一身份与重新打开的数据库接续；历史版本保持不变', async t => {
  const f = fixture(t);
  const request = f.input(basic, 'one-round');
  const saved = await f.app.changesCommit(request, ctx);
  assert.equal(saved.created.length, 4);
  const first = f.read(); assert.equal(first.total, 4);
  assert.equal(find(first, 'Scene').coverage, 'unlinked');
  const scene = find(first, 'Scene');
  const secondDb = createSqlitePersistence(f.options);
  try {
    const resumed = createApplication({ persistence: secondDb, system, ontology });
    assert.deepEqual(resumed.contentRead({ scopeRef: saved.scopeRef }, other), first);
    await resumed.changesCommit({ ...f.input([{ action: 'entity_update', entityRef: scene.entityRef, changes: { entityType: 'Scene', data: { body: '女儿关掉门口的灯。父亲把钥匙留在柜台。' } } }]) }, other);
    assert.deepEqual(f.app.contentRead({ scopeRef: saved.scopeRef, revision: saved.revision }, ctx), first);
    const oldInitial = f.app.contentRead({ scopeRef: saved.scopeRef, revision: f.project.scope.revision }, ctx);
    assert.equal(oldInitial.total, 0);
    assert.deepEqual(await f.app.changesCommit(request, ctx), { ...saved, replayed: true });
    await assert.rejects(f.app.changesCommit({ ...request, summary: '不同内容' }, ctx), errorCode('IDEMPOTENCY_CONFLICT'));
    assert.throws(() => f.app.contentRead({ scopeRef: saved.scopeRef, revision: 'rev-missing' }, ctx), errorCode('NOT_FOUND'));
  } finally { secondDb.close(); }
});
test('无效图谱端点、跨项目引用、同名临时引用和过期修改全部拒绝且不部分写入', async t => {
  const f = fixture(t); const baseline = f.project.scope.revision;
  const foreign = f.app.projectCreate({ name: '另一个作品', idempotencyKey: 'foreign' }, ctx);
  const created = await f.app.changesCommit({ ...f.input([basic[1]!]), scopeRef: foreign.scope.scopeRef, expectedRevision: foreign.scope.revision }, ctx);
  for (const operations of [
    [...basic, { action: 'claim_create', localRef: 'new:bad', claim: assertion(created.created[0]!.ref, [], 'draft') }],
    [basic[0]!, basic[0]!],
    [...basic, { action: 'claim_create', localRef: 'new:bad', claim: { ...assertion('new:story', [], 'draft'), predicate: 'appears_in', object: { kind: 'reference', entityRef: 'new:scene' } } }],
  ] as ChangesCommitInput['operations'][]) {
    await assert.rejects(f.app.changesCommit(f.input(operations), ctx), errorCode('INVALID_INPUT'));
    assert.equal(f.read().revision, baseline); assert.equal(f.read().total, 0);
  }
  await f.app.changesCommit(f.input(basic), ctx);
  await assert.rejects(f.app.changesCommit({ ...f.input([basic[0]!]), expectedRevision: baseline }, other), errorCode('REVISION_CONFLICT'));
  assert.equal(f.read().total, 4);
  assert.throws(() => f.app.contentRead({ scopeRef: f.project.scope.scopeRef }, { ...other, allowedProjectRefs: [] }), errorCode('FORBIDDEN'));
});
test('正文、快照、索引、版本及幂等记录在存储失败时一起回滚', async t => {
  const f = fixture(t);
  const broken = createApplication({ system, ontology, persistence: { ...f.db, transaction(work) { return f.db.transaction(tx => work({ ...tx, operations: { ...tx.operations, save() { throw new Error('injected-after-save'); } } })); } } });
  const request = f.input(basic, 'retry-failure');
  await assert.rejects(broken.changesCommit(request, ctx), /injected-after-save/);
  assert.equal(f.read().total, 0); assert.equal(f.read().revision, f.project.scope.revision);
  assert.equal((await f.app.changesCommit(request, ctx)).replayed, false);
});
test('潜在影响只沿显式依赖反向传播，保留循环边界与深度截断', async t => {
  const f = fixture(t);
  const dependency = (subjectRef: string, objectRef: string, predicate = 'depends_on'): ClaimInput => ({ ...assertion(subjectRef, [], 'draft'), predicate, object: { kind: 'reference', entityRef: objectRef } });
  const saved = await f.app.changesCommit(f.input([...basic,
    { action: 'entity_create', localRef: 'new:daughter', payload: { entityType: 'Character', data: { name: '陈穗' } } },
    { action: 'claim_create', localRef: 'new:dep1', claim: dependency('new:scene', 'new:father') },
    { action: 'claim_create', localRef: 'new:dep2', claim: dependency('new:story', 'new:scene') },
    { action: 'claim_create', localRef: 'new:cycle', claim: dependency('new:father', 'new:story') },
    { action: 'claim_create', localRef: 'new:family', claim: dependency('new:daughter', 'new:father', 'related_to') },
  ]), ctx);
  const ref = (localRef: string) => saved.created.find(e => e.localRef === localRef)!.ref;
  const one = f.app.impactAssess({ scopeRef: saved.scopeRef, entityRef: ref('new:father'), maxDepth: 1 }, ctx);
  assert.deepEqual(one.affected.map(e => e.entityRef), [ref('new:scene')]); assert.equal(one.truncated, true);
  const all = f.app.impactAssess({ scopeRef: saved.scopeRef, entityRef: ref('new:father') }, ctx);
  assert.deepEqual(all.affected.map(e => e.entityRef), [ref('new:scene'), ref('new:story')]); assert.equal(all.truncated, false);
  const page1 = f.app.contentRead({ scopeRef: saved.scopeRef, limit: 2 }, ctx);
  assert.ok(page1.nextCursor);
  const page2 = f.app.contentRead({ scopeRef: saved.scopeRef, revision: page1.revision, after: page1.nextCursor, limit: 2 }, other);
  assert.equal(new Set([...page1.entities, ...page2.entities].map(e => e.entityRef)).size, 4);
});
test('资料影响区分直接证据复核与显式传播，排除拒绝断言并明确截断', async t => {
  const f = fixture(t);
  const saved = await f.app.changesCommit(f.input([...basic,
    { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { kind: 'user', title: '试验资料', excerpt: '店铺晚上九点关门。' } } },
    { action: 'claim_create', localRef: 'new:citation', claim: assertion('new:father', ['new:source'], 'proposed') },
    { action: 'claim_create', localRef: 'new:rejected', claim: assertion('new:father', ['new:source'], 'rejected') },
    { action: 'claim_create', localRef: 'new:unrelated', claim: assertion('new:father', [], 'draft') },
    { action: 'claim_create', localRef: 'new:downstream', claim: { ...assertion('new:scene', [], 'draft'), predicate: 'depends_on', object: { kind: 'reference', entityRef: 'new:father' } } },
  ]), ctx);
  const ref = (localRef: string) => saved.created.find(e => e.localRef === localRef)!.ref;
  const query = { scopeRef: saved.scopeRef, entityRef: ref('new:source') };
  const before = f.read();
  const impact = f.app.impactAssess(query, other);
  assert.deepEqual(impact.evidenceAffected, [{ claimRef: ref('new:citation'), subjectRef: ref('new:father') }]);
  assert.deepEqual(impact.affected, []); // Evidence does not create a path through father to scene.
  assert.equal(impact.evidenceTruncated, false); assert.equal(impact.truncated, false);
  assert.deepEqual(f.read(), before); // This is a preview, not a mutation or semantic judgment.
  const changed = await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: query.entityRef, changes: { entityType: 'Source', data: { excerpt: '店铺晚上八点关门。' } } }]), ctx);
  assert.ok(changed.reviewRefs.includes(ref('new:citation')));
  assert.equal(f.app.impactAssess(query, ctx).revision, changed.revision);
  assert.deepEqual(f.app.impactAssess(query, ctx).evidenceAffected, impact.evidenceAffected);
  for (let batch = 0; batch < 4; batch++) {
    await f.app.changesCommit(f.input(Array.from({ length: 50 }, (_, i) => ({ action: 'claim_create' as const, localRef: `new:citation-${batch}-${i}`, claim: assertion(ref('new:father'), [query.entityRef], 'proposed') }))), ctx);
  }
  const capped = f.app.impactAssess(query, ctx);
  assert.equal(capped.evidenceAffected.length, 200); assert.equal(capped.evidenceTruncated, true);
  assert.equal(capped.truncated, false); assert.deepEqual(capped.affected, []);
  let after: string | undefined; let citations = 0;
  do {
    const page = f.app.graphRead({ scopeRef: saved.scopeRef, entityRef: query.entityRef, revision: capped.revision, ...(after ? { after } : {}) }, ctx);
    citations += page.claims.filter(c => c.claim.status !== 'rejected' && c.claim.evidenceRefs.includes(query.entityRef)).length;
    after = page.nextCursor ?? undefined;
  } while (after);
  assert.equal(citations, 201);
});
test('用户原话、决定、待定问题的引用有类型校验；人物认知可以与世界事实并存', async t => {
  const f = fixture(t);
  const saved = await f.app.changesCommit(f.input([...basic,
    { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '本轮用户原话', kind: 'user', excerpt: '钥匙先留下，但父亲以为女儿不会再回来。' } } },
    { action: 'entity_create', localRef: 'new:choice', payload: { entityType: 'UserDecision', data: { title: '钥匙结尾', text: '把钥匙留在店里。', sourceRef: 'new:words' } } },
    { action: 'claim_create', localRef: 'new:belief', claim: { ...assertion('new:father', ['new:words'], 'draft'), text: '父亲以为女儿不会再回来。', object: { kind: 'text', value: '以为女儿不会再回来' }, perspective: { kind: 'belief', characterRef: 'new:father' }, narrativeScope: { sceneRef: 'new:scene' } } },
    { action: 'claim_create', localRef: 'new:world', claim: { ...assertion('new:father', ['new:words'], 'draft'), text: '父亲把钥匙留在店里。', object: { kind: 'text', value: '把钥匙留在店里' } } },
  ]), ctx);
  const scene = find(f.read(), 'Scene');
  assert.equal(scene.coverage, 'partial');
  assert.equal(find(f.read(), 'Source').coverage, 'partial');
  assert.equal(f.app.contentRead({ scopeRef: saved.scopeRef, entityRef: scene.entityRef }, ctx).claims[0]!.claim.perspective.kind, 'belief');
  const graph1 = f.app.graphRead({ scopeRef: saved.scopeRef, limit: 1 }, ctx);
  assert.ok(graph1.nextCursor);
  const graph2 = f.app.graphRead({ scopeRef: saved.scopeRef, revision: graph1.revision, after: graph1.nextCursor, limit: 1 }, ctx);
  assert.equal(graph2.nextCursor, null);
  assert.deepEqual(new Set([...graph1.claims, ...graph2.claims].map(c => c.claim.perspective.kind)), new Set(['world', 'belief']));
  const question = find(f.read(), 'OpenQuestion');
  const decision = saved.created.find(e => e.localRef === 'new:choice')!.ref;
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: question.entityRef, changes: { entityType: 'OpenQuestion', data: { status: 'resolved', resolution: '钥匙留在店里。', decisionRef: decision } } }]), ctx);
  assert.equal(find(f.read(), 'OpenQuestion').payload.entityType, 'OpenQuestion');
  await assert.rejects(f.app.changesCommit(f.input([{ action: 'entity_create', localRef: 'new:bad', payload: { entityType: 'UserDecision', data: { title: '伪造来源', text: '确定了', sourceRef: decision } } }]), ctx), errorCode('INVALID_INPUT'));
});
test('正文关系摘要截断后仍能分页读完图谱，项目固定自己的本体声明', async t => {
  const f = fixture(t);
  await f.app.changesCommit(f.input([basic[1]!]), ctx);
  const person = find(f.read(), 'Character');
  for (let offset = 0; offset < 205; offset += 50) {
    const count = Math.min(50, 205 - offset);
    await f.app.changesCommit(f.input(Array.from({ length: count }, (_, index) => ({ action: 'claim_create' as const, localRef: `new:fact_${index}`, claim: { ...assertion(person.entityRef, [], 'draft'), text: `待核对断言 ${offset + index}` } }))), ctx);
  }
  const content = f.app.contentRead({ scopeRef: f.project.scope.scopeRef, detail: 'full' }, ctx); assert.equal(content.claimsTruncated, true); assert.equal(content.claims.length, 200);
  const found: string[] = []; let after: string | undefined;
  do {
    const page = f.app.graphRead({ scopeRef: f.project.scope.scopeRef, revision: content.revision, limit: 100, ...(after ? { after } : {}) }, other);
    found.push(...page.claims.map(c => c.claimRef)); after = page.nextCursor ?? undefined;
  } while (after);
  assert.equal(new Set(found).size, 205);
  const changedOntology = structuredClone(ontology);
  changedOntology.predicates.find(p => p.name === 'state')!.description = '新声明尚未迁移';
  const newApp = createApplication({ persistence: f.db, system, ontology: changedOntology });
  assert.deepEqual(newApp.contentRead({ scopeRef: f.project.scope.scopeRef, detail: 'full' }, other).ontology, ontology);
});
test('按稳定引用读取当前对象和当时来源，拒绝跨项目及不存在的引用', async t => {
  const f = fixture(t);
  const created = await f.app.changesCommit(f.input([{ action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '原话', kind: 'user', excerpt: '先保留两个结尾。' } } }]), ctx);
  const entityRef = created.created[0]!.ref;
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef, changes: { entityType: 'Source', data: { excerpt: '最后采用钥匙留在柜台的结尾。' } } }]), ctx);
  const current = f.app.contentRead({ scopeRef: created.scopeRef, entityRef }, other);
  const historical = f.app.contentRead({ scopeRef: created.scopeRef, revision: created.revision, entityRef }, other);
  assert.equal(current.total, 1); assert.equal(current.nextCursor, null);
  assert.ok(current.entities[0]!.payload.entityType === 'Source' && historical.entities[0]!.payload.entityType === 'Source');
  assert.match(current.entities[0]!.payload.data.excerpt, /最后采用/);
  assert.equal(historical.entities[0]!.payload.data.excerpt, '先保留两个结尾。');
  assert.throws(() => f.app.contentRead({ scopeRef: created.scopeRef, entityRef: 'missing' }, ctx), errorCode('NOT_FOUND'));
  assert.throws(() => f.app.contentRead({ scopeRef: created.scopeRef, entityRef, after: entityRef }, ctx), errorCode('INVALID_INPUT'));
  const foreign = f.app.projectCreate({ name: '其他项目', idempotencyKey: 'foreign' }, ctx);
  assert.throws(() => f.app.contentRead({ scopeRef: foreign.scope.scopeRef, entityRef }, ctx), errorCode('NOT_FOUND'));
});

function confirmationOperations(): ChangesCommitInput['operations'] {
  return [
    { action: 'entity_create', localRef: 'new:context', payload: { entityType: 'Source', data: { title: 'AI 提议原文', kind: 'inference', excerpt: '第一种结尾：钥匙交给女儿。第二种结尾：钥匙留在柜台。你选哪种？' } } },
    { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '用户原话', kind: 'user', excerpt: '选第二种，钥匙留在柜台。' } } },
    // Deliberately put the resolution before the decision to check ordering independence.
    { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '钥匙最后怎么处理？', status: 'resolved', resolution: '钥匙留在柜台。', decisionRef: 'new:choice' } } },
    { action: 'entity_create', localRef: 'new:choice', payload: { entityType: 'UserDecision', data: { title: '钥匙结尾', text: '钥匙留在柜台。', sourceRef: 'new:words', contextRefs: ['new:context'] } } },
  ];
}
test('客户端 LLM 决定保存与采用，不因原话措辞或缺少判断服务改写状态', async t => {
  const f = fixture(t);
  const request = f.input(confirmationOperations());
  const saved = await f.app.changesCommit(request, ctx);
  assert.deepEqual(saved.reviewRefs, []);
  assert.equal(questionData(f.read()).status, 'resolved');
  assert.equal(find(f.read(), 'UserDecision').confirmation, undefined);
  assert.equal(find(f.read(), 'UserDecision').pendingReview, undefined);
  assert.equal(find(f.read(), 'UserDecision').contextVersions?.length, 2);
  assert.equal((await f.app.changesCommit(request, ctx)).replayed, true);
  const words = f.read().entities.find(e => e.payload.entityType === 'Source' && e.payload.data.kind === 'user')!;
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: words.entityRef, changes: { entityType: 'Source', data: { excerpt: '这个可以？先这样。' } } }]), ctx);
  const decision = find(f.read(), 'UserDecision'); const question = find(f.read(), 'OpenQuestion');
  assert.ok(f.read().reviewRefs.includes(decision.entityRef)); assert.ok(f.read().reviewRefs.includes(question.entityRef));
  assert.equal(questionData(f.read()).status, 'resolved'); // Version change is context, not a semantic verdict.
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: decision.entityRef, changes: { entityType: 'UserDecision', data: { text: '客户端结合讨论理解为采用第二种。' } } }]), ctx);
  assert.ok(!f.read().reviewRefs.includes(decision.entityRef));
  const old = f.app.contentRead({ scopeRef: saved.scopeRef, revision: saved.revision }, ctx);
  assert.equal(questionData(old).status, 'resolved');
});
test('虚构设定可由客户端采用，矛盾表述留给 LLM 审读；不能注入通过标志', async t => {
  const f = fixture(t);
  const operations = evidenceOperations();
  const source = operations[1]!; assert.ok(source.action === 'entity_create');
  source.payload = { entityType: 'Source', data: { title: '客户端创作提议', kind: 'inference', excerpt: '这是作品中的虚构店铺设定。' } };
  operations.push({ action: 'claim_create', localRef: 'new:other', claim: { ...assertion('new:shop', []), text: '店铺七点已经关闭。', object: { kind: 'text', value: '七点关闭' } } });
  await f.app.changesCommit(f.input(operations), ctx);
  assert.equal(f.read().claims.length, 2); assert.ok(f.read().claims.every(c => c.claim.status === 'adopted' && c.decisionRefs.length === 0));
  await assert.rejects(f.app.changesCommit({ ...f.input([]), operations: [{ ...operations[0]!, passed: true }] } as unknown as ChangesCommitInput, ctx), errorCode('INVALID_INPUT'));
});


test('轻量正文读取限制附带断言，明确遗漏数量并可按同版图谱取回', async t => {
  const f = fixture(t);
  await f.app.changesCommit(f.input(evidenceOperations()), ctx);
  const shop = find(f.read(), 'Location').entityRef, source = find(f.read(), 'Source').entityRef;
  await f.app.changesCommit(f.input(Array.from({ length: 30 }, (_, i) => ({ action: 'claim_create' as const,
    localRef: `new:extra${i}`, claim: { ...assertion(shop, [source]), text: `营业资料第${i}条`, object: { kind: 'text' as const, value: `第${i}条` } } }))), ctx);
  const request = { scopeRef: f.project.scope.scopeRef, entityRef: shop };
  const compact = f.app.contentRead(request, ctx), full = f.app.contentRead({ ...request, detail: 'full' }, ctx);
  assert.equal(compact.claims.length, 10); assert.equal(compact.claimsTotal, 31); assert.equal(compact.claimsTruncated, true);
  assert.deepEqual(compact.entities, full.entities); assert.equal('predicates' in compact.ontology, false);
  const body = f.app.contentRead({ ...request, claimsLimit: 0 }, ctx);
  assert.deepEqual(body.claims, []); assert.equal(body.claimsTotal, 31); assert.equal(body.claimsTruncated, true);
  assert.ok(JSON.stringify(body).length < JSON.stringify(full).length / 10);
  const graph = f.app.graphRead({ ...request, revision: compact.revision }, ctx);
  assert.deepEqual(new Set(graph.claims.map(row => row.claimRef)), new Set(full.claims.map(row => row.claimRef)));
  assert.throws(() => f.app.contentRead({ ...request, claimsLimit: 201 }, ctx), errorCode('INVALID_INPUT'));
  assert.throws(() => f.app.contentRead(request, { ...ctx, allowedProjectRefs: [] }), errorCode('FORBIDDEN'));
});
