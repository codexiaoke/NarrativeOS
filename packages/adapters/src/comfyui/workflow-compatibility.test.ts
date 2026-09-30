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
