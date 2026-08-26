import type { StoryStageAgentCandidateHistoryEntry } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { projectStoryStageDecisions } from './stage-workspace-projection';

const id = (suffix: number) => `123e4567-e89b-42d3-a456-${String(suffix).padStart(12, '0')}`;

describe('world decision projection', () => {
  it('resolves only the explicitly selected decision and preserves other options', () => {
    const question = '守塔人点灯需要付出什么代价？';
    const other = '灯塔是否受组织控制？';
    const history = [
      entry(2, `我选择人物与世界决策“${question}”中的方案“记忆代价”。`, []),
      entry(1, '生成第一版。', [proposal(question), proposal(other)]),
    ];

    const decisions = projectStoryStageDecisions(history);

    expect(decisions.find((decision) => decision.question === question)).toMatchObject({
      resolvedRevision: 2,
      status: 'resolved',
    });
    expect(decisions.find((decision) => decision.question === other)).toMatchObject({
      status: 'pending',
    });
  });

  it('does not project ordinary open questions as optionless decisions', () => {
    const candidate = entry(1, '生成第一版。', []);
    if (candidate.candidate.content.stageId === 'world_building') {
      candidate.candidate.content.openQuestions.push('配角的年龄是多少？');
    }
    expect(projectStoryStageDecisions([candidate])).toEqual([]);
  });
});

function proposal(question: string) {
  return {
    allowCustom: true,
    context: '这会改变人物和世界的运行方式。',
    options: [
      { description: '方案一。', impact: '影响一。', label: '方案一', optionId: 'option_one' },
      { description: '方案二。', impact: '影响二。', label: '方案二', optionId: 'option_two' },
    ],
    question,
    recommendationReason: '更能驱动冲突。',
    recommendedOptionId: 'option_one',
  };
}

function entry(
  revision: number,
  instruction: string,
  decisionProposals: readonly ReturnType<typeof proposal>[],
): StoryStageAgentCandidateHistoryEntry {
  return {
    candidate: {
      candidateId: id(revision),
      content: {
        assertions: [],
        assertionEnds: [],
        decisionProposals: [...decisionProposals],
        entities: [
          {
            aliases: [],
            description: '故事人物。',
            displayName: '守塔人',
            entityTypeId: 'nos.core.character',
            narrativeProfile: null,
            proposedEntityKey: 'keeper',
          },
        ],
        entityRevisions: [],
        openQuestions: [],
        rationale: '建立人物与世界。',
        stageId: 'world_building',
        summary: '人物与世界候选',
      },
      createdAt: `2026-08-26T00:00:0${revision}.000Z`,
      runId: id(10 + revision),
      stageId: 'world_building',
      status: 'pending',
    },
    instruction,
    revision,
  };
}
