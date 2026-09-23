import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { DecisionProvider } from '@narrativeos/core/ports';
import type { ChangesCommitInput, ClaimInput, ContentReadOutput } from '@narrativeos/contracts/changes';
import { BusinessError } from '@narrativeos/contracts/common';
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'));
const ctx: ExecutionContext = { clientId: 'codex-protocol-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const other = { ...ctx, clientId: 'workbuddy-protocol-test' };
const errorCode = (code: string) => (e: unknown) => e instanceof BusinessError && e.detail.code === code;
const supported: DecisionProvider = { identity: 'test-supported', async evaluate() { return { status: 'answered', model: 'deterministic-test-double', answer: { choice: 'supported', probabilities: { supported: 0.98, insufficient: 0.02 }, confidence: 0.98 }, usage: { inputTokens: 1, outputTokens: 1 }, elapsedMs: 1, attempts: 1 }; } };
const confirmed: DecisionProvider = { ...supported, identity: 'test-confirmed', async evaluate(input) {
  const result = await supported.evaluate(input); assert.ok(result.status === 'answered');
  return { ...result, answer: { choice: 'confirmed', probabilities: { confirmed: 0.99, uncertain: 0.01 }, confidence: 0.99 } };
} };
function fixture(t: { after(fn: () => void): void }, provider?: DecisionProvider) {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-content-'));
  const options = { databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, ontology, ...(provider ? { decisionProvider: provider } : {}) });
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
test('Jev 故障只阻塞采用，草稿可存；通过记录由后端生成，结构断言与原文一起送检', async t => {
  const f = fixture(t);
  await assert.rejects(f.app.changesCommit(f.input(evidenceOperations()), ctx), errorCode('DECISION_UNAVAILABLE'));
  assert.equal(f.read().total, 0);
  const operations = evidenceOperations(); const claimOp = operations[2]!;
  assert.ok(claimOp.action === 'claim_create'); claimOp.claim.status = 'proposed';
  await f.app.changesCommit(f.input(operations), ctx);
  const seen: string[] = [];
  const app = createApplication({ persistence: f.db, system, ontology, decisionProvider: { ...supported, async evaluate(input) { seen.push(input.state); return supported.evaluate(input); } } });
  const state = f.read(); const record = state.claims[0]!;
  await app.changesCommit(f.input([{ action: 'claim_replace', claimRef: record.claimRef, claim: { ...record.claim, status: 'adopted' } }]), ctx);
  assert.equal(seen.length, 1);
  const sent = JSON.parse(seen[0]!) as { claim: string; sourceExcerpt: string };
  assert.match(sent.claim, /巷口店铺/); assert.match(sent.claim, /predicateMeaning/); assert.match(sent.sourceExcerpt, /营业至晚上九点/);
  const adopted = f.read().claims[0]!;
  assert.equal(adopted.decisionRefs.length, 1);
  const attachedDecision = app.decisionRead({ scopeRef: f.project.scope.scopeRef, decisionRef: adopted.decisionRefs[0]! }, ctx);
  assert.equal(attachedDecision.record.provider.status, 'answered');
  assert.equal(attachedDecision.isCurrent, true);
  const source = find(f.read(), 'Source');
  const changed = await app.changesCommit(f.input([{ action: 'entity_update', entityRef: source.entityRef, changes: { entityType: 'Source', data: { excerpt: '营业至晚上八点。' } } }]), ctx);
  assert.deepEqual(changed.reviewRefs, [record.claimRef]);
  assert.equal(app.decisionRead({ scopeRef: f.project.scope.scopeRef, decisionRef: adopted.decisionRefs[0]! }, ctx).isCurrent, false);
  assert.equal(f.read().claims[0]!.evidenceVersions.find(e => e.entityRef === source.entityRef)!.recordRevision, source.recordRevision);
});
test('证据矛盾时不采用；客户端不能注入通过标志', async t => {
  const f = fixture(t, { ...supported, async evaluate(input) { const result = await supported.evaluate(input); assert.ok(result.status === 'answered'); return { ...result, answer: { choice: 'contradicted', confidence: 0.99, probabilities: { contradicted: 0.99, supported: 0.01 } } }; } });
  await assert.rejects(f.app.changesCommit(f.input(evidenceOperations()), ctx), errorCode('SEMANTIC_REVIEW_REQUIRED'));
  assert.equal(f.read().total, 0);
  await assert.rejects(f.app.changesCommit({ ...f.input(evidenceOperations()), semanticApproved: true } as ChangesCommitInput, ctx), errorCode('INVALID_INPUT'));
});
test('Jev 请求期间另一个客户端提交后，旧判断不能覆盖新稿', async t => {
  let entered!: () => void; const started = new Promise<void>(resolve => { entered = resolve; });
  let finish!: () => void; const wait = new Promise<void>(resolve => { finish = resolve; });
  const f = fixture(t, { ...supported, async evaluate(input) { entered(); await wait; return supported.evaluate(input); } });
  const pending = f.app.changesCommit(f.input(evidenceOperations()), ctx);
  await started;
  await f.app.changesCommit(f.input(basic), other);
  finish();
  await assert.rejects(pending, errorCode('REVISION_CONFLICT'));
  assert.equal(f.read().total, 4); assert.equal(f.read().claims.length, 0);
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
  const f = fixture(t, confirmed);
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
  const content = f.read(); assert.equal(content.claimsTruncated, true); assert.equal(content.claims.length, 200);
  const found: string[] = []; let after: string | undefined;
  do {
    const page = f.app.graphRead({ scopeRef: f.project.scope.scopeRef, revision: content.revision, limit: 100, ...(after ? { after } : {}) }, other);
    found.push(...page.claims.map(c => c.claimRef)); after = page.nextCursor ?? undefined;
  } while (after);
  assert.equal(new Set(found).size, 205);
  const changedOntology = structuredClone(ontology);
  changedOntology.predicates.find(p => p.name === 'state')!.description = '新声明尚未迁移';
  const newApp = createApplication({ persistence: f.db, system, ontology: changedOntology });
  assert.deepEqual(newApp.contentRead({ scopeRef: f.project.scope.scopeRef }, other).ontology, ontology);
});
test('证据不足即使首选 supported 也不采用，不能借推断来源绕过判断', async t => {
  const f = fixture(t, { ...supported, async evaluate(input) { const result = await supported.evaluate(input); assert.ok(result.status === 'answered'); return { ...result, answer: { choice: 'supported', confidence: 0.49, probabilities: { supported: 0.62, insufficient: 0.38 } } }; } });
  await assert.rejects(f.app.changesCommit(f.input(evidenceOperations()), ctx), errorCode('SEMANTIC_REVIEW_REQUIRED'));
  const operations = evidenceOperations(); const source = operations[1]!;
  assert.ok(source.action === 'entity_create' && source.payload.entityType === 'Source');
  source.payload.data.kind = 'inference';
  await assert.rejects(f.app.changesCommit(f.input(operations), ctx), errorCode('INVALID_INPUT'));
  assert.equal(f.read().total, 0);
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
test('明确限定讨论范围的用户原话由本地规则核对；来源变化使记录失效，改写仍需语义判断', async t => {
  const f = fixture(t);
  const saved = await f.app.changesCommit(f.input([
    { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '用户原话', kind: 'user', excerpt: '这轮只讨论母亲等船。' } } },
    { action: 'entity_create', localRef: 'new:choice', payload: { entityType: 'UserDecision', data: { title: '用户原话', text: '这轮只讨论母亲等船。', sourceRef: 'new:words' } } },
  ]), ctx);
  const choice = find(f.read(), 'UserDecision');
  assert.deepEqual(choice.confirmation, { ruleId: 'literal_discussion_scope@1', evidenceVersions: [{ entityRef: saved.created[0]!.ref, recordRevision: saved.revision }] });
  assert.deepEqual(saved.reviewRefs, []);
  const changed = await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: saved.created[0]!.ref, changes: { entityType: 'Source', data: { excerpt: '这轮只讨论父亲等船。' } } }]), ctx);
  assert.deepEqual(changed.reviewRefs, [choice.entityRef]);
  await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: choice.entityRef, changes: { entityType: 'UserDecision', data: { text: '这轮只讨论父亲等船。' } } }]), ctx);
  assert.equal(find(f.read(), 'UserDecision').confirmation && 'ruleId' in find(f.read(), 'UserDecision').confirmation!, true);
  const paraphrased = await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: choice.entityRef, changes: { entityType: 'UserDecision', data: { text: '母亲要在台风天等船。' } } }]), ctx);
  assert.deepEqual(paraphrased.reviewRefs, [choice.entityRef]);
  assert.equal(find(f.read(), 'UserDecision').pendingReview?.reason, 'unavailable');
});
test('逐字且不含指代的明确决定可在 Jev 未配置时确认；来源改动仍须复核', async t => {
  const f = fixture(t);
  const words = '我决定把结尾留白。';
  const saved = await f.app.changesCommit(f.input([
    { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '用户原话', kind: 'user', excerpt: words } } },
    { action: 'entity_create', localRef: 'new:choice', payload: { entityType: 'UserDecision', data: { title: '用户原话', text: words, sourceRef: 'new:words' } } },
  ]), ctx);
  const choice = find(f.read(), 'UserDecision');
  assert.deepEqual(choice.confirmation, { ruleId: 'literal_explicit_decision@1', evidenceVersions: [{ entityRef: saved.created[0]!.ref, recordRevision: saved.revision }] });
  assert.deepEqual(saved.reviewRefs, []);
  const changed = await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: saved.created[0]!.ref, changes: { entityType: 'Source', data: { excerpt: '我决定让女儿离开。' } } }]), ctx);
  assert.deepEqual(changed.reviewRefs, [choice.entityRef]);
});
test('“这个故事”是完整决定的一部分，不被误判为缺少选项的裸指代', async t => {
  const f = fixture(t);
  const words = '我决定在这个故事里让女儿先离开。';
  await f.app.changesCommit(f.input([
    { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '用户原话', kind: 'user', excerpt: words } } },
    { action: 'entity_create', localRef: 'new:choice', payload: { entityType: 'UserDecision', data: { title: '用户原话', text: words, sourceRef: 'new:words' } } },
  ]), ctx);
  const choice = find(f.read(), 'UserDecision');
  assert.ok(choice.confirmation && 'ruleId' in choice.confirmation);
  assert.equal(choice.confirmation.ruleId, 'literal_explicit_decision@1');
});
test('没有上下文的疑问和指代保留待核对，但不请求缺少证据的 Jev 判断', async t => {
  for (const [words, reason] of [
    ['这轮只讨论母亲等船？', 'not_confirmed'],
    ['我选第二个。', 'uncertain'],
    ['我决定用这个。', 'uncertain'],
    ['我决定是否让女儿离开？', 'not_confirmed'],
  ] as const) {
    const f = fixture(t);
    const saved = await f.app.changesCommit(f.input([
      { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '用户原话', kind: 'user', excerpt: words } } },
      { action: 'entity_create', localRef: 'new:choice', payload: { entityType: 'UserDecision', data: { title: '用户原话', text: words, sourceRef: 'new:words' } } },
    ]), ctx);
    const choice = find(f.read(), 'UserDecision');
    assert.equal(choice.confirmation, undefined);
    assert.equal(choice.pendingReview?.reason, reason);
    assert.equal(choice.pendingReview?.decisionRef, undefined);
    assert.equal(saved.reviewRefs.length, 1);
  }
});
test('决定与问题结论经后端检查并保存来源版本；幂等重放不重复判断', async t => {
  const seen: string[] = [];
  const f = fixture(t, { ...confirmed, async evaluate(input) { seen.push(input.state); return confirmed.evaluate(input); } });
  const request = f.input(confirmationOperations());
  const saved = await f.app.changesCommit(request, ctx);
  assert.equal(seen.length, 2);
  assert.match(seen[0]!, /选第二种/); assert.match(seen[0]!, /第一种结尾/);
  assert.match(seen[1]!, /钥匙最后怎么处理/);
  for (const type of ['UserDecision', 'OpenQuestion']) {
    const entity = find(f.read(), type); assert.ok(entity.confirmation);
    assert.ok('decisionRef' in entity.confirmation);
    assert.equal(f.app.decisionRead({ scopeRef: saved.scopeRef, decisionRef: entity.confirmation.decisionRef }, ctx).record.request.scenario, 'user_confirmation');
  }
  assert.deepEqual(saved.reviewRefs, []);
  assert.deepEqual(await f.app.changesCommit(request, ctx), { ...saved, replayed: true });
  assert.equal(seen.length, 2);
});

test('确认故障或不一致时保留原话与待核对内容，问题不关闭且不能注入通过记录', async t => {
  const f = fixture(t);
  const pending = await f.app.changesCommit(f.input(confirmationOperations()), ctx);
  assert.equal(f.read().total, 4);
  assert.equal(questionData(f.read()).status, 'pending');
  assert.equal(find(f.read(), 'UserDecision').pendingReview?.reason, 'unavailable');
  assert.equal(find(f.read(), 'OpenQuestion').pendingReview?.reason, 'decision_pending');
  assert.equal(pending.reviewRefs.length, 2);
  await f.app.changesCommit(f.input(basic), ctx);
  assert.equal(f.read().total, 8);
  const rejected = fixture(t, { ...confirmed, async evaluate(input) { const result = await confirmed.evaluate(input); assert.ok(result.status === 'answered'); return { ...result, answer: { choice: 'not_confirmed', confidence: 1, probabilities: { not_confirmed: 1 } } }; } });
  const mismatch = await rejected.app.changesCommit(rejected.input(confirmationOperations()), ctx);
  assert.equal(rejected.read().total, 4);
  assert.equal(find(rejected.read(), 'UserDecision').pendingReview?.reason, 'not_confirmed');
  assert.equal(questionData(rejected.read()).status, 'pending');
  assert.equal(mismatch.reviewRefs.length, 2);
  const spoofed = confirmationOperations();
  Object.assign(spoofed[3]!, { confirmation: { decisionRef: 'client-made-up', evidenceVersions: [] } });
  await assert.rejects(rejected.app.changesCommit(rejected.input(spoofed), ctx), errorCode('INVALID_INPUT'));
});

test('问题结论独立送检，不能借正确的用户决定关闭不相关问题', async t => {
  const f = fixture(t, { ...confirmed, async evaluate(input) {
    const result = await confirmed.evaluate(input); assert.ok(result.status === 'answered');
    return JSON.parse(input.state).question ? { ...result, answer: { choice: 'not_confirmed', confidence: 1, probabilities: { not_confirmed: 1 } } } : result;
  } });
  const saved = await f.app.changesCommit(f.input(confirmationOperations()), ctx);
  assert.equal(f.read().total, 4);
  assert.equal(find(f.read(), 'UserDecision').pendingReview, undefined);
  assert.equal(find(f.read(), 'OpenQuestion').pendingReview?.reason, 'not_confirmed');
  assert.equal(questionData(f.read()).status, 'pending');
  assert.equal(saved.reviewRefs.length, 1);
});

test('Jev 不确定时原话和选择留存；重新核对通过后才能关闭问题与采用', async t => {
  let uncertain = true;
  const provider: DecisionProvider = { ...confirmed, async evaluate(input) {
    const result = await confirmed.evaluate(input); assert.equal(result.status, 'answered');
    if (uncertain && !JSON.parse(input.state).question) return { ...result, answer: { choice: 'confirmed', confidence: 0.2, probabilities: { confirmed: 0.55, uncertain: 0.45 } } };
    return JSON.parse(input.state).scenario === 'evidence_support' ? supported.evaluate(input) : result;
  } };
  const f = fixture(t, provider);
  const initial = await f.app.changesCommit(f.input(confirmationOperations()), ctx);
  const choice = find(f.read(), 'UserDecision'); const question = find(f.read(), 'OpenQuestion');
  assert.equal(choice.pendingReview?.reason, 'uncertain'); assert.ok(choice.pendingReview?.decisionRef);
  assert.equal(questionData(f.read()).status, 'pending');
  assert.deepEqual(new Set(initial.reviewRefs), new Set([choice.entityRef, question.entityRef]));
  const decision = f.app.decisionRead({ scopeRef: initial.scopeRef, decisionRef: choice.pendingReview!.decisionRef! }, ctx);
  assert.equal(decision.record.status, 'uncertain');
  assert.equal(decision.isCurrent, true);
  const previous = f.read();
  await assert.rejects(f.app.changesCommit(f.input([basic[1]!, { action: 'claim_create', localRef: 'new:fact', claim: assertion('new:father', [choice.entityRef]) }]), ctx), errorCode('SEMANTIC_REVIEW_REQUIRED'));
  assert.deepEqual(f.read(), previous);
  uncertain = false;
  const checked = await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: choice.entityRef, changes: { entityType: 'UserDecision', data: { text: '钥匙留在柜台。' } } },
    { action: 'entity_update', entityRef: question.entityRef, changes: { entityType: 'OpenQuestion', data: { status: 'resolved' } } }]), ctx);
  assert.deepEqual(checked.reviewRefs, []);
  assert.equal(questionData(f.read()).status, 'resolved');
  assert.ok(find(f.read(), 'UserDecision').confirmation);
});

test('新描述与原话明显不符时不能覆盖已有确认决定', async t => {
  let reject = false;
  const provider: DecisionProvider = { ...confirmed, async evaluate(input) {
    const result = await confirmed.evaluate(input); assert.equal(result.status, 'answered');
    return reject ? { ...result, answer: { choice: 'not_confirmed', confidence: 1, probabilities: { not_confirmed: 1 } } } : result;
  } };
  const f = fixture(t, provider);
  const saved = await f.app.changesCommit(f.input(confirmationOperations()), ctx);
  const before = f.read(); const choice = find(before, 'UserDecision'); reject = true;
  await assert.rejects(f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: choice.entityRef, changes: { entityType: 'UserDecision', data: { text: '钥匙交给房东。' } } }]), ctx), errorCode('SEMANTIC_REVIEW_REQUIRED'));
  assert.deepEqual(f.read(), before);
  assert.deepEqual(f.app.contentRead({ scopeRef: saved.scopeRef, revision: saved.revision }, ctx), before);
});

test('保留未知的决定可保存，问题独立核对失败后留作待定', async t => {
  const rules: string[] = [];
  const f = fixture(t, { ...confirmed, async evaluate(input) {
    rules.push(input.question.instructions);
    const result = await confirmed.evaluate(input); assert.ok(result.status === 'answered');
    return JSON.parse(input.state).question ? { ...result, answer: { choice: 'not_confirmed', confidence: 1, probabilities: { not_confirmed: 1 } } } : result;
  } });
  const operations: ChangesCommitInput['operations'] = [
    { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '原话', kind: 'user', excerpt: '名字以后再定。' } } },
    { action: 'entity_create', localRef: 'new:choice', payload: { entityType: 'UserDecision', data: { title: '姓名待定', text: '保留姓名未定。', sourceRef: 'new:words' } } },
    { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '主人公叫什么名字？', status: 'resolved', resolution: '暂未确定。', decisionRef: 'new:choice' } } },
  ];
  const saved = await f.app.changesCommit(f.input(operations), ctx);
  assert.equal(f.read().total, 3);
  assert.equal(questionData(f.read()).status, 'pending');
  assert.equal(find(f.read(), 'OpenQuestion').pendingReview?.reason, 'not_confirmed');
  assert.equal(rules.length, 2); assert.notEqual(rules[0], rules[1]);
  assert.equal(saved.reviewRefs.length, 1);
  const choice = find(f.read(), 'UserDecision');
  assert.ok(choice.confirmation && 'decisionRef' in choice.confirmation);
  const record = f.app.decisionRead({ scopeRef: saved.scopeRef, decisionRef: choice.confirmation!.decisionRef }, ctx).record;
  assert.equal(record.request.scenario, 'user_confirmation');
  if (record.request.scenario === 'user_confirmation') {
    assert.equal(record.request.decision, '姓名待定\n保留姓名未定。');
    assert.equal(record.request.question, undefined);
  }
});

test('原话上下文更新后决定、已解决问题和采用断言失效；历史仍能读原检查', async t => {
  const f = fixture(t, { ...confirmed, async evaluate(input) { return JSON.parse(input.state).scenario === 'user_confirmation' ? confirmed.evaluate(input) : supported.evaluate(input); } });
  const saved = await f.app.changesCommit(f.input([...confirmationOperations(), basic[1]!, { action: 'claim_create', localRef: 'new:fact', claim: assertion('new:father', ['new:choice']) }]), ctx);
  const choice = find(f.read(), 'UserDecision'); const question = find(f.read(), 'OpenQuestion'); const fact = f.read().claims[0]!;
  assert.ok(choice.confirmation && 'decisionRef' in choice.confirmation);
  assert.equal(f.app.decisionRead({ scopeRef: saved.scopeRef, decisionRef: choice.confirmation!.decisionRef }, ctx).isCurrent, true);
  const contextRef = saved.created.find(e => e.localRef === 'new:context')!.ref;
  const edited = await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: contextRef, changes: { entityType: 'Source', data: { excerpt: '第二个方案实际是钥匙交给房东。' } } }]), other);
  assert.deepEqual(new Set(edited.reviewRefs), new Set([choice.entityRef, question.entityRef, fact.claimRef]));
  assert.equal(f.app.decisionRead({ scopeRef: saved.scopeRef, decisionRef: choice.confirmation!.decisionRef }, ctx).isCurrent, false);
  assert.deepEqual(f.app.contentRead({ scopeRef: saved.scopeRef, revision: saved.revision }, ctx).reviewRefs, []);
  const reopened = await f.app.changesCommit(f.input([{ action: 'entity_update', entityRef: question.entityRef, changes: { entityType: 'OpenQuestion', data: { resolution: '钥匙留在柜台。' } } }]), ctx);
  assert.equal(questionData(f.read()).status, 'pending');
  assert.ok(reopened.reviewRefs.includes(question.entityRef));
  await assert.rejects(f.app.changesCommit(f.input([{ action: 'claim_replace', claimRef: fact.claimRef, claim: fact.claim }]), ctx), errorCode('SEMANTIC_REVIEW_REQUIRED'));
});

test('用户确认等待期间另一客户端修改后，旧检查不能覆盖新版本', async t => {
  let entered!: () => void; const started = new Promise<void>(resolve => { entered = resolve; });
  let release!: () => void; const waiting = new Promise<void>(resolve => { release = resolve; });
  const f = fixture(t, { ...confirmed, async evaluate(input) { entered(); await waiting; return confirmed.evaluate(input); } });
  const pending = f.app.changesCommit(f.input(confirmationOperations()), ctx);
  await started; await f.app.changesCommit(f.input(basic), other); release();
  await assert.rejects(pending, errorCode('REVISION_CONFLICT'));
  assert.equal(f.read().total, 4);
});

test('过长确认上下文在网络调用前拒绝并说明需要精确摘录', async t => {
  let calls = 0;
  const f = fixture(t, { ...confirmed, async evaluate(input) { calls++; return confirmed.evaluate(input); } });
  const operations = confirmationOperations();
  const choice = operations[3]!;
  assert.ok(choice.action === 'entity_create' && choice.payload.entityType === 'UserDecision');
  choice.payload.data.contextRefs = ['new:long1', 'new:long2'];
  for (const ref of choice.payload.data.contextRefs) operations.push({ action: 'entity_create', localRef: ref, payload: { entityType: 'Source', data: { title: '过长对话', kind: 'inference', excerpt: '甲'.repeat(15000) } } });
  await assert.rejects(f.app.changesCommit(f.input(operations), ctx), errorCode('INVALID_INPUT'));
  assert.equal(calls, 0); assert.equal(f.read().total, 0);
});
