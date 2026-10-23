import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { directorSegments, latestPlayableVideo, subjectPictureAliases } from '../../apps/web/src/features/projects/director-model.js';

test('默认保留最新可播放视频，等待或失败的新请求不遮挡，旧任务晚返回不覆盖新意图', () => {
  const plans = [1, 2, 3].map(version => ({ planRef: 'plan', version })) as ProductionReadOutput['plans'];
  const jobs = [
    { jobRef: 'new-video', planRef: 'plan', planVersion: 2, status: 'succeeded', output: {}, createdAt: '2026-10-22', updatedAt: '2026-10-22' },
    { jobRef: 'late-old-video', planRef: 'plan', planVersion: 1, status: 'succeeded', output: {}, createdAt: '2026-10-21', updatedAt: '2026-10-25' },
    { jobRef: 'waiting', planRef: 'plan', planVersion: 3, status: 'queued', createdAt: '2026-10-23', updatedAt: '2026-10-23' },
    { jobRef: 'failed-diagnostic', planRef: 'plan', planVersion: 3, status: 'failed', output: {}, createdAt: '2026-10-24', updatedAt: '2026-10-24' },
  ] as ProductionReadOutput['jobs'];
  assert.equal(latestPlayableVideo(plans, jobs)?.jobRef, 'new-video');
  jobs[2] = { ...jobs[2]!, status: 'succeeded', output: jobs[0]!.output! };
  assert.equal(latestPlayableVideo(plans, jobs)?.jobRef, 'waiting');
  assert.equal(latestPlayableVideo(plans, [{ ...jobs[2]!, output: undefined } as unknown as typeof jobs[number]])?.jobRef, undefined);
});

test('目录按生成段合并版本和内部镜头，保留无方案分镜，视频保留准确旧方案', () => {
  const shots = ['old', 'old-detail', 'new', 'unplanned'].map(shotRef => ({ shotRef, version: 1, title: shotRef })) as ProductionReadOutput['shots'];
  const plans = [
    { planRef: 'plan', version: 1, shotRef: 'old', shotVersion: 1, nativeTimeline: [{ shotRef: 'old-detail' }] },
    { planRef: 'plan', version: 2, shotRef: 'new', shotVersion: 1 },
  ] as ProductionReadOutput['plans'];
  const jobs = [{ jobRef: 'video', planRef: 'plan', planVersion: 1, status: 'succeeded', output: {}, createdAt: '2026-10-22' }] as ProductionReadOutput['jobs'];
  const rows = directorSegments(shots, { plans, shots, jobs });
  assert.deepEqual(rows.map(row => row.key), ['plan', 'shot:unplanned']);
  assert.equal(rows[0]?.latestPlan?.version, 2);
  assert.equal(rows[0]?.videoPlan?.version, 1);
});

test('主体只跟随明写的图片引用，不把人物编号当成图片编号，不猜测上下文与歧义', () => {
  const text = 'subject_definitions:\n<Subject 1> is a woman from <Picture 5>.\n<Subject 2> is a man in the AV context.\n<Subject 3> is in <Picture 1> and <Picture 2>.\n<Subject 4> is from <Picture 3>.\n<Subject 4> is from <Picture 4>.\nsummary:\n<Subject 2> is from <Picture 2>.';
  assert.deepEqual([...subjectPictureAliases(text)], [[1, 5]]);
  assert.deepEqual([...subjectPictureAliases('subject_definitions:\n<Subject 2> 是来自 <Picture 4> 的人物。')], [[2, 4]]);
});
