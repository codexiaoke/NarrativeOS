import { createHash, randomUUID } from 'node:crypto';

import type {
  AutonomousProjectCreationRun,
  AutonomousProjectCreationStageId,
  ProjectCancelAutonomousCreationRequest,
  ProjectGetAutonomousCreationRequest,
  ProjectResumeAutonomousCreationRequest,
  ProjectStartAutonomousCreationRequest,
  ScreenplayAgentWorkspace,
  StructuredScriptVersion,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { StructuredScriptService } from '../narrative/application/structured-script-service';
import type { ProjectScopeResolver } from '../narrative/application/ports';
import { NarrativeError } from '../narrative/domain/narrative';
import type { AutonomousStoryCreationService } from '../narrative/autonomous-creation/autonomous-story-creation-service';
import type { ScreenplayAgentService } from '../narrative/screenplay-agent/screenplay-agent-service';
import type { AutonomousSceneCreationService } from '../production/autonomous-creation/autonomous-scene-creation-service';
import type { StoryboardPanelsService } from '../production/storyboard/application/storyboard-panels-service';
import type { AutonomousProductionFoundation } from './autonomous-production-foundation-service';
import {
  SqliteAutonomousProjectCreationRepository,
  type AutonomousProjectCreationExecution,
  type AutonomousProjectCreationItem,
} from './sqlite-autonomous-project-creation-repository';

const TERMINAL_STATUSES = new Set(['cancelled', 'completed', 'failed']);
const ACTIVE_STATUSES = new Set(['queued', 'running']);
const ACTIVE_CHILD_POLL_INTERVAL_MILLISECONDS = 2_000;

export class AutonomousProjectCreationService {
  readonly #controllers = new Map<string, AbortController>();
  readonly #resumeLocks = new Map<string, Promise<AutonomousProjectCreationExecution>>();
  readonly #tasks = new Map<string, Promise<void>>();
  readonly #now: () => string;
  readonly #pause: (milliseconds: number, signal: AbortSignal) => Promise<void>;

  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly productionFoundation: AutonomousProductionFoundation;
      readonly projectScopes: ProjectScopeResolver;
      readonly scenes: Pick<AutonomousSceneCreationService, 'cancel' | 'get' | 'start'>;
      readonly screenplays: Pick<
        ScreenplayAgentService,
        | 'adopt'
        | 'cancelGenerationBatch'
        | 'getWorkspace'
        | 'retryGenerationEntry'
        | 'startGenerationBatch'
      >;
      readonly scripts: Pick<StructuredScriptService, 'get'>;
      readonly stories: Pick<
        AutonomousStoryCreationService,
        'cancel' | 'get' | 'repairFromDownstream' | 'start'
      >;
      readonly storyboards: Pick<StoryboardPanelsService, 'getWorkspace'>;
      readonly now?: (() => string) | undefined;
      readonly pause?: ((milliseconds: number, signal: AbortSignal) => Promise<void>) | undefined;
    },
  ) {
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#pause = options.pause ?? abortablePause;
  }

  public async start(
    input: ProjectStartAutonomousCreationRequest['payload'],
  ): Promise<AutonomousProjectCreationRun> {
    const intentHash = createHash('sha256')
      .update(
        JSON.stringify({
          instruction: input.instruction,
          provider: input.provider,
          target: input.target,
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
        target: input.target,
      }),
    );
    execution = await this.#resumeAndKick(execution);
    return execution.run;
  }

  public async get(
    input: ProjectGetAutonomousCreationRequest['payload'],
  ): Promise<AutonomousProjectCreationRun> {
    let execution = await this.#withRepository(input.projectId, (repository) =>
      repository.getExecution(input.runId),
    );
    if (ACTIVE_STATUSES.has(execution.run.status) && !this.#tasks.has(execution.run.runId)) {
      execution = await this.#resumeAndKick(execution);
    }
    return execution.run;
  }

  public async resume(
    input: ProjectResumeAutonomousCreationRequest['payload'],
  ): Promise<AutonomousProjectCreationRun> {
    const previous = await this.#withRepository(input.projectId, (repository) =>
      repository.getExecution(input.runId),
    );
    if (previous.run.status === 'blocked') {
      // The blocked row is visible before the old drive loop finishes closing
      // its repository. Keep it blocked until that loop relinquishes ownership.
      await this.#tasks.get(input.runId);
    }
    let execution = await this.#withRepository(input.projectId, (repository) =>
      repository.resume({
        idempotencyKey: input.idempotencyKey,
        occurredAt: this.#now(),
        ...(input.provider === undefined ? {} : { provider: input.provider }),
        runId: input.runId,
      }),
    );
    execution = await this.#resumeAndKick(execution);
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
        } catch (error) {
          this.options.logger.warn('project.autonomous-creation-recovery-failed', {
            code: errorCode(error),
            projectId,
          });
        }
      }),
    );
  }

  public async cancel(
    input: ProjectCancelAutonomousCreationRequest['payload'],
  ): Promise<AutonomousProjectCreationRun> {
    let execution = await this.#withRepository(input.projectId, (repository) =>
      repository.requestCancel({
        idempotencyKey: input.idempotencyKey,
        occurredAt: this.#now(),
        runId: input.runId,
      }),
    );
    this.#controllers.get(input.runId)?.abort();
    await this.#cancelChild(execution).catch(() => undefined);
    const task = this.#tasks.get(input.runId);
    if (task !== undefined) await task;
    execution = await this.#withRepository(input.projectId, (repository) =>
      repository.getExecution(input.runId),
    );
    if (execution.run.status !== 'cancelled') {
      await this.#cancelChild(execution).catch(() => undefined);
      execution = await this.#withRepository(input.projectId, (repository) =>
        repository.cancel({
          expectedVersion: execution.run.version,
          occurredAt: this.#now(),
          runId: input.runId,
        }),
      );
    }
    return execution.run;
  }

  public async close(): Promise<void> {
    for (const controller of this.#controllers.values()) controller.abort();
    await Promise.allSettled(this.#tasks.values());
  }

  #kick(execution: AutonomousProjectCreationExecution): void {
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
    seed: AutonomousProjectCreationExecution,
  ): Promise<AutonomousProjectCreationExecution> {
    const existing = this.#resumeLocks.get(seed.run.runId);
    if (existing !== undefined) return existing;
    const lock = (async () => {
      let current = await this.#withRepository(seed.run.projectId, (repository) =>
        repository.getExecution(seed.run.runId),
      );
      if (!ACTIVE_STATUSES.has(current.run.status)) return current;
      if (current.cancelRequested) {
        await this.#cancelChild(current).catch(() => undefined);
        return this.#withRepository(seed.run.projectId, (repository) => {
          const latest = repository.getExecution(seed.run.runId);
          return repository.cancel({
            expectedVersion: latest.run.version,
            occurredAt: this.#now(),
            runId: latest.run.runId,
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
            }),
          );
        } catch (error) {
          if (errorCode(error) !== 'CONFLICT') throw error;
          current = await this.#withRepository(seed.run.projectId, (repository) =>
            repository.getExecution(seed.run.runId),
          );
        }
        if (current.run.status === 'running' && !current.cancelRequested) this.#kick(current);
      }
      return current;
    })().finally(() => this.#resumeLocks.delete(seed.run.runId));
    this.#resumeLocks.set(seed.run.runId, lock);
    return lock;
  }

  async #run(projectId: string, runId: string, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const execution = await this.#withRepository(projectId, (repository) =>
        repository.getExecution(runId),
      );
      if (execution.run.status !== 'running') return;
      if (execution.cancelRequested) {
        await this.#cancelChild(execution).catch(() => undefined);
        await this.#withRepository(projectId, (repository) =>
          repository.cancel({
            expectedVersion: execution.run.version,
            occurredAt: this.#now(),
            runId,
          }),
        );
        return;
      }
      const stageId = requireStage(execution.run.activeStageId);
      if (stageId === 'story') await this.#driveStory(execution, signal);
      else if (stageId === 'screenplays') await this.#driveScreenplays(execution, signal);
      else await this.#driveStoryboards(execution, signal);
    }
  }

  async #driveStory(
    execution: AutonomousProjectCreationExecution,
    signal: AbortSignal,
  ): Promise<void> {
    if (execution.run.activeChild === null) {
      execution = await this.#assertActive(execution, signal);
      try {
        const child = await this.options.stories.start({
          idempotencyKey: deterministicUuid(
            execution.run.runId,
            `story:resume:${String(execution.run.resumeCount)}:start`,
          ),
          instruction: buildAutonomousProjectStoryInstruction(execution.instruction),
          projectId: execution.run.projectId,
          provider: execution.provider,
          target: 'story_handoff',
        });
        execution = await this.#assertActive(execution, signal);
        await this.#withRepository(execution.run.projectId, (repository) =>
          repository.attachChild({
            child: { kind: 'story', runId: child.runId },
            expectedVersion: execution.run.version,
            occurredAt: this.#now(),
            runId: execution.run.runId,
            stageId: 'story',
          }),
        );
      } catch (error) {
        await this.#handleExpectedBlock(execution, 'story', error, signal);
      }
      return;
    }
    if (execution.run.activeChild.kind !== 'story') {
      throw new NarrativeError('INTERNAL_ERROR', 'Story stage retained another child type.');
    }
    const child = await this.options.stories.get({
      projectId: execution.run.projectId,
      runId: execution.run.activeChild.runId,
    });
    if (child.status === 'completed') {
      await this.#completeStage(execution, 'story', signal);
      return;
    }
    if (child.status === 'queued' || child.status === 'running') {
      await this.#pause(ACTIVE_CHILD_POLL_INTERVAL_MILLISECONDS, signal);
      return;
    }
    const detail = child.blocked ??
      child.failure ?? {
        code: `STORY_CHILD_${child.status.toUpperCase()}`,
        message: '故事自动创作未完成。',
      };
    await this.#block(execution, 'story', detail.code, detail.message, null, null, signal);
  }

  async #driveScreenplays(
    execution: AutonomousProjectCreationExecution,
    signal: AbortSignal,
  ): Promise<void> {
    let workspace: ScreenplayAgentWorkspace;
    try {
      workspace = await this.options.screenplays.getWorkspace(execution.run.projectId);
    } catch (error) {
      await this.#handleExpectedBlock(execution, 'screenplays', error, signal);
      return;
    }
    const episodeItems = execution.items.filter((item) => item.kind === 'episode');
    if (episodeItems.length === 0) {
      const planned = workspace.episodes
        .filter((episode) => episode.state !== 'unplanned' && episode.sceneContractIds.length > 0)
        .sort((left, right) => left.episodeNumber - right.episodeNumber);
      if (planned.length === 0) {
        await this.#block(
          execution,
          'screenplays',
          'NO_PLANNED_EPISODES',
          '故事已经定稿，但没有可生成剧本的分集与场景计划。',
          null,
          null,
          signal,
        );
        return;
      }
      execution = await this.#assertActive(execution, signal);
      await this.#withRepository(execution.run.projectId, (repository) =>
        repository.freezeEpisodeManifest({
          episodes: planned.map((episode, order) => ({
            episodeContractId: episode.episodeContractId,
            order,
            structuredScriptVersionId: episode.structuredScriptVersionId,
          })),
          expectedVersion: execution.run.version,
          occurredAt: this.#now(),
          runId: execution.run.runId,
        }),
      );
      return;
    }
    const currentByEpisode = new Map(
      workspace.episodes.map((episode) => [episode.episodeContractId, episode] as const),
    );
    const newlyFormal = episodeItems.find((item) => {
      const current = currentByEpisode.get(item.episodeContractId);
      return item.status !== 'completed' && current?.structuredScriptVersionId !== null;
    });
    if (newlyFormal !== undefined) {
      const structuredScriptVersionId = currentByEpisode.get(
        newlyFormal.episodeContractId,
      )?.structuredScriptVersionId;
      if (structuredScriptVersionId === null || structuredScriptVersionId === undefined) return;
      execution = await this.#assertActive(execution, signal);
      await this.#withRepository(execution.run.projectId, (repository) =>
        repository.completeItem({
          expectedVersion: execution.run.version,
          itemId: newlyFormal.itemId,
          kind: 'episode',
          occurredAt: this.#now(),
          runId: execution.run.runId,
          structuredScriptVersionId,
        }),
      );
      return;
    }
    if (episodeItems.every((item) => item.status === 'completed')) {
      await this.#completeStage(execution, 'screenplays', signal);
      return;
    }
    const pendingEpisodeIds = new Set(
      episodeItems
        .filter((item) => item.status !== 'completed')
        .map((item) => item.episodeContractId),
    );
    const batch = workspace.generationBatch;
    const reviewable = batch?.entries.find(
      (entry) =>
        entry.status === 'reviewable' &&
        entry.candidateId !== null &&
        pendingEpisodeIds.has(entry.episodeContractId),
    );
    const reviewWorkspace =
      reviewable?.candidateId === null || reviewable?.candidateId === undefined
        ? null
        : await this.options.screenplays.getWorkspace(
            execution.run.projectId,
            reviewable.episodeContractId,
          );
    if (
      reviewable?.candidateId !== null &&
      reviewable?.candidateId !== undefined &&
      reviewWorkspace?.reviewReadiness.state === 'actionable'
    ) {
      try {
        const adoption = await this.options.screenplays.adopt({
          candidateId: reviewable.candidateId,
          idempotencyKey: deterministicUuid(
            execution.run.runId,
            `screenplay:${reviewable.candidateId}:adopt`,
          ),
          projectId: execution.run.projectId,
        });
        execution = await this.#assertActive(execution, signal);
        await this.#withRepository(execution.run.projectId, (repository) =>
          repository.completeItem({
            expectedVersion: execution.run.version,
            itemId: reviewable.episodeContractId,
            kind: 'episode',
            occurredAt: this.#now(),
            runId: execution.run.runId,
            structuredScriptVersionId: adoption.script.structuredScriptVersionId,
          }),
        );
      } catch (error) {
        if (errorCode(error) === 'CONFLICT') return;
        if (requiresScenePlanningRepair(error)) {
          await this.#startDownstreamStoryRepair(
            execution,
            batch?.batchId ?? null,
            reviewable.candidateId,
            errorMessage(error),
            signal,
          );
          return;
        }
        await this.#handleExpectedBlock(
          execution,
          'screenplays',
          error,
          signal,
          reviewable.episodeContractId,
        );
      }
      return;
    }
    if (execution.run.activeChild === null) {
      await this.#startOrResumeScreenplayBatch(execution, workspace, episodeItems, signal);
      return;
    }
    if (execution.run.activeChild.kind !== 'screenplay_batch') {
      throw new NarrativeError('INTERNAL_ERROR', 'Screenplay stage retained another child type.');
    }
    if (batch === null || batch.batchId !== execution.run.activeChild.batchId) {
      await this.#block(
        execution,
        'screenplays',
        'SCREENPLAY_BATCH_UNAVAILABLE',
        '分集剧本批次状态不可用，请继续后由系统重建缺失批次。',
        null,
        null,
        signal,
      );
      return;
    }
    const blockedEntry = batch.entries.find(
      (entry) =>
        entry.status === 'failed' ||
        entry.status === 'needs_attention' ||
        entry.status === 'cancelled',
    );
    if (blockedEntry !== undefined) {
      await this.#block(
        execution,
        'screenplays',
        blockedEntry.errorCode ?? 'SCREENPLAY_ENTRY_BLOCKED',
        `第 ${String(currentByEpisode.get(blockedEntry.episodeContractId)?.episodeNumber ?? '?')} 集剧本未生成可采纳结果。`,
        blockedEntry.episodeContractId,
        null,
        signal,
      );
      return;
    }
    if (batch.status === 'queued' || batch.status === 'running' || batch.status === 'completed') {
      await this.#pause(ACTIVE_CHILD_POLL_INTERVAL_MILLISECONDS, signal);
      return;
    }
    await this.#block(
      execution,
      'screenplays',
      'SCREENPLAY_BATCH_BLOCKED',
      '分集剧本批次需要修复后继续。',
      null,
      null,
      signal,
    );
  }

  async #startDownstreamStoryRepair(
    execution: AutonomousProjectCreationExecution,
    screenplayBatchId: string | null,
    screenplayCandidateId: string,
    reason: string,
    signal: AbortSignal,
  ): Promise<void> {
    if (screenplayBatchId !== null) {
      await this.options.screenplays
        .cancelGenerationBatch({
          batchId: screenplayBatchId,
          projectId: execution.run.projectId,
        })
        .catch(() => undefined);
    }
    const child = await this.options.stories.repairFromDownstream({
      idempotencyKey: deterministicUuid(
        execution.run.runId,
        `story:screenplay-repair:${screenplayCandidateId}:resume:${String(execution.run.resumeCount)}`,
      ),
      instruction: buildAutonomousProjectStoryInstruction(execution.instruction),
      projectId: execution.run.projectId,
      provider: execution.provider,
      reason,
      remediationStageId: 'scene_planning',
    });
    execution = await this.#assertActive(execution, signal);
    await this.#withRepository(execution.run.projectId, (repository) =>
      repository.rewindForStoryRepair({
        childRunId: child.runId,
        expectedVersion: execution.run.version,
        occurredAt: this.#now(),
        reason,
        runId: execution.run.runId,
      }),
    );
  }

  async #startOrResumeScreenplayBatch(
    execution: AutonomousProjectCreationExecution,
    workspace: ScreenplayAgentWorkspace,
    episodeItems: readonly AutonomousProjectCreationItem[],
    signal: AbortSignal,
  ): Promise<void> {
    try {
      let nextWorkspace = workspace;
      if (workspace.generationBatch?.status === 'needs_attention') {
        for (const entry of workspace.generationBatch.entries) {
          if (entry.status !== 'failed' && entry.status !== 'needs_attention') continue;
          nextWorkspace = await this.options.screenplays.retryGenerationEntry({
            entryId: entry.entryId,
            idempotencyKey: deterministicUuid(
              execution.run.runId,
              `screenplay:${entry.entryId}:resume:${String(execution.run.resumeCount)}`,
            ),
            projectId: execution.run.projectId,
          });
        }
      } else {
        const pendingIds = episodeItems
          .filter((item) => item.status !== 'completed')
          .map((item) => item.episodeContractId);
        nextWorkspace = await this.options.screenplays.startGenerationBatch({
          episodeContractIds: pendingIds,
          idempotencyKey: deterministicUuid(
            execution.run.runId,
            `screenplays:resume:${String(execution.run.resumeCount)}:start`,
          ),
          instruction: screenplayInstruction(execution.instruction),
          projectId: execution.run.projectId,
          provider: execution.provider,
        });
      }
      const batch = nextWorkspace.generationBatch;
      if (batch === null) {
        throw new NarrativeError('INTERNAL_ERROR', 'Screenplay generation did not expose a batch.');
      }
      execution = await this.#assertActive(execution, signal);
      await this.#withRepository(execution.run.projectId, (repository) =>
        repository.attachChild({
          child: { batchId: batch.batchId, kind: 'screenplay_batch' },
          expectedVersion: execution.run.version,
          occurredAt: this.#now(),
          runId: execution.run.runId,
          stageId: 'screenplays',
        }),
      );
    } catch (error) {
      if (errorCode(error) === 'CONFLICT') return;
      await this.#handleExpectedBlock(execution, 'screenplays', error, signal);
    }
  }

  async #driveStoryboards(
    execution: AutonomousProjectCreationExecution,
    signal: AbortSignal,
  ): Promise<void> {
    const episodeItems = execution.items.filter((item) => item.kind === 'episode');
    if (!(await this.#screenplayManifestIsCurrent(execution, episodeItems))) {
      await this.#block(
        execution,
        'storyboards',
        'SCREENPLAY_MANIFEST_CHANGED',
        '正式剧本在分镜制作期间发生变化。请继续后按新剧本重建场景清单。',
        null,
        null,
        signal,
      );
      return;
    }
    const sceneItems = execution.items.filter((item) => item.kind === 'scene');
    if (sceneItems.length === 0) {
      const scenes = await this.#loadSceneManifest(execution, episodeItems).catch(
        async (error: unknown) => {
          await this.#handleExpectedBlock(execution, 'storyboards', error, signal);
          return null;
        },
      );
      if (scenes === null) return;
      execution = await this.#assertActive(execution, signal);
      await this.#withRepository(execution.run.projectId, (repository) =>
        repository.freezeSceneManifest({
          expectedVersion: execution.run.version,
          occurredAt: this.#now(),
          runId: execution.run.runId,
          scenes,
        }),
      );
      return;
    }
    if (execution.run.activeChild === null) {
      const next = sceneItems.find((item) => item.status !== 'completed');
      if (next === undefined) {
        await this.#completeStage(execution, 'storyboards', signal);
        return;
      }
      if (await this.#hasCurrentFormalStoryboard(execution.run.projectId, next.itemId)) {
        execution = await this.#assertActive(execution, signal);
        await this.#withRepository(execution.run.projectId, (repository) =>
          repository.completeItem({
            expectedVersion: execution.run.version,
            itemId: next.itemId,
            kind: 'scene',
            occurredAt: this.#now(),
            runId: execution.run.runId,
            structuredScriptVersionId: requireScriptVersionId(next),
          }),
        );
        return;
      }
      try {
        await this.options.productionFoundation.ensure({
          idempotencyNamespace: execution.run.runId,
          projectId: execution.run.projectId,
          structuredScriptVersionId: requireScriptVersionId(next),
        });
        const child = await this.options.scenes.start({
          idempotencyKey: deterministicUuid(
            execution.run.runId,
            `scene:${next.itemId}:resume:${String(execution.run.resumeCount)}:start`,
          ),
          instruction: sceneInstruction(execution.instruction),
          projectId: execution.run.projectId,
          provider: execution.provider,
          scriptSceneId: next.itemId,
          target: 'storyboard_formal',
        });
        execution = await this.#assertActive(execution, signal);
        await this.#withRepository(execution.run.projectId, (repository) =>
          repository.attachChild({
            child: {
              episodeContractId: next.episodeContractId,
              kind: 'scene',
              runId: child.runId,
              scriptSceneId: next.itemId,
              structuredScriptVersionId: requireScriptVersionId(next),
            },
            expectedVersion: execution.run.version,
            occurredAt: this.#now(),
            runId: execution.run.runId,
            stageId: 'storyboards',
          }),
        );
      } catch (error) {
        await this.#handleExpectedBlock(
          execution,
          'storyboards',
          error,
          signal,
          next.episodeContractId,
          next.itemId,
        );
      }
      return;
    }
    if (execution.run.activeChild.kind !== 'scene') {
      throw new NarrativeError('INTERNAL_ERROR', 'Storyboard stage retained another child type.');
    }
    const activeChild = execution.run.activeChild;
    const child = await this.options.scenes.get({
      projectId: execution.run.projectId,
      runId: activeChild.runId,
      scriptSceneId: activeChild.scriptSceneId,
    });
    if (child.status === 'completed') {
      if (!(await this.#hasCurrentFormalStoryboard(execution.run.projectId, child.scriptSceneId))) {
        await this.#block(
          execution,
          'storyboards',
          'FORMAL_STORYBOARD_MISSING',
          '场景自动制作已结束，但正式分镜数据不可用。',
          activeChild.episodeContractId,
          activeChild.scriptSceneId,
          signal,
        );
        return;
      }
      execution = await this.#assertActive(execution, signal);
      await this.#withRepository(execution.run.projectId, (repository) =>
        repository.completeItem({
          expectedVersion: execution.run.version,
          itemId: activeChild.scriptSceneId,
          kind: 'scene',
          occurredAt: this.#now(),
          runId: execution.run.runId,
          structuredScriptVersionId: activeChild.structuredScriptVersionId,
        }),
      );
      return;
    }
    if (child.status === 'queued' || child.status === 'running') {
      await this.#pause(ACTIVE_CHILD_POLL_INTERVAL_MILLISECONDS, signal);
      return;
    }
    const detail = child.blocked ??
      child.failure ?? {
        code: `SCENE_CHILD_${child.status.toUpperCase()}`,
        message: '场景自动制作未完成。',
      };
    await this.#block(
      execution,
      'storyboards',
      detail.code,
      detail.message,
      activeChild.episodeContractId,
      activeChild.scriptSceneId,
      signal,
    );
  }

  async #screenplayManifestIsCurrent(
    execution: AutonomousProjectCreationExecution,
    episodeItems: readonly AutonomousProjectCreationItem[],
  ): Promise<boolean> {
    const workspace = await this.options.screenplays.getWorkspace(execution.run.projectId);
    const current = new Map(
      workspace.episodes.map(
        (episode) => [episode.episodeContractId, episode.structuredScriptVersionId] as const,
      ),
    );
    return episodeItems.every(
      (item) =>
        item.status === 'completed' &&
        item.structuredScriptVersionId !== null &&
        current.get(item.episodeContractId) === item.structuredScriptVersionId,
    );
  }

  async #loadSceneManifest(
    execution: AutonomousProjectCreationExecution,
    episodeItems: readonly AutonomousProjectCreationItem[],
  ): Promise<
    readonly {
      readonly episodeContractId: string;
      readonly order: number;
      readonly scriptSceneId: string;
      readonly structuredScriptVersionId: string;
    }[]
  > {
    const scripts = await Promise.all(
      episodeItems
        .slice()
        .sort((left, right) => left.order - right.order)
        .map(async (item) => {
          const structuredScriptVersionId = requireScriptVersionId(item);
          const collection = await this.options.scripts.get({
            narrativeRealizationId: null,
            projectId: execution.run.projectId,
            structuredScriptVersionId,
          });
          const script = collection.items[0];
          if (script === undefined) {
            throw new NarrativeError('NOT_FOUND', 'Formal episode screenplay was not found.');
          }
          return { episode: item, script };
        }),
    );
    const result: {
      episodeContractId: string;
      order: number;
      scriptSceneId: string;
      structuredScriptVersionId: string;
    }[] = [];
    for (const { episode, script } of scripts) {
      for (const scene of orderedScenes(script)) {
        result.push({
          episodeContractId: episode.episodeContractId,
          order: result.length,
          scriptSceneId: scene.scriptSceneId,
          structuredScriptVersionId: script.structuredScriptVersionId,
        });
      }
    }
    if (result.length === 0) {
      throw new NarrativeError('VALIDATION_ERROR', 'Formal screenplays contain no script scenes.');
    }
    return result;
  }

  async #hasCurrentFormalStoryboard(projectId: string, scriptSceneId: string): Promise<boolean> {
    try {
      const workspace = await this.options.storyboards.getWorkspace({ projectId, scriptSceneId });
      return (
        workspace.state === 'ready' &&
        workspace.currentTimingPlan !== null &&
        workspace.panelVersions.length > 0
      );
    } catch (error) {
      if (errorCode(error) === 'NOT_FOUND') return false;
      throw error;
    }
  }

  async #completeStage(
    execution: AutonomousProjectCreationExecution,
    stageId: AutonomousProjectCreationStageId,
    signal: AbortSignal,
  ): Promise<void> {
    execution = await this.#assertActive(execution, signal);
    await this.#withRepository(execution.run.projectId, (repository) =>
      repository.completeStage({
        expectedVersion: execution.run.version,
        occurredAt: this.#now(),
        runId: execution.run.runId,
        stageId,
      }),
    );
  }

  async #handleExpectedBlock(
    execution: AutonomousProjectCreationExecution,
    stageId: AutonomousProjectCreationStageId,
    error: unknown,
    signal: AbortSignal,
    episodeContractId: string | null = null,
    scriptSceneId: string | null = null,
  ): Promise<void> {
    const code = errorCode(error);
    if (
      code === 'CONFLICT' ||
      code === 'DEPENDENCY_ERROR' ||
      code === 'NOT_FOUND' ||
      code === 'VALIDATION_ERROR'
    ) {
      if (code === 'CONFLICT') {
        const latest = await this.#withRepository(execution.run.projectId, (repository) =>
          repository.getExecution(execution.run.runId),
        );
        if (latest.run.version !== execution.run.version) return;
      }
      await this.#block(
        execution,
        stageId,
        code,
        errorMessage(error),
        episodeContractId,
        scriptSceneId,
        signal,
      );
      return;
    }
    throw error;
  }

  async #block(
    execution: AutonomousProjectCreationExecution,
    stageId: AutonomousProjectCreationStageId,
    code: string,
    message: string,
    episodeContractId: string | null,
    scriptSceneId: string | null,
    signal: AbortSignal,
  ): Promise<void> {
    execution = await this.#assertActive(execution, signal);
    await this.#withRepository(execution.run.projectId, (repository) =>
      repository.block({
        code: clip(code, 80),
        episodeContractId,
        expectedVersion: execution.run.version,
        message: clip(message, 500),
        occurredAt: this.#now(),
        runId: execution.run.runId,
        scriptSceneId,
        stageId,
      }),
    );
  }

  async #cancelChild(execution: AutonomousProjectCreationExecution): Promise<void> {
    const child = execution.run.activeChild;
    if (child === null) return;
    if (child.kind === 'story') {
      await this.options.stories.cancel({
        idempotencyKey: deterministicUuid(execution.run.runId, `story:${child.runId}:cancel`),
        projectId: execution.run.projectId,
        runId: child.runId,
      });
      return;
    }
    if (child.kind === 'screenplay_batch') {
      await this.options.screenplays.cancelGenerationBatch({
        batchId: child.batchId,
        projectId: execution.run.projectId,
      });
      return;
    }
    await this.options.scenes.cancel({
      idempotencyKey: deterministicUuid(execution.run.runId, `scene:${child.runId}:cancel`),
      projectId: execution.run.projectId,
      runId: child.runId,
    });
  }

  async #assertActive(
    seed: AutonomousProjectCreationExecution,
    signal: AbortSignal,
  ): Promise<AutonomousProjectCreationExecution> {
    if (signal.aborted) throw new AutonomousProjectCreationStoppedError();
    const current = await this.#withRepository(seed.run.projectId, (repository) =>
      repository.getExecution(seed.run.runId),
    );
    if (
      signal.aborted ||
      current.cancelRequested ||
      current.run.status === 'blocked' ||
      TERMINAL_STATUSES.has(current.run.status)
    ) {
      throw new AutonomousProjectCreationStoppedError();
    }
    return current;
  }

  async #recordUnexpectedFailure(
    seed: AutonomousProjectCreationExecution,
    error: unknown,
    signal: AbortSignal,
  ): Promise<void> {
    if (signal.aborted || error instanceof AutonomousProjectCreationStoppedError) return;
    try {
      const current = await this.#withRepository(seed.run.projectId, (repository) =>
        repository.getExecution(seed.run.runId),
      );
      if (
        current.cancelRequested ||
        current.run.status === 'blocked' ||
        TERMINAL_STATUSES.has(current.run.status)
      ) {
        return;
      }
      await this.#withRepository(seed.run.projectId, (repository) =>
        repository.fail({
          code: clip(errorCode(error), 80),
          expectedVersion: current.run.version,
          message: clip(errorMessage(error), 500),
          occurredAt: this.#now(),
          runId: current.run.runId,
        }),
      );
    } catch {
      this.options.logger.error('project.autonomous-creation-failure-recording-failed', {
        projectId: seed.run.projectId,
        runId: seed.run.runId,
      });
    }
    this.options.logger.error('project.autonomous-creation-failed', {
      code: errorCode(error),
      projectId: seed.run.projectId,
      runId: seed.run.runId,
    });
  }

  async #withRepository<T>(
    projectId: string,
    action: (repository: SqliteAutonomousProjectCreationRepository) => T | Promise<T>,
  ): Promise<T> {
    const repository = await SqliteAutonomousProjectCreationRepository.open(
      await this.options.projectScopes.resolveProjectScope(projectId),
    );
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

class AutonomousProjectCreationStoppedError extends Error {
  public constructor() {
    super('Autonomous project creation stopped.');
    this.name = 'AutonomousProjectCreationStoppedError';
  }
}

function requireStage(
  stageId: AutonomousProjectCreationStageId | null,
): AutonomousProjectCreationStageId {
  if (stageId === null) {
    throw new NarrativeError('INTERNAL_ERROR', 'Autonomous project creation lost its stage.');
  }
  return stageId;
}

function requireScriptVersionId(item: AutonomousProjectCreationItem): string {
  if (item.structuredScriptVersionId === null) {
    throw new NarrativeError('INTERNAL_ERROR', 'Project scene lost its screenplay version.');
  }
  return item.structuredScriptVersionId;
}

function orderedScenes(script: StructuredScriptVersion) {
  return script.scenes.slice().sort((left, right) => left.order - right.order);
}

function deterministicUuid(namespace: string, value: string): string {
  const hash = createHash('sha256').update(`${namespace}:${value}`).digest('hex').slice(0, 32);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20)}`;
}

export function buildAutonomousProjectStoryInstruction(original: string): string {
  return clip(
    [
      '这是用户已授权的一条龙项目创作。完整完成故事核心、世界、人物关系、因果故事线、分集结构、场景计划、连续性校验和剧本交接；',
      '通过硬门后自动采用，不要停下来询问，不要只给建议。',
      '固定结构规则：输出字段必须保持原生类型，数组不能序列化成 JSON 字符串；',
      '事件正文出现的每个正式人物都必须进入该事件 participants；',
      '同一个 sceneContractId 只能出现在一个 Episode Contract 的 sceneContractIds 中，提交前必须跨分集去重。',
      `原始要求：${original}`,
    ].join(''),
    4_000,
  );
}

function screenplayInstruction(original: string): string {
  return clip(
    `这是用户已授权的一条龙项目创作。为选中的每一集生成完整可拍摄剧本，必须包含逐场动作、对白、表演节拍、进出场与连续性信息，不得只交付大纲或场次摘要；通过硬门后由系统自动采用。原始要求：${original}`,
    4_000,
  );
}

function sceneInstruction(original: string): string {
  return clip(
    `这是用户已授权的一条龙项目创作。严格依据正式剧本完成当前场的导演设计、完整镜头序列和每镜关键分镜板，保持人物、空间、道具、时间、知识、因果与视听状态连续；通过硬门后由系统自动采用。原始要求：${original}`,
    4_000,
  );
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
  return 'AUTONOMOUS_PROJECT_CREATION_FAILED';
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Autonomous project creation failed unexpectedly.';
}

function requiresScenePlanningRepair(error: unknown): boolean {
  if (errorCode(error) !== 'VALIDATION_ERROR') return false;
  const message = errorMessage(error);
  return (
    message.includes('Dialogue speaker must be present in the mapped Scene Contract.') ||
    message.includes('Performance Beat Character must be present in the mapped Scene Contract.')
  );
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
