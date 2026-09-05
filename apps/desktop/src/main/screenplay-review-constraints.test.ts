import { describe, expect, it } from 'vitest';
import type { SeriesCreativeDocumentContext } from '@narrativeos/contracts';
import {
  screenplayFactReference,
  screenplayReviewConstraints,
} from './screenplay-review-constraints';

describe('formal screenplay constraint coverage', () => {
  it('keeps explicit limits while leaving personal principles and growth to literary review', () => {
    const character = (characterKey: string) => ({
      characterKey,
      name: characterKey === 'father' ? '许国平' : '未来人物',
      bottomLine: `${characterKey}不欺骗女儿。`,
      limitations: [`${characterKey}不会开车。`],
      prohibitedBehaviors: [`${characterKey}不会装病。`],
      fear: '害怕退休。',
      desire: '不想结束工作。',
      secrets: ['想让女儿多陪一会儿。'],
    });
    const context = {
      story: { current: { content: { world: { governingRules: ['18:20后永久停航。'] } } } },
      characters: {
        current: { content: { characters: [character('father'), character('future')] } },
      },
      storylines: [1, 2].map((episodeNumber) => ({
        current: {
          content: {
            episodeNumber,
            events: [
              { participants: [{ characterKey: episodeNumber === 1 ? 'father' : 'future' }] },
            ],
          },
        },
      })),
      screenplays: [],
    } as unknown as SeriesCreativeDocumentContext;
    const constraints = screenplayReviewConstraints(context, 1);
    expect(constraints.map((item) => item.text)).toEqual([
      '18:20后永久停航。',
      'father不会开车。',
      'father不会装病。',
    ]);
    expect(JSON.stringify(constraints)).not.toContain('future');
    expect(JSON.stringify(constraints)).not.toContain('害怕退休');
    expect(JSON.stringify(constraints)).not.toContain('不想结束工作');
    expect(constraints.some((item) => item.source.endsWith('.bottomLine'))).toBe(false);
    expect(context.characters!.current.content.characters[0]!.bottomLine).toBe(
      'father不欺骗女儿。',
    );
    expect(
      constraints.find((item) => item.source === 'characters[father].limitations[0]'),
    ).toMatchObject({ subject: '许国平（father）', text: 'father不会开车。' });
    const reference = screenplayFactReference(context, 1);
    expect(reference.governingRules).toEqual(['18:20后永久停航。']);
    expect(reference.characterIdentities?.[0]).toMatchObject({
      characterKey: 'father',
      name: '许国平',
    });
    expect(reference).not.toHaveProperty('storylines');
  });
});
