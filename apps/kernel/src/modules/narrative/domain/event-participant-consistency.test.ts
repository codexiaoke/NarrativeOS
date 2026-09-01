import { describe, expect, it } from 'vitest';

import { missingMentionedCharacterParticipants } from './event-participant-consistency';

describe('missingMentionedCharacterParticipants', () => {
  it('reports a formal character named in event prose but omitted from participants', () => {
    const characters = [
      { aliases: ['父亲'], displayName: '陈建国', storyEntityId: 'father' },
      { aliases: ['儿子'], displayName: '陈明', storyEntityId: 'son' },
    ];

    expect(
      missingMentionedCharacterParticipants(
        {
          action: '陈明与父亲发生争执。',
          objective: '保护母亲的房间。',
          outcome: '陈明离开。',
          participants: [{ storyEntityId: 'father' }],
          title: '家庭争执',
          trigger: '儿子发现房间被出租。',
          turn: '误解加深。',
        },
        characters,
      ),
    ).toEqual([characters[1]]);
  });

  it('ignores short ambiguous aliases and characters already listed as participants', () => {
    const character = { aliases: ['爸'], displayName: '陈建国', storyEntityId: 'father' };

    expect(
      missingMentionedCharacterParticipants(
        {
          action: '爸打开房门。',
          objective: null,
          outcome: null,
          participants: [],
          title: '回家',
          trigger: null,
          turn: null,
        },
        [character],
      ),
    ).toEqual([]);
    expect(
      missingMentionedCharacterParticipants(
        {
          action: '陈建国打开房门。',
          objective: null,
          outcome: null,
          participants: [{ storyEntityId: 'father' }],
          title: '回家',
          trigger: null,
          turn: null,
        },
        [character],
      ),
    ).toEqual([]);
  });
});
