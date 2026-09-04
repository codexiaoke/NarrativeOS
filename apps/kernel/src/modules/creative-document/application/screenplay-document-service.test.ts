import { describe, expect, it } from 'vitest';

import { findPrematureRevealMatches } from './screenplay-document-service';

describe('screenplay first-reveal boundary', () => {
  it('detects a future prop even when it remains only in production notes', () => {
    expect(
      findPrematureRevealMatches(
        ['第1集传呼机首次响起，屏幕显示0714。'],
        [
          {
            episodeNumber: 28,
            texts: ['人事箱里找到一份没有递交的调岗申请。'],
          },
        ],
        ['这是传呼机第一次响起。', '连续性与表演限制：调岗申请表显示母亲想调白班陪她。'],
      ),
    ).toEqual([{ episodeNumber: 28, marker: '调岗申请' }]);
  });

  it('allows a prop after the formal story has introduced it', () => {
    expect(
      findPrematureRevealMatches(
        ['第28集已经找到未递交的调岗申请。'],
        [{ episodeNumber: 78, texts: ['调岗申请与校验卡共同证明留言归属。'] }],
        ['林晚秋把调岗申请放回档案袋。'],
      ),
    ).toEqual([]);
  });

  it('does not treat sentence glue around a shared generic noun as a reveal marker', () => {
    expect(
      findPrematureRevealMatches(
        ['第1集传呼机首次响起。'],
        [{ episodeNumber: 80, texts: ['她关闭传呼机，继续生活。'] }],
        ['她停顿片刻，然后传呼机再次震动。'],
      ),
    ).toEqual([]);
  });
});
