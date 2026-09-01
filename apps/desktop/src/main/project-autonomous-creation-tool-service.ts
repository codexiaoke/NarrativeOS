import { randomUUID } from 'node:crypto';

import {
  createProjectCancelAutonomousCreationRequest,
  createProjectGetAutonomousCreationRequest,
  createProjectResumeAutonomousCreationRequest,
  createProjectStartAutonomousCreationRequest,
  projectCancelAutonomousCreationResponseSchema,
  projectGetAutonomousCreationResponseSchema,
  projectResumeAutonomousCreationResponseSchema,
  projectStartAutonomousCreationResponseSchema,
  type AutonomousProjectCreationRun,
  type AutonomousProjectCreationStageId,
  type StoryAgentProvider,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

import { ProjectAgentToolError } from './project-agent-query-service';

export class ProjectAutonomousCreationToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
  ) {}

  public async start(instruction: string, provider: StoryAgentProvider) {
    const response = projectStartAutonomousCreationResponseSchema.parse(
      await this.kernel.request(
        createProjectStartAutonomousCreationRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          instruction,
          projectId: this.requireProjectId(),
          provider,
          target: 'formal_screenplays',
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return presentRun(response.result);
  }

  public async getStatus() {
    try {
      return presentRun(await this.loadLatest());
    } catch (error) {
      if (error instanceof ProjectAgentToolError && error.code === 'NOT_FOUND') {
        return {
          blocker: null,
          completedStages: [],
          contractVersion: 1,
          currentStage: null,
          failure: null,
          message: '当前项目还没有启动一条龙创作。',
          progress: {
            episodes: { completed: 0, total: 0 },
            scenes: { completed: 0, total: 0 },
            stages: { completed: 0, total: 2 },
          },
          status: 'idle',
        };
      }
      throw error;
    }
  }

  public async resume() {
    const current = await this.loadLatest();
    if (current.status === 'queued' || current.status === 'running') return presentRun(current);
    if (current.status !== 'blocked') {
      throw new ProjectAgentToolError(
        'RUN_NOT_RESUMABLE',
        '最近的一条龙任务没有停在可继续的检查点，请重新开始一条龙创作。',
      );
    }
    const response = projectResumeAutonomousCreationResponseSchema.parse(
      await this.kernel.request(
        createProjectResumeAutonomousCreationRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          projectId: this.requireProjectId(),
          runId: current.runId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return presentRun(response.result);
  }

  public async cancel() {
    const current = await this.loadLatest();
    if (isFinished(current.status)) return presentRun(current);
    const response = projectCancelAutonomousCreationResponseSchema.parse(
      await this.kernel.request(
        createProjectCancelAutonomousCreationRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          projectId: this.requireProjectId(),
          runId: current.runId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return presentRun(response.result);
  }

  private async loadLatest(): Promise<AutonomousProjectCreationRun> {
    const response = projectGetAutonomousCreationResponseSchema.parse(
      await this.kernel.request(
        createProjectGetAutonomousCreationRequest(randomUUID(), {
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

function presentRun(run: AutonomousProjectCreationRun) {
  const currentStage = run.activeStageId === null ? null : stageLabel(run.activeStageId);
  return {
    blocker:
      run.blocked === null
        ? null
        : {
            message: blockerMessage(run),
            stage: stageLabel(run.blocked.stageId),
          },
    completedStages: run.completedStageIds.map(stageLabel),
    contractVersion: 1,
    currentStage,
    failure: run.failure === null ? null : failureMessage(run.failure.code),
    message: statusMessage(run, currentStage),
    progress: run.progress,
    status: run.status,
  };
}

function statusMessage(run: AutonomousProjectCreationRun, currentStage: string | null): string {
  if (run.status === 'queued') return '一条龙创作已经排队，即将自动开始。';
  if (run.status === 'running') {
    return `一条龙创作正在${currentStage === null ? '继续' : `处理“${currentStage}”`}；通过质量门的内容会自动采用，不需要逐步确认。`;
  }
  if (run.status === 'completed') {
    return run.target === 'formal_screenplays'
      ? '正式故事、人物关系和全部逐集正式剧本均已完成并通过质量门。'
      : '正式故事、全部逐集剧本和每一场正式分镜均已完成并通过质量门。';
  }
  if (run.status === 'blocked') {
    return `${currentStage ?? '当前阶段'}需要处理一个问题后继续；已完成的正式内容不会丢失。`;
  }
  if (run.status === 'cancelled') return '一条龙创作已经停止，已完成的正式内容仍然保留。';
  return failureMessage(run.failure?.code ?? '');
}

function blockerMessage(run: AutonomousProjectCreationRun): string {
  const code = run.blocked?.code ?? '';
  if (/CREDIT|BALANCE|QUOTA/iu.test(code)) {
    return '当前模型额度不足，补充额度或切换可用模型后可以继续。';
  }
  if (/MODEL|PROVIDER|CREDENTIAL|AUTH/iu.test(code)) {
    return '当前模型配置不可用，切换或重新配置模型后可以继续。';
  }
  if (run.blocked?.stageId === 'story') {
    return '故事中的人物关系、事件因果或知识状态仍需自动修复。';
  }
  if (run.blocked?.stageId === 'screenplays') {
    return '有一集剧本还没有通过完整性或连续性检查。';
  }
  return '有一场分镜还没有通过导演、镜头或连续性检查。';
}

function failureMessage(code: string): string {
  if (/CREDIT|BALANCE|QUOTA/iu.test(code)) {
    return '当前模型额度不足，已完成的正式内容保持不变。';
  }
  if (/MODEL|PROVIDER|CREDENTIAL|AUTH/iu.test(code)) {
    return '当前模型配置不可用，已完成的正式内容保持不变。';
  }
  return '本次一条龙创作没有完整结束，已通过质量门的正式内容保持不变。';
}

function stageLabel(stageId: AutonomousProjectCreationStageId): string {
  return {
    screenplays: '逐集正式剧本',
    story: '正式故事',
    storyboards: '逐场正式分镜',
  }[stageId];
}

function isFinished(status: AutonomousProjectCreationRun['status']): boolean {
  return status === 'cancelled' || status === 'completed' || status === 'failed';
}

function kernelFailure(error: { readonly code: string; readonly message: string }) {
  return new ProjectAgentToolError(error.code, error.message);
}
