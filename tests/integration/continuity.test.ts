import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ChangesCommitInput, ClaimInput } from '@narrativeos/contracts/changes';
import { BusinessError } from '@narrativeos/contracts/common';
const ctx: ExecutionContext = { clientId: 'continuity-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const code = (expected: string) => (error: unknown) => error instanceof BusinessError && error.detail.code === expected;
function fixture(t: { after(fn: () => void): void }) {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-continuity-'));
  const db = createSqlitePersistence({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  const project = app.projectCreate({ name: '断言连续性', idempotencyKey: 'create' }, ctx); const scopeRef = project.scope.scopeRef;
  const read = () => app.contentRead({ scopeRef }, ctx);
  const input = (operations: ChangesCommitInput['operations']): ChangesCommitInput => ({ scopeRef, expectedRevision: read().revision, summary: '连续性测试', idempotencyKey: system.newRef('op'), operations });
  return { app, db, scopeRef, read, input };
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
test('已采用的事件顺序由图谱独立核对；待定边和观众揭示顺序互不混淆', async t => {
  const f = fixture(t);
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
  const pendingRef = created.created.find(r => r.localRef === 'new:pending')!.ref;
  const pending = f.read().claims.find(r => r.claimRef === pendingRef)!;
  const before = f.read();
  const offline = createApplication({ persistence: f.db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  await assert.rejects(offline.changesCommit(f.input([{ action: 'claim_replace', claimRef: pendingRef, claim: { ...pending.claim, status: 'adopted' } }]), ctx), code('INVALID_INPUT'));
  assert.deepEqual(f.read(), before);
});
