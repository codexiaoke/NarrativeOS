import { randomUUID } from 'node:crypto';

import type {
  NarrativeAssertStoryFactRequest,
  NarrativeCreateStoryEntityRequest,
  NarrativeEndStoryAssertionRequest,
  NarrativeGetWorldStateRequest,
  NarrativeRecordStoryEventRequest,
  StoryAssertion,
  StoryFactMutationResult,
  StoryGraphBaseline,
  StorylineProposal,
  WorldBuildingProposal,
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

  public async getBaselineAssertions(input: {
    readonly projectId: string;
    readonly storyBaselineId: string;
  }): Promise<readonly StoryAssertion[]> {
    const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
    const repository = await SqliteTemporalGraphRepository.open(scope);
    try {
      return repository.getBaselineAssertions(input.storyBaselineId);
    } finally {
      await repository.close();
    }
  }

  public applyWorldBuildingChangeSet(
    input: ApplyWorldBuildingChangeSetInput,
  ): Promise<WorldBuildingChangeSetResult> {
    return this.#runWorldChangeSet(input.projectId, input.idempotencyKey, async (repository) =>
      repository.applyWorldBuildingChangeSet(input, worldChangeSetIds(input.proposal)),
    );
  }

  public applyStorylineChangeSet(
    input: ApplyStorylineChangeSetInput,
  ): Promise<StorylineChangeSetResult> {
    return this.#runStorylineChangeSet(input.projectId, input.idempotencyKey, async (repository) =>
      repository.applyStorylineChangeSet(input, storylineChangeSetIds(input.proposal)),
    );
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

  #runWorldChangeSet(
    projectId: string,
    idempotencyKey: string,
    action: (repository: SqliteTemporalGraphRepository) => Promise<WorldBuildingChangeSetResult>,
  ): Promise<WorldBuildingChangeSetResult> {
    const key = `${projectId}:world:${idempotencyKey}`;
    const running = this.#worldChangeSets.get(key);
    if (running !== undefined) return running;
    const task = this.#executeWorldChangeSet(projectId, action).finally(() =>
      this.#worldChangeSets.delete(key),
    );
    this.#worldChangeSets.set(key, task);
    return task;
  }

  async #executeWorldChangeSet(
    projectId: string,
    action: (repository: SqliteTemporalGraphRepository) => Promise<WorldBuildingChangeSetResult>,
  ): Promise<WorldBuildingChangeSetResult> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteTemporalGraphRepository.open(scope);
    try {
      const result = await action(repository);
      this.options.logger.info('narrative.world-changeset-applied', {
        changedRecordCount: result.changedRecordIds.length,
        projectId,
        storyBaselineId: result.baseline.storyBaselineId,
      });
      return result;
    } finally {
      await repository.close();
    }
  }

  readonly #worldChangeSets = new Map<string, Promise<WorldBuildingChangeSetResult>>();

  #runStorylineChangeSet(
    projectId: string,
    idempotencyKey: string,
    action: (repository: SqliteTemporalGraphRepository) => Promise<StorylineChangeSetResult>,
  ): Promise<StorylineChangeSetResult> {
    const key = `${projectId}:storyline:${idempotencyKey}`;
    const running = this.#storylineChangeSets.get(key);
    if (running !== undefined) return running;
    const task = this.#executeStorylineChangeSet(projectId, action).finally(() =>
      this.#storylineChangeSets.delete(key),
    );
    this.#storylineChangeSets.set(key, task);
    return task;
  }

  async #executeStorylineChangeSet(
    projectId: string,
    action: (repository: SqliteTemporalGraphRepository) => Promise<StorylineChangeSetResult>,
  ): Promise<StorylineChangeSetResult> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteTemporalGraphRepository.open(scope);
    try {
      const result = await action(repository);
      this.options.logger.info('narrative.storyline-changeset-applied', {
        changedRecordCount: result.changedRecordIds.length,
        projectId,
        storyBaselineId: result.baseline.storyBaselineId,
      });
      return result;
    } finally {
      await repository.close();
    }
  }

  readonly #storylineChangeSets = new Map<string, Promise<StorylineChangeSetResult>>();
}

export interface ApplyWorldBuildingChangeSetInput {
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly expectedStoryBaselineId: string;
  readonly idempotencyKey: string;
  readonly projectId: string;
  readonly proposal: WorldBuildingProposal;
  readonly realityFrameId: string;
  readonly reason: string;
}

export interface WorldBuildingChangeSetResult {
  readonly baseline: StoryGraphBaseline;
  readonly changedRecordIds: readonly string[];
}

export interface ApplyStorylineChangeSetInput {
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly expectedStoryBaselineId: string;
  readonly idempotencyKey: string;
  readonly projectId: string;
  readonly proposal: StorylineProposal;
  readonly realityFrameId: string;
  readonly reason: string;
}

export type StorylineChangeSetResult = WorldBuildingChangeSetResult;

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

export interface WorldChangeSetIds {
  readonly assertionEvidenceIds: readonly string[];
  readonly assertionIds: readonly string[];
  readonly auditId: string;
  readonly entityIds: readonly string[];
  readonly entityVersionIds: readonly string[];
  readonly eventId: string;
  readonly factChangeSetId: string;
  readonly occurredAt: string;
  readonly revisionVersionIds: readonly string[];
  readonly storyBaselineId: string;
  readonly terminationIds: readonly string[];
}

export interface StorylineChangeSetIds {
  readonly assertionEvidenceIds: readonly string[];
  readonly assertionIds: readonly string[];
  readonly auditId: string;
  readonly causalAssertionEvidenceIds: readonly string[];
  readonly causalAssertionIds: readonly string[];
  readonly eventEvidenceIds: readonly string[];
  readonly eventIds: readonly string[];
  readonly eventVersionIds: readonly string[];
  readonly eventId: string;
  readonly factChangeSetId: string;
  readonly occurredAt: string;
  readonly revisionEvidenceIds: readonly string[];
  readonly revisionVersionIds: readonly string[];
  readonly stateDeltaIds: readonly string[];
  readonly storyBaselineId: string;
  readonly terminationIds: readonly string[];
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

function worldChangeSetIds(proposal: WorldBuildingProposal): WorldChangeSetIds {
  return {
    assertionEvidenceIds: proposal.assertions.map(() => randomUUID()),
    assertionIds: proposal.assertions.map(() => randomUUID()),
    auditId: randomUUID(),
    entityIds: proposal.entities.map(() => randomUUID()),
    entityVersionIds: proposal.entities.map(() => randomUUID()),
    eventId: randomUUID(),
    factChangeSetId: randomUUID(),
    occurredAt: new Date().toISOString(),
    revisionVersionIds: proposal.entityRevisions.map(() => randomUUID()),
    storyBaselineId: randomUUID(),
    terminationIds: proposal.assertionEnds.map(() => randomUUID()),
  };
}

function storylineChangeSetIds(proposal: StorylineProposal): StorylineChangeSetIds {
  const events = [...proposal.events, ...proposal.eventRevisions];
  const assertCount = events.flatMap(({ stateDeltas }) =>
    stateDeltas.filter(({ kind }) => kind === 'assert_fact'),
  ).length;
  const endCount = events.flatMap(({ stateDeltas }) =>
    stateDeltas.filter(({ kind }) => kind === 'end_fact'),
  ).length;
  const causalCount = events.reduce((count, event) => count + event.causalPredecessors.length, 0);
  return {
    assertionEvidenceIds: Array.from({ length: assertCount }, () => randomUUID()),
    assertionIds: Array.from({ length: assertCount }, () => randomUUID()),
    auditId: randomUUID(),
    causalAssertionEvidenceIds: Array.from({ length: causalCount }, () => randomUUID()),
    causalAssertionIds: Array.from({ length: causalCount }, () => randomUUID()),
    eventEvidenceIds: proposal.events.map(() => randomUUID()),
    eventId: randomUUID(),
    eventIds: proposal.events.map(() => randomUUID()),
    eventVersionIds: proposal.events.map(() => randomUUID()),
    factChangeSetId: randomUUID(),
    occurredAt: new Date().toISOString(),
    revisionEvidenceIds: proposal.eventRevisions.map(() => randomUUID()),
    revisionVersionIds: proposal.eventRevisions.map(() => randomUUID()),
    stateDeltaIds: events.flatMap(({ stateDeltas }) => stateDeltas.map(() => randomUUID())),
    storyBaselineId: randomUUID(),
    terminationIds: Array.from({ length: endCount }, () => randomUUID()),
  };
}
