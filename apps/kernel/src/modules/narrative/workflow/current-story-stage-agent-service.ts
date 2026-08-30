import {
  storyAgentProviderUsesOutboundData,
  type CurrentStoryStageAgentRunResult,
  type NarrativeOverview,
  type NarrativeStartCurrentStoryStageAgentRunRequest,
  type NarrativeStartStoryPlotStageAgentRunRequest,
  type NarrativeStartStoryStageAgentRunRequest,
  type PlotPlanSnapshot,
  type StoryAgentProvider,
  type StoryDevelopmentWorkflow,
  type StoryWorkflowStageId,
} from '@narrativeos/contracts';

import { NarrativeError } from '../domain/narrative';

interface CandidateWorkspace {
  readonly activeRun: { readonly runId: string } | null;
}

interface CandidateAgent {
  start(input: {
    readonly idempotencyKey: string;
    readonly instruction: string;
    readonly projectId: string;
    readonly provider: StoryAgentProvider;
  }): Promise<CandidateWorkspace>;
}

interface StoryStageCandidateAgent {
  start(input: NarrativeStartStoryStageAgentRunRequest['payload']): Promise<CandidateWorkspace>;
}

interface StoryPlotStageCandidateAgent {
  start(input: NarrativeStartStoryPlotStageAgentRunRequest['payload']): Promise<CandidateWorkspace>;
}

interface NarrativePort {
  getOverview(projectId: string): Promise<NarrativeOverview | null>;
  initialize(input: {
    readonly idempotencyKey: string;
    readonly logline: string;
    readonly mode: 'original';
    readonly projectId: string;
    readonly title: string;
  }): Promise<NarrativeOverview>;
}

interface ProjectPolicy {
  openProject(projectId: string): Promise<{
    readonly deliveryClassification: {
      readonly privacy: 'cloud-allowed' | 'hybrid' | 'local-only';
    };
    readonly name: string;
  }>;
}

interface PlotPort {
  get(input: {
    readonly plotPlanVersionId: string | null;
    readonly projectId: string;
  }): Promise<PlotPlanSnapshot>;
}

interface WorkflowPort {
  get(projectId: string): Promise<StoryDevelopmentWorkflow>;
}

/** Kernel-owned application orchestration for the conversational story proposal entry point. */
export class CurrentStoryStageAgentService {
  public constructor(
    private readonly options: {
      readonly creativeBriefAgents: CandidateAgent;
      readonly narrative: NarrativePort;
      readonly plots: PlotPort;
      readonly projectPolicy: ProjectPolicy;
      readonly storyAgents: CandidateAgent;
      readonly storyPlotStageAgents: StoryPlotStageCandidateAgent;
      readonly storyStageAgents: StoryStageCandidateAgent;
      readonly workflows: WorkflowPort;
    },
  ) {}

  public async start(
    input: NarrativeStartCurrentStoryStageAgentRunRequest['payload'],
  ): Promise<CurrentStoryStageAgentRunResult> {
    const project = await this.options.projectPolicy.openProject(input.projectId);
    if (
      storyAgentProviderUsesOutboundData(input.provider) &&
      project.deliveryClassification.privacy === 'local-only'
    ) {
      throw new NarrativeError(
        'DEPENDENCY_ERROR',
        'Project privacy policy does not allow cloud Providers.',
      );
    }

    const stageId = (await this.options.workflows.get(input.projectId)).activeStageId;
    if (stageId === 'validation' || stageId === 'script_handoff') {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        `The active “${stageLabel(stageId)}” stage is not available through conversational generation yet.`,
      );
    }
    if (input.episodeNumber !== undefined && stageId !== 'scene_planning') {
      throw new NarrativeError('VALIDATION_ERROR', '只有场景规划阶段可以指定要继续创作的集数。');
    }

    const overview = await this.options.narrative.getOverview(input.projectId);
    if (overview === null) {
      await this.options.narrative.initialize({
        idempotencyKey: input.idempotencyKey,
        logline: input.instruction.slice(0, 500),
        mode: 'original',
        projectId: input.projectId,
        title: project.name,
      });
    }

    const startInput = {
      idempotencyKey: input.idempotencyKey,
      instruction: input.instruction,
      projectId: input.projectId,
      provider: input.provider,
    };
    if (stageId === 'creative_brief') {
      const workspace = await this.options.creativeBriefAgents.start(startInput);
      return startedResult(stageId, workspace.activeRun?.runId ?? null);
    }
    if (stageId === 'story_core') {
      const workspace = await this.options.storyAgents.start(startInput);
      return startedResult(stageId, workspace.activeRun?.runId ?? null);
    }
    if (stageId === 'world_building' || stageId === 'storyline') {
      const workspace = await this.options.storyStageAgents.start({
        ...startInput,
        stageId,
      });
      return startedResult(stageId, workspace.activeRun?.runId ?? null);
    }
    const intent =
      stageId === 'scene_planning' && input.episodeNumber !== undefined
        ? {
            episodeContractId: await this.#resolveEpisodeContractId(
              input.projectId,
              input.episodeNumber,
            ),
            kind: 'plan_episode_scene' as const,
          }
        : undefined;
    const workspace = await this.options.storyPlotStageAgents.start({
      ...startInput,
      ...(intent === undefined ? {} : { intent }),
      stageId,
    });
    return startedResult(stageId, workspace.activeRun?.runId ?? null);
  }

  async #resolveEpisodeContractId(projectId: string, episodeNumber: number): Promise<string> {
    const plot = await this.options.plots.get({ plotPlanVersionId: null, projectId });
    const episode = plot.currentVersion?.episodeContracts.find(
      (candidate) => candidate.episodeNumber === episodeNumber,
    );
    if (episode === undefined) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        `当前剧情规划中没有第 ${String(episodeNumber)} 集。`,
      );
    }
    return episode.episodeContractId;
  }
}

function startedResult(
  stageId: StoryWorkflowStageId,
  runId: string | null,
): CurrentStoryStageAgentRunResult {
  return {
    contractVersion: 1,
    message: '受限创作子 Agent 已启动。候选完成后会出现在右侧“待确认”，采纳前不会写入正式故事。',
    reviewState: 'pending_user_confirmation',
    runId,
    stageId,
    status: 'started',
  };
}

function stageLabel(stageId: StoryWorkflowStageId): string {
  const labels: Record<StoryWorkflowStageId, string> = {
    creative_brief: '创作设定',
    plot_structure: '剧情结构',
    scene_planning: '场景规划',
    script_handoff: '剧本交接',
    storyline: '故事线',
    story_core: '故事核心',
    validation: '一致性检查',
    world_building: '世界构建',
  };
  return labels[stageId];
}
