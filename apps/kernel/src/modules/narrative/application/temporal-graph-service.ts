import { randomUUID } from 'node:crypto';

import type {
  NarrativeAssertStoryFactRequest,
  NarrativeCreateStoryEntityRequest,
  NarrativeEndStoryAssertionRequest,
  NarrativeGetWorldStateRequest,
  NarrativeRecordStoryEventRequest,
  StoryFactMutationResult,
  WorldStateSnapshot,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import { SqliteTemporalGraphRepository } from '../infrastructure/sqlite-temporal-graph-repository';
import type { ProjectScopeResolver } from './ports';

export class TemporalNarrativeGraphService {
  readonly #inFlight = new Map<string, Promise<StoryFactMutationResult>>();

  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
    },
  ) {}

  public createStoryEntity(
    input: NarrativeCreateStoryEntityRequest['payload'],
  ): Promise<StoryFactMutationResult> {
    return this.#run(input.projectId, input.idempotencyKey, async (repository) =>
      repository.createStoryEntity(input, mutationIds()),
    );
  }

  public recordStoryEvent(
    input: NarrativeRecordStoryEventRequest['payload'],
  ): Promise<StoryFactMutationResult> {
    return this.#run(input.projectId, input.idempotencyKey, async (repository) =>
      repository.recordStoryEvent(input, mutationIds(input.evidence.length)),
    );
  }

  public assertStoryFact(
    input: NarrativeAssertStoryFactRequest['payload'],
  ): Promise<StoryFactMutationResult> {
    return this.#run(input.projectId, input.idempotencyKey, async (repository) =>
      repository.assertStoryFact(input, mutationIds(input.evidence.length)),
    );
  }

  public endStoryAssertion(
    input: NarrativeEndStoryAssertionRequest['payload'],
  ): Promise<StoryFactMutationResult> {
    return this.#run(input.projectId, input.idempotencyKey, async (repository) =>
      repository.endStoryAssertion(input, mutationIds()),
    );
  }

  public async getWorldState(
    input: NarrativeGetWorldStateRequest['payload'],
  ): Promise<WorldStateSnapshot> {
    const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
    const repository = await SqliteTemporalGraphRepository.open(scope);
    try {
      return repository.getWorldState(input);
    } finally {
      await repository.close();
    }
  }

  #run(
    projectId: string,
    idempotencyKey: string,
    action: (repository: SqliteTemporalGraphRepository) => Promise<StoryFactMutationResult>,
  ): Promise<StoryFactMutationResult> {
    const key = `${projectId}:${idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) return running;
    const task = this.#execute(projectId, action).finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, task);
    return task;
  }

  async #execute(
    projectId: string,
    action: (repository: SqliteTemporalGraphRepository) => Promise<StoryFactMutationResult>,
  ): Promise<StoryFactMutationResult> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteTemporalGraphRepository.open(scope);
    try {
      const result = await action(repository);
      this.options.logger.info('narrative.graph-mutated', {
        projectId,
        storyBaselineId: result.baseline.storyBaselineId,
      });
      return result;
    } finally {
      await repository.close();
    }
  }
}

export interface GraphMutationIds {
  readonly auditId: string;
  readonly eventId: string;
  readonly evidenceIds: readonly string[];
  readonly factChangeSetId: string;
  readonly recordId: string;
  readonly recordVersionId: string;
  readonly storyBaselineId: string;
  readonly occurredAt: string;
}

function mutationIds(evidenceCount = 0): GraphMutationIds {
  return {
    auditId: randomUUID(),
    eventId: randomUUID(),
    evidenceIds: Array.from({ length: evidenceCount }, () => randomUUID()),
    factChangeSetId: randomUUID(),
    occurredAt: new Date().toISOString(),
    recordId: randomUUID(),
    recordVersionId: randomUUID(),
    storyBaselineId: randomUUID(),
  };
}
