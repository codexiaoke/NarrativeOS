import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { VideoJobRecord } from '@narrativeos/contracts/production';
import { dispatchPredecessorPending, schedulableVideoJobs, type PendingVideoJob } from '../../packages/core/src/domain/production/job-scheduling.js';

test('轮转、跨服务器与空闲容量不能越过明确前项，其他批次不被阻塞', () => {
  const row = (jobRef: string, dispatchBlocked = false): PendingVideoJob => ({ jobRef, scopeRef: 'scope', status: 'queued', providerUrl: 'https://comfy.test', serverMaxConcurrent: 2, dispatchBlocked });
  const first = row('first'), second = row('second', true), other = row('other');
  assert.deepEqual(schedulableVideoJobs([second, other, first], new Set()).map(j => j.jobRef), ['other', 'first']);
  assert.deepEqual(schedulableVideoJobs([{ ...second, providerUrl: 'https://another.test' }, first], new Set()).map(j => j.jobRef), ['first']);
  assert.deepEqual(schedulableVideoJobs([{ ...first, status: 'reconciling' }, second], new Set()).map(j => j.jobRef), ['first']);
});

test('前项未知或尚在提交/回收时等待；独立顺序依赖在前项结束后解除，不冒充潜空间来源', () => {
  const job = { dispatchAfterJobRef: 'first' };
  assert.equal(dispatchPredecessorPending(job, new Map()), true);
  for (const status of ['queued', 'submitting', 'running', 'reconciling', 'collecting'] as const)
    assert.equal(dispatchPredecessorPending(job, new Map([['first', { status }]])), true);
  for (const status of ['succeeded', 'failed', 'cancelled'] as VideoJobRecord['status'][])
    assert.equal(dispatchPredecessorPending(job, new Map([['first', { status }]])), false);
  assert.equal(dispatchPredecessorPending({}, new Map()), false, '历史任务与明确无顺序的任务不被重新解释');
});
