import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ContinuationSelection, WorkflowRecord } from '@narrativeos/contracts/production';
import { continuationWindowErrors } from '../../packages/core/src/domain/production/continuation.js';

const selection: ContinuationSelection = { slotId: 'av', sourceJobRef: 'source-job', artifactFilename: 'latent.safetensors', sha256: 'a'.repeat(64),
  sourceEndSeconds: 8, contextSeconds: 22 / 24, newContentStartSeconds: 22 / 24, newContentDurationSeconds: 170 / 24, note: 'Explicit decision' };
const workflow: WorkflowRecord = { workflowRef: 'workflow', version: 1, name: 'User graph', graphHash: 'graph-hash',
  graph: { '1': { class_type: 'NarrativeOSH3LatentLoader', inputs: { filename: '', sha256: '' } },
    '2': { class_type: 'NarrativeOSH3Continuation', inputs: { source_end_frames: 192, context_frames: 22 } } },
  promptPort: { nodeId: '3', inputName: 'text' }, outputNodeId: '4', imageSlots: [],
  latentSlots: [{ slotId: 'av', label: 'AV', format: 'narrativeos-h3-av-v1', port: { nodeId: '1', inputName: 'filename' }, sha256Port: { nodeId: '1', inputName: 'sha256' } }],
  continuationControls: { strategy: 'guide', unit: 'frames', sourceEndPort: { nodeId: '2', inputName: 'source_end_frames' }, contextPort: { nodeId: '2', inputName: 'context_frames' } },
  source: { kind: 'user', note: 'Provided API graph' }, createdAt: '2026-10-09T00:00:00Z' };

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
