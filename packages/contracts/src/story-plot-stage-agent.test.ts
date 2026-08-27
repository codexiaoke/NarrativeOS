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
});

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
