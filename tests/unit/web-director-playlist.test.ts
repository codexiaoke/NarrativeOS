import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { VideoPlanReadOutput } from '@narrativeos/contracts/production/director';
import type { DirectorSegment } from '../../apps/web/src/features/projects/director-model.js';
import { directorPlaylist, directorPositionAt, directorShotAt } from '../../apps/web/src/features/projects/director-playlist.js';

function segment(key: string, video = true): DirectorSegment {
  return { key, title: key, plans: [], shotRef: key, latestJob: undefined,
    latestPlan: { planRef: key, version: 2 }, videoPlan: video ? { planRef: key, version: 1 } : undefined,
    video: video ? { jobRef: `video-${key}`, planRef: key, planVersion: 1 } : undefined,
  } as unknown as DirectorSegment;
}
function details(key: string, version = 1): VideoPlanReadOutput {
  return { plan: { planRef: key, version }, duration: { requestSeconds: 4 }, timeline: [
    { shotRef: `${key}-1`, startSeconds: 0, durationSeconds: 1.5 }, { shotRef: `${key}-2`, startSeconds: 1.5, durationSeconds: 2.5 },
  ] } as VideoPlanReadOutput;
}

test('全片坐标累加实片时长，准确切换片段与镜头，片尾不过界', () => {
  const clips = directorPlaylist([segment('a'), segment('b'), segment('c')], { 'a:1': details('a'), 'b:1': details('b'), 'c:1': details('c') }, { 'video-a': 4.25, 'video-b': 5, 'video-c': 3 });
  assert.deepEqual(clips.map(clip => [clip.start, clip.duration, clip.measured]), [[0, 4.25, true], [4.25, 5, true], [9.25, 3, true]]);
  for (const [time, key, local, shot] of [[0, 'a', 0, 0], [1.5, 'a', 1.5, 1], [4.25, 'b', 0, 0], [5.75, 'b', 1.5, 1], [9.25, 'c', 0, 0], [99, 'c', 3, 1]] as const) {
    const target = directorPositionAt(clips, time)!;
    assert.deepEqual([target.clip.segment.key, target.time, target.shotIndex], [key, local, shot]);
  }
  assert.equal(clips[2]!.shots[1]!.durationSeconds, 1.5);
  assert.equal(directorShotAt(clips[1]!, 4.8), 1);
});

test('最新待生成方案不替换正在预览的输入快照，新视频不用旧文件时长', () => {
  const row = segment('a'), old = details('a'), latest = details('a', 2);
  const [clip] = directorPlaylist([row], { 'a:1': old, 'a:2': latest }, { 'video-a': 3 });
  assert.equal(clip!.details, old);
  const [updated] = directorPlaylist([{ ...row, videoPlan: row.latestPlan, video: { ...row.video!, jobRef: 'new', planVersion: 2 } }], { 'a:1': old, 'a:2': latest }, { 'video-a': 3 });
  assert.equal(updated!.details, latest);
  assert.equal(updated!.duration, 4);
  assert.equal(updated!.measured, false);
  assert.notEqual(updated!.mediaKey, clip!.mediaKey);
  assert.equal(directorPlaylist([row], { 'a:1': latest }, {})[0]!.details, undefined);
});

test('缺片和未安排段保留顺序，不虚构时长，也不在边界跳过未生成段', () => {
  const clips = directorPlaylist([segment('a'), { ...segment('draft', false), latestPlan: undefined }, segment('b', false)], { 'a:1': details('a'), 'b:2': details('b', 2) }, { 'video-a': 4 });
  assert.deepEqual(clips.map(clip => [clip.segment.key, clip.start, clip.duration]), [['a', 0, 4], ['draft', 4, 0], ['b', 4, 4]]);
  assert.equal(directorPositionAt(clips, 4)!.clip.segment.key, 'draft');
  assert.equal(directorPositionAt(clips, 4.5)!.clip.segment.key, 'b');
  assert.equal(directorPositionAt([], 0), undefined);
  assert.equal(directorPlaylist([segment('a')], { 'a:1': details('a') }, { 'video-a': NaN })[0]!.duration, 4);
});
