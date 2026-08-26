import { describe, expect, it } from 'vitest';

import { storyAgentWorkspaceSchema } from '@narrativeos/contracts';

import { actionableStoryDecisionCount, hasActionableStoryCandidate } from './story-workbench-model';

const candidateId = '11111111-1111-4111-8111-111111111111';
const runId = '22222222-2222-4222-8222-222222222222';
const question = '主角是否公开日志？';

function workspace(
  reviewReadiness:
    | { readonly state: 'actionable' }
    | {
        readonly reason: 'base_story_changed';
        readonly state: 'stale';
      },
) {
  return storyAgentWorkspaceSchema.parse({
    activeRun: null,
    candidateHistory: [],
    decisions: [
      {
        allowCustom: true,
        context: '这会改变主要冲突。',
        decisionId: `decision:${'a'.repeat(64)}`,
        introducedCandidateId: candidateId,
        introducedRevision: 1,
        kind: 'choice',
        options: [
          {
            description: '立即公开。',
            impact: '冲突公开化。',
            label: '公开',
            optionId: 'reveal',
          },
          {
            description: '暂时隐藏。',
            impact: '内部信任承压。',
            label: '隐藏',
            optionId: 'hide',
          },
        ],
        question,
        recommendationReason: '公开更快推动冲突。',
        recommendedOptionId: 'reveal',
        resolution: null,
        resolvedCandidateId: null,
        resolvedRevision: null,
        status: 'pending',
      },
    ],
    latestCandidate: {
      candidateId,
      content: {
        decisionProposals: [
          {
            allowCustom: true,
            context: '这会改变主要冲突。',
            options: [
              {
                description: '立即公开。',
                impact: '冲突公开化。',
                label: '公开',
                optionId: 'reveal',
              },
              {
                description: '暂时隐藏。',
                impact: '内部信任承压。',
                label: '隐藏',
                optionId: 'hide',
              },
            ],
            question,
            recommendationReason: '公开更快推动冲突。',
            recommendedOptionId: 'reveal',
          },
        ],
        logline: '主角必须决定是否公开关键日志。',
        openQuestions: [],
        rationale: '集中关键选择。',
        themeDirection: '真相的代价',
        title: '雾灯',
      },
      createdAt: '2026-08-26T00:00:00.000Z',
      runId,
      status: 'pending',
    },
    messages: [],
    reviewReadiness,
  });
}

describe('story workbench actionable review projection', () => {
  it('counts only the latest candidate and decisions that are still actionable', () => {
    const current = workspace({ state: 'actionable' });
    expect(hasActionableStoryCandidate(current)).toBe(true);
    expect(actionableStoryDecisionCount(current)).toBe(1);
  });

  it('keeps a stale pending candidate out of current review work', () => {
    const stale = workspace({ reason: 'base_story_changed', state: 'stale' });
    expect(hasActionableStoryCandidate(stale)).toBe(false);
    expect(actionableStoryDecisionCount(stale)).toBe(0);
  });
});
