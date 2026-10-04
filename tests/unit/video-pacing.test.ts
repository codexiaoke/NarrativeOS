import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Value } from '@narrativeos/contracts/common';
import { VideoPacingSchema, VideoPacingCheckSchema, type VideoPacing } from '@narrativeos/contracts/production';
import type { SceneBlock } from '@narrativeos/contracts/script';
import { checkVideoPacing } from '../../packages/core/src/domain/production/pacing.js';

const blocks: SceneBlock[] = [{ blockRef: 'move', kind: 'action', text: '她递出钥匙，对方接住。' },
  { blockRef: 'line', kind: 'dialogue', text: '这一次，我们一起走。', speakerRef: 'person' }];
const action = (startSeconds: number, durationSeconds: number) => ({ kind: 'action' as const, blockRef: 'move',
  startSeconds, durationSeconds, description: '伸手递出钥匙，对方接住后松手。' });
const dialogue = (startSeconds: number, durationSeconds: number) => ({ kind: 'dialogue' as const, blockRef: 'line', startSeconds, durationSeconds });
const check = (seconds: number | undefined, pacing?: VideoPacing, sourceBlocks = blocks) =>
  checkVideoPacing({ planRef: 'plan', planVersion: 1, generationSeconds: seconds, pacing, blocks: sourceBlocks });

test('对白与动作重叠计覆盖并允许对白跨切点，不逐项相加延长片长', () => {
  const result = check(5, { beats: [action(0, 3), dialogue(1, 4)] });
  assert.equal(result.status, 'timed'); assert.equal(result.coveredSeconds, 5);
  assert.equal(result.actionSeconds + result.dialogueSeconds, 7);
  assert.deepEqual(result.unallocatedRanges, []); assert.ok(Value.Check(VideoPacingCheckSchema, result));
});
test('标出开头、对白间和尾部未安排时间，不把连续镜头切点当作内容覆盖', () => {
  const result = check(11, { beats: [action(1, 2), dialogue(4, 3)] });
  assert.equal(result.status, 'incomplete');
  assert.deepEqual(result.unallocatedRanges, [{ startSeconds: 0, durationSeconds: 1 },
    { startSeconds: 3, durationSeconds: 1 }, { startSeconds: 7, durationSeconds: 4 }]);
  assert.ok(result.issues.some(issue => issue.kind === 'unallocated_time'));
  assert.equal(check(7, { beats: [action(0, 4), dialogue(3, 4)] }).status, 'timed');
});
test('明确用途的悬念停顿和长动作可通过时序检查，提醒实看而不强制固定镜长', () => {
  const result = check(12, { beats: [action(0, 5), dialogue(2, 3),
    { kind: 'pause', startSeconds: 5, durationSeconds: 7, reason: '等待门外脚步逼近，敲门声结束停顿。' }] });
  assert.equal(result.status, 'timed'); assert.equal(result.attentionRanges.length, 2);
});
test('无对白动作片段也能安排，转场余量允许小数与0.5秒但更大空档需补齐', () => {
  assert.equal(check(3.5, { beats: [action(0.5, 3)] }, [blocks[0]!]).status, 'timed');
  assert.equal(check(3.51, { beats: [action(0.51, 3)] }, [blocks[0]!]).status, 'incomplete');
  assert.equal(check(3.5, { beats: [action(0, 3)] }, [blocks[0]!]).status, 'timed');
});
test('草稿缺失或空时序、缺少工作流时长、遗漏对白分别报告，不能自行填passed绕过', () => {
  assert.equal(check(3).status, 'missing');
  assert.ok(check(3, { beats: [] }).issues.some(issue => issue.kind === 'dialogue_untimed'));
  assert.ok(check(undefined, { beats: [action(0, 3), dialogue(0, 3)] }).issues.some(issue => issue.kind === 'duration_unavailable'));
  assert.equal(Value.Check(VideoPacingSchema, { beats: [action(0, 3)], passed: true }), false);
});
test('越界、伪造或类型错误的段落、重复对白及空白说明不能覆盖计划时间', () => {
  for (const beats of [[action(0, 4)], [{ ...dialogue(0, 3), blockRef: 'unknown' }],
    [{ ...dialogue(0, 3), blockRef: 'move' }], [dialogue(0, 1), dialogue(1, 2)],
    [{ ...action(0, 3), description: ' ' }], [{ kind: 'pause' as const, startSeconds: 0, durationSeconds: 3, reason: ' ' }]]) {
    const result = check(3, { beats }); assert.equal(result.status, 'incomplete');
    assert.ok(result.issues.some(issue => issue.kind === 'invalid_timing'));
  }
});
