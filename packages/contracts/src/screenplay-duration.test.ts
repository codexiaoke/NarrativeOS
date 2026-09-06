import { describe, expect, it } from 'vitest';
import { mainAgentScreenplayElementSchema } from './main-agent-screenplay';
import { assessScreenplayDuration } from './screenplay-duration';

const dialogue = (text: string, targetDurationMilliseconds: number | null = null) =>
  mainAgentScreenplayElementSchema.parse({
    kind: 'dialogue',
    characterKey: 'haisheng',
    text,
    targetDurationMilliseconds,
    deliveryIntent: '自然说话',
    emotionalIntent: '克制',
  });

describe('screenplay duration evidence', () => {
  it('does not gain seconds by splitting the same speech or adding many action and pause entries', () => {
    const text = '请先把钥匙留下';
    const single = assessScreenplayDuration({ scenes: [{ elements: [dialogue(text)] }] }, 600);
    const split = assessScreenplayDuration(
      {
        scenes: [
          {
            elements: [
              ...[...text].map((character) => dialogue(character)),
              ...Array.from({ length: 100 }, () => ({
                kind: 'action' as const,
                text: '他没有动。',
              })),
              ...Array.from({ length: 100 }, () =>
                mainAgentScreenplayElementSchema.parse({
                  kind: 'performance',
                  characterKeys: [],
                  duration: 'long',
                  note: '沉默。',
                  performanceKind: 'silence',
                }),
              ),
            ],
          },
        ],
      },
      600,
    );
    expect([split.dialogueSecondsMin, split.dialogueSecondsMax]).toEqual([
      single.dialogueSecondsMin,
      single.dialogueSecondsMax,
    ]);
    expect(split.totalDurationStatus).toBe('unverified');
  });

  it('does not treat an author-assigned two minute line as measured content', () => {
    const assess = (duration: number | null) =>
      assessScreenplayDuration({ scenes: [{ elements: [dialogue('我等你。', duration)] }] }, 120);
    const planned = assess(120_000),
      natural = assess(null);
    expect(planned).toMatchObject({
      dialogueSecondsMin: natural.dialogueSecondsMin,
      dialogueSecondsMax: natural.dialogueSecondsMax,
      unverifiedDialogueTimingCount: 1,
      totalDurationStatus: 'unverified',
      dialogueComparison: 'below_target',
    });
  });

  it('counts speakable units without assigning time to punctuation and whitespace', () => {
    const assess = (text: string) =>
      assessScreenplayDuration({ scenes: [{ elements: [dialogue(text)] }] });
    const clean = assess('等我回来 Wait for me');
    expect(assess('等……我！回，来。  Wait,  for me!!!')).toEqual(clean);
    expect(clean).toMatchObject({
      spokenCharacterCount: 4,
      spokenWordCount: 3,
      dialogueComparison: 'not_requested',
    });
    expect(assess('……')).toMatchObject({ dialogueSecondsMin: 0, dialogueSecondsMax: 0 });
  });

  it('leaves a nonverbal film untimed rather than declaring it too short or forcing dialogue', () => {
    const result = assessScreenplayDuration(
      {
        scenes: [
          {
            elements: [
              {
                kind: 'action',
                text: '他尝试解开缆绳，被潮水拉紧。他放下行李，用双手重新绕过系缆柱。',
              },
            ],
          },
        ],
      },
      120,
    );
    expect(result).toMatchObject({
      dialogueComparison: 'no_dialogue',
      totalDurationStatus: 'unverified',
      untimedActionCount: 1,
    });
  });
});
