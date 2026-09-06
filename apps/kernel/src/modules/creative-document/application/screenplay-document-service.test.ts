import { describe, expect, it } from 'vitest';

import { episodeScreenplayDocumentContentSchema } from '@narrativeos/contracts';

import {
  findPrematureRevealMatches,
  findUngroundedStorylineParticipantNames,
  inspectScreenplayEpisodeQuality,
} from './screenplay-document-service';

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

  it('detects a future numbered entity even when the screenplay separates its anchor and noun', () => {
    expect(
      findPrematureRevealMatches(
        ['第1集传呼机首次响起，屏幕显示0714。'],
        [{ episodeNumber: 2, texts: ['0714分机', '查清0714对应的号码和部门。'] }],
        ['她在号码列表里找到0714，分机号对应失物招领处旧工位。', '她记下回拨需要的中继线号码。'],
      ),
    ).toContainEqual({ episodeNumber: 2, marker: '0714…分机' });
  });
});

describe('formal screenplay quality gate', () => {
  it('blocks storyline participants that the formal story has not established yet', () => {
    expect(
      findUngroundedStorylineParticipantNames(
        7,
        [
          { episodeNumber: 6, texts: ['林晚秋从乔守诚口中确认红药包线索。'] },
          { episodeNumber: 7, texts: ['林晚秋复原428号药包记录。'] },
          { episodeNumber: 8, texts: ['林晚秋开始寻找陈秀云，并与周宁合作。'] },
        ],
        [
          { aliases: ['晚秋'], characterKey: 'lin-wanqiu', name: '林晚秋' },
          { aliases: [], characterKey: 'su-yu', name: '苏屿' },
          { aliases: [], characterKey: 'ye-qing', name: '叶青' },
          { aliases: ['陈姨'], characterKey: 'chen-xiuyun', name: '陈秀云' },
        ],
        ['lin-wanqiu', 'su-yu', 'ye-qing'],
      ),
    ).toEqual(['苏屿', '叶青']);

    expect(
      findUngroundedStorylineParticipantNames(
        8,
        [{ episodeNumber: 8, texts: ['林晚秋开始寻找陈秀云，并与周宁合作。'] }],
        [
          { aliases: ['晚秋'], characterKey: 'lin-wanqiu', name: '林晚秋' },
          { aliases: ['陈姨'], characterKey: 'chen-xiuyun', name: '陈秀云' },
        ],
        ['lin-wanqiu', 'chen-xiuyun'],
      ),
    ).toEqual([]);
  });

  it('grounds an unnamed role through its formal episode state but does not import future cast', () => {
    expect(
      findUngroundedStorylineParticipantNames(
        1,
        [{ episodeNumber: 1, texts: ['许宁陪父亲完成最后一次往返。'] }],
        [
          {
            aliases: [],
            characterKey: 'daughter',
            name: '许宁',
            episodeStates: [{ episodeNumber: 1 }],
          },
          {
            aliases: [],
            characterKey: 'father',
            name: '许国平',
            episodeStates: [{ episodeNumber: 1 }],
          },
          {
            aliases: [],
            characterKey: 'stranger',
            name: '刘先生',
            episodeStates: [{ episodeNumber: 2 }],
          },
        ],
        ['daughter', 'father', 'stranger'],
      ),
    ).toEqual(['刘先生']);
  });

  it('blocks a same-date clock regression and reports repairable dramatic defects', () => {
    const content = episodeScreenplayDocumentContentSchema.parse({
      audiencePromise: '传呼机在午夜发出不属于现在的呼叫。',
      entryState: '林晚秋尚未确认呼叫来源。',
      episodeNumber: 1,
      episodeObjective: '确认午夜呼叫是否来自旧车站系统。',
      exitState: '她决定保留传呼机继续核验。',
      knowledgeRevisionId: '547aa50c-6bd7-4ce4-bfa5-d08e867e6ad0',
      nextQuestion: '屏幕熄灭前留下0714。',
      scenes: [
        {
          elements: [
            { kind: 'action', text: '7月14日23:58，林晚秋把传呼机放到桌上，反复查看屏幕。' },
            { kind: 'action', text: '林晚秋把传呼机放到桌上，反复查看屏幕。' },
            {
              characterKey: 'lin_wanqiu',
              deliveryIntent: '压低声音确认',
              emotionalIntent: '警惕',
              kind: 'dialogue',
              presentation: 'on_screen',
              targetDurationMilliseconds: 1_500,
              text: '谁在呼我？',
            },
            {
              audibility: 'inaudible',
              characterKeys: ['lin_wanqiu'],
              duration: 'short',
              kind: 'performance',
              note: '她屏住呼吸。',
              performanceKind: 'reaction',
            },
          ],
          entryText: '7月14日23:58，传呼机突然震动。',
          exitText: '她确认旧系统已经恢复完整通信。',
          heading: '内景 · 值班室 · 深夜',
          interiorExterior: 'interior',
          location: '值班室',
          objective: '确认呼叫来源。',
          obstacle: '屏幕没有文字。',
          outcome: '她确认旧系统已经恢复完整通信。',
          productionNotes: '保持传呼机状态连续。',
          sceneKey: 'pager_rings',
          storylineEventKeys: ['pager_rings'],
          summary: '林晚秋尝试确认呼叫来源。',
          timeOfDay: '深夜',
          turn: '屏幕仍然没有文字。',
        },
        {
          elements: [
            { kind: 'action', text: '7月14日00:00，传呼机屏幕彻底熄灭，没有留下任何号码。' },
            {
              audibility: 'inaudible',
              characterKeys: ['lin_wanqiu'],
              duration: 'medium',
              kind: 'performance',
              note: '她握住传呼机，没有追出去。',
              performanceKind: 'silence',
            },
          ],
          entryText: '7月14日00:00，倒计时归零。',
          exitText: '屏幕熄灭，她没有获得新号码。',
          heading: '内景 · 值班室 · 凌晨',
          interiorExterior: 'interior',
          location: '值班室',
          objective: '记住最后信息。',
          obstacle: '屏幕突然熄灭。',
          outcome: '她没有获得新号码。',
          productionNotes: '保持时间和道具连续。',
          sceneKey: 'pager_blackout',
          storylineEventKeys: ['pager_blackout'],
          summary: '传呼机在没有留下号码时熄灭。',
          timeOfDay: '凌晨',
          turn: '呼叫中断。',
        },
      ],
      seasonNumber: 1,
      status: 'formal',
      targetDurationSeconds: 180,
      title: '午夜呼叫',
    });

    const findings = inspectScreenplayEpisodeQuality(content);
    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'SCREENPLAY_TIME_REGRESSION', severity: 'P0' }),
        expect.objectContaining({ code: 'SCREENPLAY_DURATION_RISK', severity: 'P2' }),
        expect.objectContaining({ code: 'SCREENPLAY_DURATION_UNVERIFIED', severity: 'P2' }),
        expect.objectContaining({ code: 'SCREENPLAY_AUDIBLE_DRAMA_THIN', severity: 'P2' }),
        expect.objectContaining({ code: 'SCREENPLAY_END_HOOK_NOT_STAGED', severity: 'P2' }),
        expect.objectContaining({ code: 'SCENE_EXIT_NOT_STAGED', severity: 'P2' }),
        expect.objectContaining({ code: 'SCREENPLAY_REPEATED_ACTION', severity: 'P2' }),
      ]),
    );
    const prosePerformance = episodeScreenplayDocumentContentSchema.parse({
      ...content,
      scenes: content.scenes.map((scene) => ({
        ...scene,
        elements: scene.elements.map((element) =>
          element.kind === 'performance' ? { kind: 'action', text: element.note } : element,
        ),
      })),
    });
    const proseFindings = inspectScreenplayEpisodeQuality(prosePerformance);
    expect(proseFindings.some((finding) => finding.code === 'SCENE_PERFORMANCE_LAYER_THIN')).toBe(
      false,
    );
    expect(proseFindings.some((finding) => finding.code === 'SCREENPLAY_TIME_REGRESSION')).toBe(
      true,
    );

    const stagedExit = episodeScreenplayDocumentContentSchema.parse({
      ...content,
      scenes: content.scenes.map((scene, index) =>
        index === 0
          ? {
              ...scene,
              exitText: '林晚秋把传呼机放到桌上，仍未确认呼叫来源。',
              outcome: '林晚秋仍未确认呼叫来源。',
            }
          : scene,
      ),
    });
    expect(
      inspectScreenplayEpisodeQuality(stagedExit).filter(
        (finding) => finding.code === 'SCENE_EXIT_NOT_STAGED' && finding.sceneKey === 'pager_rings',
      ),
    ).toHaveLength(0);

    const equivalentExit = episodeScreenplayDocumentContentSchema.parse({
      ...content,
      scenes: [
        {
          ...content.scenes[0],
          exitText: '父女乘舟归来，航次结束。',
          elements: [
            { kind: 'action', text: '船慢慢靠近原码头。许国平开始减速。' },
            { kind: 'action', text: '船靠稳，许国平关掉发动机。江面突然安静下来。' },
          ],
        },
      ],
    });
    const advisory = inspectScreenplayEpisodeQuality(equivalentExit).find(
      (finding) => finding.code === 'SCENE_EXIT_NOT_STAGED',
    );
    expect(advisory).toMatchObject({ severity: 'P2' });
    expect(advisory!.message).toContain('不能确认事件缺失');
  });
});
