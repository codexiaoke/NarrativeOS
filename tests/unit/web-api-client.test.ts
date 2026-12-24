import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Type } from '@narrativeos/contracts/common';
import { WEB_ENTRY_HEADER } from '@narrativeos/contracts/runtime';
import { TaskReadOutputSchema, VideoTaskSchema } from '@narrativeos/contracts/tasks';
import { VideoJobRecordSchema } from '@narrativeos/contracts/production';
import { api, onWebUpdated, WEB_UPDATED_MESSAGE } from '../../apps/web/src/lib/api-client.js';

test('已打开的旧网页遇到新任务字段时提示更新，保留契约校验且不重发请求', async t => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { querySelector: () => ({ getAttribute: () => '/assets/old.js' }) } });
  t.after(() => { if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument); else Reflect.deleteProperty(globalThis, 'document'); });
  const updates: boolean[] = [], unsubscribe = onWebUpdated(updated => updates.push(updated)); t.after(unsubscribe);
  const output = { catalogVersion: 'catalog', observedAt: '2026-10-08T15:00:00Z', tasks: [{
    taskRef: 'job', kind: 'video', projectRef: 'project', projectName: '作品', scopeRef: 'scope', branchRef: 'branch', productionRevision: 'production', title: '镜头',
    job: { jobRef: 'job', planRef: 'plan', planVersion: 1, status: 'succeeded', stage: '视频已生成', createdAt: '2026-10-08T14:00:00Z', updatedAt: '2026-10-08T14:01:00Z',
      outputArtifacts: [{ filename: 'manifest.json', sha256: 'a'.repeat(64), sizeBytes: 1, mimeType: 'application/json' }] },
    jobControlVersion: 'job-version', canClose: false, timing: { totalMs: 60000, partial: true, stages: [] }, canRetry: false, canCancel: false, needsReview: false, adopted: false,
  }], total: 1, active: 0, succeeded: 1, failed: 0, cancelled: 0, nextCursor: null };
  const legacy = Type.Object({ ...TaskReadOutputSchema.properties, tasks: Type.Array(Type.Object({ ...VideoTaskSchema.properties,
    job: Type.Omit(VideoJobRecordSchema, ['providerUrl', 'remoteOutput', 'remotePack', 'outputArtifacts']),
  }, { additionalProperties: false })) }, { additionalProperties: false });
  let current = '/assets/old.js', body: unknown = output;
  const requests: RequestInit[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options?: RequestInit) => { requests.push(options!); return new Response(JSON.stringify(body), { headers: { [WEB_ENTRY_HEADER]: current } }); });
  const diagnostics: unknown[][] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => diagnostics.push(args));
  assert.deepEqual(await api('/api/tasks/read', {}, TaskReadOutputSchema), output); assert.deepEqual(updates, []);
  current = '/assets/new.js';
  await assert.rejects(api('/api/tasks/read', {}, legacy), { message: WEB_UPDATED_MESSAGE });
  assert.deepEqual(updates, [true]); assert.equal(requests.length, 2, '只核对返回值，不自动刷新或重发');
  const write = { idempotencyKey: 'same-operation', ref: 'draft' };
  body = { saved: true };
  assert.deepEqual(await api('/api/test/save', write, Type.Object({ saved: Type.Boolean() })), body);
  assert.deepEqual(JSON.parse(requests.at(-1)!.body as string), write); assert.deepEqual(updates, [true], '兼容结果仍可读取，更新提醒不重复触发');
  assert.ok(!JSON.stringify(diagnostics).includes('manifest.json')); assert.ok(!JSON.stringify(diagnostics).includes('a'.repeat(64)), '诊断只含字段路径，不输出业务返回值');
  current = '/assets/old.js'; body = { invalid: true };
  await assert.rejects(api('/api/tasks/read', {}, TaskReadOutputSchema), { message: '服务返回格式异常，请刷新后重试。' });
  assert.deepEqual(updates, [true, false]);
  current = ''; body = output;
  assert.deepEqual(await api('/api/tasks/read', {}, TaskReadOutputSchema), output, '未提供版本头的旧服务保持兼容');
});
