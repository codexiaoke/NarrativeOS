import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createAutoDLVideoClient } from './client.js';
import type { VideoApiSelection } from '@narrativeos/contracts/production/video-api';

const selection: VideoApiSelection = { provider: 'autodl', modelId: 'doubao-seedance-2-0-260128', resolution: '720p', ratio: '16:9', generateAudio: true, watermark: false };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

test('Seedance 四个版本使用 Ark 端点与 Bearer；参考为原图 data URL，正文不改写', async () => {
  const calls: { url: string; options: RequestInit | undefined }[] = [];
  const client = createAutoDLVideoClient({ getToken: async () => 'private-test-token', fetch: async (url, options) => {
    calls.push({ url: String(url), options }); return json({ id: 'cgt-one' });
  } });
  const bytes = Buffer.from('fixture image bytes'), sha256 = createHash('sha256').update(bytes).digest('hex');
  for (const modelId of ['doubao-seedance-2-0-260128', 'doubao-seedance-2-0-fast-260128', 'doubao-seedance-2-0-mini-260615', 'doubao-seedance-2-5-260628'] as const) {
    assert.deepEqual(await client.submit({ selection: { ...selection, modelId }, prompt: '“你先走。” 1.5×整体动作与对白节奏。', durationSeconds: 6,
      references: [{ sha256, mimeType: 'image/png' }], readImage: async () => bytes }), { taskId: 'cgt-one' });
    const call = calls.at(-1)!;
    assert.equal(call.url, 'https://www.autodl.art/api/v1/ark/v3/contents/generations/tasks');
    assert.equal(new Headers(call.options?.headers).get('Authorization'), 'Bearer private-test-token');
    assert.equal(call.options?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(call.options?.body)), { model: modelId,
      content: [{ type: 'text', text: '“你先走。” 1.5×整体动作与对白节奏。' }, { type: 'image_url', role: 'reference_image', image_url: { url: 'data:image/png;base64,' + bytes.toString('base64') } }],
      duration: 6, resolution: '720p', ratio: '16:9', generate_audio: true, watermark: false, ...(modelId.includes('2-5') ? { omni_reference_task_type: 'reference' } : {}) });
  }
  await assert.rejects(client.submit({ selection, prompt: '原文', durationSeconds: 4, references: [{ sha256, mimeType: 'image/png' }], readImage: async () => Buffer.from('corrupt') }));
  assert.equal(calls.length, 4);
});

test('已接收但响应丢失、5xx及无任务编号的成功响应均标记为未知，拒绝响应不回显凭证', async () => {
  for (const response of [() => { throw new Error('private-test-token'); }, () => json({}, 503), () => json({}), () => new Response('{')]) {
    const client = createAutoDLVideoClient({ getToken: async () => 'private-test-token', fetch: async () => response() });
    await assert.rejects(client.submit({ selection, prompt: '原文', durationSeconds: 4, references: [], readImage: async () => Buffer.alloc(0) }), error =>
      error instanceof Error && 'uncertain' in error && error.uncertain === true && !error.message.includes('private-test-token'));
  }
  const client = createAutoDLVideoClient({ getToken: async () => 'private-test-token', fetch: async () => json({ error: { message: 'private-test-token' } }, 401) });
  await assert.rejects(client.submit({ selection, prompt: '原文', durationSeconds: 4, references: [], readImage: async () => Buffer.alloc(0) }), error =>
    error instanceof Error && 'uncertain' in error && error.uncertain === false && !error.message.includes('private-test-token'));
});

test('查询校验准确任务编号、真实终态与视频 URL；未知响应可继续查询', async () => {
  let data: unknown = { id: 'cgt-one', status: 'queued' };
  const client = createAutoDLVideoClient({ getToken: async () => 'fixture', fetch: async (url, init) => {
    assert.equal(String(url), 'https://www.autodl.art/api/v1/ark/v3/contents/generations/tasks/cgt-one'); assert.equal(init?.method, 'GET'); return json(data);
  } });
  assert.deepEqual(await client.inspect('cgt-one'), { status: 'running' });
  data = { id: 'cgt-one', status: 'succeeded', content: { video_url: 'https://media.example/video.mp4' } };
  assert.deepEqual(await client.inspect('cgt-one'), { status: 'complete', videoUrl: 'https://media.example/video.mp4' });
  data = { id: 'cgt-one', status: 'expired' }; assert.deepEqual(await client.inspect('cgt-one'), { status: 'failed', code: 'provider_expired' });
  for (const invalid of [{ id: 'other', status: 'succeeded' }, { id: 'cgt-one', status: 'new_unknown' }, { id: 'cgt-one', status: 'succeeded', content: {} }]) { data = invalid; await assert.rejects(client.inspect('cgt-one')); }
});

test('下载不发送 Token，拒绝内网和不安全重定向', async () => {
  let calls = 0, redirected = false;
  const client = createAutoDLVideoClient({ getToken: async () => { throw new Error('下载不能读取Token'); }, resolveHost: async host => [{ address: host === 'private.example' ? '127.0.0.1' : '93.184.216.34', family: 4 }],
    fetch: async (_url, options) => { calls++; assert.equal(new Headers(options?.headers).has('Authorization'), false);
      return redirected ? new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret' } }) : new Response(Buffer.from('video')); } });
  assert.equal((await client.collect('https://media.example/video.mp4')).toString(), 'video');
  await assert.rejects(client.collect('https://private.example/video')); assert.equal(calls, 1);
  redirected = true; await assert.rejects(client.collect('https://media.example/video.mp4')); assert.equal(calls, 2);
});
