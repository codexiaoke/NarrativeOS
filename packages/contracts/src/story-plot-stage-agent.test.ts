import { describe, expect, it } from 'vitest';

import {
  createNarrativeStartStoryPlotStageAgentRunRequest,
  storyPlotStageProposalSchema,
} from './story-plot-stage-agent';

describe('story plot stage agent contracts', () => {
  it('binds execution to plot or scene workflow stages', () => {
    expect(
      createNarrativeStartStoryPlotStageAgentRunRequest(id(1), {
        idempotencyKey: id(2),
        instruction: '建立剧情结构。',
        projectId: id(3),
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local',
          providerId: 'loopback_openai',
        },
        stageId: 'plot_structure',
      }).payload.stageId,
    ).toBe('plot_structure');
  });

  it('accepts explicit episodic workflow intents without changing the stage identity', () => {
    const request = createNarrativeStartStoryPlotStageAgentRunRequest(id(1), {
      idempotencyKey: id(2),
      instruction: '扩展到八集。',
      intent: { kind: 'expand_episodes', targetEpisodeCount: 8 },
      projectId: id(3),
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local',
        providerId: 'loopback_openai',
      },
      stageId: 'plot_structure',
    });

    expect(request.payload.intent).toEqual({ kind: 'expand_episodes', targetEpisodeCount: 8 });
  });

  it('rejects a plot candidate without a complete PlotPlan draft', () => {
    expect(
      storyPlotStageProposalSchema.safeParse({
        plan: { plotThreads: [] },
        rationale: '不完整。',
        stageId: 'plot_structure',
        summary: '不完整候选',
      }).success,
    ).toBe(false);
  });

  it('accepts a bounded scene and beat ChangeSet without repeating plot structure', () => {
    expect(
      storyPlotStageProposalSchema.safeParse({
        changeSet: {
          beatContractUpserts: [],
          removedBeatContractIds: [],
          removedSceneContractIds: [id(4)],
          sceneContractUpserts: [],
          sceneTreatmentUpserts: [],
        },
        coverage: { nextScope: '规划高潮场景。', scope: '撤回过渡场景。', status: 'in_progress' },
        rationale: '该场景不再推进义务。',
        stageId: 'scene_planning',
        summary: '精简开场段落',
      }).success,
    ).toBe(true);
  });

  it('rejects an empty or self-conflicting scene ChangeSet', () => {
    const base = {
      coverage: { nextScope: null, scope: '全部场景。', status: 'complete' as const },
      rationale: '完成规划。',
      stageId: 'scene_planning' as const,
      summary: '完整场景规划',
    };
    expect(
      storyPlotStageProposalSchema.safeParse({
        ...base,
        changeSet: {
          beatContractUpserts: [],
          removedBeatContractIds: [],
          removedSceneContractIds: [],
          sceneContractUpserts: [],
          sceneTreatmentUpserts: [],
        },
      }).success,
    ).toBe(false);
  });

  it('accepts at most four scene-free episodes in one expansion delta', () => {
    const proposal = {
      changeSet: {
        episodeContractUpserts: Array.from({ length: 4 }, (_, index) => ({
          endingHook: `第 ${index + 2} 集尾钩`,
          episodeContractId: id(index + 20),
          episodeNumber: index + 2,
          logline: `第 ${index + 2} 集梗概`,
          openingHook: `第 ${index + 2} 集开场`,
          sceneContractIds: [],
          seasonNumber: 1,
          targetDurationSeconds: 90,
          title: `第 ${index + 2} 集`,
        })),
        targetEpisodeCount: 8,
      },
      coverage: {
        fromEpisodeNumber: 2,
        nextEpisodeNumber: 6,
        status: 'in_progress',
        throughEpisodeNumber: 5,
      },
      openQuestions: [],
      proposalKind: 'episode_expansion',
      rationale: '先形成连续的小批次分集骨架。',
      stageId: 'plot_structure',
      summary: '新增第 2 至第 5 集',
    };

    expect(storyPlotStageProposalSchema.safeParse(proposal).success).toBe(true);
    expect(
      storyPlotStageProposalSchema.safeParse({
        ...proposal,
        changeSet: {
          ...proposal.changeSet,
          episodeContractUpserts: [
            ...proposal.changeSet.episodeContractUpserts,
            {
              ...proposal.changeSet.episodeContractUpserts[0],
              episodeContractId: id(30),
              episodeNumber: 6,
            },
          ],
        },
      }).success,
    ).toBe(false);
    expect(
      storyPlotStageProposalSchema.safeParse({
        ...proposal,
        changeSet: {
          ...proposal.changeSet,
          episodeContractUpserts: [
            { ...proposal.changeSet.episodeContractUpserts[0], sceneContractIds: [id(99)] },
          ],
        },
      }).success,
    ).toBe(false);
  });
});

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
