import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { VideoPlanRecord, WorkflowRecord } from '@narrativeos/contracts/production';
import { generationModeErrors } from '../../packages/core/src/domain/production/generation-mode.js';

const workflow = { workflowRef: 'ordinary', imageSlots: [] } as unknown as WorkflowRecord;
const source = { slotId: 'previous' } as NonNullable<VideoPlanRecord['continuation']>;
test('草稿及旧方案不推断生成方式，提交须明确选择且不能静默降级', () => {
  assert.deepEqual(generationModeErrors({}, workflow), []);
  assert.equal(generationModeErrors({}, workflow, true).length, 1);
  assert.deepEqual(generationModeErrors({ generationMode: 'independent' }, workflow, true), []);
  assert.equal(generationModeErrors({ generationMode: 'independent', continuation: source }, workflow).length, 1);
  assert.deepEqual(generationModeErrors({ generationMode: 'latent_continuation' }, workflow), []);
  assert.equal(generationModeErrors({ generationMode: 'latent_continuation' }, workflow, true).length, 2);
  const capable = { ...workflow, latentSlots: [{ slotId: 'previous' }], continuationControls: { strategy: 'guide' } } as unknown as WorkflowRecord;
  assert.equal(generationModeErrors({ generationMode: 'latent_continuation' }, capable, true).length, 1);
  assert.deepEqual(generationModeErrors({ generationMode: 'latent_continuation', continuation: source }, capable, true), []);
  assert.equal(generationModeErrors({ continuation: source }, capable, true).length, 1, '已保存归档不能冒充明确选择');
});
