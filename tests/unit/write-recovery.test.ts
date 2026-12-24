import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WriteRecovery, writeRecoveryFor } from '../../apps/web/src/lib/write-recovery.js';
import { ApiError, api } from '../../apps/web/src/lib/api-client.js';
import { Type } from '@narrativeos/contracts/common';
test('已提交但回执丢失时重用原内容和幂等键，重挂载不丢失请求且不自动重发', async () => {
  type Request = { idempotencyKey: string; expectedRevision: string; data: { note: string } };
  const recovery = writeRecoveryFor<Request>('isolated-test:save'), original = { idempotencyKey: 'one', expectedRevision: 'old', data: { note: '原选择' } };
  const saved = new Map<string, Request>(); let calls = 0;
  const send = async (request: Request) => { calls++; if (!saved.has(request.idempotencyKey)) saved.set(request.idempotencyKey, request); if (calls === 1) throw new Error('response lost after commit'); return { ref: 'saved' }; };
  await assert.rejects(recovery.run(original, send)); original.data.note = '后来编辑';
  const remounted = writeRecoveryFor<Request>('isolated-test:save'); assert.equal(remounted, recovery); assert.equal(calls, 1);
  assert.deepEqual(remounted.snapshot().pending, { idempotencyKey: 'one', expectedRevision: 'old', data: { note: '原选择' } });
  await remounted.run({ idempotencyKey: 'new', expectedRevision: 'new', data: { note: '新选择' } }, send);
  assert.equal(saved.size, 1); assert.equal(calls, 2); assert.equal(remounted.snapshot().pending, undefined);
});
test('并发点击不发出第二次请求，明确拒绝释放请求，超时或服务异常保持核对依据', async () => {
  const recovery = new WriteRecovery<{ key: string }>(); let release!: () => void, calls = 0;
  const operation = recovery.run({ key: 'first' }, async () => { calls++; await new Promise<void>(done => { release = done; }); });
  await assert.rejects(recovery.run({ key: 'second' }, async () => { calls++; })); assert.equal(calls, 1); release(); await operation;
  for (const status of [400, 401, 403, 404, 409, 422]) { await assert.rejects(recovery.run({ key: 'rejected' }, async () => { throw new ApiError('rejected', status); })); assert.equal(recovery.snapshot().pending, undefined); }
  for (const status of [408, 500, 503]) { await assert.rejects(recovery.run({ key: 'uncertain' }, async () => { throw new ApiError('unknown result', status); })); assert.deepEqual(recovery.snapshot().pending, { key: 'uncertain' }); }
});
test('真实网页登录过期路径保留401身份，核对机制释放明确被拒绝的请求', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 401 }));
  const recovery = new WriteRecovery<{ idempotencyKey: string }>();
  await assert.rejects(recovery.run({ idempotencyKey: 'auth-rejection' }, input => api('/api/assets/adopt', input, Type.Object({}))), error => error instanceof ApiError && error.status === 401 && error.code === 'UNAUTHENTICATED');
  assert.equal(recovery.snapshot().pending, undefined); assert.equal(recovery.snapshot().busy, false);
});
