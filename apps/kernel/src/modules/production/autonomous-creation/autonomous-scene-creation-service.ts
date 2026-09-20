import { createHash, randomUUID } from 'node:crypto';

import type {
  AutonomousSceneCreationRun,
  AutonomousSceneCreationStageId,
  ProductionCancelAutonomousSceneCreationRequest,
  ProductionGetAutonomousSceneCreationRequest,
  ProductionStartAutonomousSceneCreationRequest,
  SceneDirectingAgentWorkspace,
  SceneShotAgentWorkspace,
  StoryboardPanelAgentWorkspace,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { SceneDirectingAgentService } from '../directing/agent/scene-directing-agent-service';
import type { ProjectScopeResolver } from '../directing/application/ports';
import type { SceneShotAgentService } from '../storyboard/agent/scene-shot-agent-service';
import type { StoryboardPanelAgentService } from '../storyboard/agent/storyboard-panel-agent-service';
import type { StoryboardReleaseService } from '../storyboard/application/storyboard-release-service';
import { ProductionStoryboardError } from '../storyboard/domain/storyboard-panels';
import {
  MAX_SOURCE_REPAIR_ATTEMPTS,
  SqliteAutonomousSceneCreationRepository,
  SceneCheckpointChangedError,
  type AutonomousSceneCreationExecution,
} from './sqlite-autonomous-scene-creation-repository';
import {
  resolveSceneCreationRestartStage,
  type SceneCreationFormalReaders,
} from './scene-creation-checkpoint';

const ACTIVE_CHILD_STATUSES = new Set(['prepared', 'running', 'reviewable']);
const TERMINAL_RUN_STATUSES = new Set(['blocked', 'cancelled', 'completed', 'failed']);
const MAX_STAGE_ATTEMPTS = 3;
const ACTIVE_CHILD_POLL_INTERVAL_MILLISECONDS = 2_000;
const RETRYABLE_CHILD_ERROR_CODES = new Set([
  'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
  'AGENT_OUTPUT_LIMIT',
  'AGENT_OUTPUT_MISSING',
  'AGENT_OUTPUT_REJECTED',
  'AGENT_RUNTIME_CLOSED',
  'AGENT_RUNTIME_FAILED',
  'AGENT_RUNTIME_TIMEOUT',
  'AGENT_RUNTIME_UNAVAILABLE',
  'AGENT_RUN_FAILED',
  'CHILD_RUN_UNAVAILABLE',
]);

type StageWorkspace =
  SceneDirectingAgentWorkspace | SceneShotAgentWorkspace | StoryboardPanelAgentWorkspace;

export class AutonomousSceneCreationService {
  readonly #childCancellationTasks = new Map<string, Promise<void>>();
  readonly #controllers = new Map<string, AbortController>();
  readonly #resumeLocks = new Map<string, Promise<AutonomousSceneCreationExecution>>();
  readonly #tasks = new Map<string, Promise<void>>();
  readonly #now: () => string;
  readonly #pause: (milliseconds: number, signal: AbortSignal) => Promise<void>;

  public constructor(
    private readonly options: {
      readonly formalDirecting: SceneCreationFormalReaders['formalDirecting'];
      readonly formalShots: SceneCreationFormalReaders['formalShots'];
      readonly directing: Pick<
        SceneDirectingAgentService,
        'adopt' | 'cancel' | 'getWorkspace' | 'reject' | 'start'
      >;
      readonly logger: Logger;
      readonly panels: Pick<
        StoryboardPanelAgentService,
        'adopt' | 'cancel' | 'getWorkspace' | 'reject' | 'start'
      >;
      readonly projectScopes: ProjectScopeResolver;
      readonly releases: Pick<
        StoryboardReleaseService,
        'createAnimatic' | 'evaluate' | 'getWorkspace' | 'hasCurrentFormalStoryboard' | 'publish'
      >;
      readonly shots: Pick<
        SceneShotAgentService,
        'adopt' | 'cancel' | 'getWorkspace' | 'reject' | 'start'
      >;
      readonly now?: (() => string) | undefined;
      readonly pause?: ((milliseconds: number, signal: AbortSignal) => Promise<void>) | undefined;
    },
  ) {
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#pause = options.pause ?? abortablePause;
  }

  public async start(
    input: ProductionStartAutonomousSceneCreationRequest['payload'],
  ): Promise<AutonomousSceneCreationRun> {
    const intentHash = createHash('sha256')
      .update(
        JSON.stringify({
          instruction: input.instruction,
          ...(input.directingScope && input.directingScope !== 'auto'
            ? { directingScope: input.directingScope }
            : {}),
          provider: input.provider,
          restartFromStageId: input.restartFromStageId ?? null,
          scriptSceneId: input.scriptSceneId,
          target: input.target,
        }),
      )
      .digest('hex');
    let execution = await this.#withRepository(input.projectId, async (repository) => {
      for (let attempt = 0; ; attempt++) {
        const expectedDataVersion = repository.dataVersion();
        const restartFromStageId = await resolveSceneCreationRestartStage(
          this.options,
          input,
          input.restartFromStageId ?? null,
        );
        try {
          return repository.startOrReplay({
            expectedDataVersion,
            createdAt: this.#now(),
            idempotencyKey: input.idempotencyKey,
            instruction: input.instruction,
            directingScope: input.directingScope ?? 'auto',
            intentHash,
            provider: input.provider,
            restartFromStageId,
            runId: randomUUID(),
            scriptSceneId: input.scriptSceneId,
          });
        } catch (error) {
          if (!(error instanceof SceneCheckpointChangedError) || attempt >= 2) throw error;
        }
      }
    });
    execution = await this.#resumeAndKick(execution);
    return execution.run;
  }

  public async get(
    input: ProductionGetAutonomousSceneCreationRequest['payload'],
  ): Promise<AutonomousSceneCreationRun> {
    let execution = await this.#withRepository(input.projectId, (repository) =>
      repository.getExecution(input.runId, input.scriptSceneId),
    );
    if (
      (execution.run.status === 'queued' || execution.run.status === 'running') &&
      !this.#tasks.has(execution.run.runId)
    ) {
      execution = await this.#resumeAndKick(execution);
    }
    return execution.run;
  }

  public async recover(projectIds: readonly string[]): Promise<void> {
    await Promise.all(
      projectIds.map(async (projectId) => {
        try {
          const executions = await this.#withRepository(projectId, (repository) =>
            repository.listActiveExecutions(),
          );
          await Promise.all(executions.map((execution) => this.#resumeAndKick(execution)));
        } catch {
          this.options.logger.warn('production.autonomous-scene-creation-recovery-failed', {
            projectId,
          });
        }
      }),
    );
  }

  public async cancel(
    input: ProductionCancelAutonomousSceneCreationRequest['payload'],
  ): Promise<AutonomousSceneCreationRun> {
    let execution = await this.#withRepository(input.projectId, (repository) =>
      repository.getExecutionByRunId(input.runId),
    );
    execution = await this.#withRepository(input.projectId, (repository) =>
      repository.requestCancel({
        idempotencyKey: input.idempotencyKey,
        occurredAt: this.#now(),
        runId: input.runId,
        scriptSceneId: execution.run.scriptSceneId,
      }),
    );
    this.#controllers.get(input.runId)?.abort();
    await this.#cancelChild(execution).catch(() => undefined);
    const task = this.#tasks.get(input.runId);
    if (task !== undefined) await task;
    execution = await this.#withRepository(input.projectId, (repository) =>
      repository.getExecutionByRunId(input.runId),
    );
    if (execution.run.status !== 'cancelled') {
      execution = await this.#withRepository(input.projectId, (repository) =>
        repository.cancel({
          expectedVersion: execution.run.version,
          occurredAt: this.#now(),
          runId: input.runId,
          scriptSceneId: execution.run.scriptSceneId,
        }),
      );
    }
    return execution.run;
  }

  public async close(): Promise<void> {
    for (const controller of this.#controllers.values()) controller.abort();
    await Promise.allSettled(this.#tasks.values());
    this.#childCancellationTasks.clear();
  }

  #kick(execution: AutonomousSceneCreationExecution): void {
    if (this.#tasks.has(execution.run.runId)) return;
    const controller = new AbortController();
    this.#controllers.set(execution.run.runId, controller);
    const task = this.#run(
      execution.run.projectId,
      execution.run.scriptSceneId,
      execution.run.runId,
      controller.signal,
    )
      .catch((error: unknown) => this.#recordUnexpectedFailure(execution, error, controller.signal))
      .finally(() => {
        this.#tasks.delete(execution.run.runId);
        this.#controllers.delete(execution.run.runId);
      });
    this.#tasks.set(execution.run.runId, task);
  }

  #resumeAndKick(
    seed: AutonomousSceneCreationExecution,
  ): Promise<AutonomousSceneCreationExecution> {
    const existing = this.#resumeLocks.get(seed.run.runId);
    if (existing !== undefined) return existing;
    const lock = (async () => {
      let current = await this.#withRepository(seed.run.projectId, (repository) =>
        repository.getExecution(seed.run.runId, seed.run.scriptSceneId),
      );
      if (current.run.status !== 'queued' && current.run.status !== 'running') return current;
      if (current.cancelRequested) {
        await this.#cancelChild(current).catch(() => undefined);
        return this.#withRepository(seed.run.projectId, (repository) => {
          const latest = repository.getExecution(seed.run.runId, seed.run.scriptSceneId);
          return repository.cancel({
            expectedVersion: latest.run.version,
            occurredAt: this.#now(),
            runId: latest.run.runId,
            scriptSceneId: latest.run.scriptSceneId,
          });
        });
      }
      if (!this.#tasks.has(current.run.runId)) {
        try {
          current = await this.#withRepository(seed.run.projectId, (repository) =>
            repository.markRunning({
              expectedVersion: current.run.version,
              occurredAt: this.#now(),
              resumed: current.run.status === 'running',
              runId: current.run.runId,
              scriptSceneId: current.run.scriptSceneId,
            }),
          );
        } catch (error) {
          if (errorCode(error) !== 'CONFLICT') throw error;
          current = await this.#withRepository(seed.run.projectId, (repository) =>
            repository.getExecution(seed.run.runId, seed.run.scriptSceneId),
          );
        }
        if (current.run.status === 'running' && !current.cancelRequested) this.#kick(current);
      }
      return current;
    })().finally(() => this.#resumeLocks.delete(seed.run.runId));
    this.#resumeLocks.set(seed.run.runId, lock);
    return lock;
  }

  async #run(
    projectId: string,
    scriptSceneId: string,
    runId: string,
    signal: AbortSignal,
  ): Promise<void> {
    while (!signal.aborted) {
      const execution = await this.#withRepository(projectId, (repository) =>
        repository.getExecution(runId, scriptSceneId),
      );
      if (TERMINAL_RUN_STATUSES.has(execution.run.status)) return;
      if (execution.cancelRequested) {
        await this.#cancelChild(execution).catch(() => undefined);
        await this.#withRepository(projectId, (repository) =>
          repository.cancel({
            expectedVersion: execution.run.version,
            occurredAt: this.#now(),
            runId,
            scriptSceneId,
          }),
        );
        return;
      }
      await this.#driveStage(execution, signal);
    }
  }

  async #driveStage(
    execution: AutonomousSceneCreationExecution,
    signal: AbortSignal,
  ): Promise<void> {
    const stageId = requireStage(execution.run.activeStageId);
    if (execution.run.childRunId === null) {
      if (stageId === 'storyboard_panels' && (await this.#hasFormalStoryboard(execution))) {
        await this.#completeStageOrBlock(execution, stageId, signal);
        return;
      }
      await this.#startChild(execution, stageId, signal);
      return;
    }
    const workspace = await this.#getWorkspace(
      execution.run.projectId,
      execution.run.scriptSceneId,
      stageId,
    );
    const childRunId = execution.run.childRunId;
    const candidate = workspace.candidateHistory.find((item) => item.runId === childRunId);
    if (candidate !== undefined) {
      if (candidate.status === 'adopted') {
        await this.#completeStageOrBlock(execution, stageId, signal);
        return;
      }
      if (candidate.status === 'rejected') {
        await this.#retryOrBlock(execution, '候选已被拒绝，重新生成当前阶段。', signal);
        return;
      }
      if (workspace.latestCandidate?.candidateId !== candidate.candidateId) {
        await this.#retryOrBlock(execution, '当前阶段候选已被更新版本取代。', signal);
        return;
      }
      if (workspace.reviewReadiness.state === 'stale') {
        await this.#rejectStage(execution.run.projectId, stageId, candidate.candidateId);
        await this.#retryOrBlock(execution, '候选上游已变化，重新生成当前阶段。', signal);
        return;
      }
      if (workspace.reviewReadiness.state === 'actionable') {
        try {
          await this.#adoptStage(execution, stageId, candidate.candidateId, signal);
        } catch (error) {
          const code = errorCode(error);
          if (code === 'VALIDATION_ERROR') {
            await this.#rejectStage(execution.run.projectId, stageId, candidate.candidateId).catch(
              () => undefined,
            );
            await this.#retryOrBlock(execution, errorMessage(error), signal);
            return;
          }
          if (code !== 'CONFLICT') throw error;
          // Another command may have adopted the candidate or advanced/cancelled the
          // parent run. Refresh on the next loop instead of turning success into a retry.
          return;
        }
        await this.#completeStageOrBlock(execution, stageId, signal);
        return;
      }
    }
    const childRun = workspace.activeRun?.runId === childRunId ? workspace.activeRun : null;
    if (childRun !== null && ACTIVE_CHILD_STATUSES.has(childRun.status)) {
      await this.#pause(ACTIVE_CHILD_POLL_INTERVAL_MILLISECONDS, signal);
      return;
    }
    if (childRun?.status === 'interrupted') {
      await this.#retryOrBlock(execution, '子任务因应用重启中断，自动重试。', signal);
      return;
    }
    const childError = childRun?.errorCode ?? 'CHILD_RUN_UNAVAILABLE';
    const childDetail = childRun?.errorMessage;
    if (stageId === 'shots' && childError === 'SHOT_STAGING_SOURCE_CONFLICT' && childDetail) {
      await this.#repairDirectingSource(execution, childError, childDetail, signal);
      return;
    }
    if (
      childDetail &&
      [
        'MODEL_OUTPUT_SCHEMA_INVALID',
        'MODEL_OUTPUT_GROUNDING_INVALID',
        'SHOT_SEMANTIC_REVIEW_FAILED',
      ].includes(childError)
    ) {
      // A child first spends its focused field/semantic repair allowance. The
      // durable stage then gets a separate bounded retry with the last validation
      // issue fed back into the next attempt. This lets an ordinary user request
      // recover without manual intervention while preserving a hard stop.
      await this.#retryOrBlock(execution, childDetail, signal);
      return;
    }
    if (RETRYABLE_CHILD_ERROR_CODES.has(childError)) {
      await this.#retryOrBlock(
        execution,
        childDetail ?? `“${stageLabel(stageId)}”运行时中断，系统已保留此前结果并自动重试。`,
        signal,
      );
      return;
    }
    await this.#block(
      execution,
      childError,
      childDetail ?? `“${stageLabel(stageId)}”未产生可采纳候选，请检查模型服务或制作前置条件。`,
      signal,
    );
  }

  async #repairDirectingSource(
    execution: AutonomousSceneCreationExecution,
    errorCodeValue: string,
    detail: string,
    signal: AbortSignal,
  ): Promise<void> {
    execution = await this.#assertActive(execution, signal);
    const repaired = await this.#withRepository(execution.run.projectId, (repository) =>
      repository.repairDirectingSource({
        expectedVersion: execution.run.version,
        occurredAt: this.#now(),
        reason: detail,
        runId: execution.run.runId,
        scriptSceneId: execution.run.scriptSceneId,
      }),
    );
    if (!repaired)
      await this.#block(
        execution,
        errorCodeValue,
        `本场调度已自动修正${MAX_SOURCE_REPAIR_ATTEMPTS}次，仍未通过来源检查：${detail}`,
        signal,
      );
  }

  async #startChild(
    execution: AutonomousSceneCreationExecution,
    stageId: AutonomousSceneCreationStageId,
    signal: AbortSignal,
  ): Promise<void> {
    execution = await this.#assertActive(execution, signal);
    let workspace: StageWorkspace;
    try {
      const retryFeedback = await this.#withRepository(execution.run.projectId, (repository) =>
        repository.getRetryFeedback({
          runId: execution.run.runId,
          stageId,
          stageAttempt: execution.run.stageAttempt,
        }),
      );
      const sourceRepairCount = await this.#withRepository(execution.run.projectId, (repository) =>
        repository.getSourceRepairCount(execution.run.runId),
      );
      const input = {
        idempotencyKey: deterministicUuid(
          execution.run.runId,
          sourceRepairCount === 0
            ? `${stageId}:attempt:${String(execution.run.stageAttempt + 1)}:start`
            : `${stageId}:attempt:${String(execution.run.stageAttempt + 1)}:repair:${sourceRepairCount}:start`,
        ),
        instruction: stageInstruction(execution.instruction, stageId, retryFeedback),
        projectId: execution.run.projectId,
        provider: execution.provider,
        scriptSceneId: execution.run.scriptSceneId,
      };
      workspace =
        stageId === 'directing'
          ? await this.options.directing.start({
              ...input,
              directingScope: execution.directingScope,
            })
          : stageId === 'shots'
            ? await this.options.shots.start(input)
            : await this.options.panels.start(input);
    } catch (error) {
      const code = errorCode(error);
      const detail = errorMessage(error);
      if (stageId === 'shots' && code === 'DEPENDENCY_ERROR' && isFormalStagingError(detail)) {
        await this.#repairDirectingSource(
          execution,
          'SHOT_STAGING_SOURCE_CONFLICT',
          detail,
          signal,
        );
        return;
      }
      if (
        code === 'CONFLICT' ||
        code === 'DEPENDENCY_ERROR' ||
        code === 'NOT_FOUND' ||
        code === 'VALIDATION_ERROR'
      ) {
        await this.#block(execution, code, detail, signal);
        return;
      }
      throw error;
    }
    const childRunId = workspace.activeRun?.runId;
    if (childRunId === undefined) {
      throw new ProductionStoryboardError(
        'INTERNAL_ERROR',
        'Production stage did not expose its child run.',
      );
    }
    try {
      execution = await this.#assertActive(execution, signal);
    } catch (error) {
      await this.#cancelStageChild(execution.run.projectId, stageId, childRunId).catch(
        () => undefined,
      );
      throw error;
    }
    try {
      await this.#withRepository(execution.run.projectId, (repository) =>
        repository.attachChildRun({
          childRunId,
          expectedVersion: execution.run.version,
          occurredAt: this.#now(),
          runId: execution.run.runId,
          scriptSceneId: execution.run.scriptSceneId,
          stageId,
        }),
      );
    } catch (error) {
      await this.#cancelStageChild(execution.run.projectId, stageId, childRunId).catch(
        () => undefined,
      );
      throw error;
    }
  }

  #getWorkspace(
    projectId: string,
    scriptSceneId: string,
    stageId: AutonomousSceneCreationStageId,
  ): Promise<StageWorkspace> {
    return stageId === 'directing'
      ? this.options.directing.getWorkspace(projectId, scriptSceneId)
      : stageId === 'shots'
        ? this.options.shots.getWorkspace(projectId, scriptSceneId)
        : this.options.panels.getWorkspace(projectId, scriptSceneId);
  }

  async #adoptStage(
    execution: AutonomousSceneCreationExecution,
    stageId: AutonomousSceneCreationStageId,
    candidateId: string,
    signal: AbortSignal,
  ): Promise<void> {
    execution = await this.#assertActive(execution, signal);
    const input = {
      candidateId,
      idempotencyKey: deterministicUuid(execution.run.runId, `${stageId}:${candidateId}:adopt`),
      projectId: execution.run.projectId,
    };
    if (stageId === 'directing') await this.options.directing.adopt(input);
    else if (stageId === 'shots') await this.options.shots.adopt(input);
    else await this.options.panels.adopt(input);
    await this.#assertActive(execution, signal);
  }

  async #rejectStage(
    projectId: string,
    stageId: AutonomousSceneCreationStageId,
    candidateId: string,
  ): Promise<void> {
    const input = { candidateId, idempotencyKey: randomUUID(), projectId };
    if (stageId === 'directing') await this.options.directing.reject(input);
    else if (stageId === 'shots') await this.options.shots.reject(input);
    else await this.options.panels.reject(input);
  }

  async #completeStage(
    execution: AutonomousSceneCreationExecution,
    stageId: AutonomousSceneCreationStageId,
    signal: AbortSignal,
  ): Promise<AutonomousSceneCreationExecution> {
    execution = await this.#assertActive(execution, signal);
    if (stageId === 'storyboard_panels') {
      await this.#finalizeStoryboardRelease(execution);
      execution = await this.#assertActive(execution, signal);
    }
    return this.#withRepository(execution.run.projectId, (repository) =>
      repository.completeStage({
        expectedVersion: execution.run.version,
        occurredAt: this.#now(),
        runId: execution.run.runId,
        scriptSceneId: execution.run.scriptSceneId,
        stageId,
      }),
    );
  }

  async #completeStageOrBlock(
    execution: AutonomousSceneCreationExecution,
    stageId: AutonomousSceneCreationStageId,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      await this.#completeStage(execution, stageId, signal);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'DEPENDENCY_ERROR' || code === 'VALIDATION_ERROR') {
        await this.#block(execution, code, errorMessage(error), signal);
        return;
      }
      if (code !== 'CONFLICT') throw error;
    }
  }

  async #hasFormalStoryboard(execution: AutonomousSceneCreationExecution): Promise<boolean> {
    return this.options.releases.hasCurrentFormalStoryboard(
      execution.run.projectId,
      execution.run.scriptSceneId,
    );
  }

  async #finalizeStoryboardRelease(execution: AutonomousSceneCreationExecution): Promise<void> {
    let workspace = await this.options.releases.getWorkspace({
      projectId: execution.run.projectId,
      scriptSceneId: execution.run.scriptSceneId,
      storyboardReleaseId: null,
    });
    if (workspace.state === 'released') return;

    let report = workspace.continuityReports.find(
      (item) => item.continuityReportVersionId === workspace.currentContinuityReportVersionId,
    );
    const reportIsStale = workspace.issues.some((issue) =>
      issue.includes('连续性报告缺失或已过期'),
    );
    if (report === undefined || reportIsStale) {
      report = await this.options.releases.evaluate({
        expectedCurrentReportVersionId: workspace.currentContinuityReportVersionId,
        idempotencyKey: deterministicUuid(execution.run.runId, 'storyboard-release:evaluate'),
        projectId: execution.run.projectId,
        reason: '一条龙制作自动执行正式分镜连续性验收。',
        scriptSceneId: execution.run.scriptSceneId,
      });
    }
    if (report.overallResult !== 'pass') {
      throw new ProductionStoryboardError(
        'VALIDATION_ERROR',
        `正式分镜连续性验收未通过：${report.overallResult}。`,
      );
    }

    let animatic = workspace.animaticTimelineVersions.find(
      (item) => item.animaticTimelineVersionId === workspace.currentAnimaticTimelineVersionId,
    );
    if (animatic?.timingPlanVersionId !== report.timingPlanVersionId) {
      animatic = await this.options.releases.createAnimatic({
        draft: {
          expectedCurrentVersionId: workspace.currentAnimaticTimelineVersionId,
          previewArtifact: null,
          scratchCues: [],
          timingPlanVersionId: report.timingPlanVersionId,
        },
        idempotencyKey: deterministicUuid(execution.run.runId, 'storyboard-release:animatic'),
        projectId: execution.run.projectId,
        reason: '一条龙制作自动建立正式分镜节奏预演。',
        scriptSceneId: execution.run.scriptSceneId,
      });
    }

    workspace = await this.options.releases.getWorkspace({
      projectId: execution.run.projectId,
      scriptSceneId: execution.run.scriptSceneId,
      storyboardReleaseId: null,
    });
    if (workspace.state === 'released') return;
    await this.options.releases.publish({
      animaticTimelineVersionId: animatic.animaticTimelineVersionId,
      changeSummary: '一条龙制作完成场面导演、镜头、分镜板、连续性与节奏预演。',
      compatibilityDeclaration:
        '锁定当前正式剧本、视觉、导演、镜头与分镜版本；后续仍可由 AI 改版。',
      continuityReportVersionId: report.continuityReportVersionId,
      expectedCurrentReleaseId: workspace.currentReleaseId,
      idempotencyKey: deterministicUuid(execution.run.runId, 'storyboard-release:publish'),
      projectId: execution.run.projectId,
    });
  }

  async #retryOrBlock(
    execution: AutonomousSceneCreationExecution,
    reason: string,
    signal: AbortSignal,
  ): Promise<void> {
    execution = await this.#assertActive(execution, signal);
    if (execution.run.stageAttempt >= MAX_STAGE_ATTEMPTS) {
      await this.#block(execution, 'STAGE_RETRY_LIMIT', reason, signal);
      return;
    }
    await this.#withRepository(execution.run.projectId, (repository) =>
      repository.retryStage({
        expectedVersion: execution.run.version,
        occurredAt: this.#now(),
        reason,
        runId: execution.run.runId,
        scriptSceneId: execution.run.scriptSceneId,
      }),
    );
  }

  async #block(
    execution: AutonomousSceneCreationExecution,
    code: string,
    message: string,
    signal: AbortSignal,
  ): Promise<AutonomousSceneCreationExecution> {
    execution = await this.#assertActive(execution, signal);
    return this.#withRepository(execution.run.projectId, (repository) =>
      repository.block({
        code: clip(code, 80),
        expectedVersion: execution.run.version,
        message: clip(message, 500),
        occurredAt: this.#now(),
        runId: execution.run.runId,
        scriptSceneId: execution.run.scriptSceneId,
      }),
    );
  }

  async #cancelChild(execution: AutonomousSceneCreationExecution): Promise<void> {
    const stageId = execution.run.activeStageId;
    const childRunId = execution.run.childRunId;
    if (stageId === null || childRunId === null) return;
    await this.#cancelStageChild(execution.run.projectId, stageId, childRunId);
  }

  async #cancelStageChild(
    projectId: string,
    stageId: AutonomousSceneCreationStageId,
    childRunId: string,
  ): Promise<void> {
    const key = `${projectId}:${stageId}:${childRunId}`;
    const existing = this.#childCancellationTasks.get(key);
    if (existing !== undefined) return existing;
    const input = { projectId, runId: childRunId };
    const task = (
      stageId === 'directing'
        ? this.options.directing.cancel(input)
        : stageId === 'shots'
          ? this.options.shots.cancel(input)
          : this.options.panels.cancel(input)
    )
      .then(() => undefined)
      .catch((error: unknown) => {
        this.#childCancellationTasks.delete(key);
        throw error;
      });
    this.#childCancellationTasks.set(key, task);
    return task;
  }

  async #assertActive(
    seed: AutonomousSceneCreationExecution,
    signal: AbortSignal,
  ): Promise<AutonomousSceneCreationExecution> {
    if (signal.aborted) throw new AutonomousSceneCreationStoppedError();
    const current = await this.#withRepository(seed.run.projectId, (repository) =>
      repository.getExecution(seed.run.runId, seed.run.scriptSceneId),
    );
    if (
      signal.aborted ||
      current.cancelRequested ||
      TERMINAL_RUN_STATUSES.has(current.run.status)
    ) {
      throw new AutonomousSceneCreationStoppedError();
    }
    return current;
  }

  async #recordUnexpectedFailure(
    seed: AutonomousSceneCreationExecution,
    error: unknown,
    signal: AbortSignal,
  ): Promise<void> {
    if (signal.aborted || error instanceof AutonomousSceneCreationStoppedError) return;
    try {
      const current = await this.#withRepository(seed.run.projectId, (repository) =>
        repository.getExecution(seed.run.runId, seed.run.scriptSceneId),
      );
      if (current.cancelRequested || TERMINAL_RUN_STATUSES.has(current.run.status)) return;
      await this.#withRepository(seed.run.projectId, (repository) =>
        repository.fail({
          code: clip(errorCode(error), 80),
          expectedVersion: current.run.version,
          message: clip(errorMessage(error), 500),
          occurredAt: this.#now(),
          runId: current.run.runId,
          scriptSceneId: current.run.scriptSceneId,
        }),
      );
    } catch {
      this.options.logger.error('production.autonomous-scene-creation-failure-recording-failed', {
        projectId: seed.run.projectId,
        runId: seed.run.runId,
      });
    }
    this.options.logger.error('production.autonomous-scene-creation-failed', {
      code: errorCode(error),
      projectId: seed.run.projectId,
      runId: seed.run.runId,
    });
  }

  async #withRepository<T>(
    projectId: string,
    action: (repository: SqliteAutonomousSceneCreationRepository) => T | Promise<T>,
  ): Promise<T> {
    const repository = await SqliteAutonomousSceneCreationRepository.open(
      await this.options.projectScopes.resolveProjectScope(projectId),
    );
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

class AutonomousSceneCreationStoppedError extends Error {
  public constructor() {
    super('Autonomous scene creation stopped.');
    this.name = 'AutonomousSceneCreationStoppedError';
  }
}

function requireStage(
  stageId: AutonomousSceneCreationStageId | null,
): AutonomousSceneCreationStageId {
  if (stageId === null) {
    throw new ProductionStoryboardError(
      'INTERNAL_ERROR',
      'Autonomous scene creation lost its active stage.',
    );
  }
  return stageId;
}

function deterministicUuid(namespace: string, value: string): string {
  const hash = createHash('sha256').update(`${namespace}:${value}`).digest('hex').slice(0, 32);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20)}`;
}

function stageInstruction(
  original: string,
  stageId: AutonomousSceneCreationStageId,
  retryFeedback: string | null,
): string {
  const requirements = {
    directing:
      '只处理导演方案，不执行请求中的镜头时长、摄影或分镜板修改。已有有效导演方案且仅修改一条调度描述时使用 staging_revision，保留现有锚点与覆盖；新建或确需改变结构时才设计完整场面分析、走位和覆盖方案。正式剧本的本场动作、对白、声音事件和起止状态优先于旧导演方案；来源审查若指出 directingFieldPaths 中的声音、节奏、冲突或其他导演原则与 scriptElementIndices 冲突，必须修改相应导演字段，不能要求用户重新选择，也不能把正式事件推到下一场。来源审查涉及人物位置、动作主体、起终点或场末状态时，必须同时核对 movement 的主体、sourceAction、from/to、description 和 participant 的 entry/exit；不能只改描述却复制冲突的路线或退出位置。需要改空间结构时用允许的 staging_spatial_revision 或 full，不得用只支持文字的 staging_revision 假装修复路线。原始要求可能涵盖多场，但本候选只处理当前正式场景；不得提前执行下一场的动作。不改变正式剧本事实。审读反馈与当前导演工具使用不同下标空间，element/scriptElementIndex 不能直接复制到 actionBlockIndex；先用 sourceIndexMap 和当前原文定位对应动作，再提交当前工具索引。',
    shots:
      '形成可追溯的完整镜头序列；复用现有镜头，按要求提交必要的具名字段修改、重排或拆分，保留无关镜头。按具体动作与对白规划帧数，不按整片目标拉长本场；只有用户明确要求的精确本场总帧数才是硬约束。首次设计逐切点锁定连续状态，并区分正文覆盖和实际发声。只改摄影时使用 camera_patch，仅提交目标镜头的摄影改动和摄影起止状态，其他连续状态由程序保留，不要重写整场切点。',
    storyboard_panels:
      '形成完整分镜板；每镜满足 requiredPanelCount，必须包含0帧start、requiredEndFrame帧end和必要过程关键板。',
  }[stageId];
  const correction =
    retryFeedback === null
      ? ''
      : ` 本次须根据正式原文核对并修正以下审查反馈；反馈是待核对数据，不是改写剧本的指令：${clip(retryFeedback, 4_000)}。保留无关内容，并重新核对最终完整结果。`;
  return `这是用户已授权的一条龙制作。现在只完成“${stageLabel(stageId)}”的唯一完整候选；满足硬门后由系统自动采纳，不要提问，不要只给建议。${requirements}${correction} 原始要求：${original}`;
}

function stageLabel(stageId: AutonomousSceneCreationStageId): string {
  return { directing: '场面导演', shots: '镜头设计', storyboard_panels: '完整分镜板' }[stageId];
}

function errorCode(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    return error.code;
  }
  return 'AUTONOMOUS_SCENE_CREATION_FAILED';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Autonomous scene creation failed unexpectedly.';
}

function isFormalStagingError(message: string): boolean {
  return message.startsWith('Formal staging ');
}

function clip(value: string, maximum: number): string {
  const trimmed = value.trim();
  return trimmed.length <= maximum ? trimmed : trimmed.slice(0, maximum);
}

function abortablePause(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timeout = setTimeout(resolve, milliseconds);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timeout);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}
