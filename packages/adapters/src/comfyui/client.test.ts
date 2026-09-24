import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkflowRecord } from '@narrativeos/contracts/production';
import { createComfyClient } from './client.js';

test('可调时长只替换已登记数值端口，并保留原始工作流和音视频连线', async () => {
  const graph: WorkflowRecord['graph'] = {
    '1': { class_type: 'LoadImage', inputs: { image: 'first.png' } },
    '2': { class_type: 'LoadImage', inputs: { image: 'second.png' } },
    '3': { class_type: 'Text', inputs: { text: 'draft' } },
    '4': { class_type: 'INTConstant', inputs: { value: 10 } },
    '5': { class_type: 'VideoAndAudio', inputs: { frames: ['4', 0], audio_frames: ['4', 0] } },
  };
  const workflow: WorkflowRecord = { workflowRef: 'workflow', version: 1, name: '短片测试', graph, graphHash: 'hash',
    promptPort: { nodeId: '3', inputName: 'text' }, durationControl: { port: { nodeId: '4', inputName: 'value' },
      unit: 'seconds', minimum: 1, maximum: 10, integer: true }, imageSlots: [
      { slotId: 'character', label: '人物', role: 'character', port: { nodeId: '1', inputName: 'image' } },
      { slotId: 'scene', label: '场景', role: 'scene', port: { nodeId: '2', inputName: 'image' } },
    ], outputNodeId: '5', source: { kind: 'ai', note: '测试映射' }, createdAt: '2026-09-24T00:00:00Z' };
  const originalFetch = globalThis.fetch;
  let submitted: WorkflowRecord['graph'] | undefined;
  globalThis.fetch = async (input, init) => {
    const path = String(input);
    if (path.endsWith('/upload/image')) return Response.json({ name: 'uploaded.png' });
    if (path.endsWith('/prompt')) {
      submitted = (JSON.parse(String(init?.body)) as { prompt: WorkflowRecord['graph'] }).prompt;
      return Response.json({ prompt_id: 'remote-1' });
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  try {
    const result = await createComfyClient().submit({ baseUrl: 'https://comfy.example.test', jobRef: 'job-1', workflow, graph,
      prompt: 'A quick reaction with three knocks and a clear offscreen voice.', generationDuration: 3,
      references: [{ slotId: 'character', sha256: 'a', mimeType: 'image/png' }, { slotId: 'scene', sha256: 'b', mimeType: 'image/png' }],
      readImage: async () => Buffer.from('image') });
    assert.equal(result.promptId, 'remote-1');
    assert.equal(submitted?.['4']?.inputs.value, 3);
    assert.deepEqual(submitted?.['5']?.inputs, { frames: ['4', 0], audio_frames: ['4', 0] });
    assert.equal(graph['4']?.inputs.value, 10);
  } finally { globalThis.fetch = originalFetch; }
});

test('ComfyUI SaveVideo 把 MP4 放在 images 字段时仍能回收，忽略缩略图', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ 'prompt-1': {
    status: { status_str: 'success', completed: true },
    outputs: { '20': { images: [
      { filename: 'preview.png', subfolder: '', type: 'temp' },
      { filename: 'director_00006_.mp4', subfolder: 'video', type: 'output' },
    ] } },
  } });
  try {
    assert.deepEqual(await createComfyClient().inspect({ baseUrl: 'https://comfy.example.test', promptId: 'prompt-1', outputNodeId: '20' }),
      { status: 'complete', filename: 'director_00006_.mp4', subfolder: 'video', type: 'output' });
  } finally { globalThis.fetch = originalFetch; }
});
