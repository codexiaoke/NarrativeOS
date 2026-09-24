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

test('导演台网页导出缺少隐藏输入描述时仍恢复时间线与声画参数', () => {
  const info = { MiniMaxH3Director: { input: { required: {
    model: ['MODEL'], task_type: ['STRING'], global_prompt: ['STRING'], frame_rate: ['INT'],
    total_frames: ['INT'], timeline_data: ['STRING'],
  } } }, SaveVideo: { input: { required: { video: ['VIDEO'] } } }, ModelSource: { input: { required: {} } } };
  const values: unknown[] = ['r2v', 'original prompt', '采样设置', 1, 42, 'fixed', 24, 864, 480, 864, 73,
    '{"segments":[]}', '高级采样', 25, 'res_multistep', 'simple', 12, 3, '性能', true, false, ''];
  const graph = convertUiWorkflow({ nodes: [
    { id: 1, type: 'MiniMaxH3Director', inputs: [{ name: 'model', link: 10 }], widgets_values: values },
    { id: 2, type: 'SaveVideo', inputs: [{ name: 'video', link: 11 }] },
    { id: 3, type: 'ModelSource', inputs: [], widgets_values: [] },
  ], links: [[10, 3, 0, 1, 0, 'MODEL'], [11, 1, 0, 2, 0, 'VIDEO']] }, info);
  assert.equal(graph['1']?.inputs.timeline_data, '{"segments":[]}');
  assert.equal(graph['1']?.inputs.total_frames, 73);
  assert.equal(graph['1']?.inputs.global_prompt, 'original prompt');
});

test('普通加载节点只保存 widgets_values 时按节点目录恢复参数', () => {
  const graph = convertUiWorkflow({ nodes: [
    { id: 1, type: 'UNETLoader', inputs: [], widgets_values: ['model.safetensors', 'default'] },
  ], links: [] }, { UNETLoader: { input: { required: {
    unet_name: [['model.safetensors']], weight_dtype: [['default', 'fp8']],
  }, optional: { model: ['MODEL', { forceInput: true }] } } } });
  assert.deepEqual(graph['1']?.inputs, { unet_name: 'model.safetensors', weight_dtype: 'default' });
});

test('新式动态输入按 ComfyUI API 的点号端口保留连线', () => {
  const graph = convertUiWorkflow({ nodes: [
    { id: 1, type: 'PrimitiveInt', inputs: [], widgets_values: [24] },
    { id: 2, type: 'ComfyMathExpression', inputs: [{ name: 'values.a', link: 10 }], widgets_values: ['a * 3 + 1'] },
  ], links: [[10, 1, 0, 2, 0, 'INT']] }, {
    PrimitiveInt: { input: { required: { value: ['INT'] } } },
    ComfyMathExpression: { input: { required: { expression: ['STRING'], values: ['COMFY_AUTOGROW_V3', { template: {} }] } } },
  });
  assert.deepEqual(graph['2']?.inputs, { expression: 'a * 3 + 1', 'values.a': ['1', 0] });
});

test('动态选项只保留当前分支的子字段并检查必需参数', () => {
  const info = { ResizeImageMaskNode: { input: { required: { resize_type: ['COMFY_DYNAMICCOMBO_V3', {
    options: [
      { key: 'scale longer dimension', inputs: { required: { longer_size: ['INT'] } } },
      { key: 'scale width', inputs: { required: { width: ['INT'] } } },
    ],
  }] } } } };
  const node = { id: 1, type: 'ResizeImageMaskNode', inputs: [], widgets_values_named: {
    resize_type: 'scale longer dimension', 'resize_type.longer_size': 1536, 'resize_type.width': 640,
  } };
  const graph = convertUiWorkflow({ nodes: [node], links: [] }, info);
  assert.deepEqual(graph['1']?.inputs, { resize_type: 'scale longer dimension', 'resize_type.longer_size': 1536 });
  assert.throws(() => convertUiWorkflow({ nodes: [{ ...node, widgets_values_named: { resize_type: 'scale longer dimension' } }], links: [] }, info), /resize_type.longer_size/);
});
