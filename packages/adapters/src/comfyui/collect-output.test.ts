import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { createComfyClient } from './client.js';

const input = { baseUrl: 'https://comfy.example.test', filename: 'latent.safetensors', subfolder: 'pack', type: 'output' };

test('回收允许持续有进度的下载超过两分钟，仍保持正确文件字节', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    assert.equal(init.redirect, 'error');
    return new Response(new ReadableStream<Uint8Array>({ start(c) {
      stream = c; init.signal!.addEventListener('abort', () => c.error(init.signal!.reason), { once: true });
    } }));
  });
  const result = createComfyClient().collect(input);
  await setImmediate();
  for (let i = 0; i < 7; i++) {
    t.mock.timers.tick(25_000);
    stream.enqueue(new Uint8Array([i]));
    await setImmediate();
  }
  stream.close();
  assert.deepEqual(await result, Buffer.from([0, 1, 2, 3, 4, 5, 6]));
});

test('回收对停滞和持续滴流分别执行空闲与总期限', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => new Response(new ReadableStream<Uint8Array>({ start(c) {
    stream = c; init.signal!.addEventListener('abort', () => c.error(init.signal!.reason), { once: true });
  } })));
  const stalled = assert.rejects(createComfyClient().collect(input), /stalled/);
  await setImmediate();
  t.mock.timers.tick(30_000);
  await stalled;
  const trickle = assert.rejects(createComfyClient().collect(input), /deadline exceeded/);
  await setImmediate();
  for (let i = 0; i < 35; i++) {
    t.mock.timers.tick(25_000);
    stream.enqueue(new Uint8Array([i]));
    await setImmediate();
  }
  t.mock.timers.tick(25_000);
  await trickle;
});

test('回收拒绝超限声明和无长度头的超限流，并取消传输', async t => {
  let signal!: AbortSignal;
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    signal = init.signal!;
    return new Response('x', { headers: { 'content-length': String(512 * 1024 * 1024 + 1) } });
  });
  await assert.rejects(createComfyClient().collect(input), /too large/);
  assert.equal(signal.aborted, true);
  let cancelled = false;
  const chunk = new Uint8Array(32 * 1024 * 1024);
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    signal = init.signal!;
    return new Response(new ReadableStream<Uint8Array>({ pull(c) { c.enqueue(chunk); }, cancel() { cancelled = true; } }));
  });
  await assert.rejects(createComfyClient().collect(input), /too large/);
  assert.equal(signal.aborted, true); assert.equal(cancelled, true);
});
