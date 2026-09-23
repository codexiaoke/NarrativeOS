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
import type { ChangesCommitInput, ClaimInput } from '@narrativeos/contracts/changes';
import type { DecisionRequest, ProviderEvaluation } from '@narrativeos/contracts/decisions';
import { BusinessError } from '@narrativeos/contracts/common';
const ctx: ExecutionContext = { clientId: 'continuity-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const answered = (choice: string): ProviderEvaluation => ({ status: 'answered', model: 'test-double', answer: { choice, probabilities: { [choice]: 1 }, confidence: 1 }, usage: { inputTokens: 1, outputTokens: 1 }, elapsedMs: 0, attempts: 1 });
const code = (expected: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === expected;
function fixture(t: { after(fn: () => void): void }) {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-continuity-'));
  const db = createSqlitePersistence({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const seen: DecisionRequest[] = [];
  let judge: (request: DecisionRequest) => Promise<ProviderEvaluation> = async request => answered(request.scenario === 'continuity' ? 'compatible' : 'supported');
  const provider: DecisionProvider = { identity: 'continuity-fixture', async evaluate(input) { const request = JSON.parse(input.state) as DecisionRequest; seen.push(request); return judge(request); } };
  const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')), decisionProvider: provider });
  const project = app.projectCreate({ name: '断言连续性', idempotencyKey: 'create' }, ctx); const scopeRef = project.scope.scopeRef;
  const read = () => app.contentRead({ scopeRef }, ctx);
  const input = (operations: ChangesCommitInput['operations']): ChangesCommitInput => ({ scopeRef, expectedRevision: read().revision, summary: '连续性测试', idempotencyKey: system.newRef('op'), operations });
  return { app, db, scopeRef, read, input, seen, setJudge(fn: typeof judge) { judge = fn; } };
}
const seed: ChangesCommitInput['operations'] = [
  { action: 'entity_create', localRef: 'new:father', payload: { entityType: 'Character', data: { name: '父亲' } } },
  { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '原话', kind: 'user', excerpt: '父亲晚上九点在店里。' } } },
];
const claim = (subjectRef: string, sourceRef: string, text = '父亲晚上九点在店里。', status: ClaimInput['status'] = 'adopted'): ClaimInput => ({ subjectRef, predicate: 'state', text, object: { kind: 'text', value: text }, perspective: { kind: 'world' }, narrativeScope: { timeLabel: '晚上九点' }, evidenceRefs: [sourceRef], status });
const op = (name: string, value: ClaimInput): ChangesCommitInput['operations'][number] => ({ action: 'claim_create', localRef: `new:${name}`, claim: value });
async function initialize(f: ReturnType<typeof fixture>) {
  const saved = await f.app.changesCommit(f.input([...seed, op('first', claim('new:father', 'new:source'))]), ctx);
  return { saved, father: saved.created.find(r => r.localRef === 'new:father')!.ref, source: saved.created.find(r => r.localRef === 'new:source')!.ref, first: saved.created.find(r => r.localRef === 'new:first')!.ref };
}
test('各自有来源仍不能采用矛盾断言；拒绝保持原稿并留下可追溯判断，草稿不调用连续性', async t => {
  const f = fixture(t); const refs = await initialize(f); const before = f.read();
  f.setJudge(async request => answered(request.scenario === 'continuity' ? 'conflict' : 'supported'));
  const request = f.input([op('second', claim(refs.father, refs.source, '父亲晚上九点在家里。'))]);
  let rejected: BusinessError | undefined;
  try { await f.app.changesCommit(request, ctx); } catch (error) { assert.ok(error instanceof BusinessError); rejected = error; }
  assert.equal(rejected?.detail.code, 'SEMANTIC_REVIEW_REQUIRED'); assert.ok(rejected.detail.decisionRef);
  assert.deepEqual(f.read(), before);
  const record = f.app.decisionRead({ scopeRef: f.scopeRef, decisionRef: rejected.detail.decisionRef }, ctx).record;
  assert.equal(record.request.scenario, 'continuity'); assert.ok(record.request.scenario === 'continuity');
  assert.ok([record.request.first.claimRef, record.request.second.claimRef].includes(refs.first));
  assert.ok(record.request.references.some(r => r.entityRef === refs.father && r.title === '父亲'));
  const count = f.seen.length; await f.app.changesCommit(f.input([op('draft', claim(refs.father, refs.source, '父亲晚上九点在家里。', 'proposed'))]), ctx);
  assert.equal(f.seen.length, count); assert.equal(f.read().claims.length, 2);
});
test('同批互相冲突原子拒绝；兼容的同批断言只检查一对并共享判断记录', async t => {
  const f = fixture(t); f.setJudge(async r => answered(r.scenario === 'continuity' ? 'conflict' : 'supported'));
  await assert.rejects(f.app.changesCommit(f.input([...seed, op('a', claim('new:father', 'new:source')), op('b', claim('new:father', 'new:source', '父亲穿灰衣。'))]), ctx), code('SEMANTIC_REVIEW_REQUIRED'));
  assert.equal(f.read().total, 0); assert.equal(f.read().claims.length, 0);
  f.setJudge(async r => answered(r.scenario === 'continuity' ? 'compatible' : 'supported'));
  const beforeCalls = f.seen.length;
  await f.app.changesCommit(f.input([...seed, op('a', claim('new:father', 'new:source')), op('b', claim('new:father', 'new:source', '父亲穿灰衣。'))]), ctx);
  assert.equal(f.seen.slice(beforeCalls).filter(r => r.scenario === 'continuity').length, 1);
  const [a, b] = f.read().claims; assert.equal(a!.decisionRefs.length, 2); assert.equal(b!.decisionRefs.length, 2); assert.equal(a!.decisionRefs[1], b!.decisionRefs[1]);
});
test('视角或时间差异可保留；结构和范围原样送检，幂等不重复调用', async t => {
  for (const choice of ['perspective_difference', 'temporal_difference']) {
    const f = fixture(t); const refs = await initialize(f); f.setJudge(async r => answered(r.scenario === 'continuity' ? choice : 'supported'));
    const other = { ...claim(refs.father, refs.source, '父亲在家里。'), ...(choice === 'perspective_difference' ? { perspective: { kind: 'belief' as const, characterRef: refs.father } } : { narrativeScope: { timeLabel: '晚上八点' } }) };
    const request = f.input([op('second', other)]); const saved = await f.app.changesCommit(request, ctx); const count = f.seen.length;
    assert.deepEqual(await f.app.changesCommit(request, ctx), { ...saved, replayed: true }); assert.equal(f.seen.length, count);
    const pair = f.seen.find(r => r.scenario === 'continuity')!; assert.ok(pair.scenario === 'continuity');
    assert.deepEqual(pair.first.claim, other); assert.deepEqual(pair.second.claim.narrativeScope, { timeLabel: '晚上九点' });
    assert.equal(f.read().claims[0]!.recordRevision, refs.saved.revision);
  }
});
test('连续性不确定或服务故障不能冒充通过，后续草稿仍可保存', async t => {
  for (const unavailable of [false, true]) {
    const f = fixture(t); const refs = await initialize(f); const before = f.read();
    f.setJudge(async r => r.scenario !== 'continuity' ? answered('supported') : unavailable ? { status: 'unavailable', reason: 'timeout', retryable: true, elapsedMs: 1, attempts: 1 } : answered('uncertain'));
    await assert.rejects(f.app.changesCommit(f.input([op('second', claim(refs.father, refs.source, '父亲在家里。'))]), ctx), code(unavailable ? 'DECISION_UNAVAILABLE' : 'SEMANTIC_REVIEW_REQUIRED'));
    assert.deepEqual(f.read(), before);
    await f.app.changesCommit(f.input([{ action: 'entity_create', localRef: 'new:draft', payload: { entityType: 'Scene', data: { title: '待讨论的场次' } } }]), ctx);
    assert.equal(f.read().total, 3);
  }
});
test('连续性检查期间另一客户端修改会拒绝旧提交；恢复旧稿标记采用断言待复核', async t => {
  const f = fixture(t); const refs = await initialize(f);
  const saved = await f.app.changesCommit(f.input([op('other', claim(refs.father, refs.source, '父亲穿灰衣。'))]), ctx);
  const beforeEmpty = f.read(); await f.app.changesCommit(f.input([{ action: 'restore_revision', revision: f.app.versionsList({ scopeRef: f.scopeRef }, ctx).versions.at(-1)!.revision }]), ctx);
  const calls = f.seen.length; await f.app.changesCommit(f.input([{ action: 'restore_revision', revision: saved.revision }]), ctx);
  assert.equal(f.seen.slice(calls).filter(r => r.scenario === 'continuity').length, 0);
  assert.deepEqual(new Set(f.read().reviewRefs), new Set(f.read().claims.map(c => c.claimRef)));
  assert.deepEqual(f.read().claims.map(c => c.claim), beforeEmpty.claims.map(c => c.claim));
  let entered!: () => void; const started = new Promise<void>(r => { entered = r; }); let resume!: () => void; const waiting = new Promise<void>(r => { resume = r; });
  f.setJudge(async r => { if (r.scenario === 'continuity') { entered(); await waiting; return answered('compatible'); } return answered('supported'); });
  const pending = f.app.changesCommit(f.input([op('third', claim(refs.father, refs.source, '父亲提着布袋。'))]), ctx); await started;
  await f.app.changesCommit(f.input([{ action: 'entity_create', localRef: 'new:note', payload: { entityType: 'CreativeIntent', data: { title: '另一个客户端', text: '不要覆盖。' } } }]), { ...ctx, clientId: 'other' });
  const latest = f.read(); resume(); await assert.rejects(pending, code('REVISION_CONFLICT')); assert.deepEqual(f.read(), latest);
});
test('不同谓词共享对象也送检；退回待定的旧断言不再充当正式冲突依据', async t => {
  const f = fixture(t); const refs = await initialize(f);
  await f.app.changesCommit(f.input([{ action: 'entity_create', localRef: 'new:daughter', payload: { entityType: 'Character', data: { name: '女儿' } } }, op('relation', { ...claim('new:daughter', refs.source, '女儿和父亲一起在店里。'), predicate: 'related_to', object: { kind: 'reference', entityRef: refs.father } })]), ctx);
  assert.equal(f.seen.filter(r => r.scenario === 'continuity').length, 1);
  const retired = f.read().claims.map(c => ({ action: 'claim_replace' as const, claimRef: c.claimRef, claim: { ...c.claim, status: 'proposed' as const } }));
  const count = f.seen.length; await f.app.changesCommit(f.input([...retired, op('newfact', claim(refs.father, refs.source, '父亲晚上九点在家里。'))]), ctx);
  assert.equal(f.seen.slice(count).filter(r => r.scenario === 'continuity').length, 0);
});
test('完全相同的断言由本地规则排除连续性冲突，各自来源仍单独核对', async t => {
  const f = fixture(t); const refs = await initialize(f);
  f.setJudge(async request => answered(request.scenario === 'continuity' ? 'conflict' : 'supported'));
  const calls = f.seen.length;
  await f.app.changesCommit(f.input([op('repeat', claim(refs.father, refs.source))]), ctx);
  assert.equal(f.seen.slice(calls).filter(r => r.scenario === 'evidence_support').length, 1);
  assert.equal(f.seen.slice(calls).filter(r => r.scenario === 'continuity').length, 0);
  assert.equal(f.read().claims.length, 2);
});
test('已采用的事件顺序由图谱独立核对；待定边和观众揭示顺序互不混淆', async t => {
  const f = fixture(t);
  f.setJudge(async request => request.scenario === 'continuity'
    ? { status: 'unavailable', reason: 'timeout', retryable: true, elapsedMs: 1, attempts: 1 }
    : answered('supported'));
  const order = (subjectRef: string, objectRef: string, predicate: 'precedes' | 'revealed_before', status: ClaimInput['status']): ClaimInput => ({
    subjectRef, predicate, object: { kind: 'reference', entityRef: objectRef }, text: `${subjectRef} 在 ${objectRef} 之前。`,
    perspective: { kind: 'world' }, narrativeScope: {}, evidenceRefs: ['new:source'], status,
  });
  const created = await f.app.changesCommit(f.input([
    { action: 'entity_create', localRef: 'new:a', payload: { entityType: 'Event', data: { title: '起因' } } },
    { action: 'entity_create', localRef: 'new:b', payload: { entityType: 'Event', data: { title: '经过' } } },
    { action: 'entity_create', localRef: 'new:c', payload: { entityType: 'Event', data: { title: '结果' } } },
    { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '用户原话', kind: 'user', excerpt: '起因、经过、结果；观众先看结果。' } } },
    op('ab', order('new:a', 'new:b', 'precedes', 'adopted')),
    op('bc', order('new:b', 'new:c', 'precedes', 'adopted')),
    op('reveal', order('new:c', 'new:a', 'revealed_before', 'adopted')),
    op('pending', order('new:c', 'new:a', 'precedes', 'proposed')),
  ]), ctx);
  assert.equal(f.seen.filter(r => r.scenario === 'evidence_support').length, 3);
  assert.equal(f.seen.filter(r => r.scenario === 'continuity').length, 0);
  const pendingRef = created.created.find(r => r.localRef === 'new:pending')!.ref;
  const pending = f.read().claims.find(r => r.claimRef === pendingRef)!;
  const before = f.read(); const calls = f.seen.length;
  const offline = createApplication({ persistence: f.db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  await assert.rejects(offline.changesCommit(f.input([{ action: 'claim_replace', claimRef: pendingRef, claim: { ...pending.claim, status: 'adopted' } }]), ctx), code('INVALID_INPUT'));
  assert.equal(f.seen.length, calls);
  assert.deepEqual(f.read(), before);
});
test('过多断言对不静默截断，也不发起无界连续性调用', async t => {
  const f = fixture(t);
  const operations = [...seed, ...Array.from({ length: 17 }, (_, i) => op(`fact${i}`, claim('new:father', 'new:source', `父亲的第 ${i} 条设定。`)))];
  await assert.rejects(f.app.changesCommit(f.input(operations), ctx), code('INVALID_INPUT'));
  assert.equal(f.seen.filter(r => r.scenario === 'continuity').length, 0); assert.equal(f.read().total, 0);
});
