import { createHash, randomUUID } from 'node:crypto';

import type {
  AutonomousStoryCreationRun,
  NarrativeCancelAutonomousStoryCreationRequest,
  NarrativeGetAutonomousStoryCreationRequest,
  NarrativeStartAutonomousStoryCreationRequest,
  StoryDevelopmentWorkflow,
  StoryValidationFinding,
  StoryWorkflowStageId,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { StoryAgentService } from '../agent/story-agent-service';
import type { ProjectScopeResolver } from '../application/ports';
import type { CreativeBriefAgentService } from '../creative-brief-agent/creative-brief-agent-service';
import type { StoryFinalizationService } from '../finalization/story-finalization-service';
import type { StoryPlotStageAgentService } from '../plot-stage-agent/story-plot-stage-agent-service';
import type { StoryStageAgentService } from '../stage-agent/story-stage-agent-service';
import type { CurrentStoryStageAgentService } from '../workflow/current-story-stage-agent-service';
import type { StoryWorkflowService } from '../workflow/story-workflow-service';
import { NarrativeError } from '../domain/narrative';
import {
  SqliteAutonomousStoryCreationRepository,
  type AutonomousStoryCreationExecution,
} from './sqlite-autonomous-story-creation-repository';
import { MAX_AUTONOMOUS_VALIDATION_REPAIR_CYCLES } from './autonomous-story-creation-policy';

const STORY_STAGES: readonly StoryWorkflowStageId[] = [
  'creative_brief',
  'story_core',
  'world_building',
  'storyline',
  'plot_structure',
  'scene_planning',
  'validation',
  'script_handoff',
];
const GENERATIVE_STAGES = new Set<StoryWorkflowStageId>(STORY_STAGES.slice(0, 6));
const ACTIVE_CHILD_STATUSES = new Set(['prepared', 'running']);
const TERMINAL_RUN_STATUSES = new Set(['blocked', 'cancelled', 'completed', 'failed']);

type CandidateWorkspace = Awaited<ReturnType<CreativeBriefAgentService['getWorkspace']>>;
type StoryCoreWorkspace = Awaited<ReturnType<StoryAgentService['getWorkspace']>>;
type StoryStageWorkspace = Awaited<ReturnType<StoryStageAgentService['getWorkspace']>>;
type PlotStageWorkspace = Awaited<ReturnType<StoryPlotStageAgentService['getWorkspace']>>;
type AnyCandidateWorkspace =
  CandidateWorkspace | PlotStageWorkspace | StoryCoreWorkspace | StoryStageWorkspace;

export class AutonomousStoryCreationService {
  readonly #controllers = new Map<string, AbortController>();
  readonly #resumeLocks = new Map<string, Promise<AutonomousStoryCreationExecution>>();
  readonly #tasks = new Map<string, Promise<void>>();
  readonly #now: () => string;
  readonly #pause: (milliseconds: number, signal: AbortSignal) => Promise<void>;

  public constructor(
    private readonly options: {
      readonly creativeBriefs: Pick<CreativeBriefAgentService, 'adopt' | 'cancel' | 'getWorkspace'>;
      readonly currentStages: Pick<CurrentStoryStageAgentService, 'start'>;
      readonly finalization: Pick<
        StoryFinalizationService,
        'createHandoff' | 'getWorkspace' | 'repairSceneEventParticipants' | 'runValidation'
      >;
      readonly logger: Logger;
      readonly plotStages: Pick<StoryPlotStageAgentService, 'adopt' | 'cancel' | 'getWorkspace'>;
      readonly projectScopes: ProjectScopeResolver;
      readonly storyCore: Pick<StoryAgentService, 'adopt' | 'cancel' | 'getWorkspace'>;
      readonly storyStages: Pick<StoryStageAgentService, 'adopt' | 'cancel' | 'getWorkspace'>;
      readonly workflows: Pick<
        StoryWorkflowService,
        'activate' | 'completeAutomated' | 'get' | 'refreshAutomatedLineage'
      >;
      readonly now?: (() => string) | undefined;
      readonly pause?: ((milliseconds: number, signal: AbortSignal) => Promise<void>) | undefined;
    },
  ) {
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#pause = options.pause ?? abortablePause;
  }

  public async start(
    input: NarrativeStartAutonomousStoryCreationRequest['payload'],
  ): Promise<AutonomousStoryCreationRun> {
    const intentHash = createHash('sha256')
      .update(
        JSON.stringify({
          instruction: input.instruction,
          provider: input.provider,
          target: input.target,
        }),
      )
      .digest('hex');
    const proposedRunId = randomUUID();
    let execution = await this.#withRepository(input.projectId, (repository) =>
      repository.startOrReplay({
        createdAt: this.#now(),
        idempotencyKey: input.idempotencyKey,
        instruction: input.instruction,
        intentHash,
        provider: input.provider,
        runId: proposedRunId,
        target: input.target,
      }),
    );
    if (execution.run.runId === proposedRunId && input.target === 'story_core') {
      const workflow = await this.options.workflows.get(input.projectId);
      const storyCore = workflow.stages.find(({ stageId }) => stageId === 'story_core');
      if (storyCore?.readiness === 'complete') {
        await this.options.workflows.activate({
          expectedWorkflowVersion: workflow.version,
          idempotencyKey: deterministicUuid(proposedRunId, 'story-core-revision:activate'),
          projectId: input.projectId,
          stageId: 'story_core',
        });
      }
    }
    execution = await this.#resumeAndKick(execution);
    return execution.run;
  }

  public async repairFromDownstream(input: {
    readonly idempotencyKey: string;
    readonly instruction: string;
    readonly projectId: string;
    readonly provider: NarrativeStartAutonomousStoryCreationRequest['payload']['provider'];
    readonly reason: string;
    readonly remediationStageId: StoryWorkflowStageId;
  }): Promise<AutonomousStoryCreationRun> {
    if (!isGenerativeStage(input.remediationStageId)) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Downstream story repair must return to a generative story stage.',
      );
    }
    const intentHash = createHash('sha256')
      .update(
        JSON.stringify({
          instruction: input.instruction,
          provider: input.provider,
          reason: input.reason,
          remediationStageId: input.remediationStageId,
          target: 'story_handoff',
        }),
      )
      .digest('hex');
    let execution = await this.#withRepository(input.projectId, (repository) =>
      repository.startOrReplay({
        createdAt: this.#now(),
        idempotencyKey: input.idempotencyKey,
        instruction: input.instruction,
        intentHash,
        provider: input.provider,
        runId: randomUUID(),
        target: 'story_handoff',
      }),
    );
    if (
      execution.validationRepairCycle === 0 &&
      execution.run.status !== 'cancelled' &&
      execution.run.status !== 'completed' &&
      execution.run.status !== 'failed'
    ) {
      execution = await this.#withRepository(input.projectId, (repository) =>
        repository.scheduleValidationRepair({
          expectedVersion: execution.run.version,
          occurredAt: this.#now(),
          reason: clip(input.reason, 2_000),
          remediationStageId: input.remediationStageId,
          runId: execution.run.runId,
        }),
      );
    }
    execution = await this.#resumeAndKick(execution);
    return execution.run;
  }

  public async get(
    input: NarrativeGetAutonomousStoryCreationRequest['payload'],
  ): Promise<AutonomousStoryCreationRun> {
    let execution = await this.#withRepository(input.projectId, (repository) =>
      repository.getExecution(input.runId),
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
          await this.get({ projectId, runId: null });
        } catch (error) {
          if (error instanceof NarrativeError && error.code === 'NOT_FOUND') return;
          this.options.logger.warn('narrative.autonomous-story-creation-recovery-failed', {
            projectId,
          });
        }
      }),
    );
  }

  public async cancel(
    input: NarrativeCancelAutonomousStoryCreationRequest['payload'],
  ): Promise<AutonomousStoryCreationRun> {
    let execution = await this.#withRepository(input.projectId, (repository) =>
      repository.requestCancel({
        idempotencyKey: input.idempotencyKey,
        occurredAt: this.#now(),
        runId: input.runId,
      }),
    );
    const task = this.#tasks.get(input.runId);
    this.#controllers.get(input.runId)?.abort();
    await this.#cancelChild(execution).catch(() => undefined);
    if (task !== undefined) await task;
    execution = await this.#withRepository(input.projectId, (repository) =>
      repository.getExecution(input.runId),
    );
    await this.#cancelChild(execution).catch(() => undefined);
    execution = await this.#withRepository(input.projectId, (repository) => {
      const current = repository.getExecution(input.runId);
      return current.run.status === 'cancelled'
        ? current
        : repository.cancel({
            expectedVersion: current.run.version,
            occurredAt: this.#now(),
            runId: input.runId,
          });
    });
    return execution.run;
  }

  public async close(): Promise<void> {
    for (const controller of this.#controllers.values()) controller.abort();
    await Promise.allSettled(this.#tasks.values());
  }

  #kick(execution: AutonomousStoryCreationExecution): void {
    if (this.#tasks.has(execution.run.runId)) return;
    const controller = new AbortController();
    this.#controllers.set(execution.run.runId, controller);
    const task = this.#run(execution.run.projectId, execution.run.runId, controller.signal)
      .catch((error: unknown) => this.#recordUnexpectedFailure(execution, error, controller.signal))
      .finally(() => {
        this.#tasks.delete(execution.run.runId);
        this.#controllers.delete(execution.run.runId);
      });
    this.#tasks.set(execution.run.runId, task);
  }

  #resumeAndKick(
    seed: AutonomousStoryCreationExecution,
  ): Promise<AutonomousStoryCreationExecution> {
    const existing = this.#resumeLocks.get(seed.run.runId);
    if (existing !== undefined) return existing;
    const lock = (async () => {
      let current = await this.#withRepository(seed.run.projectId, (repository) =>
        repository.getExecution(seed.run.runId),
      );
      if (current.run.status !== 'queued' && current.run.status !== 'running') {
        return current;
      }
      if (!this.#tasks.has(current.run.runId)) {
        try {
          current = await this.#withRepository(seed.run.projectId, (repository) =>
            repository.markRunning({
              expectedVersion: current.run.version,
              occurredAt: this.#now(),
              resumed: current.run.status === 'running',
              runId: current.run.runId,
            }),
          );
        } catch (error) {
          if (!(error instanceof NarrativeError) || error.code !== 'CONFLICT') throw error;
          current = await this.#withRepository(seed.run.projectId, (repository) =>
            repository.getExecution(seed.run.runId),
          );
        }
        if (current.run.status === 'running') this.#kick(current);
      }
      return current;
    })().finally(() => this.#resumeLocks.delete(seed.run.runId));
    this.#resumeLocks.set(seed.run.runId, lock);
    return lock;
  }

  async #run(projectId: string, runId: string, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      let execution = await this.#withRepository(projectId, (repository) =>
        repository.getExecution(runId),
      );
      if (TERMINAL_RUN_STATUSES.has(execution.run.status)) return;
      if (execution.cancelRequested) {
        await this.#cancelChild(execution).catch(() => undefined);
        await this.#withRepository(projectId, (repository) => {
          const current = repository.getExecution(runId);
          return repository.cancel({
            expectedVersion: current.run.version,
            occurredAt: this.#now(),
            runId,
          });
        });
        return;
      }

      let workflow = await this.options.workflows.get(projectId);
      if (execution.validationRepairReason !== null) {
        const remediationStageId = execution.run.activeStageId;
        if (remediationStageId === null || !isGenerativeStage(remediationStageId)) {
          throw new NarrativeError(
            'INTERNAL_ERROR',
            'Autonomous validation repair lost its generative remediation stage.',
          );
        }
        if (workflow.activeStageId !== remediationStageId) {
          workflow = await this.options.workflows.activate({
            expectedWorkflowVersion: workflow.version,
            idempotencyKey: deterministicUuid(
              runId,
              `validation-repair:${String(execution.validationRepairCycle)}:${remediationStageId}:activate`,
            ),
            projectId,
            stageId: remediationStageId,
          });
        }
      }
      const lineageVersion = workflow.version;
      workflow = await this.options.workflows.refreshAutomatedLineage({
        expectedWorkflowVersion: workflow.version,
        idempotencyKey: deterministicUuid(runId, `lineage-refresh:${String(workflow.version)}`),
        projectId,
        reason: '同步正式资产的最新不可变版本引用，避免沿用旧版故事或剧情规划。',
      });
      if (workflow.version !== lineageVersion) continue;
      const targetStageIds = storyStagesForTarget(execution.run.target);
      const targetIsComplete = targetStageIds.every(
        (stageId) =>
          workflow.stages.find((stage) => stage.stageId === stageId)?.readiness === 'complete',
      );
      if (targetIsComplete && execution.validationRepairReason === null) {
        await this.#withRepository(projectId, (repository) => {
          const current = repository.getExecution(runId);
          return repository.complete({
            completedStageIds: targetStageIds,
            expectedVersion: current.run.version,
            occurredAt: this.#now(),
            runId,
          });
        });
        return;
      }
      const nextStage = workflow.stages.find(({ readiness }) => readiness !== 'complete');
      if (
        nextStage !== undefined &&
        STORY_STAGES.indexOf(workflow.activeStageId) > STORY_STAGES.indexOf(nextStage.stageId)
      ) {
        await this.#cancelChild(execution).catch(() => undefined);
        await this.options.workflows.activate({
          expectedWorkflowVersion: workflow.version,
          idempotencyKey: deterministicUuid(
            runId,
            `lineage-repair:${String(workflow.version)}:${nextStage.stageId}:activate`,
          ),
          projectId,
          stageId: nextStage.stageId,
        });
        continue;
      }
      const completedStageIds = workflow.stages
        .filter(({ readiness }) => readiness === 'complete')
        .map(({ stageId }) => stageId);
      const completedWorkflowRepairIsRunning =
        workflow.status === 'complete' &&
        (execution.validationRepairReason !== null || execution.run.childRunId !== null);
      const synchronizedActiveStageId =
        workflow.status === 'complete' && !completedWorkflowRepairIsRunning
          ? null
          : workflow.activeStageId;
      if (
        execution.run.activeStageId !== synchronizedActiveStageId ||
        !sameStages(execution.run.completedStageIds, completedStageIds)
      ) {
        execution = await this.#withRepository(projectId, (repository) =>
          repository.synchronizeWorkflow({
            activeStageId: synchronizedActiveStageId,
            completedStageIds,
            expectedVersion: execution.run.version,
            occurredAt: this.#now(),
            runId,
          }),
        );
      }
      if (workflow.status === 'complete' && !completedWorkflowRepairIsRunning) {
        await this.#withRepository(projectId, (repository) =>
          repository.complete({
            completedStageIds,
            expectedVersion: execution.run.version,
            occurredAt: this.#now(),
            runId,
          }),
        );
        return;
      }

      if (GENERATIVE_STAGES.has(workflow.activeStageId)) {
        await this.#driveGenerativeStage(execution, workflow, signal);
      } else if (workflow.activeStageId === 'validation') {
        await this.#driveValidation(execution, workflow, signal);
      } else {
        await this.#driveScriptHandoff(execution, workflow, signal);
      }
    }
  }

  async #driveGenerativeStage(
    execution: AutonomousStoryCreationExecution,
    workflow: StoryDevelopmentWorkflow,
    signal: AbortSignal,
  ): Promise<void> {
    const stageId = workflow.activeStageId;
    if (!isGenerativeStage(stageId)) {
      throw new NarrativeError('INTERNAL_ERROR', 'Expected a generative story stage.');
    }
    if (stageId === 'scene_planning' && execution.validationRepairReason !== null) {
      const repair = await this.options.finalization.repairSceneEventParticipants({
        idempotencyKey: deterministicUuid(
          execution.run.runId,
          `scene-event-participants:repair:${String(execution.validationRepairCycle)}`,
        ),
        projectId: execution.run.projectId,
        reason: '自动补齐场景所引用正式事件的在场人物，并重新执行故事质量门。',
      });
      if (repair.repaired) {
        execution = await this.#withRepository(execution.run.projectId, (repository) =>
          repository.completeDeterministicRepair({
            expectedVersion: repository.getExecution(execution.run.runId).run.version,
            occurredAt: this.#now(),
            runId: execution.run.runId,
            stageId,
          }),
        );
        await this.#advanceStage(
          execution.run.runId,
          await this.options.workflows.get(execution.run.projectId),
          signal,
        );
        return;
      }
    }
    const workspace = await this.#getWorkspace(execution.run.projectId, stageId);
    const childRunId = execution.run.childRunId;
    const candidate =
      workspace.latestCandidate?.runId === childRunId
        ? workspace.latestCandidate
        : (workspace.candidateHistory
            .map((entry) => entry.candidate)
            .find((historyCandidate) => historyCandidate.runId === childRunId) ?? null);
    if (childRunId !== null && candidate?.runId === childRunId) {
      if (
        candidate.status === 'pending' &&
        (workspace.latestCandidate?.candidateId !== candidate.candidateId ||
          workspace.reviewReadiness.state === 'actionable')
      ) {
        try {
          await this.#adoptCandidate(
            execution.run.projectId,
            execution.run.runId,
            stageId,
            candidate.candidateId,
            signal,
          );
        } catch (error) {
          if (
            !(error instanceof NarrativeError) ||
            (error.code !== 'CONFLICT' && error.code !== 'VALIDATION_ERROR')
          ) {
            throw error;
          }
          await this.#retryOrBlock(execution, stageId, error.message, signal);
        }
        return;
      }
      if (candidate.status === 'adopted') {
        try {
          await this.#advanceStage(execution.run.runId, workflow, signal);
        } catch (error) {
          if (!(error instanceof NarrativeError) || error.code !== 'VALIDATION_ERROR') throw error;
          const refreshed = await this.options.workflows.get(execution.run.projectId);
          const repair = currentHardRequirementMessages(refreshed).join('；');
          await this.#retryOrBlock(
            execution,
            stageId,
            repair.length > 0 ? repair : error.message,
            signal,
          );
        }
        return;
      }
      if (candidate.status === 'pending' && workspace.reviewReadiness.state === 'stale') {
        await this.#retryOrBlock(execution, stageId, '候选基于旧版本，请重建当前阶段。', signal);
        return;
      }
    }

    if (
      childRunId !== null &&
      workspace.activeRun?.runId === childRunId &&
      ACTIVE_CHILD_STATUSES.has(workspace.activeRun.status)
    ) {
      await this.#pause(300, signal);
      return;
    }
    if (childRunId !== null) {
      await this.#retryOrBlock(
        execution,
        stageId,
        workspace.activeRun?.errorCode ?? '子任务未产生可采用候选。',
        signal,
      );
      return;
    }
    await this.#startChild(execution, stageId, execution.validationRepairReason, signal);
  }

  async #retryOrBlock(
    execution: AutonomousStoryCreationExecution,
    stageId: StoryWorkflowStageId,
    reason: string,
    signal: AbortSignal,
  ): Promise<void> {
    execution = await this.#assertActive(execution.run.projectId, execution.run.runId, signal);
    const blockWithoutRetry = shouldBlockWithoutRetry(reason);
    if (blockWithoutRetry || execution.run.stageAttempt >= 3) {
      const blockCode = terminalStageBlockCode(reason);
      await this.#withRepository(execution.run.projectId, (repository) =>
        repository.block({
          code: blockCode,
          expectedVersion: repository.getExecution(execution.run.runId).run.version,
          message: clip(
            blockWithoutRetry
              ? `“${stageLabel(stageId)}”执行未完成：${reason}`
              : blockCode === 'STAGE_RETRY_LIMIT_REACHED'
                ? `“${stageLabel(stageId)}”连续三次未通过门禁：${reason}`
                : `“${stageLabel(stageId)}”连续三次执行失败：${reason}`,
            500,
          ),
          occurredAt: this.#now(),
          remediationStageId: stageId,
          runId: execution.run.runId,
        }),
      );
      return;
    }
    const current = await this.#withRepository(execution.run.projectId, (repository) =>
      repository.getExecution(execution.run.runId),
    );
    await this.#startChild(current, stageId, reason, signal);
  }

  async #startChild(
    execution: AutonomousStoryCreationExecution,
    stageId: StoryWorkflowStageId,
    repairReason: string | null,
    signal: AbortSignal,
  ): Promise<void> {
    execution = await this.#assertActive(execution.run.projectId, execution.run.runId, signal);
    const attempt = execution.run.stageAttempt + 1;
    const instruction = buildAutonomousStageInstruction(
      execution.instruction,
      stageId,
      repairReason,
    );
    const started = await this.options.currentStages.start({
      idempotencyKey: deterministicUuid(
        execution.run.runId,
        `${stageId}:repair:${String(execution.validationRepairCycle)}:start:${String(attempt)}`,
      ),
      instruction,
      projectId: execution.run.projectId,
      provider: execution.provider,
    });
    const workspace = await this.#getWorkspace(execution.run.projectId, stageId);
    const childRunId =
      started.runId ?? workspace.activeRun?.runId ?? workspace.latestCandidate?.runId ?? null;
    if (childRunId === null) {
      throw new NarrativeError('INTERNAL_ERROR', 'Story stage did not expose its child run.');
    }
    try {
      await this.#assertActive(execution.run.projectId, execution.run.runId, signal);
    } catch (error) {
      await this.#cancelStageChild(execution.run.projectId, stageId, childRunId).catch(
        () => undefined,
      );
      throw error;
    }
    await this.#withRepository(execution.run.projectId, (repository) => {
      const current = repository.getExecution(execution.run.runId);
      return repository.attachChildRun({
        childRunId,
        expectedVersion: current.run.version,
        occurredAt: this.#now(),
        runId: execution.run.runId,
        stageId,
      });
    });
    try {
      await this.#assertActive(execution.run.projectId, execution.run.runId, signal);
    } catch (error) {
      await this.#cancelStageChild(execution.run.projectId, stageId, childRunId).catch(
        () => undefined,
      );
      throw error;
    }
  }

  async #adoptCandidate(
    projectId: string,
    runId: string,
    stageId: StoryWorkflowStageId,
    candidateId: string,
    signal: AbortSignal,
  ): Promise<void> {
    await this.#assertActive(projectId, runId, signal);
    const input = {
      candidateId,
      idempotencyKey: deterministicUuid(runId, `${stageId}:adopt:${candidateId}`),
      projectId,
    };
    if (stageId === 'creative_brief') {
      await this.options.creativeBriefs.adopt(input);
      await this.#assertActive(projectId, runId, signal);
      return;
    }
    if (stageId === 'story_core') {
      await this.options.storyCore.adopt(input);
      await this.#assertActive(projectId, runId, signal);
      return;
    }
    if (stageId === 'world_building' || stageId === 'storyline') {
      await this.options.storyStages.adopt({ ...input, stageId });
      await this.#assertActive(projectId, runId, signal);
      return;
    }
    if (stageId === 'plot_structure' || stageId === 'scene_planning') {
      await this.options.plotStages.adopt({ ...input, stageId });
      await this.#assertActive(projectId, runId, signal);
      return;
    }
    throw new NarrativeError('INTERNAL_ERROR', 'Cannot adopt a finalization stage candidate.');
  }

  async #advanceStage(
    runId: string,
    workflow: StoryDevelopmentWorkflow,
    signal: AbortSignal,
  ): Promise<void> {
    const currentWorkflow = await this.options.workflows.get(workflow.projectId);
    if (currentWorkflow.activeStageId !== workflow.activeStageId) {
      throw new NarrativeError('CONFLICT', 'Story workflow stage changed before completion.');
    }
    const stageId = currentWorkflow.activeStageId;
    const execution = await this.#assertActive(currentWorkflow.projectId, runId, signal);
    const stage = currentWorkflow.stages.find((candidate) => candidate.stageId === stageId);
    const completed =
      stage?.readiness === 'complete'
        ? currentWorkflow
        : await this.options.workflows.completeAutomated({
            expectedWorkflowVersion: currentWorkflow.version,
            idempotencyKey: deterministicUuid(
              runId,
              `${stageId}:repair:${String(execution.validationRepairCycle)}:complete:${String(currentWorkflow.version)}`,
            ),
            projectId: currentWorkflow.projectId,
            reason: '用户已一次授权 AI 自动采用；候选已写入正式版本并通过当前硬门禁。',
            stageId,
          });
    const currentIndex = STORY_STAGES.indexOf(stageId);
    if (stageId === storyStagesForTarget(execution.run.target).at(-1)) return;
    const nextStageId = STORY_STAGES[currentIndex + 1];
    if (nextStageId === undefined) {
      await this.#assertActive(currentWorkflow.projectId, runId, signal);
      return;
    }
    await this.#assertActive(currentWorkflow.projectId, runId, signal);
    await this.options.workflows.activate({
      expectedWorkflowVersion: completed.version,
      idempotencyKey: deterministicUuid(
        runId,
        `${nextStageId}:repair:${String(execution.validationRepairCycle)}:activate:${String(completed.version)}`,
      ),
      projectId: currentWorkflow.projectId,
      stageId: nextStageId,
    });
    await this.#assertActive(currentWorkflow.projectId, runId, signal);
  }

  async #driveValidation(
    execution: AutonomousStoryCreationExecution,
    workflow: StoryDevelopmentWorkflow,
    signal: AbortSignal,
  ): Promise<void> {
    execution = await this.#assertActive(execution.run.projectId, execution.run.runId, signal);
    const workspace = await this.options.finalization.getWorkspace(execution.run.projectId);
    const report =
      workspace.reportIsCurrent && workspace.currentReport !== null
        ? workspace.currentReport
        : await this.options.finalization.runValidation({
            expectedCurrentValidationReportVersionId:
              workspace.currentReport?.validationReportVersionId ?? null,
            expectedPlotPlanVersionId: requireCurrentWorkflowRef(workflow, 'plot_plan_version'),
            expectedStoryBaselineId: requireCurrentWorkflowRef(workflow, 'story_baseline'),
            idempotencyKey: deterministicUuid(
              execution.run.runId,
              `validation:repair:${String(execution.validationRepairCycle)}:run:${String(workflow.version)}`,
            ),
            projectId: execution.run.projectId,
            reason: '一条龙流程进入正式剧本前执行确定性故事与连续性门禁。',
          });
    await this.#assertActive(execution.run.projectId, execution.run.runId, signal);
    if (report.status === 'blocked') {
      const hard = report.findings.filter(({ severity }) => severity === 'hard');
      const remediationStageId = earliestGenerativeRemediationStage(hard);
      const repairDetails = hard
        .map(
          ({ message, remediation }) =>
            `${message}${remediation.instruction.trim().length > 0 ? ` 修复要求：${remediation.instruction}` : ''}`,
        )
        .join('；');
      const repairReason = clip(
        repairDetails.length > 0 ? repairDetails : '故事校验未通过，但没有返回可自动修复的硬诊断。',
        2_000,
      );
      if (
        remediationStageId !== null &&
        execution.validationRepairCycle < MAX_AUTONOMOUS_VALIDATION_REPAIR_CYCLES
      ) {
        await this.#withRepository(execution.run.projectId, (repository) => {
          const current = repository.getExecution(execution.run.runId);
          return repository.scheduleValidationRepair({
            expectedVersion: current.run.version,
            occurredAt: this.#now(),
            reason: repairReason,
            remediationStageId,
            runId: execution.run.runId,
          });
        });
        return;
      }
      await this.#withRepository(execution.run.projectId, (repository) => {
        const current = repository.getExecution(execution.run.runId);
        return repository.block({
          code:
            remediationStageId !== null
              ? 'VALIDATION_REPAIR_LIMIT_REACHED'
              : (hard[0]?.code ?? 'STORY_VALIDATION_BLOCKED'),
          expectedVersion: current.run.version,
          message: clip(
            remediationStageId !== null
              ? `AI 已自动修复 ${String(MAX_AUTONOMOUS_VALIDATION_REPAIR_CYCLES)} 轮，但校验仍未通过：${repairReason}`
              : repairReason,
            500,
          ),
          occurredAt: this.#now(),
          remediationStageId,
          runId: execution.run.runId,
        });
      });
      return;
    }
    await this.#advanceStage(execution.run.runId, workflow, signal);
  }

  async #driveScriptHandoff(
    execution: AutonomousStoryCreationExecution,
    workflow: StoryDevelopmentWorkflow,
    signal: AbortSignal,
  ): Promise<void> {
    await this.#assertActive(execution.run.projectId, execution.run.runId, signal);
    const workspace = await this.options.finalization.getWorkspace(execution.run.projectId);
    if (!workspace.handoffIsCurrent || workspace.currentHandoff === null) {
      await this.options.finalization.createHandoff({
        expectedCurrentScriptHandoffVersionId:
          workspace.currentHandoff?.scriptHandoffVersionId ?? null,
        expectedPlotPlanVersionId: requireCurrentWorkflowRef(workflow, 'plot_plan_version'),
        expectedStoryBaselineId: requireCurrentWorkflowRef(workflow, 'story_baseline'),
        idempotencyKey: deterministicUuid(
          execution.run.runId,
          `script_handoff:repair:${String(execution.validationRepairCycle)}:create:${String(workflow.version)}`,
        ),
        projectId: execution.run.projectId,
        reason: '用户已授权一条龙创作，锁定通过检查的故事与剧情规划供剧本生成使用。',
        validationReportVersionId: requireCurrentWorkflowRef(workflow, 'validation_report_version'),
      });
      await this.#assertActive(execution.run.projectId, execution.run.runId, signal);
    }
    await this.#advanceStage(execution.run.runId, workflow, signal);
  }

  #getWorkspace(projectId: string, stageId: StoryWorkflowStageId): Promise<AnyCandidateWorkspace> {
    if (stageId === 'creative_brief') return this.options.creativeBriefs.getWorkspace(projectId);
    if (stageId === 'story_core') return this.options.storyCore.getWorkspace(projectId);
    if (stageId === 'world_building' || stageId === 'storyline') {
      return this.options.storyStages.getWorkspace(projectId, stageId);
    }
    if (stageId === 'plot_structure' || stageId === 'scene_planning') {
      return this.options.plotStages.getWorkspace(projectId, stageId);
    }
    throw new NarrativeError('INTERNAL_ERROR', 'Finalization stages do not have candidates.');
  }

  async #cancelChild(execution: AutonomousStoryCreationExecution): Promise<void> {
    const stageId = execution.run.activeStageId;
    const childRunId = execution.run.childRunId;
    if (stageId === null || childRunId === null || !isGenerativeStage(stageId)) return;
    await this.#cancelStageChild(execution.run.projectId, stageId, childRunId);
  }

  async #cancelStageChild(
    projectId: string,
    stageId: StoryWorkflowStageId,
    childRunId: string,
  ): Promise<void> {
    if (!isGenerativeStage(stageId)) return;
    const workspace = await this.#getWorkspace(projectId, stageId);
    if (
      workspace.activeRun?.runId !== childRunId ||
      !ACTIVE_CHILD_STATUSES.has(workspace.activeRun.status)
    ) {
      return;
    }
    const input = { projectId, runId: childRunId };
    if (stageId === 'creative_brief') {
      await this.options.creativeBriefs.cancel(input);
    } else if (stageId === 'story_core') {
      await this.options.storyCore.cancel(input);
    } else if (stageId === 'world_building' || stageId === 'storyline') {
      await this.options.storyStages.cancel({ ...input, stageId });
    } else {
      await this.options.plotStages.cancel({ ...input, stageId });
    }
  }

  async #assertActive(
    projectId: string,
    runId: string,
    signal: AbortSignal,
  ): Promise<AutonomousStoryCreationExecution> {
    if (signal.aborted) throw new AutonomousCreationStoppedError();
    const execution = await this.#withRepository(projectId, (repository) =>
      repository.getExecution(runId),
    );
    if (
      signal.aborted ||
      execution.cancelRequested ||
      TERMINAL_RUN_STATUSES.has(execution.run.status)
    ) {
      throw new AutonomousCreationStoppedError();
    }
    return execution;
  }

  async #recordUnexpectedFailure(
    seed: AutonomousStoryCreationExecution,
    error: unknown,
    signal: AbortSignal,
  ): Promise<void> {
    if (signal.aborted || error instanceof AutonomousCreationStoppedError) return;
    const code = error instanceof NarrativeError ? error.code : 'AUTONOMOUS_CREATION_FAILED';
    const message = clip(
      error instanceof Error ? error.message : 'Autonomous creation failed.',
      500,
    );
    await this.#withRepository(seed.run.projectId, (repository) => {
      const current = repository.getExecution(seed.run.runId);
      if (TERMINAL_RUN_STATUSES.has(current.run.status)) return current;
      return repository.fail({
        code,
        expectedVersion: current.run.version,
        message,
        occurredAt: this.#now(),
        runId: seed.run.runId,
      });
    }).catch(() => undefined);
    this.options.logger.error('narrative.autonomous-story-creation-failed', {
      code,
      projectId: seed.run.projectId,
      runId: seed.run.runId,
    });
  }

  async #withRepository<T>(
    projectId: string,
    action: (repository: SqliteAutonomousStoryCreationRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteAutonomousStoryCreationRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

class AutonomousCreationStoppedError extends Error {
  public constructor() {
    super('Autonomous story creation stopped.');
    this.name = 'AutonomousCreationStoppedError';
  }
}

function isGenerativeStage(
  stageId: StoryWorkflowStageId,
): stageId is
  | 'creative_brief'
  | 'plot_structure'
  | 'scene_planning'
  | 'story_core'
  | 'storyline'
  | 'world_building' {
  return GENERATIVE_STAGES.has(stageId);
}

function sameStages(
  left: readonly StoryWorkflowStageId[],
  right: readonly StoryWorkflowStageId[],
): boolean {
  return left.length === right.length && left.every((stageId, index) => stageId === right[index]);
}

function storyStagesForTarget(
  target: AutonomousStoryCreationRun['target'],
): readonly StoryWorkflowStageId[] {
  return target === 'story_core' ? STORY_STAGES.slice(0, 2) : STORY_STAGES;
}

function currentHardRequirementMessages(workflow: StoryDevelopmentWorkflow): readonly string[] {
  return (
    workflow.stages
      .find(({ stageId }) => stageId === workflow.activeStageId)
      ?.requirements.filter(({ kind, satisfied }) => kind === 'hard' && !satisfied)
      .map(({ message }) => message) ?? []
  );
}

function earliestGenerativeRemediationStage(
  findings: readonly StoryValidationFinding[],
): StoryWorkflowStageId | null {
  return (
    findings
      .map(({ remediation }) => remediation.stageId)
      .filter(isGenerativeStage)
      .toSorted((left, right) => STORY_STAGES.indexOf(left) - STORY_STAGES.indexOf(right))[0] ??
    null
  );
}

export function requireCurrentWorkflowRef(
  workflow: StoryDevelopmentWorkflow,
  kind: 'plot_plan_version' | 'story_baseline' | 'validation_report_version',
): string {
  for (const stage of workflow.stages.toReversed()) {
    if (stage.readiness !== 'complete') continue;
    const ref = stage.completion?.output.refs.find((candidate) => candidate.kind === kind);
    if (ref !== undefined) return ref.refId;
  }
  throw new NarrativeError('VALIDATION_ERROR', `Story workflow is missing ${kind}.`);
}

function deterministicUuid(namespace: string, value: string): string {
  const hash = createHash('sha256').update(`${namespace}:${value}`).digest('hex').slice(0, 32);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20)}`;
}

export function buildAutonomousStageInstruction(
  original: string,
  stageId: StoryWorkflowStageId,
  repairReason: string | null,
): string {
  const repair =
    repairReason === null
      ? ''
      : ` 上一版未通过门禁：${repairReason} ${stageRepairDirective(stageId, repairReason)}`;
  const storyCoreQualityGate =
    stageId === 'story_core'
      ? ' 提交前逐条审计原始要求：用户禁止的机制不得改名、弱化或换中间人后重新引入；一句话故事必须写出可见的期限或迫近压力、阻力与失败代价；产权、租约、资金来源、支付对象和行动权限在 premise、opposition、stakes、storyEngine 与 endingDirection 中必须一致，不能一处写分付房租、另一处改成另寄个人工资；用户要求交代产权、租约、支付对象或行动权限时，必须在故事正文逐项给出确定答案，不能只复述问题；期限必须兑现为可验证的外部后果；结局代价必须包含不可撤销的外部或关系损失，而且必须由人物选择和对手主动回应直接造成；不能把挂断、拉黑、一次拒绝或失去联系方式夸大为永久结果，原始要求禁止时不得用“永远、永久、最后、唯一”修饰联系、和解、机会、通道或弟弟下落；也不能只写心理醒悟、开放式出发或未来可能面对；故事引擎必须能在项目总时长内拍完，避免超量调查地点和线索。'
      : '';
  return clip(
    `这是用户已授权的一条龙创作。完成“${stageLabel(stageId)}”的唯一完整候选并覆盖当前硬门禁；不要提问，不要只给建议。${storyCoreQualityGate}${repair} 原始要求：${original}`,
    4_000,
  );
}

function stageRepairDirective(stageId: StoryWorkflowStageId, repairReason: string): string {
  if (stageId === 'story_core' && repairReason.includes('STORY_CORE_SPATIAL_CONSTRAINT_FAILED')) {
    return '上一版让人物离开了用户限定空间。所有调查、对质与结局都必须留在用户指定地点内，不得赶往地址、房东处、楼梯间或其他新地点。';
  }
  if (stageId === 'story_core' && repairReason.includes('STORY_CORE_CAUSALITY_CONSTRAINT_FAILED')) {
    return '上一版用碰巧搬走、刚好错过或突然失踪制造结局。删除时机巧合，让不可逆代价由主角的选择与对手的主动行动直接造成。';
  }
  if (stageId === 'story_core' && repairReason.includes('STORY_CORE_FINANCIAL_CONSTRAINT_FAILED')) {
    return '上一版重新引入了用户禁止的隐藏资金。删除遗产、托付现金、秘密积蓄、意外之财和任何换名后的金钱救场。';
  }
  if (stageId === 'story_core' && repairReason.includes('STORY_CORE_LOGIC_CONSTRAINT_FAILED')) {
    return '上一版没有同时锁定权利链、期限兑现和不可逆因果。正文必须明确房屋归属、租约约定、房租应付对象及分付权限；把两天期限落实为具体外部后果；让主角的当场选择与对手的主动回应直接造成新的外部损失。不得再用挂断、拒绝、拉黑、失去地址或联系通道冒充永久结局。';
  }
  if (stageId === 'story_core' && repairReason.includes('STORY_CORE_AUTHORITY_CONSTRAINT_FAILED')) {
    return '上一版没有完整回答权利链。请在故事核心正文明确写出房屋归谁、租约如何约定房租收款人、老周是否有分付权限；若无权，必须明确写成未经授权且构成违约。不得只在 rationale 中解释。';
  }
  if (stageId === 'story_core' && repairReason.includes('STORY_CORE_DEADLINE_CONSTRAINT_FAILED')) {
    return '上一版只有两天倒计时，没有兑现可验证外部后果。请明确写出两天到期时具体哪项债务、合同、收入或居住状态发生违约、逾期、解除或损失，并让终局动作实际触发它。';
  }
  if (
    stageId === 'story_core' &&
    repairReason.includes('STORY_CORE_PERMANENCE_CONSTRAINT_FAILED')
  ) {
    return '上一版仍把联系方式变化冒充永久结局。删除所有用“永远、永久、最后、唯一”修饰联系、和解、机会、通道或弟弟下落的表述；弟弟拒绝联系只能是当下关系结果。终局只把租约解除、交还钥匙、失去稳定租客和期限届满后的债务违约作为不可逆外部损失。';
  }
  if (stageId === 'story_core' && repairReason.includes('STORY_CORE_RESOURCE_CONSTRAINT_FAILED')) {
    return '上一版的资金来源互相矛盾。钩子和违约事实必须始终是“老周把本应支付给小禾的部分房租转给小树”；删除“老周用自己的工资、收入或积蓄另行寄钱”的替代解释，否则就不存在少交房租和租约违约。逐字段统一 premise、opposition、stakes、storyEngine 与 endingDirection。';
  }
  if (repairReason.includes('MODEL_OUTPUT_SCHEMA_INVALID')) {
    return '严格按输出工具字段类型提交完整对象；数组必须直接提交为数组，不能序列化成 JSON 字符串。';
  }
  if (repairReason.includes('MODEL_OUTPUT_ONTOLOGY_INVALID') && stageId === 'storyline') {
    return [
      '逐事件核对 title、objective、trigger、action、turn、outcome 中出现的每个正式人物名和别名，',
      '把每个人都加入该事件 participants，并为其选择准确角色；不得只写在正文里而漏掉结构化参与者。',
      '同时核对地点、直接前因、状态变化以及所有本体引用后再一次性提交完整候选。',
    ].join('');
  }
  if (repairReason.includes('MODEL_OUTPUT_ONTOLOGY_INVALID') && stageId === 'world_building') {
    return '逐条核对实体类型、关系定义、关系两端类型与事实时间范围，确保每个本体引用都存在且类型匹配后再提交。';
  }
  if (
    stageId === 'plot_structure' &&
    repairReason.includes('Scene Contract can belong to only one Episode Contract')
  ) {
    return '逐集展开 sceneContractIds 并跨集去重：同一个 sceneContractId 必须且只能归属一个 Episode Contract；需要覆盖多集时为每集创建不同的 Scene Contract，绝不能复制同一 ID。';
  }
  return '根据当前阶段硬门逐项核对后直接修正。';
}

function stageLabel(stageId: StoryWorkflowStageId): string {
  return {
    creative_brief: '创作设定',
    plot_structure: '剧情结构',
    scene_planning: '场景规划',
    script_handoff: '剧本交接',
    storyline: '故事线',
    story_core: '故事核心',
    validation: '一致性检查',
    world_building: '人物与世界',
  }[stageId];
}

function clip(value: string, maxLength: number): string {
  const trimmed = value.trim();
  return trimmed.length <= maxLength ? trimmed : trimmed.slice(0, maxLength);
}

function terminalStageBlockCode(reason: string): string {
  const normalized = reason.trim();
  return /^[A-Z][A-Z0-9_]{2,79}$/u.test(normalized) ? normalized : 'STAGE_RETRY_LIMIT_REACHED';
}

function shouldBlockWithoutRetry(reason: string): boolean {
  return ['AGENT_RUNTIME_TIMEOUT', 'AI_CREDIT_EXHAUSTED'].includes(reason.trim());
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
