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

test('单图导演台在一次提交中同步替换时间线提示词、参考和负面限制', async () => {
  const timeline = { global: { prompt: 'old', refs: [{ imageFile: 'old.png', fileName: 'old.png' }] },
    segments: [{ prompt: 'old', negativePrompt: 'old negative', refs: [{ imageFile: 'old.png', fileName: 'old.png' }] }],
    batchWorkspaces: { r2v: { segments: [{ prompt: 'old', negativePrompt: 'old negative', refs: [{ imageFile: 'old.png', fileName: 'old.png' }] }] } },
    output: { audioMode: 'generate' } };
  const graph: WorkflowRecord['graph'] = {
    '12': { class_type: 'MiniMaxH3Director', inputs: { global_prompt: 'old', timeline_data: JSON.stringify(timeline) } },
    '6': { class_type: 'CreateVideo', inputs: { images: ['12', 0], audio: ['12', 1] } },
    '7': { class_type: 'SaveVideo', inputs: { video: ['6', 0] } },
  };
  const target = (jsonPath: (string | number)[]) => ({ nodeId: '12', inputName: 'timeline_data', jsonPath });
  const workflow: WorkflowRecord = { workflowRef: 'director', version: 1, name: '用户导演台', graph, graphHash: 'hash',
    promptPort: { nodeId: '12', inputName: 'global_prompt' }, promptMirrors: [
      target(['global', 'prompt']), target(['segments', 0, 'prompt']), target(['batchWorkspaces', 'r2v', 'segments', 0, 'prompt']),
    ], negativePort: target(['segments', 0, 'negativePrompt']),
    negativeMirrors: [target(['batchWorkspaces', 'r2v', 'segments', 0, 'negativePrompt'])],
    imageSlots: [{ slotId: 'face', label: '人物脸部', role: 'character', port: target(['global', 'refs', 0, 'imageFile']),
      mirrorPorts: [target(['global', 'refs', 0, 'fileName']), target(['segments', 0, 'refs', 0, 'imageFile']),
        target(['segments', 0, 'refs', 0, 'fileName']), target(['batchWorkspaces', 'r2v', 'segments', 0, 'refs', 0, 'imageFile']),
        target(['batchWorkspaces', 'r2v', 'segments', 0, 'refs', 0, 'fileName'])] }],
    outputNodeId: '7', source: { kind: 'ai', note: '用户工作流映射' }, createdAt: '2026-09-24T00:00:00Z' };
  const originalFetch = globalThis.fetch;
  let submitted: WorkflowRecord['graph'] | undefined;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith('/upload/image')) return Response.json({ name: 'uploaded.png' });
    if (String(input).endsWith('/prompt')) {
      submitted = (JSON.parse(String(init?.body)) as { prompt: WorkflowRecord['graph'] }).prompt;
      return Response.json({ prompt_id: 'one-pass-1' });
    }
    throw new Error('Unexpected request');
  };
  try {
    await createComfyClient().submit({ baseUrl: 'https://comfy.example.test', jobRef: 'job-2', workflow, graph,
      prompt: 'New visible action and exact line.', negativePrompt: 'No on-screen text.',
      references: [{ slotId: 'face', sha256: 'a', mimeType: 'image/png' }], readImage: async () => Buffer.from('image') });
    const actual = JSON.parse(String(submitted?.['12']?.inputs.timeline_data));
    assert.equal(submitted?.['12']?.inputs.global_prompt, 'New visible action and exact line.');
    assert.equal(actual.global.prompt, 'New visible action and exact line.');
    assert.equal(actual.segments[0].prompt, 'New visible action and exact line.');
    assert.equal(actual.batchWorkspaces.r2v.segments[0].prompt, 'New visible action and exact line.');
    assert.equal(actual.global.refs[0].imageFile, 'uploaded.png');
    assert.equal(actual.segments[0].refs[0].fileName, 'uploaded.png');
    assert.equal(actual.batchWorkspaces.r2v.segments[0].refs[0].fileName, 'uploaded.png');
    assert.equal(actual.segments[0].negativePrompt, 'No on-screen text.');
    assert.equal(actual.output.audioMode, 'generate');
    assert.deepEqual(submitted?.['6']?.inputs, { images: ['12', 0], audio: ['12', 1] });
    assert.equal(JSON.parse(String(graph['12']?.inputs.timeline_data)).global.prompt, 'old');
  } finally { globalThis.fetch = originalFetch; }
});
