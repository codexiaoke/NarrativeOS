import { randomUUID } from 'node:crypto';

import type {
  NarrativeActivateStoryWorkflowStageRequest,
  NarrativeCompleteStoryWorkflowStageRequest,
  StoryDevelopmentWorkflow,
  StoryWorkflowStageId,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { ProjectScopeResolver } from '../application/ports';
import { NarrativeError } from '../domain/narrative';
import {
  SqliteStoryWorkflowRepository,
  storyWorkflowIntentHash,
  type StoryWorkflowMutationIds,
} from './sqlite-story-workflow-repository';
import {
  assertStageCanActivate,
  assertStageCanComplete,
  composeStoryWorkflow,
  outputFor,
  storyWorkflowOutputRefsEqual,
} from './story-workflow-gates';

export class StoryWorkflowService {
  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
    },
  ) {}

  public get(projectId: string): Promise<StoryDevelopmentWorkflow> {
    return this.#withRepository(projectId, (repository) =>
      composeStoryWorkflow(projectId, repository.read()),
    );
  }

  public activate(
    input: NarrativeActivateStoryWorkflowStageRequest['payload'],
  ): Promise<StoryDevelopmentWorkflow> {
    return this.#withRepository(input.projectId, (repository) => {
      try {
        assertStageCanActivate(
          composeStoryWorkflow(input.projectId, repository.read()),
          input.stageId,
        );
      } catch (error) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          error instanceof Error && error.message.length > 0
            ? `Story workflow stage cannot be activated: ${error.message}`
            : 'Story workflow stage cannot be activated.',
        );
      }
      const intentHash = storyWorkflowIntentHash({ operation: 'activate', stageId: input.stageId });
      repository.activate({
        expectedVersion: input.expectedWorkflowVersion,
        idempotencyKey: input.idempotencyKey,
        ids: mutationIds(),
        intentHash,
        stageId: input.stageId,
      });
      const workflow = composeStoryWorkflow(input.projectId, repository.read());
      this.options.logger.info('narrative.story-workflow-stage-activated', {
        projectId: input.projectId,
        stageId: input.stageId,
        version: workflow.version,
      });
      return workflow;
    });
  }

  public complete(
    input: NarrativeCompleteStoryWorkflowStageRequest['payload'],
  ): Promise<StoryDevelopmentWorkflow> {
    return this.#complete(input, 'user');
  }

  public completeAutomated(
    input: NarrativeCompleteStoryWorkflowStageRequest['payload'],
  ): Promise<StoryDevelopmentWorkflow> {
    return this.#complete(input, 'automation');
  }

  public refreshAutomatedLineage(input: {
    readonly expectedWorkflowVersion: number;
    readonly idempotencyKey: string;
    readonly projectId: string;
    readonly reason: string;
  }): Promise<StoryDevelopmentWorkflow> {
    return this.#withRepository(input.projectId, (repository) => {
      const state = repository.read();
      const workflow = composeStoryWorkflow(input.projectId, state);
      const stage = workflow.stages.find((candidate) => {
        const completion = candidate.completion;
        if (
          completion === null ||
          candidate.readiness !== 'stale' ||
          candidate.requirements.some(({ kind, satisfied }) => kind === 'hard' && !satisfied)
        ) {
          return false;
        }
        const currentOutput = outputFor(candidate.stageId, state.facts);
        return (
          completion.output.fingerprint === currentOutput.fingerprint &&
          !storyWorkflowOutputRefsEqual(completion.output.refs, currentOutput.refs)
        );
      });
      if (stage === undefined) return workflow;
      const output = outputFor(stage.stageId, state.facts);
      repository.refreshCompletion({
        expectedVersion: input.expectedWorkflowVersion,
        idempotencyKey: input.idempotencyKey,
        ids: { ...mutationIds(), completionId: randomUUID() },
        intentHash: storyWorkflowIntentHash({
          operation: 'refresh_lineage',
          reason: input.reason,
          stageId: stage.stageId,
        }),
        output,
        reason: input.reason,
        stageId: stage.stageId,
      });
      const result = composeStoryWorkflow(input.projectId, repository.read());
      this.options.logger.info('narrative.story-workflow-lineage-refreshed', {
        projectId: input.projectId,
        stageId: stage.stageId,
        version: result.version,
      });
      return result;
    });
  }

  #complete(
    input: NarrativeCompleteStoryWorkflowStageRequest['payload'],
    completedBy: 'automation' | 'user',
  ): Promise<StoryDevelopmentWorkflow> {
    return this.#withRepository(input.projectId, (repository) => {
      const state = repository.read();
      const workflow = composeStoryWorkflow(input.projectId, state);
      try {
        assertStageCanComplete(workflow, input.stageId);
      } catch (error) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          error instanceof Error && error.message.length > 0
            ? `Story workflow stage is not ready: ${error.message}`
            : 'Story workflow stage is not ready.',
        );
      }
      repository.complete({
        completedBy,
        expectedVersion: input.expectedWorkflowVersion,
        idempotencyKey: input.idempotencyKey,
        ids: { ...mutationIds(), completionId: randomUUID() },
        intentHash: storyWorkflowIntentHash({
          operation: 'complete',
          completedBy,
          reason: input.reason,
          stageId: input.stageId,
        }),
        output: outputFor(input.stageId, state.facts),
        reason: input.reason,
        stageId: input.stageId,
      });
      const result = composeStoryWorkflow(input.projectId, repository.read());
      this.options.logger.info('narrative.story-workflow-stage-completed', {
        projectId: input.projectId,
        stageId: input.stageId,
        version: result.version,
      });
      return result;
    });
  }

  public async assertAgentStage(projectId: string, stageId: StoryWorkflowStageId): Promise<void> {
    const workflow = await this.get(projectId);
    const stage = workflow.stages.find((item) => item.stageId === stageId);
    if (
      workflow.activeStageId !== stageId ||
      stage === undefined ||
      stage.requirements.some(
        ({ kind, requirementId, satisfied }) =>
          kind === 'hard' && requirementId.endsWith('.previous') && !satisfied,
      )
    ) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Story Agent can only run for the active story workflow stage.',
      );
    }
  }

  async #withRepository<T>(
    projectId: string,
    action: (repository: SqliteStoryWorkflowRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteStoryWorkflowRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

function mutationIds(): StoryWorkflowMutationIds {
  return {
    auditId: randomUUID(),
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
    workflowRunId: randomUUID(),
  };
}
