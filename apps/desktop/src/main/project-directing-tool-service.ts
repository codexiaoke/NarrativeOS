import { randomUUID } from 'node:crypto';

import {
  compileProductionInputPlan,
  createProductionCancelSceneDirectingAgentRunRequest,
  productionCancelSceneDirectingAgentRunResponseSchema,
  createProductionCancelSceneShotAgentRunRequest,
  productionCancelSceneShotAgentRunResponseSchema,
  createProductionCancelStoryboardPanelAgentRunRequest,
  productionCancelStoryboardPanelAgentRunResponseSchema,
  createProductionStartAutonomousSceneCreationRequest,
  createProductionGetAutonomousSceneCreationRequest,
  createProductionCancelAutonomousSceneCreationRequest,
  productionGetAutonomousSceneCreationResponseSchema,
  productionCancelAutonomousSceneCreationResponseSchema,
  createProductionGetDirectingWorkspaceRequest,
  productionGetDirectingWorkspaceResponseSchema,
  createNarrativeGetScreenplayAgentWorkspaceRequest,
  createNarrativeGetStructuredScriptRequest,
  createProductionAdoptSceneDirectingAgentCandidateRequest,
  createProductionGetSceneDirectingAgentWorkspaceRequest,
  createProductionRejectSceneDirectingAgentCandidateRequest,
  createProductionStartSceneDirectingAgentRunRequest,
  createProductionAdoptSceneShotAgentCandidateRequest,
  createProductionGetSceneShotAgentWorkspaceRequest,
  createProductionRejectSceneShotAgentCandidateRequest,
  createProductionStartSceneShotAgentRunRequest,
  createProductionAdoptStoryboardPanelAgentCandidateRequest,
  createProductionGetStoryboardPanelAgentWorkspaceRequest,
  createProductionRejectStoryboardPanelAgentCandidateRequest,
  createProductionStartStoryboardPanelAgentRunRequest,
  createProductionEvaluateStoryboardContinuityRequest,
  createProductionGetSceneMediaHandoffRequest,
  createProductionGetStoryboardReleaseWorkspaceRequest,
  createProductionPrepareSceneMediaHandoffRequest,
  narrativeGetScreenplayAgentWorkspaceResponseSchema,
  narrativeGetStructuredScriptResponseSchema,
  productionAdoptSceneDirectingAgentCandidateResponseSchema,
  productionGetSceneDirectingAgentWorkspaceResponseSchema,
  productionRejectSceneDirectingAgentCandidateResponseSchema,
  productionStartSceneDirectingAgentRunResponseSchema,
  productionAdoptSceneShotAgentCandidateResponseSchema,
  productionGetSceneShotAgentWorkspaceResponseSchema,
  productionRejectSceneShotAgentCandidateResponseSchema,
  productionStartSceneShotAgentRunResponseSchema,
  productionAdoptStoryboardPanelAgentCandidateResponseSchema,
  productionGetStoryboardPanelAgentWorkspaceResponseSchema,
  productionRejectStoryboardPanelAgentCandidateResponseSchema,
  productionStartStoryboardPanelAgentRunResponseSchema,
  productionEvaluateStoryboardContinuityResponseSchema,
  productionGetSceneMediaHandoffResponseSchema,
  productionGetStoryboardReleaseWorkspaceResponseSchema,
  productionPrepareSceneMediaHandoffResponseSchema,
  productionStartAutonomousSceneCreationResponseSchema,
  type AutonomousSceneCreationStageId,
  type ScreenplayAgentWorkspace,
  type SceneDirectingAgentWorkspace,
  type SceneShotAgentWorkspace,
  type SceneMediaGenerationHandoff,
  type SceneMediaGenerationWorkspace,
  type StoryboardPanelAgentWorkspace,
  type StoryAgentProvider,
  type StructuredScriptCollection,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

import { ProjectAgentToolError } from './project-agent-query-service';
import { AGENT_GENERATION_KERNEL_TIMEOUT_MILLISECONDS } from './tool-kernel-timeouts';
import { waitForSceneProduction } from './scene-production-waiter';
import { sceneCandidateIssue } from './scene-candidate-issue';
import { waitForSceneCandidate } from './scene-candidate-waiter';
import { sceneProductionReceipt } from './scene-production-receipt';

export interface OrdinarySceneLocator {
  readonly episodeNumber?: number | undefined;
  readonly sceneNumber: number;
}

export type SceneTaskDispatchClaim = 'start' | 'repeat' | 'skip';

type ReviewDecision = 'adopt' | 'reject';

interface ResolvedScene {
  readonly episodeNumber: number;
  readonly episodeTitle: string;
  readonly heading: string;
  readonly sceneNumber: number;
  readonly scriptSceneId: string;
}

/**
 * Resolves creator-facing episode and scene numbers to Kernel-owned directing commands.
 * Stable IDs stay inside Main and every write is still validated by the Production Kernel.
 */
export class ProjectDirectingToolService {
  readonly #kernel: KernelClient;
  readonly #projectId: string | null;

  public constructor(kernel: KernelClient, projectId: string | null) {
    this.#kernel = kernel;
    this.#projectId = projectId;
  }

  public async getScene(locator: OrdinarySceneLocator, waitSignal?: AbortSignal) {
    const scene = await this.#resolveScene(locator);
    const workspace = await this.#loadWorkspace(scene.scriptSceneId);
    const waited =
      waitSignal === undefined
        ? { workspace, waitExpired: false }
        : await waitForSceneCandidate({
            initial: workspace,
            read: () => this.#loadWorkspace(scene.scriptSceneId),
            signal: waitSignal,
          });
    return { ...compactWorkspace(scene, waited.workspace), waitExpired: waited.waitExpired };
  }

  public async startScene(
    locator: OrdinarySceneLocator,
    instruction: string,
    provider: StoryAgentProvider,
    directingScope: 'auto' | 'full' | 'staging_descriptions' | 'staging_spatial' = 'auto',
    waitSignal?: AbortSignal,
    claimDispatch?: (scriptSceneId: string) => void,
  ) {
    const projectId = this.#requireProjectId();
    const scene = await this.#resolveScene(locator);
    waitSignal?.throwIfAborted();
    claimDispatch?.(scene.scriptSceneId);
    const response = productionStartSceneDirectingAgentRunResponseSchema.parse(
      await this.#kernel.request(
        createProductionStartSceneDirectingAgentRunRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          instruction,
          directingScope,
          projectId,
          provider,
          scriptSceneId: scene.scriptSceneId,
        }),
        { timeoutMilliseconds: AGENT_GENERATION_KERNEL_TIMEOUT_MILLISECONDS },
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    const { workspace, waitExpired } =
      waitSignal === undefined
        ? { workspace: response.result, waitExpired: false }
        : await waitForSceneCandidate({
            initial: response.result,
            read: () => this.#loadWorkspace(scene.scriptSceneId),
            signal: waitSignal,
            cancelStartedRun: async (runId) => {
              const cancelled = productionCancelSceneDirectingAgentRunResponseSchema.parse(
                await this.#kernel.request(
                  createProductionCancelSceneDirectingAgentRunRequest(randomUUID(), {
                    projectId,
                    runId,
                  }),
                  { timeoutMilliseconds: AGENT_GENERATION_KERNEL_TIMEOUT_MILLISECONDS },
                ),
              );
              // Completion may win the race. Never discard a finished candidate.
              if (!cancelled.ok && cancelled.error.code !== 'CONFLICT')
                throw kernelFailure(cancelled.error);
            },
          });
    return {
      ...compactWorkspace(scene, workspace),
      waitExpired,
      message: `${sceneLabel(scene)}的${candidateCompletionMessage(workspace.activeRun, '导演方案', waitExpired)}`,
      status: workspace.activeRun?.status ?? 'prepared',
    };
  }

  public async autonomouslyRemakeScene(
    locator: OrdinarySceneLocator,
    instruction: string,
    provider: StoryAgentProvider,
    restartFromStageId: AutonomousSceneCreationStageId | null,
    signal: AbortSignal,
    directingScope: 'auto' | 'full' | 'staging_descriptions' = 'auto',
    claimSceneDispatch?: (scriptSceneId: string) => SceneTaskDispatchClaim,
  ) {
    signal.throwIfAborted();
    const projectId = this.#requireProjectId();
    const scene = await this.#resolveScene(locator);
    signal.throwIfAborted();
    const dispatchClaim = claimSceneDispatch?.(scene.scriptSceneId) ?? 'start';
    if (dispatchClaim === 'skip') {
      return {
        contractVersion: 1,
        status: 'ignored',
        currentStage: null,
        progress: { completed: 0, total: 3 },
        completedOrReusedStages: [],
        remainingStages: [],
        issue: null,
        issueCode: null,
        completedAt: null,
        waitExpired: false,
        repeatedDispatch: true,
        message:
          '本轮已经开始处理另一场，因此没有启动这场。只汇报已启动场的回执并结束本轮；下一场由用户后续请求继续。',
        scene: publicScene(scene),
      };
    }
    if (dispatchClaim === 'repeat') {
      const receipt = await this.getSceneTask(locator, signal);
      return {
        ...receipt,
        repeatedDispatch: true,
        message: `${receipt.message} 同一用户请求已调度本场，本次只读取或等待现有任务，未新增生成。`,
      };
    }
    const initial = await (async () => {
      if (restartFromStageId === null) {
        const existing = productionGetAutonomousSceneCreationResponseSchema.parse(
          await this.#kernel.request(
            createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
              projectId,
              scriptSceneId: scene.scriptSceneId,
              runId: null,
            }),
          ),
        );
        if (!existing.ok && existing.error.code !== 'NOT_FOUND')
          throw kernelFailure(existing.error);
        if (existing.ok && ['queued', 'running'].includes(existing.result.status))
          return existing.result;
      }
      signal.throwIfAborted();
      const response = productionStartAutonomousSceneCreationResponseSchema.parse(
        await this.#kernel.request(
          createProductionStartAutonomousSceneCreationRequest(randomUUID(), {
            idempotencyKey: randomUUID(),
            instruction,
            directingScope,
            projectId,
            provider,
            restartFromStageId,
            scriptSceneId: scene.scriptSceneId,
            target: 'storyboard_formal',
          }),
        ),
      );
      if (!response.ok) throw kernelFailure(response.error);
      return response.result;
    })();
    const { run, waitExpired } = await waitForSceneProduction({
      initial,
      signal,
      read: async () => {
        const current = productionGetAutonomousSceneCreationResponseSchema.parse(
          await this.#kernel.request(
            createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
              projectId,
              scriptSceneId: scene.scriptSceneId,
              runId: initial.runId,
            }),
          ),
        );
        if (!current.ok) throw kernelFailure(current.error);
        return current.result;
      },
    });
    return { ...sceneProductionReceipt(run, waitExpired), scene: publicScene(scene) };
  }

  public async getSceneTask(locator: OrdinarySceneLocator, waitSignal?: AbortSignal) {
    waitSignal?.throwIfAborted();
    const scene = await this.#resolveScene(locator);
    const response = productionGetAutonomousSceneCreationResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
          projectId: this.#requireProjectId(),
          scriptSceneId: scene.scriptSceneId,
          runId: null,
        }),
      ),
    );
    if (!response.ok) {
      if (response.error.code === 'NOT_FOUND')
        return {
          contractVersion: 1,
          scene: publicScene(scene),
          status: 'idle',
          message: '这场尚未启动自动文字制作任务。',
        };
      throw kernelFailure(response.error);
    }
    const { run, waitExpired } =
      waitSignal === undefined
        ? { run: response.result, waitExpired: false }
        : await waitForSceneProduction({
            initial: response.result,
            signal: waitSignal,
            read: async () => {
              const current = productionGetAutonomousSceneCreationResponseSchema.parse(
                await this.#kernel.request(
                  createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
                    projectId: this.#requireProjectId(),
                    scriptSceneId: scene.scriptSceneId,
                    runId: response.result.runId,
                  }),
                ),
              );
              if (!current.ok) throw kernelFailure(current.error);
              return current.result;
            },
          });
    return { ...sceneProductionReceipt(run, waitExpired), scene: publicScene(scene) };
  }

  public async getLatestSceneTask() {
    const scenes = await this.#listScenes();
    const tasks = await Promise.all(
      scenes.map(async (scene) => {
        const response = productionGetAutonomousSceneCreationResponseSchema.parse(
          await this.#kernel.request(
            createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
              projectId: this.#requireProjectId(),
              scriptSceneId: scene.scriptSceneId,
              runId: null,
            }),
          ),
        );
        if (!response.ok) {
          if (response.error.code === 'NOT_FOUND') return null;
          throw kernelFailure(response.error);
        }
        return { run: response.result, scene };
      }),
    );
    const latest = tasks
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .toSorted(
        (left, right) => Date.parse(right.run.updatedAt) - Date.parse(left.run.updatedAt),
      )[0];
    if (latest === undefined) {
      return {
        contractVersion: 1,
        status: 'idle',
        message: '当前项目还没有启动过单场自动文字制作任务。',
      };
    }
    return {
      ...sceneProductionReceipt(latest.run, false),
      scene: publicScene(latest.scene),
    };
  }

  public async cancelSceneTask(locator: OrdinarySceneLocator) {
    const scene = await this.#resolveScene(locator);
    const projectId = this.#requireProjectId();
    const current = productionGetAutonomousSceneCreationResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
          projectId,
          scriptSceneId: scene.scriptSceneId,
          runId: null,
        }),
      ),
    );
    if (!current.ok) throw kernelFailure(current.error);
    const cancelled = productionCancelAutonomousSceneCreationResponseSchema.parse(
      await this.#kernel.request(
        createProductionCancelAutonomousSceneCreationRequest(randomUUID(), {
          projectId,
          runId: current.result.runId,
          idempotencyKey: randomUUID(),
        }),
      ),
    );
    if (!cancelled.ok) throw kernelFailure(cancelled.error);
    return {
      contractVersion: 1,
      scene: publicScene(scene),
      status: cancelled.result.status,
      message: '文字制作任务已停止，已经保存的正式版本保留。',
    };
  }

  public async reviewScene(locator: OrdinarySceneLocator, decision: ReviewDecision) {
    const projectId = this.#requireProjectId();
    const scene = await this.#resolveScene(locator);
    const workspace = await this.#loadWorkspace(scene.scriptSceneId);
    const candidate = workspace.latestCandidate;
    if (candidate === null || candidate.status !== 'pending') {
      throw new ProjectAgentToolError(
        'DIRECTING_CANDIDATE_NOT_FOUND',
        `${sceneLabel(scene)}当前没有待确认的导演方案。`,
      );
    }
    if (decision === 'adopt' && workspace.reviewReadiness.state !== 'actionable') {
      throw new ProjectAgentToolError(
        workspace.reviewReadiness.state === 'stale'
          ? 'DIRECTING_CANDIDATE_STALE'
          : 'DIRECTING_CANDIDATE_NOT_READY',
        workspace.reviewReadiness.state === 'stale'
          ? `${sceneLabel(scene)}所依据的剧本或上游设定已经变化，请重新生成后再采用。`
          : `${sceneLabel(scene)}的导演方案还没有准备好，请等待生成完成。`,
      );
    }

    if (decision === 'adopt') {
      const response = productionAdoptSceneDirectingAgentCandidateResponseSchema.parse(
        await this.#kernel.request(
          createProductionAdoptSceneDirectingAgentCandidateRequest(randomUUID(), {
            candidateId: candidate.candidateId,
            idempotencyKey: randomUUID(),
            projectId,
          }),
        ),
      );
      if (!response.ok) throw kernelFailure(response.error);
      return {
        contractVersion: 1,
        message: `${sceneLabel(scene)}的这个版本已经采用，正式导演方案已更新。`,
        scene: publicScene(scene),
        status: 'adopted',
      };
    }

    const response = productionRejectSceneDirectingAgentCandidateResponseSchema.parse(
      await this.#kernel.request(
        createProductionRejectSceneDirectingAgentCandidateRequest(randomUUID(), {
          candidateId: candidate.candidateId,
          idempotencyKey: randomUUID(),
          projectId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return {
      contractVersion: 1,
      message: `已放弃${sceneLabel(scene)}的这个导演方案。`,
      scene: publicScene(scene),
      status: 'rejected',
    };
  }

  public async getSceneShots(locator: OrdinarySceneLocator, waitSignal?: AbortSignal) {
    const scene = await this.#resolveScene(locator);
    const workspace = await this.#loadShotWorkspace(scene.scriptSceneId);
    const waited =
      waitSignal === undefined
        ? { workspace, waitExpired: false }
        : await waitForSceneCandidate({
            initial: workspace,
            read: () => this.#loadShotWorkspace(scene.scriptSceneId),
            signal: waitSignal,
          });
    return { ...compactShotWorkspace(scene, waited.workspace), waitExpired: waited.waitExpired };
  }

  public async startSceneShots(
    locator: OrdinarySceneLocator,
    instruction: string,
    provider: StoryAgentProvider,
    waitSignal?: AbortSignal,
    claimDispatch?: (scriptSceneId: string) => void,
  ) {
    const projectId = this.#requireProjectId();
    const scene = await this.#resolveScene(locator);
    waitSignal?.throwIfAborted();
    claimDispatch?.(scene.scriptSceneId);
    const response = productionStartSceneShotAgentRunResponseSchema.parse(
      await this.#kernel.request(
        createProductionStartSceneShotAgentRunRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          instruction,
          projectId,
          provider,
          scriptSceneId: scene.scriptSceneId,
        }),
        { timeoutMilliseconds: AGENT_GENERATION_KERNEL_TIMEOUT_MILLISECONDS },
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    const { workspace, waitExpired } =
      waitSignal === undefined
        ? { workspace: response.result, waitExpired: false }
        : await waitForSceneCandidate({
            initial: response.result,
            read: () => this.#loadShotWorkspace(scene.scriptSceneId),
            signal: waitSignal,
            cancelStartedRun: async (runId) => {
              const cancelled = productionCancelSceneShotAgentRunResponseSchema.parse(
                await this.#kernel.request(
                  createProductionCancelSceneShotAgentRunRequest(randomUUID(), {
                    projectId,
                    runId,
                  }),
                  { timeoutMilliseconds: AGENT_GENERATION_KERNEL_TIMEOUT_MILLISECONDS },
                ),
              );
              // Completion may win the race. Never discard a finished candidate.
              if (!cancelled.ok && cancelled.error.code !== 'CONFLICT')
                throw kernelFailure(cancelled.error);
            },
          });
    return {
      ...compactShotWorkspace(scene, workspace),
      waitExpired,
      message: `${sceneLabel(scene)}的${candidateCompletionMessage(workspace.activeRun, '分镜', waitExpired)}`,
      status: workspace.activeRun?.status ?? 'prepared',
    };
  }

  public async reviewSceneShots(locator: OrdinarySceneLocator, decision: ReviewDecision) {
    const projectId = this.#requireProjectId();
    const scene = await this.#resolveScene(locator);
    const workspace = await this.#loadShotWorkspace(scene.scriptSceneId);
    const candidate = workspace.latestCandidate;
    if (candidate === null || candidate.status !== 'pending') {
      throw new ProjectAgentToolError(
        'SHOT_CANDIDATE_NOT_FOUND',
        `${sceneLabel(scene)}当前没有待确认的分镜方案。`,
      );
    }
    if (decision === 'adopt' && workspace.reviewReadiness.state !== 'actionable') {
      throw new ProjectAgentToolError(
        workspace.reviewReadiness.state === 'stale'
          ? 'SHOT_CANDIDATE_STALE'
          : 'SHOT_CANDIDATE_NOT_READY',
        workspace.reviewReadiness.state === 'stale'
          ? `${sceneLabel(scene)}所依据的剧本、导演方案或镜头顺序已经变化，请重新生成。`
          : `${sceneLabel(scene)}的分镜方案还没有准备好，请等待生成完成。`,
      );
    }
    if (decision === 'adopt') {
      const response = productionAdoptSceneShotAgentCandidateResponseSchema.parse(
        await this.#kernel.request(
          createProductionAdoptSceneShotAgentCandidateRequest(randomUUID(), {
            candidateId: candidate.candidateId,
            idempotencyKey: randomUUID(),
            projectId,
          }),
        ),
      );
      if (!response.ok) throw kernelFailure(response.error);
      return {
        contractVersion: 1,
        message: `${sceneLabel(scene)}的这版分镜已经采用，正式镜头顺序已更新。`,
        scene: publicScene(scene),
        shotCount: response.result.plans.length,
        status: 'adopted',
      };
    }
    const response = productionRejectSceneShotAgentCandidateResponseSchema.parse(
      await this.#kernel.request(
        createProductionRejectSceneShotAgentCandidateRequest(randomUUID(), {
          candidateId: candidate.candidateId,
          idempotencyKey: randomUUID(),
          projectId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return {
      contractVersion: 1,
      message: `已放弃${sceneLabel(scene)}的这版分镜。`,
      scene: publicScene(scene),
      status: 'rejected',
    };
  }

  public async getSceneBoard(locator: OrdinarySceneLocator, waitSignal?: AbortSignal) {
    const scene = await this.#resolveScene(locator);
    const workspace = await this.#loadPanelWorkspace(scene.scriptSceneId);
    const waited =
      waitSignal === undefined
        ? { workspace, waitExpired: false }
        : await waitForSceneCandidate({
            initial: workspace,
            read: () => this.#loadPanelWorkspace(scene.scriptSceneId),
            signal: waitSignal,
          });
    return { ...compactPanelWorkspace(scene, waited.workspace), waitExpired: waited.waitExpired };
  }

  public async startSceneBoard(
    locator: OrdinarySceneLocator,
    instruction: string,
    provider: StoryAgentProvider,
    waitSignal?: AbortSignal,
    claimDispatch?: (scriptSceneId: string) => void,
  ) {
    const projectId = this.#requireProjectId();
    const scene = await this.#resolveScene(locator);
    waitSignal?.throwIfAborted();
    claimDispatch?.(scene.scriptSceneId);
    const response = productionStartStoryboardPanelAgentRunResponseSchema.parse(
      await this.#kernel.request(
        createProductionStartStoryboardPanelAgentRunRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          instruction,
          projectId,
          provider,
          scriptSceneId: scene.scriptSceneId,
        }),
        { timeoutMilliseconds: AGENT_GENERATION_KERNEL_TIMEOUT_MILLISECONDS },
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    const { workspace, waitExpired } =
      waitSignal === undefined
        ? { workspace: response.result, waitExpired: false }
        : await waitForSceneCandidate({
            initial: response.result,
            read: () => this.#loadPanelWorkspace(scene.scriptSceneId),
            signal: waitSignal,
            cancelStartedRun: async (runId) => {
              const cancelled = productionCancelStoryboardPanelAgentRunResponseSchema.parse(
                await this.#kernel.request(
                  createProductionCancelStoryboardPanelAgentRunRequest(randomUUID(), {
                    projectId,
                    runId,
                  }),
                  { timeoutMilliseconds: AGENT_GENERATION_KERNEL_TIMEOUT_MILLISECONDS },
                ),
              );
              // Completion may win the race. Never discard a finished candidate.
              if (!cancelled.ok && cancelled.error.code !== 'CONFLICT')
                throw kernelFailure(cancelled.error);
            },
          });
    return {
      ...compactPanelWorkspace(scene, workspace),
      waitExpired,
      message: `${sceneLabel(scene)}的${candidateCompletionMessage(workspace.activeRun, '关键画面', waitExpired)}`,
      status: workspace.activeRun?.status ?? 'prepared',
    };
  }

  public async reviewSceneBoard(locator: OrdinarySceneLocator, decision: ReviewDecision) {
    const projectId = this.#requireProjectId();
    const scene = await this.#resolveScene(locator);
    const workspace = await this.#loadPanelWorkspace(scene.scriptSceneId);
    const candidate = workspace.latestCandidate;
    if (candidate === null || candidate.status !== 'pending') {
      throw new ProjectAgentToolError(
        'STORYBOARD_PANEL_CANDIDATE_NOT_FOUND',
        `${sceneLabel(scene)}当前没有待确认的分镜板方案。`,
      );
    }
    if (decision === 'adopt' && workspace.reviewReadiness.state !== 'actionable') {
      throw new ProjectAgentToolError(
        workspace.reviewReadiness.state === 'stale'
          ? 'STORYBOARD_PANEL_CANDIDATE_STALE'
          : 'STORYBOARD_PANEL_CANDIDATE_NOT_READY',
        workspace.reviewReadiness.state === 'stale'
          ? `${sceneLabel(scene)}所依据的镜头顺序或分镜板已经变化，请重新生成。`
          : `${sceneLabel(scene)}的分镜板方案还没有准备好，请等待生成完成。`,
      );
    }
    if (decision === 'adopt') {
      const response = productionAdoptStoryboardPanelAgentCandidateResponseSchema.parse(
        await this.#kernel.request(
          createProductionAdoptStoryboardPanelAgentCandidateRequest(randomUUID(), {
            candidateId: candidate.candidateId,
            idempotencyKey: randomUUID(),
            projectId,
          }),
        ),
      );
      if (!response.ok) throw kernelFailure(response.error);
      return {
        contractVersion: 1,
        message: `${sceneLabel(scene)}的这版关键画面已经采用，正式分镜板与节奏已更新。`,
        panelCount: response.result.panelVersions.length,
        scene: publicScene(scene),
        status: 'adopted',
      };
    }
    const response = productionRejectStoryboardPanelAgentCandidateResponseSchema.parse(
      await this.#kernel.request(
        createProductionRejectStoryboardPanelAgentCandidateRequest(randomUUID(), {
          candidateId: candidate.candidateId,
          idempotencyKey: randomUUID(),
          projectId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return {
      contractVersion: 1,
      message: `已放弃${sceneLabel(scene)}的这版分镜板。`,
      scene: publicScene(scene),
      status: 'rejected',
    };
  }

  public async checkSceneContinuity(locator: OrdinarySceneLocator, instruction: string) {
    const projectId = this.#requireProjectId();
    const scene = await this.#resolveScene(locator);
    const workspace = await this.#loadReleaseWorkspace(scene.scriptSceneId);
    const response = productionEvaluateStoryboardContinuityResponseSchema.parse(
      await this.#kernel.request(
        createProductionEvaluateStoryboardContinuityRequest(randomUUID(), {
          expectedCurrentReportVersionId: workspace.currentContinuityReportVersionId,
          idempotencyKey: randomUUID(),
          projectId,
          reason: instruction.slice(0, 500),
          scriptSceneId: scene.scriptSceneId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    const report = response.result;
    const issues = report.items.filter((item) => item.outcome !== 'pass');
    return {
      contractVersion: 1,
      counts: {
        failed: report.items.filter((item) => item.outcome === 'fail').length,
        passed: report.items.filter((item) => item.outcome === 'pass').length,
        pending: report.items.filter((item) => item.outcome === 'unknown').length,
        warnings: report.items.filter(
          (item) => item.outcome === 'warning' || item.outcome === 'intentional_deviation',
        ).length,
      },
      issues: issues.slice(0, 12).map((item) => ({
        dimension: continuityDimensionLabel(item.dimension),
        message: item.message,
        outcome: continuityOutcomeLabel(item.outcome),
        suggestion: item.suggestion,
      })),
      issuesTruncated: issues.length > 12,
      message: `${sceneLabel(scene)}的正式分镜连续性检查完成：${continuityOverallLabel(report.overallResult)}。`,
      result: continuityOverallLabel(report.overallResult),
      scene: publicScene(scene),
    };
  }

  public async getSceneMediaGeneration(locator: OrdinarySceneLocator) {
    const scene = await this.#resolveScene(locator);
    const workspace = await this.#loadMediaGenerationWorkspace(scene.scriptSceneId);
    return compactMediaGenerationWorkspace(scene, workspace);
  }

  public async readSceneGenerationSpecifications(
    locator: OrdinarySceneLocator,
    page: number,
    pageSize: number,
    kind: 'all' | 'panel_image' | 'shot_video',
  ) {
    const scene = await this.#resolveScene(locator);
    const workspace = await this.#loadMediaGenerationWorkspace(scene.scriptSceneId);
    const handoff = workspace.currentHandoff;
    const units = handoff?.units ?? [];
    const shotIds = [...new Set(units.map((unit) => unit.sequenceItemId))];
    const selected = units.filter((unit) => kind === 'all' || unit.kind === kind);
    const offset = (page - 1) * pageSize;
    return {
      ...compactMediaGenerationWorkspace(scene, workspace),
      page,
      pageSize,
      total: selected.length,
      hasMore: offset + pageSize < selected.length,
      specifications: selected.slice(offset, offset + pageSize).map((unit) => ({
        generationContext: {
          scriptSceneId: scene.scriptSceneId,
          generationHandoffVersionId: handoff!.generationHandoffVersionId,
        },
        targetId: unit.kind === 'panel_image' ? unit.panelVersionIds[0] : unit.unitId,
        targetType: unit.kind === 'panel_image' ? 'storyboard_panel' : null,
        unitId: unit.unitId,
        shotNumber: shotIds.indexOf(unit.sequenceItemId) + 1,
        kind: unit.kind,
        durationFrames: unit.durationFrames,
        frameRate: unit.frameRate,
        intent: unit.intent,
        textSpecification: unit.textSpecification ?? null,
        inputPlan: compileProductionInputPlan({
          unit,
          sourceCurrent: workspace.state === 'ready',
        }),
      })),
      evidence: '正式保存的文字规格；时长为计划，缺少素材不代表已生成。',
    };
  }

  public async prepareSceneMediaGeneration(locator: OrdinarySceneLocator, instruction: string) {
    const projectId = this.#requireProjectId();
    const scene = await this.#resolveScene(locator);
    const workspace = await this.#loadMediaGenerationWorkspace(scene.scriptSceneId);
    const response = productionPrepareSceneMediaHandoffResponseSchema.parse(
      await this.#kernel.request(
        createProductionPrepareSceneMediaHandoffRequest(randomUUID(), {
          expectedCurrentHandoffVersionId:
            workspace.currentHandoff?.generationHandoffVersionId ?? null,
          idempotencyKey: randomUUID(),
          projectId,
          reason: instruction.slice(0, 500),
          scriptSceneId: scene.scriptSceneId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return compactMediaGenerationHandoff(scene, response.result);
  }

  async #resolveScene(locator: OrdinarySceneLocator): Promise<ResolvedScene> {
    const ordered = await this.#listScenes(locator.episodeNumber);
    const selected = ordered[locator.sceneNumber - 1];
    if (selected === undefined) {
      const scope =
        locator.episodeNumber === undefined
          ? '当前正式剧本'
          : `第 ${String(locator.episodeNumber)} 集`;
      throw new ProjectAgentToolError(
        'SCRIPT_SCENE_NOT_FOUND',
        `${scope}没有第 ${String(locator.sceneNumber)} 场。`,
      );
    }
    return selected;
  }

  async #listScenes(episodeNumber?: number): Promise<readonly ResolvedScene[]> {
    const production = productionGetDirectingWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetDirectingWorkspaceRequest(randomUUID(), {
          projectId: this.#requireProjectId(),
          scriptSceneId: null,
        }),
      ),
    );
    if (!production.ok) throw kernelFailure(production.error);
    if (production.result.upstream?.creativeSource !== undefined) {
      return production.result.scenes
        .map((item) => item.scene)
        .filter(
          (scene) =>
            (episodeNumber === undefined || scene.episodeNumber === episodeNumber) &&
            scene.episodeNumber !== undefined &&
            scene.sceneNumber !== undefined &&
            scene.episodeTitle !== undefined,
        )
        .sort((left, right) => left.order - right.order)
        .map((scene) => ({
          episodeNumber: scene.episodeNumber!,
          episodeTitle: scene.episodeTitle!,
          heading: scene.heading,
          sceneNumber: scene.sceneNumber!,
          scriptSceneId: scene.scriptSceneId,
        }));
    }
    const [screenplay, scripts] = await Promise.all([
      this.#loadScreenplayWorkspace(),
      this.#loadScripts(),
    ]);
    if (screenplay.episodes.length === 0 || scripts.items.length === 0) {
      throw new ProjectAgentToolError(
        'SCRIPT_NOT_READY',
        '当前项目还没有可用于导演设计的正式剧本，请先完成并采用分集剧本。',
      );
    }
    const scriptScenes = scripts.items
      .toSorted((left, right) => right.version - left.version)
      .flatMap((script) => script.scenes.map((scene) => ({ scene, script })))
      .filter(
        (candidate, index, items) =>
          items.findIndex(
            (other) => other.scene.sceneContractId === candidate.scene.sceneContractId,
          ) === index,
      );
    const episodes = screenplay.episodes.toSorted(
      (left, right) => left.episodeNumber - right.episodeNumber,
    );
    const selectedEpisodes =
      episodeNumber === undefined
        ? episodes
        : episodes.filter((episode) => episode.episodeNumber === episodeNumber);
    if (selectedEpisodes.length === 0) {
      throw new ProjectAgentToolError(
        'EPISODE_NOT_FOUND',
        `当前剧情规划中没有第 ${String(episodeNumber)} 集。`,
      );
    }
    const ordered = selectedEpisodes.flatMap((episode) =>
      episode.sceneContractIds.flatMap((sceneContractId, index) => {
        const match = scriptScenes.find(
          (candidate) => candidate.scene.sceneContractId === sceneContractId,
        );
        return match === undefined
          ? []
          : [
              {
                episodeNumber: episode.episodeNumber,
                episodeTitle: episode.title,
                heading: match.scene.heading,
                sceneNumber: index + 1,
                scriptSceneId: match.scene.scriptSceneId,
              },
            ];
      }),
    );
    return ordered;
  }

  async #loadScreenplayWorkspace(): Promise<ScreenplayAgentWorkspace> {
    const response = narrativeGetScreenplayAgentWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetScreenplayAgentWorkspaceRequest(randomUUID(), {
          episodeContractId: null,
          projectId: this.#requireProjectId(),
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadScripts(): Promise<StructuredScriptCollection> {
    const response = narrativeGetStructuredScriptResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetStructuredScriptRequest(randomUUID(), {
          narrativeRealizationId: null,
          projectId: this.#requireProjectId(),
          structuredScriptVersionId: null,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadWorkspace(scriptSceneId: string): Promise<SceneDirectingAgentWorkspace> {
    const response = productionGetSceneDirectingAgentWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetSceneDirectingAgentWorkspaceRequest(randomUUID(), {
          projectId: this.#requireProjectId(),
          scriptSceneId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadShotWorkspace(scriptSceneId: string): Promise<SceneShotAgentWorkspace> {
    const response = productionGetSceneShotAgentWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetSceneShotAgentWorkspaceRequest(randomUUID(), {
          projectId: this.#requireProjectId(),
          scriptSceneId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadPanelWorkspace(scriptSceneId: string): Promise<StoryboardPanelAgentWorkspace> {
    const response = productionGetStoryboardPanelAgentWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetStoryboardPanelAgentWorkspaceRequest(randomUUID(), {
          projectId: this.#requireProjectId(),
          scriptSceneId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadReleaseWorkspace(scriptSceneId: string) {
    const response = productionGetStoryboardReleaseWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetStoryboardReleaseWorkspaceRequest(randomUUID(), {
          projectId: this.#requireProjectId(),
          scriptSceneId,
          storyboardReleaseId: null,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadMediaGenerationWorkspace(
    scriptSceneId: string,
  ): Promise<SceneMediaGenerationWorkspace> {
    const response = productionGetSceneMediaHandoffResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetSceneMediaHandoffRequest(randomUUID(), {
          projectId: this.#requireProjectId(),
          scriptSceneId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  #requireProjectId(): string {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.#projectId;
  }
}

function compactWorkspace(scene: ResolvedScene, workspace: SceneDirectingAgentWorkspace) {
  const candidate =
    workspace.activeRun && workspace.latestCandidate?.runId !== workspace.activeRun.runId
      ? null
      : workspace.latestCandidate;
  return {
    candidate:
      candidate?.status === 'pending'
        ? {
            approach: candidate.content.approach,
            openQuestions: candidate.content.openQuestions,
            status: candidate.status,
            summary: candidate.content.summary,
          }
        : null,
    ...sceneCandidateIssue(workspace.activeRun),
    contractVersion: 1,
    reviewState: workspace.reviewReadiness.state,
    scene: publicScene(scene),
    status: workspace.activeRun?.status ?? candidate?.status ?? 'idle',
  };
}

function compactShotWorkspace(scene: ResolvedScene, workspace: SceneShotAgentWorkspace) {
  const candidate =
    workspace.activeRun && workspace.latestCandidate?.runId !== workspace.activeRun.runId
      ? null
      : workspace.latestCandidate;
  return {
    candidate:
      candidate?.status === 'pending'
        ? {
            openQuestions: candidate.content.openQuestions,
            shotCount: candidate.content.shots.length,
            shots: candidate.content.shots.map((shot, position) => ({
              durationFrames: shot.timing.targetDurationFrames,
              number: position + 1,
              purpose: shot.purpose,
              targetMedia: shot.capabilityRequirement.targetMedia,
            })),
            status: candidate.status,
            summary: candidate.content.summary,
          }
        : null,
    ...sceneCandidateIssue(workspace.activeRun),
    contractVersion: 1,
    reviewState: workspace.reviewReadiness.state,
    scene: publicScene(scene),
    status: workspace.activeRun?.status ?? candidate?.status ?? 'idle',
  };
}

function compactPanelWorkspace(scene: ResolvedScene, workspace: StoryboardPanelAgentWorkspace) {
  const candidate =
    workspace.activeRun && workspace.latestCandidate?.runId !== workspace.activeRun.runId
      ? null
      : workspace.latestCandidate;
  return {
    candidate:
      candidate?.status === 'pending'
        ? {
            openQuestions: candidate.openQuestions,
            panelCount: candidate.content.panels.length,
            panels: candidate.content.panels.map((panel, position) => ({
              actionState: panel.actionState,
              caption: panel.caption,
              kind: panel.kind,
              number: position + 1,
              relativeFrame: panel.relativeFrame,
            })),
            status: candidate.status,
            summary: candidate.summary,
          }
        : null,
    ...sceneCandidateIssue(workspace.activeRun),
    contractVersion: 1,
    reviewState: workspace.reviewReadiness.state,
    scene: publicScene(scene),
    status: workspace.activeRun?.status ?? candidate?.status ?? 'idle',
  };
}

function compactMediaGenerationWorkspace(
  scene: ResolvedScene,
  workspace: SceneMediaGenerationWorkspace,
) {
  if (workspace.currentHandoff === null) {
    return {
      blockers: workspace.issues.slice(0, 12),
      blockersTruncated: workspace.issues.length > 12,
      contractVersion: 1,
      counts: { keyImages: 0, videos: 0 },
      message: `${sceneLabel(scene)}还没有整理生成所需的关键画面和镜头视频规格。`,
      readiness: workspace.state,
      scene: publicScene(scene),
    };
  }
  const result = compactMediaGenerationHandoff(scene, workspace.currentHandoff);
  return {
    ...result,
    readiness: workspace.state,
    ...(workspace.state === 'stale'
      ? {
          message: `${sceneLabel(scene)}的已保存规格已过期，需要根据当前正式作品重新编译。`,
          blockers: workspace.issues.slice(0, 12),
          blockersTruncated: workspace.issues.length > 12,
        }
      : {}),
  };
}

function compactMediaGenerationHandoff(scene: ResolvedScene, handoff: SceneMediaGenerationHandoff) {
  const blockers = handoff.blockers.map((blocker) => blocker.message);
  const keyImages = handoff.units.filter((unit) => unit.kind === 'panel_image').length;
  const videos = handoff.units.filter((unit) => unit.kind === 'shot_video').length;
  const specifications = handoff.units.flatMap((unit) =>
    unit.textSpecification ? [unit.textSpecification] : [],
  );
  const missing = new Map(
    specifications.flatMap((spec) =>
      spec.referenceSlots
        .filter((slot) => slot.required && slot.status !== 'available')
        .map(
          (slot) =>
            [
              `${slot.role}:${slot.sourceVersionId}`,
              { role: slot.role, label: slot.label },
            ] as const,
        ),
    ),
  );
  return {
    blockers: blockers.slice(0, 12),
    blockersTruncated: blockers.length > 12,
    contractVersion: 1,
    counts: { keyImages, videos },
    message:
      handoff.readiness === 'ready'
        ? `${sceneLabel(scene)}已经准备好 ${String(keyImages)} 张关键画面和 ${String(videos)} 段镜头视频的生成规格。`
        : `${sceneLabel(scene)}还不能直接生成，先处理右侧列出的 ${String(blockers.length)} 个问题。`,
    readiness: handoff.readiness,
    scene: publicScene(scene),
    ...(specifications.length > 0
      ? {
          referenceReadiness: missing.size > 0 ? 'needs_artifacts' : 'ready',
          missingReferences: [...missing.values()],
          durationEvidence: 'planned',
          nextRead:
            '使用 generation.read_scene_specifications 按页读取实际提示词、场景设计、对白及参考槽，不能仅凭规格数量推断内容或生成就绪。',
        }
      : {}),
  };
}

function publicScene(scene: ResolvedScene) {
  return {
    episodeNumber: scene.episodeNumber,
    episodeTitle: scene.episodeTitle,
    heading: scene.heading,
    sceneNumber: scene.sceneNumber,
  };
}

function continuityDimensionLabel(
  dimension:
    | 'action'
    | 'camera'
    | 'eyeline'
    | 'lighting'
    | 'look'
    | 'prop'
    | 'screen_direction'
    | 'sound'
    | 'spatial'
    | 'story_state',
): string {
  return {
    action: '动作',
    camera: '摄影机',
    eyeline: '视线',
    lighting: '光线',
    look: '人物装造',
    prop: '道具',
    screen_direction: '画面方向',
    sound: '声音',
    spatial: '空间',
    story_state: '故事状态',
  }[dimension];
}

function continuityOutcomeLabel(
  outcome: 'fail' | 'intentional_deviation' | 'pass' | 'unknown' | 'warning',
): string {
  return {
    fail: '不通过',
    intentional_deviation: '创作性偏离',
    pass: '通过',
    unknown: '待确认',
    warning: '需要注意',
  }[outcome];
}

function continuityOverallLabel(result: 'fail' | 'pass' | 'unknown' | 'warning'): string {
  return {
    fail: '不通过',
    pass: '通过',
    unknown: '待确认',
    warning: '需要注意',
  }[result];
}

function sceneLabel(scene: ResolvedScene): string {
  return `第 ${String(scene.episodeNumber)} 集第 ${String(scene.sceneNumber)} 场`;
}

function kernelFailure(error: { readonly code: string; readonly message: string }) {
  return new ProjectAgentToolError(error.code, error.message);
}

function candidateCompletionMessage(
  run: { status: string } | null,
  label: string,
  waitExpired: boolean,
) {
  if (waitExpired)
    return `${label}仍在后台执行。仅用本类候选查询工具继续等待，不要查询或取消整场制作任务，不要重新启动。`;
  if (run?.status === 'reviewable') return `${label}已生成，位于右侧待确认；尚未采用。`;
  if (run && !['prepared', 'running'].includes(run.status))
    return `${label}任务已停止，本次未生成可采用的新候选。按返回的实际问题说明，不要重复启动或沿用旧任务错误。`;
  return `${label}已经开始${label === '关键画面' ? '整理' : '设计'}，完成后会出现在右侧待确认。`;
}
