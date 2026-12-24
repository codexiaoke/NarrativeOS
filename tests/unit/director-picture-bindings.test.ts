import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { VideoPlanRecord, WorkflowRecord } from '@narrativeos/contracts/production';
import { describePictureBindings } from '../../packages/core/src/domain/production/director.js';

test('输入图编号由原图连线确定，不使用参考顺序、槽位名称或省略的槽位补位', () => {
  const workflow = { graph: {
    a: { class_type: 'LoadImage', inputs: { image: '' } }, b: { class_type: 'LoadImage', inputs: { image: '' } },
    h3: { class_type: 'MiniMaxH3ReferenceToVideo', inputs: { 'ref_images.ref_image_0': ['a', 0], 'ref_images.ref_image_4': ['b', 0] } },
  }, imageSlots: [
    { slotId: 'scene', label: '参考图片1', port: { nodeId: 'b', inputName: 'image' } },
    { slotId: 'person', label: '参考图片5', port: { nodeId: 'a', inputName: 'image' } },
  ] } as unknown as WorkflowRecord;
  const plan = { references: [{ slotId: 'scene' }, { slotId: 'person' }] } as VideoPlanRecord;
  assert.deepEqual(describePictureBindings(workflow, plan), [{ slotId: 'scene', pictureNumber: 5 }, { slotId: 'person', pictureNumber: 1 }]);
  assert.deepEqual(describePictureBindings(workflow, { ...plan, references: plan.references.slice(0, 1) }), [{ slotId: 'scene', pictureNumber: 5 }]);
  workflow.graph.h3!.inputs['ref_images.ref_image_2'] = ['a', 0];
  assert.deepEqual(describePictureBindings(workflow, plan), [{ slotId: 'scene', pictureNumber: 5 }], '同一输入流向多个编号时不猜测');
  workflow.graph.b!.class_type = 'CustomImageProcessor';
  assert.deepEqual(describePictureBindings(workflow, plan), [], '不推测未知节点处理后的图片身份');
});
