// Explicit live probe: synthetic creative data, real Jev, isolated SQLite.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { applicationConfigPath, readApplicationConfig, loadOntology } from '@narrativeos/adapters/files';
import { createJevProvider } from '@narrativeos/adapters/jev';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ChangesCommitInput, ContentReadOutput } from '@narrativeos/contracts/changes';
import { BusinessError } from '@narrativeos/contracts/common';
const config = await readApplicationConfig(applicationConfigPath());
if (!config.jev.apiKey) throw new Error('应用配置尚未填写 Jev 凭证。');
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-restore-live-'));
const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
let db = createSqlitePersistence(options);
const ontology = loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'));
const provider = createJevProvider(config.jev);
let calls = 0;
const decisionProvider = { ...provider, async evaluate(input: Parameters<typeof provider.evaluate>[0]) { calls++; return provider.evaluate(input); } };
const makeApp = () => createApplication({ persistence: db, system, ontology, decisionProvider });
let app = makeApp();
const ctx: ExecutionContext = { clientId: 'live-version-probe', permissions: ['read', 'write'], allowedProjectRefs: null };
const refs = (state: ContentReadOutput) => [...state.entities.flatMap(e => e.confirmation && 'decisionRef' in e.confirmation ? [e.confirmation.decisionRef] : []), ...state.claims.flatMap(c => c.decisionRefs)];
let scopeRef: string | undefined;
try {
  const project = app.projectCreate({ name: '虚构作品版本恢复验收', idempotencyKey: 'project' }, ctx); scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'seed', summary: '保存合成创作决定与事实', operations: [
    { action: 'entity_create', localRef: 'new:father', payload: { entityType: 'Character', data: { name: '父亲' } } },
    { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '测试用户原话', kind: 'user', excerpt: '在这个虚构故事里，父亲把钥匙放在柜台上。钥匙的位置就这样定了。' } } },
    { action: 'entity_create', localRef: 'new:decision', payload: { entityType: 'UserDecision', data: { title: '钥匙的位置', text: '父亲把钥匙放在柜台上。', sourceRef: 'new:source' } } },
    { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '钥匙放在哪里？', status: 'resolved', resolution: '钥匙放在柜台上。', decisionRef: 'new:decision' } } },
    { action: 'claim_create', localRef: 'new:fact', claim: { subjectRef: 'new:father', predicate: 'state', object: { kind: 'text', value: '把钥匙放在柜台上' }, text: '父亲把钥匙放在柜台上。', status: 'adopted', evidenceRefs: ['new:source'], perspective: { kind: 'world' }, narrativeScope: {} } },
  ] }, ctx);
  const original = app.contentRead({ scopeRef }, ctx); const originalRefs = refs(original); assert.equal(originalRefs.length, 3);
  const empty = await app.changesCommit({ scopeRef, expectedRevision: saved.revision, idempotencyKey: 'empty', summary: '恢复空白初始版本', operations: [{ action: 'restore_revision', revision: project.scope.revision }] }, ctx);
  const request: ChangesCommitInput = { scopeRef, expectedRevision: empty.revision, idempotencyKey: 'restore', summary: '恢复含决定、已解决问题与已采用断言的旧稿', operations: [{ action: 'restore_revision', revision: saved.revision }] };
  const beforeCalls = calls; const restored = await app.changesCommit(request, ctx);
  const state = app.contentRead({ scopeRef }, ctx); const restoredRefs = refs(state);
  assert.equal(calls - beforeCalls, 3); assert.equal(restoredRefs.length, 3); assert.ok(restoredRefs.every(ref => !originalRefs.includes(ref)));
  assert.deepEqual(state.entities.map(e => e.payload), original.entities.map(e => e.payload));
  assert.deepEqual(state.claims.map(c => c.claim), original.claims.map(c => c.claim)); assert.deepEqual(state.reviewRefs, []);
  const records = restoredRefs.map(decisionRef => app.decisionRead({ scopeRef: scopeRef!, decisionRef }, ctx).record);
  assert.ok(records.every(record => record.status === 'decided' && record.provider.status === 'answered'));
  db.close(); db = createSqlitePersistence(options); app = makeApp();
  assert.deepEqual(app.contentRead({ scopeRef }, ctx), state);
  assert.deepEqual(app.contentRead({ scopeRef, revision: original.revision }, ctx), original);
  const afterCalls = calls; assert.deepEqual(await app.changesCommit(request, ctx), { ...restored, replayed: true }); assert.equal(calls, afterCalls);
  const history = app.versionsList({ scopeRef }, ctx); assert.equal(history.versions[0]!.restoredFrom, original.revision); assert.equal(history.versions[0]!.parentRevision, empty.revision);
  const evidence = { checkedAt: new Date().toISOString(), actualClientAppsTested: false, syntheticData: true, path: 'shared version restore → real Jev → SQLite → reopen → idempotent replay', checks: { restoredUserDecisionRechecked: true, resolvedQuestionRechecked: true, adoptedClaimRechecked: true, oldApprovalsNotReused: true, historicalContentPreserved: true, reopenPreservesContent: true, replayMakesNoProviderCall: true }, records };
  await mkdir('.narrativeos/evidence', { recursive: true }); await writeFile('.narrativeos/evidence/versions-jev.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({ passed: true, providerCalls: calls, restoreProviderCalls: 3, models: [...new Set(records.map(r => r.provider.status === 'answered' ? r.provider.model : null))] }));
} catch (error) {
  if (error instanceof BusinessError && error.detail.decisionRef && scopeRef) {
    const record = app.decisionRead({ scopeRef, decisionRef: error.detail.decisionRef }, ctx).record;
    await mkdir('.narrativeos/evidence', { recursive: true }); await writeFile('.narrativeos/evidence/versions-jev-failure.json', JSON.stringify({ checkedAt: new Date().toISOString(), record }, null, 2) + '\n');
    console.error(JSON.stringify({ status: record.status, code: error.detail.code }));
  }
  throw error;
} finally { db.close(); await rm(directory, { recursive: true, force: true }); }
