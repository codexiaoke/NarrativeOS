import { describe, expect, it } from 'vitest';
import { diffScreenplayLines } from './screenplay-diff';

describe('screenplay paragraph comparison', () => {
  it('preserves both versions when paragraphs repeat, move, or are inserted', () => {
    for (const [before, after] of [
      [
        ['沉默。', '你先走。', '沉默。'],
        ['沉默。', '你先走。', '他没有动。', '沉默。'],
      ],
      [
        ['A', 'B', 'C'],
        ['C', 'A', 'B'],
      ],
      [[], ['新增场景']],
      [['删除场景'], []],
    ] as [string[], string[]][]) {
      const lines = diffScreenplayLines(before, after);
      expect(lines.filter((line) => line.kind !== 'added').map((line) => line.text)).toEqual(
        before,
      );
      expect(lines.filter((line) => line.kind !== 'removed').map((line) => line.text)).toEqual(
        after,
      );
    }
  });
});
