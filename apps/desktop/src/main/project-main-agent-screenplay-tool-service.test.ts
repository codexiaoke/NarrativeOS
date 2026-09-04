import type { MainAgentScreenplayEpisodeDraft } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { ProjectAgentToolError } from './project-agent-query-service';
import type { ScreenplayRevisionTargets } from './project-main-agent-screenplay-context';
import {
  mergeScreenplayEpisodeDraft,
  screenplayCommitIdempotencyKey,
  screenplayReviseEpisodeArgumentsSchema,
} from './project-main-agent-screenplay-tool-service';

describe('mergeScreenplayEpisodeDraft', () => {
  it('只合并指定元素字段并逐字保留其余完整剧本', () => {
    const current = screenplay();
    const input = screenplayReviseEpisodeArgumentsSchema.parse({
      changeKey: 'restrained-confrontation',
      episodeNumber: 2,
      instruction: '只把对质语气改为克制并要求事实，其他内容不变。',
      elementChanges: [
        {
          elementId: CONFRONTATION_ACTION_ID,
          kind: 'action',
          updates: { text: '林小夏把汇款单平稳地推到王爷爷面前。' },
        },
        {
          elementId: CONFRONTATION_DIALOGUE_ID,
          kind: 'dialogue',
          updates: {
            deliveryIntent: '保持克制，明确要求对方给出事实。',
            emotionalIntent: '不再信任，但不让愤怒夺走判断。',
          },
        },
        {
          elementId: CONFRONTATION_PERFORMANCE_ID,
          kind: 'performance',
          updates: { note: '她盯着王爷爷，呼吸放慢，没有移开视线。' },
        },
      ],
    });

    const merged = mergeScreenplayEpisodeDraft(current, revisionTargets(), input);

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

  it('用当前版本节点 ID 和元素类型守卫避免 AI 改错目标', () => {
    const wrongKind = screenplayReviseEpisodeArgumentsSchema.parse({
      changeKey: 'wrong-kind',
      elementChanges: [
        {
          elementId: CONFRONTATION_DIALOGUE_ID,
          kind: 'action',
          updates: { text: '错误修改。' },
        },
      ],
      episodeNumber: 2,
      instruction: '错误的元素类型。',
    });
    const staleId = screenplayReviseEpisodeArgumentsSchema.parse({
      changeKey: 'stale-id',
      elementChanges: [
        {
          elementId: '99999999-9999-4999-8999-999999999999',
          kind: 'dialogue',
          updates: { deliveryIntent: '要求事实。' },
        },
      ],
      episodeNumber: 2,
      instruction: '已经过期的元素 ID。',
    });

    expect(() =>
      mergeScreenplayEpisodeDraft(screenplay(), revisionTargets(), wrongKind),
    ).toThrowError(ProjectAgentToolError);
    expect(() =>
      mergeScreenplayEpisodeDraft(screenplay(), revisionTargets(), staleId),
    ).toThrowError(ProjectAgentToolError);

    const staleTargets = revisionTargets().map((scene) => ({
      ...scene,
      elements: scene.elements.map((element) =>
        element.elementId === CONFRONTATION_DIALOGUE_ID
          ? { ...element, currentText: '为什么会是晓阳？' }
          : element,
      ),
    }));
    const validDialogueChange = screenplayReviseEpisodeArgumentsSchema.parse({
      changeKey: 'valid-dialogue-change',
      elementChanges: [
        {
          elementId: CONFRONTATION_DIALOGUE_ID,
          kind: 'dialogue',
          updates: { deliveryIntent: '要求事实。' },
        },
      ],
      episodeNumber: 2,
      instruction: '修改对白表达方式。',
    });
    expect(() =>
      mergeScreenplayEpisodeDraft(screenplay(), staleTargets, validDialogueChange),
    ).toThrowError(ProjectAgentToolError);
  });

  it('可用场景和原文定位元素，并在版本 ID 过期时安全回退', () => {
    const input = screenplayReviseEpisodeArgumentsSchema.parse({
      changeKey: 'locator-fallback',
      elementChanges: [
        {
          currentText: '为什么是晓阳。',
          elementId: '99999999-9999-4999-8999-999999999999',
          kind: 'dialogue',
          sceneKey: 'ep2-confrontation',
          updates: { deliveryIntent: '先确认事实，再追问原因。' },
        },
        {
          currentText: '她盯着王爷爷，呼吸急促。',
          kind: 'performance',
          sceneKey: 'ep2-confrontation',
          updates: { note: '她盯着王爷爷，先把急促的呼吸压稳。' },
        },
      ],
      episodeNumber: 2,
      instruction: '用稳定文本定位完成同一轮修改。',
    });

    const merged = mergeScreenplayEpisodeDraft(screenplay(), revisionTargets(), input);

    expect(merged.scenes[1]?.elements[1]).toMatchObject({
      deliveryIntent: '先确认事实，再追问原因。',
    });
    expect(merged.scenes[1]?.elements[2]).toMatchObject({
      note: '她盯着王爷爷，先把急促的呼吸压稳。',
    });
  });

  it('拒绝重复修改同一场景或同一元素', () => {
    expect(() =>
      screenplayReviseEpisodeArgumentsSchema.parse({
        changeKey: 'duplicate-element',
        elementChanges: [
          {
            elementId: CONFRONTATION_ACTION_ID,
            kind: 'action',
            updates: { text: '第一版。' },
          },
          {
            elementId: CONFRONTATION_ACTION_ID,
            kind: 'action',
            updates: { text: '第二版。' },
          },
        ],
        episodeNumber: 2,
        instruction: '重复修改元素。',
      }),
    ).toThrow();

    expect(() =>
      screenplayReviseEpisodeArgumentsSchema.parse({
        changeKey: 'duplicate-scene',
        episodeNumber: 2,
        instruction: '重复修改场景。',
        sceneChanges: [
          { sceneKey: 'ep2-confrontation', updates: { summary: '第一版。' } },
          { sceneKey: 'ep2-confrontation', updates: { summary: '第二版。' } },
        ],
      }),
    ).toThrow();
  });
});

describe('screenplay commit idempotency', () => {
  it('keeps retries stable while allowing the same change key on a later formal version', () => {
    const first = screenplayCommitIdempotencyKey('project-1', 1, 'version-8', 'episode-1-repair');

    expect(screenplayCommitIdempotencyKey('project-1', 1, 'version-8', 'episode-1-repair')).toBe(
      first,
    );
    expect(
      screenplayCommitIdempotencyKey('project-1', 1, 'version-9', 'episode-1-repair'),
    ).not.toBe(first);
  });
});

const CONFIRM_ACTION_ID = '11111111-1111-4111-8111-111111111111';
const CONFRONTATION_ACTION_ID = '22222222-2222-4222-8222-222222222222';
const CONFRONTATION_DIALOGUE_ID = '33333333-3333-4333-8333-333333333333';
const CONFRONTATION_PERFORMANCE_ID = '44444444-4444-4444-8444-444444444444';

function revisionTargets(): ScreenplayRevisionTargets {
  return [
    {
      elements: [
        {
          currentText: '林小夏在房间里核对汇款单。',
          elementId: CONFIRM_ACTION_ID,
          kind: 'action',
        },
      ],
      sceneKey: 'ep2-confirm',
      storylineEventKeys: ['ep2-confirm'],
    },
    {
      elements: [
        {
          currentText: '林小夏把汇款单推到王爷爷面前。',
          elementId: CONFRONTATION_ACTION_ID,
          kind: 'action',
        },
        {
          currentText: '为什么是晓阳。',
          elementId: CONFRONTATION_DIALOGUE_ID,
          kind: 'dialogue',
        },
        {
          currentText: '她盯着王爷爷，呼吸急促。',
          elementId: CONFRONTATION_PERFORMANCE_ID,
          kind: 'performance',
        },
      ],
      sceneKey: 'ep2-confrontation',
      storylineEventKeys: ['ep2-confrontation'],
    },
  ];
}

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
