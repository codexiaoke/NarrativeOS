// Explicit live test; uses application configuration, synthetic data, and an isolated database.
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { applicationConfigPath, readApplicationConfig, loadOntology } from '@narrativeos/adapters/files';
import { createJevProvider } from '@narrativeos/adapters/jev';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { BusinessError } from '@narrativeos/contracts/common';
import type { ChangesCommitInput } from '@narrativeos/contracts/changes';
const config = await readApplicationConfig(applicationConfigPath());
if (!config.jev.apiKey) throw new Error('应用配置尚未填写 Jev 凭证。');
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-content-live-'));
const db = createSqlitePersistence({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')), decisionProvider: createJevProvider(config.jev) });
const ctx: ExecutionContext = { clientId: 'live-content-probe', permissions: ['read', 'write'], allowedProjectRefs: null };
const checks: unknown[] = [];
let scopeRef: string | undefined;
try {
  const project = app.projectCreate({ name: '虚构资料采用门槛测试', idempotencyKey: 'one' }, ctx);
  scopeRef = project.scope.scopeRef;
  const operations: ChangesCommitInput['operations'] = [
    { action: 'entity_create', localRef: 'new:place', payload: { entityType: 'Location', data: { name: '槐树巷旧书店' } } },
    { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '用户虚构设定', kind: 'user', excerpt: '在这个虚构故事里，槐树巷旧书店每天晚上九点关门。' } } },
    { action: 'claim_create', localRef: 'new:fact', claim: { subjectRef: 'new:place', predicate: 'state', object: { kind: 'text', value: '每天晚上九点关门' }, text: '槐树巷旧书店每天晚上九点关门。', perspective: { kind: 'world' }, narrativeScope: {}, evidenceRefs: ['new:source'], status: 'adopted' } },
  ];
  const saved = await app.changesCommit({ scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'supported', summary: '采用用户明确的虚构设定', operations }, ctx);
  const state = app.contentRead({ scopeRef: saved.scopeRef }, ctx);
  const claim = state.claims[0]!;
  const decision = app.decisionRead({ scopeRef: saved.scopeRef, decisionRef: claim.decisionRefs[0]! }, ctx);
  assert.equal(decision.record.provider.status === 'answered' && decision.record.provider.answer.choice, 'supported');
  checks.push({ case: '完整断言与用户虚构设定一致', saved: true, decision: decision.record });
  for (const [key, changed] of [
    ['contradicted', { ...claim.claim, object: { kind: 'text' as const, value: '每天晚上十点关门' }, text: '槐树巷旧书店每天晚上十点关门。' }],
    ['structured-disagreement', { ...claim.claim, object: { kind: 'text' as const, value: '每天晚上十点关门' } }],
  ] as const) {
    let rejection: BusinessError | undefined;
    try { await app.changesCommit({ scopeRef: saved.scopeRef, expectedRevision: saved.revision, idempotencyKey: key, summary: '应拒绝的矛盾测试', operations: [{ action: 'claim_replace', claimRef: claim.claimRef, claim: changed }] }, ctx); }
    catch (error) { if (!(error instanceof BusinessError)) throw error; rejection = error; }
    assert.equal(rejection?.detail.code, 'SEMANTIC_REVIEW_REQUIRED');
    assert.ok(rejection.detail.decisionRef);
    const rejected = app.decisionRead({ scopeRef: saved.scopeRef, decisionRef: rejection.detail.decisionRef }, ctx);
    assert.equal(app.contentRead({ scopeRef: saved.scopeRef }, ctx).revision, saved.revision);
    checks.push({ case: key, saved: false, decision: rejected.record });
  }
  const evidence = { checkedAt: new Date().toISOString(), actualClientAppsTested: false, path: 'shared application service → real Jev → SQLite', checks };
  await mkdir('.narrativeos/evidence', { recursive: true });
  await writeFile('.narrativeos/evidence/content-jev.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({ casesPassed: checks.length, actualClientAppsTested: false, model: decision.record.provider.status === 'answered' ? decision.record.provider.model : null }));
} catch (error) {
  if (error instanceof BusinessError && error.detail.decisionRef && scopeRef) {
    const record = app.decisionRead({ scopeRef, decisionRef: error.detail.decisionRef }, ctx).record;
    await mkdir('.narrativeos/evidence', { recursive: true });
    await writeFile('.narrativeos/evidence/content-jev-failure.json', JSON.stringify({ checkedAt: new Date().toISOString(), record }, null, 2) + '\n');
    console.error(JSON.stringify({ status: record.status, provider: record.provider }));
  }
  throw error;
} finally { db.close(); await rm(directory, { recursive: true, force: true }); }
