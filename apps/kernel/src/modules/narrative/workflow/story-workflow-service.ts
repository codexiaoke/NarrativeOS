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
