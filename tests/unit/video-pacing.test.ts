import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Value } from '@narrativeos/contracts/common';
import { VideoPacingSchema, VideoPacingSummarySchema, type VideoPacing } from '@narrativeos/contracts/production';
import type { SceneBlock } from '@narrativeos/contracts/script';
import { describeVideoPacing, validateVideoPacing } from '../../packages/core/src/domain/production/pacing.js';

const blocks: SceneBlock[] = [{ blockRef: 'move', kind: 'action', text: '她递出钥匙，对方接住。' },
  { blockRef: 'line', kind: 'dialogue', text: '这一次，我们一起走。', speakerRef: 'person' }];
const action = (startSeconds: number, durationSeconds: number) => ({ kind: 'action' as const, blockRef: 'move',
  startSeconds, durationSeconds, description: '伸手递出钥匙，对方接住后松手。' });
const dialogue = (startSeconds: number, durationSeconds: number) => ({ kind: 'dialogue' as const, blockRef: 'line', startSeconds, durationSeconds });
const describe = (seconds: number | undefined, pacing: VideoPacing) =>
  describeVideoPacing({ planRef: 'plan', planVersion: 1, generationSeconds: seconds, pacing });

test('时间统计按重叠区间并集计算，既不延长片长也不输出节奏结论', () => {
  const result = describe(5, { beats: [action(0, 3), dialogue(1, 4)] });
  assert.equal(result.annotatedSeconds, 5); assert.equal(result.actionSeconds + result.dialogueSeconds, 7);
  assert.deepEqual(result.unannotatedRanges, []); assert.ok(Value.Check(VideoPacingSummarySchema, result));
  assert.equal('status' in result, false); assert.equal('ruleVersion' in result, false); assert.equal('issues' in result, false);
});
test('仅显示未标注区间，没有空档阈值、长动作或停顿警告', () => {
  const pacing: VideoPacing = { beats: [action(1, 5), { kind: 'pause', startSeconds: 6, durationSeconds: 7, reason: '等待门外脚步逼近。' }] };
  const result = describe(15, pacing);
  assert.deepEqual(result.unannotatedRanges, [{ startSeconds: 0, durationSeconds: 1 }, { startSeconds: 13, durationSeconds: 2 }]);
  assert.equal(result.actionSeconds, 5); assert.equal(result.pauseSeconds, 7);
  assert.equal('attentionRanges' in result, false); assert.deepEqual(validateVideoPacing(pacing, 15, blocks), []);
  for (const start of [0.5, 0.51, 5]) assert.deepEqual(validateVideoPacing({ beats: [action(start, 1)] }, 15, blocks), []);
});
test('局部或空标注、遗漏对白、重复对白均合法；未指定片长时不猜测', () => {
  for (const beats of [[], [action(0, 3)], [dialogue(0, 1), dialogue(2, 2)]])
    assert.deepEqual(validateVideoPacing({ beats }, 6, blocks), []);
  assert.equal(describe(undefined, { beats: [action(0, 3)] }).generationSeconds, undefined);
  assert.deepEqual(describe(undefined, { beats: [] }).unannotatedRanges, []);
  assert.equal(Value.Check(VideoPacingSchema, { beats: [action(0, 3)], passed: true }), false);
});
test('仅拒绝越界、伪造或类型错误来源及空白说明，不据此评价创作', () => {
  for (const beats of [[action(0, 4)], [{ ...dialogue(0, 3), blockRef: 'unknown' }],
    [{ ...dialogue(0, 3), blockRef: 'move' }], [{ ...action(0, 3), description: ' ' }],
    [{ kind: 'pause' as const, startSeconds: 0, durationSeconds: 3, reason: ' ' }]])
    assert.ok(validateVideoPacing({ beats }, 3, blocks).length > 0);
});
