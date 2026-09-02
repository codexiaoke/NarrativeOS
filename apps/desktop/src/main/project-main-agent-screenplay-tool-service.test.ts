import type { MainAgentScreenplayEpisodeDraft } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { ProjectAgentToolError } from './project-agent-query-service';
import {
  mergeScreenplayEpisodeDraft,
  screenplayReviseEpisodeArgumentsSchema,
} from './project-main-agent-screenplay-tool-service';

describe('mergeScreenplayEpisodeDraft', () => {
  it('只合并指定元素字段并逐字保留其余完整剧本', () => {
    const current = screenplay();
    const input = screenplayReviseEpisodeArgumentsSchema.parse({
      changeKey: 'restrained-confrontation',
      episodeNumber: 2,
      instruction: '只把对质语气改为克制并要求事实，其他内容不变。',
      scenes: [
        {
          elements: [
            {
              elementNumber: 1,
              expectedText: '林小夏把汇款单推到王爷爷面前。',
              kind: 'action',
              updates: { text: '林小夏把汇款单平稳地推到王爷爷面前。' },
            },
            {
              elementNumber: 2,
              expectedText: '为什么是晓阳。',
              kind: 'dialogue',
              updates: {
                deliveryIntent: '保持克制，明确要求对方给出事实。',
                emotionalIntent: '不再信任，但不让愤怒夺走判断。',
              },
            },
            {
              elementNumber: 3,
              expectedText: '她盯着王爷爷，呼吸急促。',
              kind: 'performance',
              updates: { note: '她盯着王爷爷，呼吸放慢，没有移开视线。' },
            },
          ],
          storylineEventKey: 'ep2-confrontation',
        },
      ],
    });

    const merged = mergeScreenplayEpisodeDraft(current, input);

    expect(merged.scenes).toHaveLength(2);
    expect(merged.scenes[0]).toEqual(current.scenes[0]);
    expect(merged.scenes[1]?.elements).toEqual([
      { kind: 'action', text: '林小夏把汇款单平稳地推到王爷爷面前。' },
      {
        characterKey: 'lin-xiaoxia',
        deliveryIntent: '保持克制，明确要求对方给出事实。',
        emotionalIntent: '不再信任，但不让愤怒夺走判断。',
        kind: 'dialogue',
        presentation: 'on_screen',
        targetDurationMilliseconds: 900,
        text: '为什么是晓阳。',
      },
      {
        audibility: 'inaudible',
        characterKeys: ['lin-xiaoxia'],
        duration: 'short',
        kind: 'performance',
        note: '她盯着王爷爷，呼吸放慢，没有移开视线。',
        performanceKind: 'reaction',
      },
    ]);
    expect(elementCounts(merged)).toEqual(elementCounts(current));
  });

  it('用元素类型和原文守卫避免 AI 改错位置或过期底稿', () => {
    const wrongKind = screenplayReviseEpisodeArgumentsSchema.parse({
      changeKey: 'wrong-kind',
      episodeNumber: 2,
      instruction: '错误的元素类型。',
      scenes: [
        {
          elements: [
            {
              elementNumber: 2,
              expectedText: '为什么是晓阳。',
              kind: 'action',
              updates: { text: '错误修改。' },
            },
          ],
          storylineEventKey: 'ep2-confrontation',
        },
      ],
    });
    const staleText = screenplayReviseEpisodeArgumentsSchema.parse({
      changeKey: 'stale-text',
      episodeNumber: 2,
      instruction: '错误的原文。',
      scenes: [
        {
          elements: [
            {
              elementNumber: 2,
              expectedText: '为什么会是晓阳？',
              kind: 'dialogue',
              updates: { deliveryIntent: '要求事实。' },
            },
          ],
          storylineEventKey: 'ep2-confrontation',
        },
      ],
    });

    expect(() => mergeScreenplayEpisodeDraft(screenplay(), wrongKind)).toThrowError(
      ProjectAgentToolError,
    );
    expect(() => mergeScreenplayEpisodeDraft(screenplay(), staleText)).toThrowError(
      ProjectAgentToolError,
    );
  });

  it('拒绝重复修改同一场景或同一元素', () => {
    expect(() =>
      screenplayReviseEpisodeArgumentsSchema.parse({
        changeKey: 'duplicate-element',
        episodeNumber: 2,
        instruction: '重复修改元素。',
        scenes: [
          {
            elements: [
              {
                elementNumber: 1,
                expectedText: '林小夏把汇款单推到王爷爷面前。',
                kind: 'action',
                updates: { text: '第一版。' },
              },
              {
                elementNumber: 1,
                expectedText: '林小夏把汇款单推到王爷爷面前。',
                kind: 'action',
                updates: { text: '第二版。' },
              },
            ],
            storylineEventKey: 'ep2-confrontation',
          },
        ],
      }),
    ).toThrow();

    expect(() =>
      screenplayReviseEpisodeArgumentsSchema.parse({
        changeKey: 'duplicate-scene',
        episodeNumber: 2,
        instruction: '重复修改场景。',
        scenes: [
          { storylineEventKey: 'ep2-confrontation', updates: { summary: '第一版。' } },
          { storylineEventKey: 'ep2-confrontation', updates: { summary: '第二版。' } },
        ],
      }),
    ).toThrow();
  });
});

function elementCounts(screenplayDraft: MainAgentScreenplayEpisodeDraft) {
  return screenplayDraft.scenes
    .flatMap((scene) => scene.elements)
    .reduce<Record<string, number>>((counts, element) => {
      counts[element.kind] = (counts[element.kind] ?? 0) + 1;
      return counts;
    }, {});
}

function screenplay(): MainAgentScreenplayEpisodeDraft {
  return {
    episodeNumber: 2,
    scenes: [
      {
        elements: [{ kind: 'action', text: '林小夏在房间里核对汇款单。' }],
        entryText: '清晨。',
        exitText: '她拿起汇款单。',
        heading: '小夏房间·内·清晨',
        productionNotes: '',
        storylineEventKey: 'ep2-confirm',
        summary: '确认收款人。',
      },
      {
        elements: [
          { kind: 'action', text: '林小夏把汇款单推到王爷爷面前。' },
          {
            characterKey: 'lin-xiaoxia',
            deliveryIntent: '压住愤怒追问。',
            emotionalIntent: '感到被背叛。',
            kind: 'dialogue',
            presentation: 'on_screen',
            targetDurationMilliseconds: 900,
            text: '为什么是晓阳。',
          },
          {
            audibility: 'inaudible',
            characterKeys: ['lin-xiaoxia'],
            duration: 'short',
            kind: 'performance',
            note: '她盯着王爷爷，呼吸急促。',
            performanceKind: 'reaction',
          },
        ],
        entryText: '凉茶停在桌面。',
        exitText: '林小夏收回汇款单。',
        heading: '客厅·内·日',
        productionNotes: '',
        storylineEventKey: 'ep2-confrontation',
        summary: '林小夏要求王爷爷说出事实。',
      },
    ],
  };
}
