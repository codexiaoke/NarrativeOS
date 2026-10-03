import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { BusinessError } from '@narrativeos/contracts/common';
import type { ChangesCommitInput } from '@narrativeos/contracts/changes';
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json'));
const ctx: ExecutionContext = { clientId: 'plot-graph-test', permissions: ['read', 'write'], allowedProjectRefs: null };
test('事件与剧情线的显式关联形成可追溯影响链，修改、撤销、历史与重启保持一致', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'narrativeos-plot-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  const db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  let calls = 0;
  const app = createApplication({ persistence: db, system, ontology, decisionProvider: { identity: 'unused', async evaluate() { calls++; throw new Error('No semantic call for structural references'); } } });
  const { scope } = app.projectCreate({ name: '关联测试', idempotencyKey: 'project' }, ctx);
  const read = () => app.contentRead({ scopeRef: scope.scopeRef, limit: 20 }, ctx);
  const commit = (operations: ChangesCommitInput['operations']) => app.changesCommit({ scopeRef: scope.scopeRef, expectedRevision: read().revision, operations, summary: '保存明确关联', idempotencyKey: system.newRef('op') }, ctx);
  const seeded = await commit([
    { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: '阿禾' } } },
    { action: 'entity_create', localRef: 'new:shop', payload: { entityType: 'Location', data: { name: '旧店' } } },
    { action: 'entity_create', localRef: 'new:line', payload: { entityType: 'Plotline', data: { title: '离开旧店', characterRefs: ['new:person'] } } },
    { action: 'entity_create', localRef: 'new:event', payload: { entityType: 'Event', data: { title: '交还钥匙', locationRef: 'new:shop', plotlineRef: 'new:line', characterRefs: ['new:person'], timeLabel: '第二天清晨' } } },
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '门口', eventRefs: ['new:event'] } } },
  ]);
  const ref = (name: string) => seeded.created.find(row => row.localRef === `new:${name}`)!.ref;
  const initial = read();
  assert.equal(calls, 0); assert.equal(initial.claims.length, 7);
  assert.ok(initial.claims.every(row => row.claim.status === 'draft' && row.decisionRefs.length === 0));
  assert.deepEqual(new Set(app.impactAssess({ scopeRef: scope.scopeRef, entityRef: ref('person') }, ctx).affected.map(row => row.entityRef)), new Set([ref('line'), ref('event'), ref('scene')]));
  assert.deepEqual(new Set(app.contentRead({ scopeRef: scope.scopeRef, entityRef: ref('event') }, ctx).references.map(row => row.title)), new Set(['阿禾', '旧店', '离开旧店', '交还钥匙', '门口']));
  const stable = initial.claims.filter(row => row.origin?.kind === 'entity_structure' && row.origin.entityRef === ref('event')).map(row => row.claimRef).sort();
  await commit([{ action: 'entity_update', entityRef: ref('person'), changes: { entityType: 'Character', data: { name: '阿小禾' } } }]);
  assert.ok(read().reviewRefs.some(id => stable.includes(id)));
  await commit([{ action: 'entity_update', entityRef: ref('event'), changes: { entityType: 'Event', data: { description: '他把钥匙交给店主。' } } }]);
  assert.deepEqual(read().claims.filter(row => row.origin?.kind === 'entity_structure' && row.origin.entityRef === ref('event')).map(row => row.claimRef).sort(), stable);
  assert.ok(!read().reviewRefs.some(id => stable.includes(id)));
  const before = read();
  for (const operations of [
    [{ action: 'entity_update', entityRef: ref('event'), changes: { entityType: 'Event', data: { locationRef: ref('person') } } }],
    [{ action: 'entity_update', entityRef: ref('line'), changes: { entityType: 'Plotline', data: { characterRefs: ['foreign-person'] } } }],
    [{ action: 'claim_replace', claimRef: stable[0]!, claim: before.claims.find(row => row.claimRef === stable[0])!.claim }],
  ] as ChangesCommitInput['operations'][]) {
    await assert.rejects(commit(operations), error => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT');
    assert.deepEqual(read(), before);
  }
  await commit([
    { action: 'entity_replace', entityRef: ref('event'), payload: { entityType: 'Event', data: { title: '交还钥匙', description: '保留正文，移除关联。' } } },
    { action: 'entity_update', entityRef: ref('line'), changes: { entityType: 'Plotline', data: { characterRefs: [] } } },
  ]);
  assert.deepEqual(app.impactAssess({ scopeRef: scope.scopeRef, entityRef: ref('person') }, ctx).affected, []);
  assert.equal(read().claims.length, 1);
  assert.deepEqual(app.contentRead({ scopeRef: scope.scopeRef, revision: seeded.revision }, ctx), initial);
  const reopened = createSqlitePersistence(options);
  try { assert.deepEqual(createApplication({ persistence: reopened, system, ontology }).contentRead({ scopeRef: scope.scopeRef }, ctx), read()); } finally { reopened.close(); }
});
