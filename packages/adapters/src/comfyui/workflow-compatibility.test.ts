import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkWorkflowMetadata } from './workflow-compatibility.js';
test('服务器兼容检查指出缺节点、固定模型、输入与连线，不将参考文件当成缺模型', () => {
  const metadata = { Model: { input: { required: { model_name: [['installed.safetensors']] } }, output: ['MODEL'] }, Image: { input: { required: { image: [['other.png']] } }, output: ['IMAGE'] }, Save: { input: { required: { video: ['VIDEO'] } }, output: [] } };
  const result = checkWorkflowMetadata({ '1': { class_type: 'Missing', inputs: {} }, '2': { class_type: 'Model', inputs: { model_name: 'missing.safetensors' } }, '3': { class_type: 'Image', inputs: { image: 'to-be-uploaded.png' } }, '4': { class_type: 'Save', inputs: { video: ['2', 8] } }, '5': { class_type: 'Save', inputs: {} } }, metadata);
  assert.deepEqual(result.issues.map(item => item.kind), ['node', 'model', 'connection', 'input']);
  assert.equal(result.status, 'issues');
  assert.equal(checkWorkflowMetadata({ '1': { class_type: 'Image', inputs: { image: '' } } }, metadata).status, 'ready');
  assert.throws(() => checkWorkflowMetadata({}, {})); assert.throws(() => checkWorkflowMetadata({}, { error: 'not metadata' }));
});
test('ComfyUI V3 展开的动态输入遵循模板必需成员，空可选参考不会误报缺少容器', () => {
  const autogrow = (template: Record<string, unknown>) => ['COMFY_AUTOGROW_V3', { template: { input: { required: { value: ['FLOAT,INT,BOOLEAN', {}] } }, ...template } }];
  const metadata = {
    Math: { input: { required: { expression: ['STRING'], values: autogrow({ names: ['a', 'b', 'c'], min: 2 }) } }, output: ['INT'] },
    References: { input: { required: { images: autogrow({ prefix: 'image_', min: 0, max: 3 }) } }, output: ['IMAGE'] },
    Source: { input: { required: {} }, output: ['INT'] },
  };
  const graph = { '1': { class_type: 'Source', inputs: {} }, '2': { class_type: 'Math', inputs: { expression: 'a + b', 'values.a': ['1', 0], 'values.b': 2 } }, '3': { class_type: 'References', inputs: {} } };
  const original = structuredClone(graph);
  assert.equal(checkWorkflowMetadata(graph, metadata).status, 'ready');
  assert.deepEqual(graph, original);
  const missing = checkWorkflowMetadata({ '2': { class_type: 'Math', inputs: { expression: 'a + b', 'values.a': 1, 'values.c': 3 } } }, metadata);
  assert.deepEqual(missing.issues.map(item => item.inputName), ['values.b']);
  const broken = checkWorkflowMetadata({ '3': { class_type: 'References', inputs: { 'images.image_0': ['missing', 0] } } }, metadata);
  assert.equal(broken.issues[0]?.kind, 'connection');
  const requiredPrefix = { ...metadata, References: { input: { required: { images: autogrow({ prefix: 'image_', min: 1, max: 3 }) } }, output: ['IMAGE'] } };
  assert.deepEqual(checkWorkflowMetadata({ '3': { class_type: 'References', inputs: {} } }, requiredPrefix).issues.map(item => item.inputName), ['images.image_0']);
});
