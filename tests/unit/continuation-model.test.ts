import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Value } from '@narrativeos/contracts/common';
import { VideoPlanSaveInputSchema, type ContinuationRecord, type LatentInspectOutput, type ProductionReadOutput } from '@narrativeos/contracts/production';
import { continuationCandidates, existingContinuationInput, inspectedSourceMatches, planSaveInput } from '../../apps/web/src/features/projects/continuation-model.js';
const hash = 'a'.repeat(64);
const continuation: ContinuationRecord = { slotId: 'previous', sourceJobRef: 'source-job', artifactFilename: 'latent.safetensors', sha256: hash,
  sourceEndSeconds: 73 / 24, contextSeconds: 22 / 24, newContentStartSeconds: 22 / 24, newContentDurationSeconds: 85 / 24, note: '接续她拿起本子的动作。',
  strategy: 'guide', sourcePlanRef: 'source-plan', sourcePlanVersion: 1, sourceWorkflowRef: 'source-workflow', sourceWorkflowVersion: 1,
  sourceWorkflowGraphHash: 'source-graph', sourceVideoSha256: hash, sourceArtifactSizeBytes: 1234 };
const plan: ProductionReadOutput['plans'][number] = { planRef: 'target-plan', version: 2, shotRef: 'shot', shotVersion: 1, narrativeFingerprint: 'narrative',
  promptRef: 'prompt', promptVersion: 3, workflowRef: 'workflow', workflowVersion: 1, generationDuration: 107 / 24, references: [
    { slotId: 'person', source: 'character', candidateRef: 'chosen-person', assetRef: 'person-image', sha256: hash, mimeType: 'image/png' },
  ], mediaReferences: [{ slotId: 'voice', assetRef: 'reference-audio', voiceRef: 'chosen-voice', voiceVersion: 2, kind: 'audio', sha256: hash, mimeType: 'audio/wav' }],
  continuation, connectionIntent: { kind: 'continuous', note: '同一动作继续，保持前段声源。' }, createdAt: '2026-10-09' };
test('续接界面只保存明确选择，fork去除自引用身份并保留公共参考，记录字段不冒充执行输入', () => {
  const choice = existingContinuationInput(plan)!;
  const input = planSaveInput('scope', 'revision', plan, 'once', true, { generationMode: 'latent_continuation', continuation: choice, connectionIntent: plan.connectionIntent!, generationDuration: plan.generationDuration! });
  assert.ok(Value.Check(VideoPlanSaveInputSchema, input)); assert.equal(input.planRef, undefined);
  assert.deepEqual(input.references, [{ slotId: 'person', source: 'character', candidateRef: 'chosen-person' }]);
  assert.deepEqual(input.mediaReferences, [{ slotId: 'voice', assetRef: 'reference-audio', voiceRef: 'chosen-voice' }]);
  assert.equal(input.generationMode, 'latent_continuation'); assert.equal(input.continuation?.sourceJobRef, 'source-job'); assert.ok(!('strategy' in choice)); assert.ok(!('sourcePlanVersion' in choice));
  const revised = planSaveInput('scope', 'revision', plan, 'next', false, {});
  assert.equal(revised.planRef, 'target-plan'); assert.equal(revised.continuation, undefined); assert.equal(revised.connectionIntent, undefined);
});
test('源候选按成功输出筛选，更新不自接，检查结果不能跨候选复用', () => {
  const job = (jobRef: string, planRef: string, status = 'succeeded') => ({ jobRef, planRef, planVersion: 1, status, output: { assetRef: 'video', sha256: hash, mimeType: 'video/mp4', sizeBytes: 1, createdAt: '2026-10-09' } });
  const data = { jobs: [job('own', plan.planRef), job('other', 'source-plan'), job('running', 'source-plan', 'running'), job('failed-with-video', 'source-plan', 'failed')] } as unknown as ProductionReadOutput;
  assert.deepEqual(continuationCandidates(data, plan, false).map(row => row.jobRef), ['other']);
  assert.deepEqual(continuationCandidates(data, plan, true).map(row => row.jobRef), ['own', 'other']);
  const inspection = { jobRef: 'other', status: 'available', metadata: { sha256: hash } } as LatentInspectOutput;
  assert.equal(inspectedSourceMatches(inspection, 'other'), true); assert.equal(inspectedSourceMatches(inspection, 'own'), false);
  assert.equal(inspectedSourceMatches({ ...inspection, status: 'corrupt' }, 'other'), false);
  const { metadata: _metadata, ...withoutMetadata } = inspection; assert.equal(inspectedSourceMatches(withoutMetadata, 'other'), false);
});
