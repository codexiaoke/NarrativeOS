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

  it('rejects a candidate without a complete PlotPlan draft', () => {
    expect(
      storyPlotStageProposalSchema.safeParse({
        plan: { plotThreads: [] },
        rationale: '不完整。',
        stageId: 'scene_planning',
        summary: '不完整候选',
      }).success,
    ).toBe(false);
  });
});

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
