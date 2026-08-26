import type { StoryAgentCandidateHistoryEntry } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { projectStoryCoreDecisions } from './story-workspace-projection';

describe('Story Core workspace projection', () => {
  it('keeps generated options and resolves a choice through the next natural-language revision', () => {
    const question = '高潮时主角优先拯救谁？';
    const proposal = {
      allowCustom: true,
      context: '这个选择决定故事如何兑现责任主题。',
      options: [
        {
          description: '先救失联船队。',
          impact: '强化公共责任与亲情代价。',
          label: '先救船队',
          optionId: 'save_fleet',
        },
        {
          description: '先救唯一家人。',
          impact: '强化亲情并扩大外部后果。',
          label: '先救家人',
          optionId: 'save_family',
        },
      ],
      question,
      recommendationReason: '先救船队更能形成不可逆的主题代价。',
      recommendedOptionId: 'save_fleet',
    };
    const otherProposal = {
      ...proposal,
      question: '结尾是否保留灯塔？',
    };
    const decisions = projectStoryCoreDecisions([
      historyEntry(2, [], `我选择故事核心决策“${question}”中的方案“先救船队”。`),
      historyEntry(1, [], '生成第一版故事核心。', 'pending', [proposal, otherProposal]),
    ]);

    expect(decisions.find((decision) => decision.question === question)).toMatchObject({
      kind: 'choice',
      options: proposal.options,
      question,
      resolution: `我选择故事核心决策“${question}”中的方案“先救船队”。`,
      status: 'resolved',
    });
    expect(
      decisions.find((decision) => decision.question === otherProposal.question),
    ).toMatchObject({ resolution: null, status: 'pending' });
  });

  it('does not let a rejected revision resolve a choice', () => {
    const question = '主角是否知道父亲还活着？';
    const proposal = {
      allowCustom: false,
      context: '这个选择会改变前半段的信息控制方式。',
      options: [
        {
          description: '主角从一开始就知道。',
          impact: '故事从追查转为营救。',
          label: '一开始知道',
          optionId: 'knows',
        },
        {
          description: '主角直到中点才发现。',
          impact: '保留前半段悬念。',
          label: '中点发现',
          optionId: 'midpoint',
        },
      ],
      question,
      recommendationReason: '中点发现能保留悬念并留下后半段行动空间。',
      recommendedOptionId: 'midpoint',
    };
    const decisions = projectStoryCoreDecisions([
      historyEntry(2, [], `我选择故事核心决策“${question}”中的方案“一开始知道”。`, 'rejected'),
      historyEntry(1, [], '生成第一版。', 'pending', [proposal]),
    ]);

    expect(decisions[0]).toMatchObject({ question, resolution: null, status: 'pending' });
  });

  it('keeps open questions in chat instead of presenting them as optionless decisions', () => {
    const decisions = projectStoryCoreDecisions([
      historyEntry(1, ['需要用户提供真实地点吗？'], '生成第一版。'),
    ]);

    expect(decisions).toEqual([]);
  });
});

function historyEntry(
  revision: number,
  openQuestions: readonly string[],
  instruction: string,
  status: 'adopted' | 'pending' | 'rejected' = 'pending',
  decisionProposals?: StoryAgentCandidateHistoryEntry['candidate']['content']['decisionProposals'],
): StoryAgentCandidateHistoryEntry {
  const suffix = String(revision).padStart(12, '0');
  return {
    candidate: {
      candidateId: `11111111-1111-4111-8111-${suffix}`,
      content: {
        decisionProposals,
        logline: `候选 ${revision} 的一句话故事。`,
        openQuestions: [...openQuestions],
        rationale: '测试候选。',
        themeDirection: '选择与代价。',
        title: `候选 ${revision}`,
      },
      createdAt: `2026-08-25T00:00:0${revision}.000Z`,
      runId: `22222222-2222-4222-8222-${suffix}`,
      status,
    },
    instruction,
    revision,
  };
}
