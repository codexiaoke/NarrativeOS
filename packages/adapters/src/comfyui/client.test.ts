import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkflowRecord } from '@narrativeos/contracts/production';
import { createComfyClient } from './client.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

test('可选H3图片只上传有效素材，未用LoadImage及旧文件不进入执行图，模型与AV链不变', async () => {
  const graph = JSON.parse(readFileSync('integrations/autodl/recommended/h3-v8-guide/versions/1.0.0/workflow-api.json', 'utf8'));
  const mapping = JSON.parse(readFileSync('integrations/autodl/recommended/h3-v8-guide/versions/1.0.0/input-mapping.json', 'utf8'));
  const workflow: WorkflowRecord = { ...mapping, graph, sourceDefinition: structuredClone(graph), workflowRef: 'optional-h3', version: 2,
    graphHash: 'original', imageSlots: mapping.imageSlots.map((s: WorkflowRecord['imageSlots'][number]) => ({ ...s, optional: true })),
    source: { kind: 'user', note: '允许跳过未用图片支路' }, createdAt: '2026-10-21' };
  const previousFetch = globalThis.fetch;
  const submitted: WorkflowRecord['graph'][] = []; let uploads = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/upload/image')) { uploads++; return Response.json({ name: `selected-${uploads}.png` }); }
    if (String(url).endsWith('/prompt')) { submitted.push(JSON.parse(String(init?.body)).prompt); return Response.json({ prompt_id: 'optional' }); }
    throw new Error('Unexpected network request');
  };
  try {
    for (const indices of [[], [0, 2, 6]]) await createComfyClient().submit({ baseUrl: 'https://example.test', jobRef: 'optional', workflow, graph,
      prompt: 'Only the selected independent reference assets.', generationDuration: 5.875,
      references: indices.map(i => ({ slotId: workflow.imageSlots[i]!.slotId, sha256: String(i), mimeType: 'image/png' })),
      readImage: async () => Buffer.from('selected image') });
    assert.equal(uploads, 3);
    assert.equal(Object.keys(submitted[0]!['136']!.inputs).some(k => k.startsWith('ref_images.')), false);
    assert.deepEqual(Object.keys(submitted[1]!['136']!.inputs).filter(k => k.startsWith('ref_images.')), ['ref_images.ref_image_0', 'ref_images.ref_image_2', 'ref_images.ref_image_6']);
    for (const bound of submitted) {
      for (const [id, node] of Object.entries(graph)) if (!['137', '139', '144', '151', '4004', '4005', '4006', '136', '132', '664'].includes(id)) assert.deepEqual(bound[id], node);
      assert.equal(JSON.stringify(bound).includes('Untitled'), false);
    }
    assert.equal(graph['137'].inputs.image, 'Untitled(3).jpg'); assert.equal(graph['132'].inputs.value, 10.125);
  } finally { globalThis.fetch = previousFetch; }
});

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

test('双镜头导演台把不同镜头提示词和参考写进同一声画工作流请求', async () => {
  const timeline = { totalFrames: 146, frameRate: 24,
    segments: [
      { start: 0, length: 73, prompt: 'old first', negativePrompt: 'old negative first', refs: [{ imageFile: 'old-first.png' }], refAudios: [{ fileName: 'old.wav' }] },
      { start: 73, length: 73, prompt: 'old second', negativePrompt: 'old negative second', refs: [{ imageFile: 'old-second.png' }] },
    ], output: { audioMode: 'generate' } };
  const graph: WorkflowRecord['graph'] = {
    '12': { class_type: 'MiniMaxH3Director', inputs: { global_prompt: 'old global', local_prompts: 'old first | old second', timeline_data: JSON.stringify(timeline) } },
    '7': { class_type: 'SaveVideo', inputs: { frames: ['12', 0], audio: ['12', 1] } },
  };
  const target = (jsonPath: (string | number)[]) => ({ nodeId: '12', inputName: 'timeline_data', jsonPath });
  const workflow: WorkflowRecord = { workflowRef: 'two-shot-director', version: 1, name: '双镜头有声导演台', graph, graphHash: 'hash',
    promptPort: { nodeId: '12', inputName: 'global_prompt' },
    shotPromptJoin: { port: { nodeId: '12', inputName: 'local_prompts' }, separator: '|' },
    shotPromptSlots: [
      { slotId: 'first', label: '第一镜', port: target(['segments', 0, 'prompt']),
        negativePort: target(['segments', 0, 'negativePrompt']),
        startFramesPort: target(['segments', 0, 'start']), lengthFramesPort: target(['segments', 0, 'length']) },
      { slotId: 'second', label: '第二镜', port: target(['segments', 1, 'prompt']),
        negativePort: target(['segments', 1, 'negativePrompt']),
        startFramesPort: target(['segments', 1, 'start']), lengthFramesPort: target(['segments', 1, 'length']) },
    ], frameRatePort: target(['frameRate']), totalFramesPort: target(['totalFrames']),
    imageSlots: [
      { slotId: 'first-image', label: '第一镜人物', role: 'character', shotSlotId: 'first', port: target(['segments', 0, 'refs', 0, 'imageFile']) },
      { slotId: 'second-image', label: '第二镜人物', role: 'character', shotSlotId: 'second', port: target(['segments', 1, 'refs', 0, 'imageFile']) },
    ], referenceMediaSlots: [{ slotId: 'knocks', label: '三下敲门参考', kind: 'audio', shotSlotId: 'first',
      port: target(['segments', 0, 'refAudios', 0, 'fileName']) }],
    outputNodeId: '7', source: { kind: 'ai', note: '按实际时间线字段登记。' }, createdAt: '2026-09-24T00:00:00Z' };
  const originalFetch = globalThis.fetch;
  let submitted: WorkflowRecord['graph'] | undefined, submissionCount = 0, uploadCount = 0;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith('/upload/image')) { uploadCount++; const file = (init?.body as FormData).get('image') as File;
      return Response.json({ name: `uploaded-${uploadCount}.${file.name.split('.').at(-1)}` }); }
    if (String(input).endsWith('/prompt')) {
      submissionCount++; submitted = (JSON.parse(String(init?.body)) as { prompt: WorkflowRecord['graph'] }).prompt;
      return Response.json({ prompt_id: 'two-shot-one-job' });
    }
    throw new Error('Unexpected request');
  };
  try {
    const result = await createComfyClient().submit({ baseUrl: 'https://comfy.example.test', jobRef: 'job-two-shots', workflow, graph,
      prompt: 'The same bedroom and person throughout.', shotPrompts: [
        { slotId: 'first', prompt: 'He reacts to three knocks; the sound is outside the closed door.', negativePrompt: 'No extra knocks.' },
        { slotId: 'second', prompt: 'He turns toward the door; his mother speaks from the hallway.', negativePrompt: 'No visible woman.' },
      ], references: [
        { slotId: 'first-image', sha256: 'a', mimeType: 'image/png' },
        { slotId: 'second-image', sha256: 'b', mimeType: 'image/png' },
      ], mediaReferences: [{ slotId: 'knocks', sha256: 'c', kind: 'audio', mimeType: 'audio/wav' }],
      readImage: async () => Buffer.from('image'), readReferenceMedia: async () => Buffer.from('RIFF WAVE') });
    assert.equal(result.promptId, 'two-shot-one-job');
    assert.equal(submissionCount, 1); assert.equal(uploadCount, 3);
    const actual = JSON.parse(String(submitted?.['12']?.inputs.timeline_data));
    assert.equal(actual.segments[0].prompt, 'He reacts to three knocks; the sound is outside the closed door.');
    assert.equal(actual.segments[1].prompt, 'He turns toward the door; his mother speaks from the hallway.');
    assert.equal(submitted?.['12']?.inputs.local_prompts,
      'He reacts to three knocks; the sound is outside the closed door.|He turns toward the door; his mother speaks from the hallway.');
    assert.equal(actual.segments[0].negativePrompt, 'No extra knocks.');
    assert.equal(actual.segments[1].negativePrompt, 'No visible woman.');
    assert.equal(actual.segments[0].refs[0].imageFile, 'uploaded-1.png');
    assert.equal(actual.segments[1].refs[0].imageFile, 'uploaded-2.png');
    assert.equal(actual.segments[0].refAudios[0].fileName, 'uploaded-3.wav');
    assert.deepEqual(submitted?.['7']?.inputs, { frames: ['12', 0], audio: ['12', 1] });
    assert.equal(JSON.parse(String(graph['12']?.inputs.timeline_data)).segments[0].prompt, 'old first');
    assert.equal(graph['12']?.inputs.local_prompts, 'old first | old second');
    await assert.rejects(createComfyClient().submit({ baseUrl: 'https://comfy.example.test', jobRef: 'invalid-joined-prompt',
      workflow, graph, prompt: 'global', shotPrompts: [
        { slotId: 'first', prompt: 'wrong | extra split' }, { slotId: 'second', prompt: 'second' },
      ], references: [], readImage: async () => Buffer.from('image') }));
    assert.equal(uploadCount, 3, '分隔符冲突应在上传参考素材前拒绝');
  } finally { globalThis.fetch = originalFetch; }
});

test('多槽位导演台只替换已声明提示与参考，保留十五秒原图', async () => {
  const shotCount = 15, framesPerShot = 24, totalFrames = shotCount * framesPerShot;
  const segments = Array.from({ length: shotCount }, (_, index) => ({
    start: index * framesPerShot, length: framesPerShot, prompt: `old shot ${index + 1}`,
    type: 'image', imageFile: `old-${index + 1}.png`,
  }));
  const timeline = { global_prompt: 'old global', normalDurationFrames: totalFrames, segments,
    audioSegments: [{ start: 0, length: 156, audioDurationFrames: totalFrames, audioFile: 'old.wav' }], inpaint_audio: true };
  const graph: WorkflowRecord['graph'] = {
    '46': { class_type: 'LTXDirector', inputs: { duration_frames: totalFrames, end_frame: totalFrames, frame_rate: 24,
      global_prompt: 'old global', local_prompts: segments.map(item => item.prompt).join('|'),
      timeline_data: JSON.stringify(timeline) } },
    '201': { class_type: 'CreateVideo', inputs: { images: ['94', 0], audio: ['16', 0], fps: ['46', 6] } },
    '202': { class_type: 'SaveVideo', inputs: { video: ['201', 0] } },
  };
  const target = (jsonPath: (string | number)[]) => ({ nodeId: '46', inputName: 'timeline_data', jsonPath });
  const workflow: WorkflowRecord = { workflowRef: 'fifteen-shot-director', version: 1, name: '十五秒有声导演台',
    graph, graphHash: 'hash', promptPort: { nodeId: '46', inputName: 'global_prompt' },
    promptMirrors: [target(['global_prompt'])],
    shotPromptJoin: { port: { nodeId: '46', inputName: 'local_prompts' }, separator: '|' },
    shotPromptSlots: segments.map((_, index) => ({ slotId: `shot-${index + 1}`, label: `镜头${index + 1}`,
      port: target(['segments', index, 'prompt']), startFramesPort: target(['segments', index, 'start']),
      lengthFramesPort: target(['segments', index, 'length']) })),
    frameRatePort: { nodeId: '46', inputName: 'frame_rate' },
    imageSlots: segments.map((_, index) => ({ slotId: `image-${index + 1}`, label: `镜头${index + 1}参考`,
      role: 'storyboard', shotSlotId: `shot-${index + 1}`, port: target(['segments', index, 'imageFile']) })),
    referenceMediaSlots: [{ slotId: 'opening-audio', label: '开场声音条件', kind: 'audio',
      shotSlotId: 'shot-1', port: target(['audioSegments', 0, 'audioFile']) }],
    outputNodeId: '202', source: { kind: 'ai', note: '测试动态槽位' }, createdAt: '2026-09-25T00:00:00Z' };
  const originalFetch = globalThis.fetch;
  let submitted: WorkflowRecord['graph'] | undefined, submissions = 0, uploads = 0;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith('/upload/image')) { const file = (init?.body as FormData).get('image') as File;
      return Response.json({ name: `reference-${++uploads}.${file.name.split('.').at(-1)}` }); }
    if (String(input).endsWith('/prompt')) {
      submissions++;
      submitted = (JSON.parse(String(init?.body)) as { prompt: WorkflowRecord['graph'] }).prompt;
      return Response.json({ prompt_id: 'fifteen-second-one-job' });
    }
    throw new Error(`Unexpected request: ${String(input)}`);
  };
  try {
    const prompts = segments.map((_, index) => `Shot ${index + 1}: one specific one-second action and sound.`);
    const result = await createComfyClient().submit({ baseUrl: 'https://comfy.example.test', jobRef: 'job-fifteen-shots',
      workflow, graph, prompt: 'Same character, apartment and left-bed/right-door geography throughout.',
      shotPrompts: prompts.map((prompt, index) => ({ slotId: `shot-${index + 1}`, prompt })),
      references: segments.map((_, index) => ({ slotId: `image-${index + 1}`, sha256: `image-${index + 1}`, mimeType: 'image/png' })),
      mediaReferences: [{ slotId: 'opening-audio', sha256: 'audio', kind: 'audio', mimeType: 'audio/wav' }],
      readImage: async () => Buffer.from('image'), readReferenceMedia: async () => Buffer.from('RIFF WAVE') });
    assert.equal(result.promptId, 'fifteen-second-one-job');
    assert.equal(submissions, 1); assert.equal(uploads, shotCount + 1);
    const actual = JSON.parse(String(submitted?.['46']?.inputs.timeline_data));
    assert.equal(submitted?.['46']?.inputs.duration_frames, totalFrames);
    assert.equal(actual.normalDurationFrames, totalFrames);
    assert.equal(actual.segments.length, shotCount);
    assert.deepEqual(actual.segments.map((item: { prompt: string }) => item.prompt), prompts);
    assert.equal(submitted?.['46']?.inputs.local_prompts, prompts.join('|'));
    assert.deepEqual(actual.segments.map((item: { imageFile: string }) => item.imageFile),
      segments.map((_, index) => `reference-${index + 1}.png`));
    assert.equal(actual.audioSegments[0].audioFile, `reference-${shotCount + 1}.wav`);
    assert.deepEqual(submitted?.['201']?.inputs.audio, ['16', 0]);
    assert.deepEqual(submitted?.['202']?.inputs.video, ['201', 0]);
    assert.equal(JSON.parse(String(graph['46']?.inputs.timeline_data)).segments[0].prompt, 'old shot 1');
  } finally { globalThis.fetch = originalFetch; }
});

test('云端取消只针对指定任务，不调用全局 interrupt', async () => {
  const originalFetch = globalThis.fetch;
  const paths: string[] = [];
  globalThis.fetch = async input => { paths.push(String(input)); return Response.json({ cancelled: true }); };
  try {
    assert.equal(await createComfyClient().cancel?.({ baseUrl: 'https://comfy.example.test', promptId: 'prompt-42' }), true);
    assert.deepEqual(paths, ['https://comfy.example.test/api/jobs/prompt-42/cancel']);
  } finally { globalThis.fetch = originalFetch; }
});

test('原生 ComfyUI 无取消扩展时，已消失的旧任务可核对结束且不影响其他任务', async () => {
  const originalFetch = globalThis.fetch, paths: string[] = [];
  globalThis.fetch = async input => {
    const path = String(input); paths.push(path);
    if (path.endsWith('/cancel')) return new Response(null, { status: 404 });
    if (path.endsWith('/queue')) return Response.json({ queue_running: [[0, 'other-job', {}, {}]], queue_pending: [] });
    if (path.endsWith('/history/old-job')) return Response.json({});
    throw new Error(`Unexpected request: ${path}`);
  };
  try {
    assert.equal(await createComfyClient().cancel?.({ baseUrl: 'https://comfy.example.test', promptId: 'old-job' }), true);
    assert.deepEqual(paths, ['https://comfy.example.test/api/jobs/old-job/cancel', 'https://comfy.example.test/queue', 'https://comfy.example.test/history/old-job']);
  } finally { globalThis.fetch = originalFetch; }
});

test('取消扩展返回 cancelled false 时，也核对指定旧任务是否已经消失', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async input => {
    const path = String(input);
    if (path.endsWith('/cancel')) return Response.json({ cancelled: false });
    if (path.endsWith('/queue')) return Response.json({ queue_running: [], queue_pending: [] });
    if (path.endsWith('/history/old-job')) return Response.json({});
    throw new Error(`Unexpected request: ${path}`);
  };
  try {
    assert.equal(await createComfyClient().cancel?.({ baseUrl: 'https://comfy.example.test', promptId: 'old-job' }), true);
  } finally { globalThis.fetch = originalFetch; }
});

test('没有取消扩展时，仍在队列或已有结果的任务不能冒充取消成功', async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const state of ['running', 'pending', 'complete']) {
      globalThis.fetch = async input => {
        const path = String(input);
        if (path.endsWith('/cancel')) return new Response(null, { status: 404 });
        if (path.endsWith('/queue')) return Response.json({ queue_running: state === 'running' ? [[0, 'job-1', {}, {}]] : [], queue_pending: state === 'pending' ? [[0, 'job-1', {}, {}]] : [] });
        if (path.endsWith('/history/job-1')) return Response.json({ 'job-1': { status: { completed: true }, outputs: {} } });
        throw new Error(`Unexpected request: ${path}`);
      };
      assert.equal(await createComfyClient().cancel?.({ baseUrl: 'https://comfy.example.test', promptId: 'job-1' }), false);
    }
  } finally { globalThis.fetch = originalFetch; }
});

test('取消核对遇到不可用或无效的队列、历史时保留未知状态', async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const failure of ['queue-http', 'queue-shape', 'queue-row', 'history-http', 'history-shape']) {
      globalThis.fetch = async input => {
        const path = String(input);
        if (path.endsWith('/cancel')) return new Response(null, { status: 404 });
        if (path.endsWith('/queue')) {
          if (failure === 'queue-http') return new Response(null, { status: 503 });
          if (failure === 'queue-shape') return Response.json({});
          if (failure === 'queue-row') return Response.json({ queue_running: [{}], queue_pending: [] });
          return Response.json({ queue_running: [], queue_pending: [] });
        }
        if (path.endsWith('/history/job-1')) return failure === 'history-http' ? new Response(null, { status: 503 }) : Response.json([]);
        throw new Error(`Unexpected request: ${path}`);
      };
      await assert.rejects(createComfyClient().cancel!({ baseUrl: 'https://comfy.example.test', promptId: 'job-1' }));
    }
  } finally { globalThis.fetch = originalFetch; }
});

test('拒绝导入后改写的图或借JSON路径改线，不向云端提交', async () => {
  const graph = { '1': { class_type: 'Text', inputs: { text: 'original' } },
    '2': { class_type: 'Sampler', inputs: { text: ['1', 0], seed: 123 } } };
  const workflow: WorkflowRecord = { workflowRef: 'import', version: 1, name: '原图', graph, graphHash: 'hash', sourceDefinition: structuredClone(graph),
    promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '2', source: { kind: 'user', note: '原始导出' }, createdAt: '2026-09-28' };
  const originalFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('No network expected'); };
  try {
    const input = { baseUrl: 'https://comfy.example.test', jobRef: 'job', workflow, graph, prompt: 'New action', references: [], readImage: async () => Buffer.from('') };
    const changed = structuredClone(graph); changed['2'].inputs.seed = 456;
    await assert.rejects(() => createComfyClient().submit({ ...input, graph: changed }));
    await assert.rejects(() => createComfyClient().submit({ ...input, graph: changed, workflow: { ...workflow, graph: changed } }));
    await assert.rejects(() => createComfyClient().submit({ ...input, workflow: { ...workflow, promptPort: { nodeId: '2', inputName: 'text', jsonPath: [0] } } }));
    assert.equal(calls, 0); assert.equal(graph['2'].inputs.seed, 123); assert.deepEqual(graph['2'].inputs.text, ['1', 0]);
  } finally { globalThis.fetch = originalFetch; }
});

test('只读取声明的归档节点，拒绝缺失或越界清单地址', async () => {
  const originalFetch = globalThis.fetch;
  const pack = { filename: 'manifest.json', subfolder: `narrativeos_packs/${'a'.repeat(32)}`, type: 'output' };
  const history = { p: { status: { completed: true, status_str: 'success' }, outputs: {
    video: { gifs: [{ filename: 'result.mp4', subfolder: pack.subfolder, type: 'output' }] },
    pack: { text: [JSON.stringify(pack)] },
  } } };
  globalThis.fetch = async () => Response.json(history);
  try {
    const client = createComfyClient();
    const args = { baseUrl: 'https://comfy.example.test', promptId: 'p', outputNodeId: 'video', outputPackNodeId: 'pack' };
    const valid = await client.inspect(args); assert.equal(valid.status, 'complete');
    if (valid.status === 'complete') assert.deepEqual(valid.pack, pack);
    history.p.outputs.pack.text = [JSON.stringify({ ...pack, subfolder: '../private' })];
    assert.deepEqual(await client.inspect(args), { status: 'failed', code: 'output_pack_missing' });
    assert.deepEqual(await client.inspect({ ...args, outputPackNodeId: 'missing' }), { status: 'failed', code: 'output_pack_missing' });
    const { outputPackNodeId: _pack, ...legacy } = args;
    assert.equal((await client.inspect(legacy)).status, 'complete');
  } finally { globalThis.fetch = originalFetch; }
});

function latentSubmissionFixture() {
  const videoBytes = 24 * 7 * 2 * 2 * 4, audioBytes = 32 * 2 * 37 * 4;
  const header = Buffer.from(JSON.stringify({ 'latent.0.0': { dtype: 'F32', shape: [1, 24, 7, 2, 2], data_offsets: [0, videoBytes] },
    'latent.0.1': { dtype: 'F32', shape: [1, 32, 2, 37], data_offsets: [videoBytes, videoBytes + audioBytes] } }));
  const prefix = Buffer.alloc(8); prefix.writeBigUInt64LE(BigInt(header.length));
  const bytes = Buffer.concat([prefix, header, Buffer.alloc(videoBytes + audioBytes)]), sha256 = createHash('sha256').update(bytes).digest('hex');
  const graph: WorkflowRecord['graph'] = {
    text: { class_type: 'Text', inputs: { text: 'original' } },
    loader: { class_type: 'NarrativeOSH3LatentLoader', inputs: { filename: '', sha256: '' } },
    continuation: { class_type: 'NarrativeOSH3Continuation', inputs: { source_latent: ['loader', 0], source_end_frames: 22,
      context_frames: 5, strategy: 'guide', redraw_strength: 0, model: ['model', 0] } },
    model: { class_type: 'Loader', inputs: { checkpoint: 'same-int8.safetensors' } },
    sampler: { class_type: 'SamplerCustomAdvanced', inputs: { latent: ['continuation', 1], model: ['model', 0], sampler: 'er_sde', sigmas: 'original' } },
  };
  const port = (nodeId: string, inputName: string) => ({ nodeId, inputName });
  const workflow: WorkflowRecord = { workflowRef: 'latent-workflow', version: 1, name: '显式用户续接图', graph,
    sourceDefinition: structuredClone(graph), graphHash: 'original', imageSlots: [], promptPort: port('text', 'text'),
    latentSlots: [{ slotId: 'previous-av', label: '上段AV状态', format: 'narrativeos-h3-av-v1', port: port('loader', 'filename'), sha256Port: port('loader', 'sha256') }],
    continuationControls: { strategy: 'guide_redraw', unit: 'frames', sourceEndPort: port('continuation', 'source_end_frames'),
      contextPort: port('continuation', 'context_frames'), strategyPort: port('continuation', 'strategy'), redrawPort: port('continuation', 'redraw_strength') },
    outputNodeId: 'sampler', source: { kind: 'user', note: '用户导出的原图' }, createdAt: '2026-10-09' };
  const input = { baseUrl: 'https://comfy.example.test', workflow, graph, jobRef: 'job-latent', references: [], prompt: 'New action',
    latentReferences: [{ slotId: 'previous-av', sha256, sizeBytes: bytes.length }],
    continuation: { sourceEndSeconds: 22 / 24, contextSeconds: 5 / 24, newContentStartSeconds: 5 / 24, newContentDurationSeconds: 17 / 24, redrawStrength: 0.1 },
    readLatentArtifact: async () => bytes, readImage: async () => Buffer.alloc(0) };
  return { input, bytes, sha256 };
}
test('潜空间使用专用二进制端口与内容哈希绑定，只更新已声明字段且保留模型和采样链', async () => {
  const { input, bytes, sha256 } = latentSubmissionFixture(), originalFetch = globalThis.fetch;
  const requests: string[] = []; let submitted: WorkflowRecord['graph'] | undefined;
  globalThis.fetch = async (url, init) => {
    const path = String(url); requests.push(path);
    if (path.endsWith('/narrativeos/latent')) {
      assert.equal(new Headers(init?.headers).get('content-type'), 'application/octet-stream');
      assert.equal(new Headers(init?.headers).get('x-narrativeos-sha256'), sha256);
      assert.deepEqual(Buffer.from(await (init?.body as Blob).arrayBuffer()), bytes);
      return Response.json({ filename: `narrativeos_latents/${sha256}.safetensors`, sha256, sizeBytes: bytes.length, format: 'narrativeos-h3-av-v1' });
    }
    if (path.endsWith('/prompt')) {
      submitted = JSON.parse(String(init?.body)).prompt as WorkflowRecord['graph']; return Response.json({ prompt_id: 'latent-job' });
    }
    throw new Error(`Unexpected request ${path}`);
  };
  try {
    assert.deepEqual(await createComfyClient().submit(input), { promptId: 'latent-job' });
    assert.equal(requests.some(path => path.includes('/upload/image')), false);
    assert.equal(submitted?.loader?.inputs.filename, `narrativeos_latents/${sha256}.safetensors`);
    assert.equal(submitted?.loader?.inputs.sha256, sha256);
    assert.equal(submitted?.continuation?.inputs.source_end_frames, 22);
    assert.equal(submitted?.continuation?.inputs.context_frames, 5);
    assert.equal(submitted?.continuation?.inputs.strategy, 'guide_redraw');
    assert.equal(submitted?.continuation?.inputs.redraw_strength, 0.1);
    assert.deepEqual(submitted?.model, input.graph.model); assert.deepEqual(submitted?.sampler, input.graph.sampler);
    assert.equal(input.graph.loader?.inputs.filename, ''); assert.equal(input.graph.continuation?.inputs.redraw_strength, 0);
  } finally { globalThis.fetch = originalFetch; }
});
test('潜空间绑定缺失、内容篡改、错误回执和路径注入不会提交生成', async () => {
  const { input, bytes, sha256 } = latentSubmissionFixture(), originalFetch = globalThis.fetch;
  let submitted = 0;
  globalThis.fetch = async url => {
    if (String(url).endsWith('/prompt')) { submitted++; return Response.json({ prompt_id: 'never' }); }
    return Response.json({ filename: '../private.safetensors', sha256, sizeBytes: bytes.length, format: 'narrativeos-h3-av-v1' });
  };
  try {
    await assert.rejects(createComfyClient().submit({ ...input, readLatentArtifact: async () => Buffer.alloc(bytes.length) }));
    await assert.rejects(createComfyClient().submit(input));
    await assert.rejects(createComfyClient().submit({ ...input, latentReferences: [{ slotId: 'wrong', sha256, sizeBytes: bytes.length }] }));
    await assert.rejects(createComfyClient().submit({ ...input, workflow: { ...input.workflow, latentSlots: undefined } } as unknown as Parameters<ReturnType<typeof createComfyClient>['submit']>[0]));
    const { continuation: _continuation, ...noContinuation } = input;
    await assert.rejects(createComfyClient().submit(noContinuation));
    assert.equal(submitted, 0);
  } finally { globalThis.fetch = originalFetch; }
});
test('续接运行报告只读取声明history节点并按typed格式限长校验，其他报告不能替代', async () => {
  const report = { schemaVersion: 1, strategy: 'guide', implementation: 'native-guide', sourceEndFrames: 192,
    sourceStartFrames: 170, contextFrames: 22, contextVideoTokens: 7, sourceAudioStart: 283, sourceAudioEnd: 320,
    contextAudioTokens: 37, targetFrameCount: 73, newContentStartSeconds: 22 / 24, newContentDurationSeconds: 51 / 24,
    redrawStrength: 0, modelModified: false, samplerModified: false, pixelFallbackUsed: false, qualityAccepted: false };
  const history = { p: { status: { completed: true, status_str: 'success' }, outputs: {
    video: { gifs: [{ filename: 'window.mp4', subfolder: '', type: 'output' }] },
    exact: { text: [JSON.stringify(report)] }, other: { text: [JSON.stringify(report)] },
  } } };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json(history);
  try {
    const client = createComfyClient(), args = { baseUrl: 'https://comfy.example.test', promptId: 'p', outputNodeId: 'video', continuationReportNodeId: 'exact' };
    const complete = await client.inspect(args);
    assert.equal(complete.status, 'complete');
    if (complete.status === 'complete') assert.deepEqual(complete.continuationReport, report);
    const output = { filename: 'window.mp4', subfolder: '', type: 'output' };
    assert.deepEqual(await client.inspect({ ...args, continuationReportNodeId: 'absent' }), { status: 'failed', code: 'continuation_report_missing', output });
    history.p.outputs.exact.text = [JSON.stringify({ ...report, qualityAccepted: true })];
    assert.deepEqual(await client.inspect(args), { status: 'failed', code: 'continuation_report_invalid', output });
    history.p.outputs.exact.text = ['x'.repeat(64 * 1024 + 1)];
    assert.deepEqual(await client.inspect(args), { status: 'failed', code: 'continuation_report_missing', output });
    history.p.outputs.exact.text = ['{not-json}'];
    assert.deepEqual(await client.inspect(args), { status: 'failed', code: 'continuation_report_invalid', output });
    history.p.status.completed = false;
    assert.deepEqual(await client.inspect(args), { status: 'running' });
    history.p.status.completed = true;
    const { continuationReportNodeId: _report, ...legacy } = args;
    assert.equal((await client.inspect(legacy)).status, 'complete');
  } finally { globalThis.fetch = originalFetch; }
});

test('报告失败保留已完成视频与成套输出地址，未完成或缺视频不伪造可回收素材', async () => {
  const pack = { filename: 'manifest.json', subfolder: `narrativeos_packs/${'f'.repeat(32)}`, type: 'output' };
  const output = { filename: 'video.mp4', subfolder: pack.subfolder, type: 'output' };
  const history = { p: { status: { completed: true, status_str: 'success' }, outputs: {
    video: { images: [output] }, pack: { text: [JSON.stringify(pack)] }, report: { text: ['{invalid}'] },
  } } };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json(history);
  try {
    const client = createComfyClient(), args = { baseUrl: 'https://comfy.example.test', promptId: 'p', outputNodeId: 'video',
      outputPackNodeId: 'pack', continuationReportNodeId: 'report' };
    assert.deepEqual(await client.inspect(args), { status: 'failed', code: 'continuation_report_invalid', output: { ...output, pack } });
    history.p.outputs.report.text = [];
    assert.deepEqual(await client.inspect(args), { status: 'failed', code: 'continuation_report_missing', output: { ...output, pack } });
    history.p.status.completed = false;
    assert.deepEqual(await client.inspect(args), { status: 'running' });
    history.p.status.completed = true;
    history.p.outputs.video.images = [];
    assert.deepEqual(await client.inspect(args), { status: 'failed', code: 'continuation_report_missing' });
    history.p.outputs.video.images = [output];
    history.p.status.status_str = 'error';
    assert.deepEqual(await client.inspect(args), { status: 'failed', code: 'provider_execution_failed' });
  } finally { globalThis.fetch = originalFetch; }
});
