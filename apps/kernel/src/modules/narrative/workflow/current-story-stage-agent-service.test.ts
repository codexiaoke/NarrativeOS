import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
  type NarrativeOverview,
  type PlotPlanSnapshot,
  type StoryDevelopmentWorkflow,
} from '@narrativeos/contracts';
import { describe, expect, it, vi } from 'vitest';

import { CurrentStoryStageAgentService } from './current-story-stage-agent-service';

const PROJECT_ID = '10000000-0000-4000-8000-000000000001';
const RUN_ID = '10000000-0000-4000-8000-000000000002';
const IDEMPOTENCY_KEY = '10000000-0000-4000-8000-000000000003';
const SECOND_EPISODE_ID = '10000000-0000-4000-8000-000000000004';
const provider = {
  baseUrl: DEEPSEEK_API_BASE_URL,
  credentialRef: DEEPSEEK_CREDENTIAL_REF,
  dataOutboundApproved: true as const,
  modelId: 'deepseek-v4-pro',
  providerId: 'deepseek' as const,
};

describe('CurrentStoryStageAgentService', () => {
  it('initializes an empty original narrative and starts only the active creative brief Agent', async () => {
    const dependencies = createDependencies('creative_brief', null);
    const service = new CurrentStoryStageAgentService(dependencies);

    const result = await service.start({
      idempotencyKey: IDEMPOTENCY_KEY,
      instruction: '把雨夜车站片段发展成一部悬疑短剧。',
      projectId: PROJECT_ID,
      provider,
    });

    expect(dependencies.narrative.initialize).toHaveBeenCalledWith({
      idempotencyKey: IDEMPOTENCY_KEY,
      logline: '把雨夜车站片段发展成一部悬疑短剧。',
      mode: 'original',
      projectId: PROJECT_ID,
      title: '星海计划',
    });
    expect(dependencies.creativeBriefAgents.start).toHaveBeenCalledWith({
      idempotencyKey: IDEMPOTENCY_KEY,
      instruction: '把雨夜车站片段发展成一部悬疑短剧。',
      projectId: PROJECT_ID,
      provider,
    });
    expect(dependencies.storyAgents.start).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      reviewState: 'pending_user_confirmation',
      runId: RUN_ID,
      stageId: 'creative_brief',
      status: 'started',
    });
  });

  it('routes story core without changing an initialized narrative', async () => {
    const dependencies = createDependencies('story_core', {} as NarrativeOverview);
    const service = new CurrentStoryStageAgentService(dependencies);

    const result = await service.start({
      idempotencyKey: IDEMPOTENCY_KEY,
      instruction: '强化故事核心冲突。',
      projectId: PROJECT_ID,
      provider,
    });

    expect(dependencies.narrative.initialize).not.toHaveBeenCalled();
    expect(dependencies.creativeBriefAgents.start).not.toHaveBeenCalled();
    expect(dependencies.storyAgents.start).toHaveBeenCalledOnce();
    expect(result.stageId).toBe('story_core');
  });

  it.each([
    {
      instruction: '帮我把人物和世界补完整，尤其是姐妹之间为什么二十年没有见面。',
      stageId: 'world_building' as const,
    },
    {
      instruction: '把主线整理顺，让她们在雨夜车站重逢这件事有清楚的前因后果。',
      stageId: 'storyline' as const,
    },
  ])('routes a natural “$instruction” request to $stageId', async ({ instruction, stageId }) => {
    const dependencies = createDependencies(stageId, {} as NarrativeOverview);
    const service = new CurrentStoryStageAgentService(dependencies);

    const result = await service.start({
      idempotencyKey: IDEMPOTENCY_KEY,
      instruction,
      projectId: PROJECT_ID,
      provider,
    });

    expect(dependencies.storyStageAgents.start).toHaveBeenCalledWith({
      idempotencyKey: IDEMPOTENCY_KEY,
      instruction,
      projectId: PROJECT_ID,
      provider,
      stageId,
    });
    expect(dependencies.storyPlotStageAgents.start).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      reviewState: 'pending_user_confirmation',
      runId: RUN_ID,
      stageId,
      status: 'started',
    });
  });

  it('resolves an ordinary episode number into the focused scene-planning intent', async () => {
    const dependencies = createDependencies('scene_planning', {} as NarrativeOverview);
    const service = new CurrentStoryStageAgentService(dependencies);

    await service.start({
      episodeNumber: 2,
      idempotencyKey: IDEMPOTENCY_KEY,
      instruction: '继续完成第二集的下一场。',
      projectId: PROJECT_ID,
      provider,
    });

    expect(dependencies.plots.get).toHaveBeenCalledWith({
      plotPlanVersionId: null,
      projectId: PROJECT_ID,
    });
    expect(dependencies.storyPlotStageAgents.start).toHaveBeenCalledWith({
      idempotencyKey: IDEMPOTENCY_KEY,
      instruction: '继续完成第二集的下一场。',
      intent: { episodeContractId: SECOND_EPISODE_ID, kind: 'plan_episode_scene' },
      projectId: PROJECT_ID,
      provider,
      stageId: 'scene_planning',
    });
  });

  it('rejects an episode number outside the active scene-planning stage', async () => {
    const dependencies = createDependencies('story_core', {} as NarrativeOverview);
    const service = new CurrentStoryStageAgentService(dependencies);

    await expect(
      service.start({
        episodeNumber: 2,
        idempotencyKey: IDEMPOTENCY_KEY,
        instruction: '继续第二集。',
        projectId: PROJECT_ID,
        provider,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    expect(dependencies.plots.get).not.toHaveBeenCalled();
    expect(dependencies.storyAgents.start).not.toHaveBeenCalled();
  });

  it.each([
    {
      instruction: '第一集现在有点平，帮我把开场和结尾都做得更抓人。',
      stageId: 'plot_structure' as const,
    },
    {
      instruction: '继续把第一集拆成可以直接写剧本的场景，保留姐妹第一次对视的停顿。',
      stageId: 'scene_planning' as const,
    },
  ])('routes a natural “$instruction” request to $stageId', async ({ instruction, stageId }) => {
    const dependencies = createDependencies(stageId, {} as NarrativeOverview);
    const service = new CurrentStoryStageAgentService(dependencies);

    const result = await service.start({
      idempotencyKey: IDEMPOTENCY_KEY,
      instruction,
      projectId: PROJECT_ID,
      provider,
    });

    expect(dependencies.storyPlotStageAgents.start).toHaveBeenCalledWith({
      idempotencyKey: IDEMPOTENCY_KEY,
      instruction,
      projectId: PROJECT_ID,
      provider,
      stageId,
    });
    expect(dependencies.storyStageAgents.start).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      reviewState: 'pending_user_confirmation',
      runId: RUN_ID,
      stageId,
      status: 'started',
    });
  });

  it('reuses the caller idempotency key when a partially completed start is retried', async () => {
    const dependencies = createDependencies('creative_brief', null);
    dependencies.narrative.getOverview
      .mockResolvedValueOnce(null)
      .mockResolvedValue({} as NarrativeOverview);
    const service = new CurrentStoryStageAgentService(dependencies);
    const input = {
      idempotencyKey: IDEMPOTENCY_KEY,
      instruction: '继续这次创作。',
      projectId: PROJECT_ID,
      provider,
    };

    await service.start(input);
    await service.start(input);

    expect(dependencies.narrative.initialize).toHaveBeenCalledOnce();
    expect(dependencies.creativeBriefAgents.start).toHaveBeenCalledTimes(2);
    expect(dependencies.creativeBriefAgents.start).toHaveBeenNthCalledWith(2, input);
  });

  it('rejects local-only cloud generation before initializing project facts', async () => {
    const dependencies = createDependencies('creative_brief', null, 'local-only');
    const service = new CurrentStoryStageAgentService(dependencies);

    await expect(
      service.start({
        idempotencyKey: IDEMPOTENCY_KEY,
        instruction: '开始创作。',
        projectId: PROJECT_ID,
        provider,
      }),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });

    expect(dependencies.narrative.getOverview).not.toHaveBeenCalled();
    expect(dependencies.narrative.initialize).not.toHaveBeenCalled();
    expect(dependencies.creativeBriefAgents.start).not.toHaveBeenCalled();
  });

  it.each(['validation', 'script_handoff'] as const)(
    'fails closed for the non-generative %s stage without starting an Agent',
    async (stageId) => {
      const dependencies = createDependencies(stageId, {} as NarrativeOverview);
      const service = new CurrentStoryStageAgentService(dependencies);

      await expect(
        service.start({
          idempotencyKey: IDEMPOTENCY_KEY,
          instruction: '看看现在还有什么问题，没问题的话就继续。',
          projectId: PROJECT_ID,
          provider,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

      expect(dependencies.creativeBriefAgents.start).not.toHaveBeenCalled();
      expect(dependencies.storyAgents.start).not.toHaveBeenCalled();
      expect(dependencies.storyStageAgents.start).not.toHaveBeenCalled();
      expect(dependencies.storyPlotStageAgents.start).not.toHaveBeenCalled();
      expect(dependencies.narrative.getOverview).not.toHaveBeenCalled();
      expect(dependencies.narrative.initialize).not.toHaveBeenCalled();
    },
  );
});

function createDependencies(
  activeStageId: StoryDevelopmentWorkflow['activeStageId'],
  overview: NarrativeOverview | null,
  privacy: 'cloud-allowed' | 'hybrid' | 'local-only' = 'cloud-allowed',
) {
  return {
    creativeBriefAgents: { start: vi.fn(async () => ({ activeRun: { runId: RUN_ID } })) },
    narrative: {
      getOverview: vi.fn(async () => overview),
      initialize: vi.fn(async () => overview ?? ({} as NarrativeOverview)),
    },
    plots: {
      get: vi.fn(
        async () =>
          ({
            currentVersion: {
              episodeContracts: [{ episodeContractId: SECOND_EPISODE_ID, episodeNumber: 2 }],
            },
          }) as PlotPlanSnapshot,
      ),
    },
    projectPolicy: {
      openProject: vi.fn(async () => ({
        deliveryClassification: { privacy },
        name: '星海计划',
      })),
    },
    storyAgents: { start: vi.fn(async () => ({ activeRun: { runId: RUN_ID } })) },
    storyPlotStageAgents: { start: vi.fn(async () => ({ activeRun: { runId: RUN_ID } })) },
    storyStageAgents: { start: vi.fn(async () => ({ activeRun: { runId: RUN_ID } })) },
    workflows: { get: vi.fn(async () => workflow(activeStageId)) },
  };
}

function workflow(activeStageId: StoryDevelopmentWorkflow['activeStageId']) {
  return {
    activeStageId,
    definitionReleaseId: STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
    progress: { completed: 0, stale: 0, total: 8 },
    projectId: PROJECT_ID,
    stages: [],
    status: 'active',
    updatedAt: null,
    version: 0,
    workflowRunId: null,
  } as unknown as StoryDevelopmentWorkflow;
}
