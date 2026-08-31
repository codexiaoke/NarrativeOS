import { randomUUID } from 'node:crypto';

import {
  createNarrativeCancelAutonomousStoryCreationRequest,
  createNarrativeGetAutonomousStoryCreationRequest,
  createNarrativeStartAutonomousStoryCreationRequest,
  narrativeCancelAutonomousStoryCreationResponseSchema,
  narrativeGetAutonomousStoryCreationResponseSchema,
  narrativeStartAutonomousStoryCreationResponseSchema,
  type AutonomousStoryCreationRun,
  type StoryAgentProvider,
  type StoryWorkflowStageId,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

import { ProjectAgentToolError } from './project-agent-query-service';

export class ProjectAutonomousStoryToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
  ) {}

  public async start(instruction: string, provider: StoryAgentProvider) {
    const response = narrativeStartAutonomousStoryCreationResponseSchema.parse(
      await this.kernel.request(
        createNarrativeStartAutonomousStoryCreationRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          instruction,
          projectId: this.requireProjectId(),
          provider,
          target: 'story_handoff',
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return presentRun(response.result);
  }

  public async getStatus() {
    return presentRun(await this.loadLatest());
  }

  public async cancel() {
    const current = await this.loadLatest();
    if (isTerminal(current.status)) return presentRun(current);
    const response = narrativeCancelAutonomousStoryCreationResponseSchema.parse(
      await this.kernel.request(
        createNarrativeCancelAutonomousStoryCreationRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          projectId: this.requireProjectId(),
          runId: current.runId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return presentRun(response.result);
  }

  async loadLatest(): Promise<AutonomousStoryCreationRun> {
    const response = narrativeGetAutonomousStoryCreationResponseSchema.parse(
      await this.kernel.request(
        createNarrativeGetAutonomousStoryCreationRequest(randomUUID(), {
          projectId: this.requireProjectId(),
          runId: null,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  private requireProjectId(): string {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.projectId;
  }
}

function presentRun(run: AutonomousStoryCreationRun) {
  const currentStep = run.activeStageId === null ? null : stageLabel(run.activeStageId);
  return {
    blocker:
      run.blocked === null
        ? null
        : {
            message: run.blocked.message,
            repairStep:
              run.blocked.remediationStageId === null
                ? null
                : stageLabel(run.blocked.remediationStageId),
          },
    completedSteps: run.completedStageIds.map(stageLabel),
    contractVersion: 1,
    currentStep,
    failure: run.failure?.message ?? null,
    message: statusMessage(run, currentStep),
    progress: run.progress,
    status: run.status,
  };
}

function statusMessage(run: AutonomousStoryCreationRun, currentStep: string | null): string {
  if (run.status === 'queued') return '一条龙故事创作已经排队，即将自动开始。';
  if (run.status === 'running') {
    return `一条龙故事创作正在${currentStep === null ? '继续' : `处理“${currentStep}”`}；通过硬门禁的内容会自动采用，不需要逐步确认。`;
  }
  if (run.status === 'completed') {
    return '故事设定、人物与世界、故事线、剧情结构、场景规划和整体检查均已完成，正式版本已经交给剧本阶段。';
  }
  if (run.status === 'blocked') {
    return `自动创作在${currentStep === null ? '当前步骤' : `“${currentStep}”`}停下：${run.blocked?.message ?? '存在必须先修复的问题。'}`;
  }
  if (run.status === 'cancelled') return '一条龙故事创作已经停止，已完成的正式内容仍然保留。';
  return `一条龙故事创作未能继续：${run.failure?.message ?? '发生未知错误，请重试。'}`;
}

function stageLabel(stageId: StoryWorkflowStageId): string {
  return {
    creative_brief: '创作设定',
    plot_structure: '剧情结构',
    scene_planning: '场景规划',
    script_handoff: '剧本交接',
    storyline: '故事线',
    story_core: '故事核心',
    validation: '故事检查',
    world_building: '人物与世界',
  }[stageId];
}

function isTerminal(status: AutonomousStoryCreationRun['status']): boolean {
  return (
    status === 'blocked' || status === 'cancelled' || status === 'completed' || status === 'failed'
  );
}

function kernelFailure(error: { readonly code: string; readonly message: string }) {
  return new ProjectAgentToolError(error.code, error.message);
}
