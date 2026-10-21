import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { WorkflowRecord } from '@narrativeos/contracts/production';
import { imageReferenceGraph } from '@narrativeos/core/production';
import { registerWorkflowRecord } from '../../packages/core/src/domain/production/workflow-registration.js';

const raw = readFileSync('integrations/autodl/recommended/h3-v8-guide/versions/1.0.0/workflow-api.json', 'utf8');
const mapping = JSON.parse(readFileSync('integrations/autodl/recommended/h3-v8-guide/versions/1.0.0/input-mapping.json', 'utf8'));
const source = { kind: 'user' as const, note: '明确允许未用H3图片支路跳过。' };
const system = { newRef: () => 'workflow', now: () => '2026-10-21', fingerprint: (value: unknown) => JSON.stringify(value) };
const registration = () => ({ ...mapping, apiJson: raw, fileName: 'original.json', source,
  imageSlots: mapping.imageSlots.map((slot: WorkflowRecord['imageSlots'][number]) => ({ ...slot, optional: true })) });

test('原七图可显式映射为可选，源图保持不变，零图/少图/全图只影响声明的图片支路', () => {
  const workflow = registerWorkflowRecord(registration(), system);
  for (const indices of [[], [0, 1, 2], [0, 6], [0, 1, 2, 3, 4, 5, 6]]) {
    const ids = indices.map(i => workflow.imageSlots[i]!.slotId);
    const bound = imageReferenceGraph(workflow, ids);
    const imageEdges = Object.keys(bound['136']!.inputs).filter(key => key.startsWith('ref_images.'));
    assert.deepEqual(imageEdges, indices.map(i => `ref_images.ref_image_${i}`));
    for (const slot of workflow.imageSlots) assert.equal(!!bound[slot.port.nodeId], ids.includes(slot.slotId));
    for (const [id, node] of Object.entries(workflow.graph)) {
      if (id !== '136' && !workflow.imageSlots.some(slot => slot.port.nodeId === id)) assert.deepEqual(bound[id], node, `${id} unrelated node unchanged`);
    }
    assert.deepEqual(workflow.graph, JSON.parse(raw)); assert.deepEqual(workflow.sourceDefinition, JSON.parse(raw));
  }
});

test('共享图片支路、错误选择及原必填映射不会被跳过', () => {
  const input = registration();
  const graph = JSON.parse(raw);
  graph.shared = { class_type: 'PreviewImage', inputs: { images: ['137', 0] } };
  assert.throws(() => registerWorkflowRecord({ ...input, apiJson: JSON.stringify(graph) }, system), /可选LoadImage/);
  const workflow = registerWorkflowRecord(input, system);
  assert.throws(() => imageReferenceGraph(workflow, ['missing']));
  assert.throws(() => imageReferenceGraph(workflow, ['reference_1', 'reference_1']));
  const required = registerWorkflowRecord({ ...input, imageSlots: mapping.imageSlots }, system);
  assert.throws(() => imageReferenceGraph(required, []), /Missing required/);
  const corrupt = structuredClone(workflow); corrupt.graph.shared = graph.shared;
  assert.throws(() => imageReferenceGraph(corrupt, []), /shared image loader/);
});
