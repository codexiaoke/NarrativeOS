import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { VideoJobRecord } from '@narrativeos/contracts/production';
import { jobTiming } from '../../apps/web/src/features/projects/job-timing.js';
test('阶段耗时按已持久化边界累计，历史任务不伪造细分耗时', () => {
  const job: VideoJobRecord = { jobRef: 'job', planRef: 'plan', planVersion: 1, status: 'succeeded', providerUrl: 'https://example.test', stage: 'done',
    createdAt: '2026-09-30T12:00:00Z', updatedAt: '2026-09-30T12:01:25Z', statusHistory: [
      { status: 'queued', enteredAt: '2026-09-30T12:00:00Z' }, { status: 'submitting', enteredAt: '2026-09-30T12:00:05Z' },
      { status: 'running', enteredAt: '2026-09-30T12:00:15Z' }, { status: 'collecting', enteredAt: '2026-09-30T12:01:15Z' }, { status: 'succeeded', enteredAt: '2026-09-30T12:01:25Z' },
    ] };
  const timing = jobTiming(job); assert.equal(timing.totalMs, 85000); assert.equal(timing.partial, false);
  assert.deepEqual(timing.stages.map(item => item.milliseconds), [5000, 10000, 60000, 10000]);
  const legacy = { ...job }; delete legacy.statusHistory;
  assert.equal(jobTiming(legacy).partial, true); assert.deepEqual(jobTiming(legacy).stages, []);
});
