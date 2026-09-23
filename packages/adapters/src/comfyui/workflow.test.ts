import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertUiWorkflow } from './workflow.js';

test('云端网页工作流转换为 API 图时解析 Set/Get 引用并保留可替换输入', () => {
  const info = { LoadImage: { input: { required: { image: ['COMBO'] } } },
    Process: { input: { required: { image: ['IMAGE'], text: ['STRING'] } } },
    SaveVideo: { input: { required: { frames: ['IMAGE'] } } } };
  const graph = convertUiWorkflow({ nodes: [
    { id: 1, type: 'LoadImage', inputs: [{ name: 'image', widget: { name: 'image' } }], widgets_values: ['old.png'] },
    { id: 2, type: 'SetNode', inputs: [{ name: 'IMAGE', link: 10 }], widgets_values: ['reference'] },
    { id: 3, type: 'GetNode', inputs: [], widgets_values: ['reference'] },
    { id: 4, type: 'Process', inputs: [{ name: 'image', link: 11 }, { name: 'text', widget: { name: 'text' } }], widgets_values: ['old prompt'] },
    { id: 5, type: 'SaveVideo', inputs: [{ name: 'frames', link: 12 }] },
  ], links: [[10, 1, 0, 2, 0, 'IMAGE'], [11, 3, 0, 4, 0, 'IMAGE'], [12, 4, 0, 5, 0, 'IMAGE']] }, info);
  assert.deepEqual(graph['4']?.inputs, { image: ['1', 0], text: 'old prompt' });
  assert.equal(graph['2'], undefined); assert.equal(graph['3'], undefined);
  assert.deepEqual(graph['5']?.inputs, { frames: ['4', 0] });
});
