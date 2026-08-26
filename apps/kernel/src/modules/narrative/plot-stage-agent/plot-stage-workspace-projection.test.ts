import type { StoryPlotStageAgentCandidateHistoryEntry } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { projectPlotStageDecisions } from './plot-stage-workspace-projection';

describe('plot stage workspace projection', () => {
  it('resolves a decision when a later revision selects one of its options', () => {
    const question = '高潮由谁完成？';
    const decisions = projectPlotStageDecisions([
      entry(2, `我选择剧情结构决策“${question}”中的方案“共同完成”（shared）。`, []),
      entry(1, '生成第一版。', [
        {
          allowCustom: true,
          context: '这个选择影响人物弧。',
          options: [
            { description: '独自完成。', impact: '突出孤勇。', label: '独自', optionId: 'solo' },
            { description: '共同完成。', impact: '兑现信任。', label: '共同', optionId: 'shared' },
          ],
          question,
          recommendationReason: '更契合人物弧。',
          recommendedOptionId: 'shared',
        },
      ]),
    ]);

    expect(decisions).toMatchObject([
      { introducedRevision: 1, question, resolvedRevision: 2, status: 'resolved' },
    ]);
  });
});

function entry(
  revision: number,
  instruction: string,
  decisionProposals: NonNullable<
    StoryPlotStageAgentCandidateHistoryEntry['candidate']['content']['decisionProposals']
  >,
): StoryPlotStageAgentCandidateHistoryEntry {
  return {
    candidate: {
      candidateId: id(revision),
      content: {
        decisionProposals,
        openQuestions: [],
        plan: {} as Extract<
          StoryPlotStageAgentCandidateHistoryEntry['candidate']['content'],
          { stageId: 'plot_structure' }
        >['plan'],
        rationale: '测试理由。',
        stageId: 'plot_structure',
        summary: `候选 ${revision}`,
      },
      createdAt: '2026-08-26T00:00:00.000Z',
      runId: id(revision + 10),
      stageId: 'plot_structure',
      status: 'pending',
    },
    instruction,
    revision,
  };
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
