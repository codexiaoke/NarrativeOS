import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { directorSegments, latestDirectorSequence, newestDirectorSegment } from '../../apps/web/src/features/projects/director-model.js';

const shots = ['old', 'first', 'second', 'detail', 'new-detail', 'draft', 'outside', 'other-episode'].map(shotRef => ({ shotRef, version: 1, title: shotRef })) as ProductionReadOutput['shots'];
const plans = [
  { planRef: 'old-plan', version: 1, shotRef: 'old', shotVersion: 1, createdAt: '2026-10-20' },
  { planRef: 'first-plan', version: 1, shotRef: 'first', shotVersion: 1, createdAt: '2026-10-21' },
  { planRef: 'second-plan', version: 1, shotRef: 'second', shotVersion: 1, nativeTimeline: [{ shotRef: 'detail' }], createdAt: '2026-10-21' },
  { planRef: 'second-plan', version: 2, shotRef: 'second', shotVersion: 1, nativeTimeline: [{ shotRef: 'new-detail' }], createdAt: '2026-10-23' },
] as ProductionReadOutput['plans'];
const jobs = [
  { jobRef: 'old-video', planRef: 'old-plan', planVersion: 1, status: 'succeeded', output: {}, createdAt: '2026-10-20', updatedAt: '2026-10-25' },
  { jobRef: 'first-video', planRef: 'first-plan', planVersion: 1, status: 'succeeded', output: {}, createdAt: '2026-10-21' },
  { jobRef: 'second-video', planRef: 'second-plan', planVersion: 1, status: 'succeeded', output: {}, createdAt: '2026-10-22' },
  { jobRef: 'waiting', planRef: 'second-plan', planVersion: 2, status: 'queued', createdAt: '2026-10-23' },
] as ProductionReadOutput['jobs'];
const sequences = [
  { sequenceRef: 'old-edit', version: 1, createdAt: '2026-10-21', entries: [{ kind: 'shot', shotRef: 'old', jobRef: 'old-video' }] },
  { sequenceRef: 'current-edit', version: 1, createdAt: '2026-10-22', entries: [{ kind: 'shot', shotRef: 'old', jobRef: 'old-video' }] },
  { sequenceRef: 'current-edit', version: 2, createdAt: '2026-10-23', entries: [
    { kind: 'shot', shotRef: 'first', jobRef: 'first-video' }, { kind: 'black' },
    { kind: 'shot', shotRef: 'detail' }, { kind: 'shot', shotRef: 'second' }, { kind: 'shot', shotRef: 'draft' },
  ] },
  { sequenceRef: 'other-episode-edit', version: 1, createdAt: '2026-10-24', entries: [{ kind: 'shot', shotRef: 'other-episode' }] },
] as ProductionReadOutput['sequences'];

test('当前目录按本集最新保存的剪辑安排排序，旧方案和未编排素材不混入，不重复内部镜头', () => {
  const visible = shots.filter(row => row.shotRef !== 'other-episode');
  const data = { shots, plans, jobs, sequences };
  assert.equal(latestDirectorSequence(visible, data)?.sequenceRef, 'current-edit');
  const rows = directorSegments(visible, data);
  assert.deepEqual(rows.map(row => row.key), ['first-plan', 'second-plan', 'shot:draft']);
  assert.equal(rows[1]?.latestPlan?.version, 2);
  assert.equal(rows[1]?.videoPlan?.version, 1);
  assert.equal(rows[1]?.video?.jobRef, 'second-video');
  assert.equal(newestDirectorSegment(rows)?.key, 'second-plan');
  jobs[3] = { ...jobs[3]!, status: 'succeeded', output: jobs[1]!.output! };
  assert.equal(directorSegments(visible, data)[1]?.video?.jobRef, 'waiting');
});

test('显式剪辑来源不被另一个方案或更晚完成的旧任务替换，无编排时仍能找到制作内容', () => {
  const alternate = { ...plans[1]!, planRef: 'alternate', createdAt: '2026-10-26' };
  const data = { shots, plans: [...plans, alternate], jobs, sequences };
  const rows = directorSegments(shots.filter(row => row.shotRef !== 'other-episode'), data);
  assert.equal(rows[0]?.key, 'first-plan');
  assert.equal(rows[0]?.video?.jobRef, 'first-video');
  assert.deepEqual(directorSegments([shots[6]!], data).map(row => row.key), ['shot:outside']);
  assert.ok(directorSegments(shots, { ...data, sequences: [] }).some(row => row.key === 'old-plan'));
});
