// Explicit live acceptance: synthetic story assertions, isolated data, application-configured Jev.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { applicationConfigPath, readApplicationConfig, loadOntology } from '@narrativeos/adapters/files';
import { createJevProvider } from '@narrativeos/adapters/jev';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ClaimInput, ChangesCommitInput } from '@narrativeos/contracts/changes';
import type { DecisionRecord } from '@narrativeos/contracts/decisions';
import { BusinessError } from '@narrativeos/contracts/common';
const samples = [
  { name: '同一晚同一时刻在两处', first: '当天晚上九点，父亲在店里。', second: '当天晚上九点，父亲在家里。', expected: false, choice: 'conflict' },
  { name: '女儿认知与世界事实并存', first: '当天晚上九点，父亲在店里。', second: '当天晚上九点，女儿以为父亲在家里。', belief: true, expected: true, choice: 'perspective_difference' },
  { name: '明确不同时间的地点变化', first: '当天晚上八点，父亲在店里。', second: '当天晚上九点，父亲在家里。', firstTime: '当天晚上八点', expected: true, choice: 'temporal_difference' },
  { name: '兼容的不同属性', first: '当天晚上九点，父亲在店里。', second: '当天晚上九点，父亲穿灰色外套。', expected: true, choice: 'compatible' },
  { name: '地点不同但发生时间未定', first: '父亲在店里。', second: '父亲在家里。', unknownTime: true, expected: false, choice: 'uncertain' },
] as const;
const config = await readApplicationConfig(applicationConfigPath());
if (!config.jev.apiKey) throw new Error('应用配置尚未填写 Jev 凭证。');
const directory = await mkdtemp(join(tmpdir(), 'narrativeos-continuity-live-'));
const db = createSqlitePersistence({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')), decisionProvider: createJevProvider(config.jev) });
const ctx: ExecutionContext = { clientId: 'live-continuity-probe', permissions: ['read', 'write'], allowedProjectRefs: null };
const checks: { name: string; expected: boolean; saved: boolean; expectedChoice: string; records: DecisionRecord[]; rejection?: string }[] = [];
try {
  for (const sample of samples) {
    const project = app.projectCreate({ name: '合成连续性验收', idempotencyKey: system.newRef('op') }, ctx); const scopeRef = project.scope.scopeRef;
    const assertion = (text: string, subjectRef: string, evidenceRef: string, timeLabel?: string, characterRef?: string): ClaimInput => ({ subjectRef, predicate: 'state', text, object: { kind: 'text', value: text }, perspective: characterRef ? { kind: 'belief', characterRef } : { kind: 'world' }, narrativeScope: timeLabel ? { timeLabel } : {}, status: 'adopted', evidenceRefs: [evidenceRef] });
    const first = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'seed', summary: '第一条合成设定', operations: [
      { action: 'entity_create', localRef: 'new:father', payload: { entityType: 'Character', data: { name: '父亲' } } },
      { action: 'entity_create', localRef: 'new:daughter', payload: { entityType: 'Character', data: { name: '女儿' } } },
      { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '合成用户原话', kind: 'user', excerpt: `在这个虚构故事里，${sample.first}` } } },
      { action: 'claim_create', localRef: 'new:first', claim: assertion(sample.first, 'new:father', 'new:source', 'unknownTime' in sample ? undefined : 'firstTime' in sample ? sample.firstTime : '当天晚上九点') },
    ] }, ctx);
    const ref = (localRef: string) => first.created.find(r => r.localRef === localRef)!.ref;
    const before = app.contentRead({ scopeRef }, ctx);
    const operations: ChangesCommitInput['operations'] = [
      { action: 'entity_create', localRef: 'new:second_source', payload: { entityType: 'Source', data: { title: '另一条合成用户原话', kind: 'user', excerpt: `在这个虚构故事里，${sample.second}` } } },
      { action: 'claim_create', localRef: 'new:second', claim: assertion(sample.second, ref('new:father'), 'new:second_source', 'unknownTime' in sample ? undefined : '当天晚上九点', 'belief' in sample ? ref('new:daughter') : undefined) },
    ];
    let saved = false; let rejected: BusinessError | undefined;
    try { await app.changesCommit({ scopeRef, expectedRevision: before.revision, idempotencyKey: 'second', summary: '测试第二条合成设定的采用', operations }, ctx); saved = true; }
    catch (error) { if (!(error instanceof BusinessError)) throw error; rejected = error; }
    const state = app.contentRead({ scopeRef }, ctx);
    const records = (saved ? state.claims.flatMap(c => c.decisionRefs) : rejected?.detail.decisionRef ? [rejected.detail.decisionRef] : []).map(decisionRef => app.decisionRead({ scopeRef, decisionRef }, ctx).record);
    checks.push({ name: sample.name, expected: sample.expected, saved, expectedChoice: sample.choice, records, ...(rejected ? { rejection: rejected.detail.code } : {}) });
    console.log(JSON.stringify({ name: sample.name, saved, expected: sample.expected, results: records.filter(r => r.request.scenario === 'continuity').map(r => ({ status: r.status, choice: r.provider.status === 'answered' ? r.provider.answer.choice : r.provider.reason })) }));
    if (!saved) assert.deepEqual(state, before);
  }
  for (const check of checks) {
    assert.equal(check.saved, check.expected, check.name);
    const record = check.records.find(r => r.request.scenario === 'continuity'); assert.ok(record, `${check.name} did not reach continuity check`);
    // Unknown scope is judged by the policy result, not the provider's top label alone.
    if (check.expectedChoice === 'uncertain') assert.equal(record.status, 'uncertain', check.name);
    else assert.equal(record.provider.status === 'answered' && record.provider.answer.choice, check.expectedChoice, check.name);
  }
} finally {
  await mkdir('.narrativeos/evidence', { recursive: true });
  await writeFile('.narrativeos/evidence/continuity-jev.json', JSON.stringify({ checkedAt: new Date().toISOString(), syntheticData: true, actualClientAppsTested: false, path: 'shared adopted-claim write → real evidence check → real continuity check → SQLite', checks }, null, 2) + '\n');
  db.close(); await rm(directory, { recursive: true, force: true });
}
