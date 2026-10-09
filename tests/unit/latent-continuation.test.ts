import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ContinuationSelection, WorkflowRecord, VideoPlanRecord, ProductionState } from '@narrativeos/contracts/production';
import { continuationWindowErrors, continuationSourceDependencies, h3NativeWindowError } from '../../packages/core/src/domain/production/continuation.js';

const selection: ContinuationSelection = { slotId: 'av', sourceJobRef: 'source-job', artifactFilename: 'latent.safetensors', sha256: 'a'.repeat(64),
  sourceEndSeconds: 8, contextSeconds: 22 / 24, newContentStartSeconds: 22 / 24, newContentDurationSeconds: 170 / 24, note: 'Explicit decision' };
const workflow: WorkflowRecord = { workflowRef: 'workflow', version: 1, name: 'User graph', graphHash: 'graph-hash',
  graph: { '1': { class_type: 'NarrativeOSH3LatentLoader', inputs: { filename: '', sha256: '' } },
    '2': { class_type: 'NarrativeOSH3Continuation', inputs: { source_end_frames: 192, context_frames: 22 } } },
  promptPort: { nodeId: '3', inputName: 'text' }, outputNodeId: '4', imageSlots: [],
  latentSlots: [{ slotId: 'av', label: 'AV', format: 'narrativeos-h3-av-v1', port: { nodeId: '1', inputName: 'filename' }, sha256Port: { nodeId: '1', inputName: 'sha256' } }],
  continuationControls: { strategy: 'guide', unit: 'frames', sourceEndPort: { nodeId: '2', inputName: 'source_end_frames' }, contextPort: { nodeId: '2', inputName: 'context_frames' } },
  source: { kind: 'user', note: 'Provided API graph' }, createdAt: '2026-10-09T00:00:00Z' };

test('H3原生窗口不隐式向上吸附，15秒会变为362帧超界而14.375秒是合法345帧', () => {
  const nativeAlignFrames = (frames: number) => { while (frames % 17 !== 5) frames++; return frames; };
  // Pinned ComfyUI a4b5a045e56fc334903db8457b728b64e006119c:
  // comfy_extras/nodes_minimax_h3.py:38-51, align_frame_count / temporal_shape.
  assert.equal(nativeAlignFrames(15 * 24), 362);
  assert.ok(362 / 24 > 15);
  assert.ok(h3NativeWindowError(15)); assert.ok(h3NativeWindowError(362 / 24)); assert.ok(h3NativeWindowError(8.1));
  assert.equal(h3NativeWindowError(14.375), undefined); assert.equal(h3NativeWindowError(8), undefined);
});

test('原生H3续接按真实VAE网格校验结束点，其他声明节点不被强行套固定上下文', () => {
  assert.deepEqual(continuationWindowErrors(selection, 8, workflow), []);
  const movedEnd = { ...selection, sourceEndSeconds: 191 / 24 };
  assert.ok(continuationWindowErrors(movedEnd, 8, workflow).some(reason => reason.includes('17k+5')));
  assert.ok(continuationWindowErrors({ ...selection, contextSeconds: 39 / 24, newContentStartSeconds: 39 / 24, newContentDurationSeconds: 153 / 24 }, 8, workflow).length === 0);
  const otherDeclaredNode: WorkflowRecord = { ...workflow, graph: { ...workflow.graph, '2': { class_type: 'UserPixelBoundaryNode', inputs: { source_end_frames: 192, context_frames: 22 } } } };
  assert.deepEqual(continuationWindowErrors(movedEnd, 8, otherDeclaredNode), []);
  assert.ok(continuationWindowErrors({ ...selection, sourceEndSeconds: 7.99 }, 8, otherDeclaredNode).some(reason => reason.includes('完整视频帧')));
});

test('引导、硬保护与显式软重绘分开，净新增区间不含上下文且不能超过采样窗口', () => {
  assert.ok(continuationWindowErrors({ ...selection, newContentStartSeconds: 0 }, 8, workflow).length > 0);
  assert.ok(continuationWindowErrors({ ...selection, newContentDurationSeconds: 8 }, 8, workflow).length > 0);
  assert.ok(continuationWindowErrors({ ...selection, redrawStrength: 0.1 }, 8, workflow).length > 0);
  const redraw: WorkflowRecord = { ...workflow, continuationControls: { ...workflow.continuationControls!, strategy: 'guide_redraw', redrawPort: { nodeId: '2', inputName: 'redraw_strength' } } };
  assert.ok(continuationWindowErrors(selection, 8, redraw).length > 0);
  assert.ok(continuationWindowErrors({ ...selection, redrawStrength: 0 }, 8, redraw).length > 0);
  assert.deepEqual(continuationWindowErrors({ ...selection, redrawStrength: 0.1 }, 8, redraw), []);
});

function chainPlan(index: number): VideoPlanRecord {
  return { planRef: `plan-${index}`, version: 1, shotRef: `shot-${index}`, shotVersion: 1, narrativeFingerprint: 'fingerprint',
    promptRef: `prompt-${index}`, promptVersion: 1, workflowRef: workflow.workflowRef, workflowVersion: 1, references: [], generationDuration: 8, createdAt: workflow.createdAt,
    ...(index ? { continuation: { ...selection, sourceJobRef: `job-${index - 1}`, sourcePlanRef: `plan-${index - 1}`, sourcePlanVersion: 1,
      sourceWorkflowRef: workflow.workflowRef, sourceWorkflowVersion: 1, sourceWorkflowGraphHash: workflow.graphHash,
      sourceVideoSha256: 'b'.repeat(64), sourceArtifactSizeBytes: 128, strategy: 'guide' as const } } : {}) };
}

test('来源复核指纹覆盖超过200段的全部可达源，最远计划新增版本也会失效', () => {
  const plans = Array.from({ length: 513 }, (_, index) => chainPlan(index));
  const state: ProductionState = { scopeRef: 'scope', revision: 'revision', plans, shots: [], prompts: [], workflows: [], jobs: [], sequences: [] };
  const before = continuationSourceDependencies(state, plans[512]!, { entities: [] });
  assert.equal(before!.plans.length, 512);
  state.plans.push({ ...plans[0]!, version: 2, generationDuration: 9 });
  const after = continuationSourceDependencies(state, plans[512]!, { entities: [] });
  assert.notDeepEqual(after, before);
  assert.equal(after!.plans.find(row => row.planRef === 'plan-0' && row.version === 2)?.generationDuration, 9);
});

test('来源依赖遍历遇到重复或循环版本时按准确身份去重，不按长度截断或拒绝', () => {
  const origin = chainPlan(0), middle = chainPlan(1), target = chainPlan(2);
  origin.continuation = { ...middle.continuation!, sourcePlanRef: middle.planRef, sourceJobRef: 'job-1' };
  const state: ProductionState = { scopeRef: 'scope', revision: 'revision', plans: [origin, middle, target], shots: [], prompts: [], workflows: [], jobs: [], sequences: [] };
  const result = continuationSourceDependencies(state, target, { entities: [] });
  assert.equal(result!.plans.length, 2);
  assert.deepEqual(result!.plans.map(row => row.planRef).sort(), ['plan-0', 'plan-1']);
});
