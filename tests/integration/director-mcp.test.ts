import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { Value, type Static, type TSchema } from '@narrativeos/contracts/common';
import { ProjectCreateOutputSchema } from '@narrativeos/contracts/projects';
import { ChangesCommitOutputSchema } from '@narrativeos/contracts/changes';
import { ProductionReadOutputSchema, ProductionWriteOutputSchema } from '@narrativeos/contracts/production';
import { VideoPlanReadOutputSchema, VideoInputsCompareOutputSchema } from '@narrativeos/contracts/production/director';
import { CreativeReviewReadOutputSchema, CreativeReviewWriteOutputSchema } from '@narrativeos/contracts/reviews';

test('MCP selects, saves and reads a complete director plan; HTTP shares the same frozen inputs without generation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-director-'));
  const server = bootstrap({ databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'),
    ontologyPath: resolve('ontologies/filmmaking/versions/0.4.0/manifest.json'), instanceId: 'director-test',
    credentials: [{ token: 'writer-fixture', context: { clientId: 'writer', permissions: ['read', 'write'], allowedProjectRefs: null } },
      { token: 'denied-fixture', context: { clientId: 'denied', permissions: ['read'], allowedProjectRefs: [] } }] });
  const client = new Client({ name: 'director', version: '1' });
  try {
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    await client.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp'), { requestInit: { headers: { authorization: 'Bearer writer-fixture' } } }) as unknown as Transport);
    async function call<T extends TSchema>(name: string, args: Record<string, unknown>, schema: T): Promise<Static<T>> {
      const result = await client.callTool({ name, arguments: args });
      assert.equal(result.isError, undefined, JSON.stringify(result)); assert.ok(Value.Check(schema, result.structuredContent), name);
      return result.structuredContent as Static<T>;
    }
    const project = await call('project_create', { name: '导演接口隔离验证', idempotencyKey: 'project' }, ProjectCreateOutputSchema), scopeRef = project.scope.scopeRef;
    const saved = await call('changes_commit', { scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'scene', summary: '钥匙交接', operations: [
      { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '交钥匙', blocks: [{ blockRef: 'new:action', kind: 'action', text: '递出钥匙，对方接稳后松手。' }] } } },
    ] }, ChangesCommitOutputSchema);
    const ref = (name: string) => saved.created.find(row => row.localRef === `new:${name}`)!.ref;
    let revision = (await call('production_read', { scopeRef }, ProductionReadOutputSchema)).revision, counter = 0;
    const source = { kind: 'user', note: '本机接口验证，无生成授权。' };
    async function write(name: string, args: Record<string, unknown>) {
      const result = await call(name, { scopeRef, expectedProductionRevision: revision, idempotencyKey: `write-${++counter}`, ...args }, ProductionWriteOutputSchema);
      revision = result.revision; return result;
    }
    const shots = [];
    for (const title of ['交接完成', '收好离开']) shots.push(await write('shot_save', { sceneRef: ref('scene'), blockRefs: [ref('action')], title, action: title, camera: '手和钥匙可见的双人中景', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source }));
    const prompt = await write('video_prompt_save', { shotRef: shots[0]!.ref, positive: '接稳钥匙之后才松手，随后转身离开。', source });
    const graph = { '1': { class_type: 'Text', inputs: { text: '' } }, '2': { class_type: 'Duration', inputs: { seconds: 6 } }, '3': { class_type: 'SaveVideo', inputs: {} } };
    const workflow = await write('workflow_register', { name: '原始用户图', fileName: 'fixture-api.json', apiJson: JSON.stringify(graph), promptPort: { nodeId: '1', inputName: 'text' },
      durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 15, integer: false }, imageSlots: [], outputNodeId: '3', source });
    const input = { shotRef: shots[0]!.ref, promptRef: prompt.ref, workflowRef: workflow.ref, references: [], generationDuration: 6, generationMode: 'independent',
      nativeTimeline: [{ shotRef: shots[0]!.ref, startSeconds: 0, durationSeconds: 3 }, { shotRef: shots[1]!.ref, startSeconds: 3, durationSeconds: 3 }] };
    const plan = await write('video_plan_save', input), selection = { scopeRef, planRef: plan.ref, planVersion: 1 };
    const old = await call('video_plan_read', selection, VideoPlanReadOutputSchema);
    assert.equal(old.duration.newContentSeconds, 6); assert.equal(old.duration.contextSeconds, 0); assert.equal(old.timeline.length, 2);
    assert.equal(old.promptBindings[0]!.text, '接稳钥匙之后才松手，随后转身离开。');
    let reviewRevision = (await call('creative_review_read', { scopeRef }, CreativeReviewReadOutputSchema)).revision;
    const reviewInput = { scopeRef, expectedReviewRevision: reviewRevision, idempotencyKey: 'plan-review', source,
      target: { kind: 'video_plan', ref: plan.ref, version: 1 }, goal: '核对最终文本与相邻镜头', coverage: '隔离样例的文字检查，未看视频',
      issues: [{ observation: '样例第二镜未说明从哪里离开', basis: '只有动作标题，不能交代出口', excerpt: '随后转身离开' }],
      checks: [{ area: '动作与空间', status: 'reviewed', observation: '核对两镜与最终文本，发现出口覆盖问题' }, { area: '完整声画', status: 'not_checked', observation: '本测试没有生成视频' }] };
    const reviewed = await call('creative_review_save', reviewInput, CreativeReviewWriteOutputSchema); reviewRevision = reviewed.revision;
    assert.equal((await call('creative_review_save', reviewInput, CreativeReviewWriteOutputSchema)).replayed, true);
    const badExcerpt = await client.callTool({ name: 'creative_review_save', arguments: { ...reviewInput, expectedReviewRevision: reviewRevision, idempotencyKey: 'bad-excerpt', issues: [{ ...reviewInput.issues[0], excerpt: '后来改写而原方案没有的句子' }] } });
    assert.equal(badExcerpt.isError, true);
    const emptyReview = await client.callTool({ name: 'creative_review_save', arguments: { ...reviewInput, expectedReviewRevision: reviewRevision, idempotencyKey: 'empty-review', issues: [], checks: undefined } });
    assert.equal(emptyReview.isError, true);
    const initialReview = await call('creative_review_read', { scopeRef, targetRef: plan.ref }, CreativeReviewReadOutputSchema);
    assert.equal(initialReview.records[0]?.kind === 'review' && initialReview.records[0].current, true);
    assert.deepEqual(initialReview.records[0]?.kind === 'review' && initialReview.records[0].record.checks, reviewInput.checks);
    await write('shot_save', { shotRef: shots[1]!.ref, sceneRef: ref('scene'), blockRefs: [ref('action')], title: '换了拍法', action: '反应先入镜', camera: '近景', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source });
    await write('video_plan_save', { ...input, planRef: plan.ref });
    const comparisonArgs = { scopeRef, left: { planRef: plan.ref, planVersion: 1 }, right: { planRef: plan.ref, planVersion: 2 } };
    const compared = await call('video_inputs_compare', comparisonArgs, VideoInputsCompareOutputSchema);
    assert.deepEqual(compared.changes, ['镜头与时间线']);
    const frozen = await call('video_plan_read', selection, VideoPlanReadOutputSchema);
    assert.equal(frozen.timeline[1]!.shot!.title, '收好离开');
    const afterVersionChange = await call('creative_review_read', { scopeRef, targetRef: plan.ref }, CreativeReviewReadOutputSchema);
    assert.equal(afterVersionChange.records[0]?.kind === 'review' && afterVersionChange.records[0].current, false);
    const staleCursor = await client.callTool({ name: 'creative_review_read', arguments: { scopeRef, targetRef: plan.ref, catalogVersion: initialReview.catalogVersion } });
    assert.equal(staleCursor.isError, true);
    const revised = await call('creative_revision_save', { scopeRef, expectedReviewRevision: reviewRevision, idempotencyKey: 'plan-revision', source, issueRefs: reviewed.issueRefs,
      target: { kind: 'video_plan', ref: plan.ref, version: 2 }, changes: '样例改变第二镜安排，待复查' }, CreativeReviewWriteOutputSchema); reviewRevision = revised.revision;
    const rechecked = await call('creative_recheck_save', { scopeRef, expectedReviewRevision: reviewRevision, idempotencyKey: 'plan-recheck', source, revisionRef: revised.ref,
      findings: [{ issueRef: reviewed.issueRefs[0], status: 'persists', observation: '修改拍法后仍未写清出口' }], newConcerns: ['空间仍不明确，不能当作解决'] }, CreativeReviewWriteOutputSchema); reviewRevision = rechecked.revision;
    const partial = await call('creative_review_save', { ...reviewInput, expectedReviewRevision: reviewRevision, idempotencyKey: 'plan-partial-review', target: { kind: 'video_plan', ref: plan.ref, version: 2 },
      issues: [], checks: [{ area: '声音接缝', status: 'not_checked', observation: '没有原声，空问题列表不是通过' }] }, CreativeReviewWriteOutputSchema);
    reviewRevision = partial.revision;
    const planReviews = await call('creative_review_read', { scopeRef, targetRef: plan.ref }, CreativeReviewReadOutputSchema);
    assert.ok(planReviews.records.some(row => row.kind === 'recheck' && row.record.findings[0]?.status === 'persists'));
    assert.ok(planReviews.records.some(row => row.kind === 'review' && row.current && !row.record.issues.length && row.record.checks?.[0]?.status === 'not_checked'));
    for (const [path, args, expected] of [['/api/production/plan/read', selection, frozen], ['/api/production/inputs/compare', comparisonArgs, compared], ['/api/reviews/read', { scopeRef, targetRef: plan.ref }, planReviews]] as const) {
      const http = await fetch(address + path, { method: 'POST', headers: { authorization: 'Bearer writer-fixture', 'content-type': 'application/json' }, body: JSON.stringify(args) });
      assert.equal(http.status, 200); assert.deepEqual(await http.json(), expected);
      const denied = await fetch(address + path, { method: 'POST', headers: { authorization: 'Bearer denied-fixture', 'content-type': 'application/json' }, body: JSON.stringify(args) });
      assert.equal(denied.status, 403);
    }
    // A client continues after a failed repair. Saving shots and prompts alone
    // must not replace frozen plan inputs; the revised plan must bind them.
    const repairSource = { kind: 'ai', note: '隔离测试按已有返修委托执行；纸面复查不代表声画验收。' };
    const handoff = '女儿右手接稳钥匙后父亲松手；父亲留门边，女儿转向楼梯口并迈下第一阶。';
    const exit = '从同一只脚落下第一阶接起，女儿沿楼梯下行，父亲仍留门边。';
    await write('shot_save', { shotRef: shots[0]!.ref, sceneRef: ref('scene'), blockRefs: [ref('action')], title: '接稳钥匙走向楼梯', action: handoff,
      camera: '交接时双手可见，随后同侧跟随至楼梯口', durationSeconds: 7, characterRefs: [], visualSubjectRefs: [], source: repairSource });
    await write('shot_save', { shotRef: shots[1]!.ref, sceneRef: ref('scene'), blockRefs: [ref('action')], title: '同一步接下楼', action: exit,
      camera: '楼梯侧面同轴接同一步', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source: repairSource });
    const finalPrompt = `${handoff}在第一阶的同一步切到楼梯侧面。${exit}`;
    await write('video_prompt_save', { promptRef: prompt.ref, shotRef: shots[0]!.ref, positive: finalPrompt, source: repairSource });
    const beforePlanSave = await call('video_plan_read', { ...selection, planVersion: 2 }, VideoPlanReadOutputSchema);
    assert.equal(beforePlanSave.timeline[1]!.shot!.action, '反应先入镜');
    assert.equal(beforePlanSave.promptBindings[0]!.text, old.promptBindings[0]!.text);
    const repaired = await write('video_plan_save', { ...input, planRef: plan.ref, generationDuration: 10,
      nativeTimeline: [{ shotRef: shots[0]!.ref, startSeconds: 0, durationSeconds: 7 }, { shotRef: shots[1]!.ref, startSeconds: 7, durationSeconds: 3 }] });
    const latest = await call('video_plan_read', { ...selection, planVersion: 3 }, VideoPlanReadOutputSchema);
    assert.equal(latest.plan.version, repaired.version);
    assert.equal(latest.timeline[0]!.shot!.action, handoff); assert.equal(latest.timeline[1]!.shot!.action, exit);
    assert.equal(latest.promptBindings[0]!.text, finalPrompt); assert.equal(latest.duration.newContentSeconds, 10);
    const repairedInputs = await call('video_inputs_compare', { scopeRef, left: { planRef: plan.ref, planVersion: 2 }, right: { planRef: plan.ref, planVersion: 3 } }, VideoInputsCompareOutputSchema);
    assert.deepEqual(repairedInputs.changes, ['提示词', '镜头与时间线', '生成长度']);
    const repairedRevision = await call('creative_revision_save', { scopeRef, expectedReviewRevision: reviewRevision, idempotencyKey: 'repair-again', source: repairSource,
      issueRefs: reviewed.issueRefs, target: { kind: 'video_plan', ref: plan.ref, version: 3 }, changes: '实际同步两镜、最终端口文本与方案，写明门边到楼梯的去向；时长仅为样例安排。' }, CreativeReviewWriteOutputSchema);
    const repairedRecheck = await call('creative_recheck_save', { scopeRef, expectedReviewRevision: repairedRevision.revision, idempotencyKey: 'recheck-again', source: repairSource,
      revisionRef: repairedRevision.ref, findings: [{ issueRef: reviewed.issueRefs[0], status: 'resolved', observation: '准确新版的两镜及最终提示已写清出口和同一步接续，仅复查纸面覆盖。' }],
      newConcerns: ['实际动作时长、运动和声音尚无素材，未验收。'] }, CreativeReviewWriteOutputSchema);
    await call('creative_review_save', { ...reviewInput, expectedReviewRevision: repairedRecheck.revision, idempotencyKey: 'complete-repaired-review', source: repairSource,
      target: { kind: 'video_plan', ref: plan.ref, version: 3 }, issues: [], checks: [
        { area: '完整纸面输入', status: 'reviewed', observation: '回读的两镜、最终提示与新方案一致；原出口覆盖问题在文字中已修正。' },
        { area: '实际动作时间', status: 'uncertain', observation: '十秒是测试输入，没有试演或生成证据。' },
        { area: '完整声画', status: 'not_checked', observation: '没有生成视频；不从文字推定声画通过。' },
      ] }, CreativeReviewWriteOutputSchema);
    const completed = await call('creative_review_read', { scopeRef, targetRef: plan.ref }, CreativeReviewReadOutputSchema);
    assert.ok(completed.records.some(row => row.kind === 'recheck' && !row.current && row.record.findings[0]?.status === 'persists'));
    assert.ok(completed.records.some(row => row.kind === 'recheck' && row.current && row.record.revisionRef === repairedRevision.ref && row.record.findings[0]?.status === 'resolved'));
    assert.ok(completed.records.some(row => row.kind === 'review' && row.current && row.record.checks?.some(check => check.status === 'not_checked')));
    const unchanged = await call('video_plan_read', selection, VideoPlanReadOutputSchema);
    assert.equal(unchanged.timeline[1]!.shot!.title, '收好离开'); assert.equal(unchanged.promptBindings[0]!.text, old.promptBindings[0]!.text);
    const end = await call('production_read', { scopeRef }, ProductionReadOutputSchema);
    assert.equal(end.revision, revision); assert.equal(end.jobs.length, 0); assert.equal(end.videoAdoptions?.length, 0);
  } finally { await client.close(); await server.close(); await rm(directory, { recursive: true, force: true }); }
});
