import { randomUUID } from 'node:crypto';

import {
  storyKnowledgeChangeSetInputSchema,
  type StoryKnowledgeChangeSetInput,
  type StoryKnowledgeCommitResult,
  type StoryKnowledgeProjectHead,
  type StoryKnowledgeSnapshot,
} from '@narrativeos/contracts';

import { SqliteStoryKnowledgeRepository } from '../infrastructure/sqlite-story-knowledge-repository';
import type {
  StoryKnowledgeClock,
  StoryKnowledgeIdGenerator,
  StoryKnowledgeProjectScopeResolver,
} from './ports';

const systemClock: StoryKnowledgeClock = { now: () => new Date().toISOString() };
const uuidGenerator: StoryKnowledgeIdGenerator = { generate: () => randomUUID() };

export class StoryKnowledgeService {
  readonly #inFlight = new Map<string, Promise<StoryKnowledgeCommitResult>>();
  readonly #initializing = new Map<string, Promise<StoryKnowledgeProjectHead>>();
  readonly #clock: StoryKnowledgeClock;
  readonly #ids: StoryKnowledgeIdGenerator;

  public constructor(
    private readonly projectScopes: StoryKnowledgeProjectScopeResolver,
    options: {
      readonly clock?: StoryKnowledgeClock;
      readonly ids?: StoryKnowledgeIdGenerator;
    } = {},
  ) {
    this.#clock = options.clock ?? systemClock;
    this.#ids = options.ids ?? uuidGenerator;
  }

  public initializeProject(projectId: string): Promise<StoryKnowledgeProjectHead> {
    const running = this.#initializing.get(projectId);
    if (running !== undefined) return running;
    const task = this.#initializeProject(projectId).finally(() =>
      this.#initializing.delete(projectId),
    );
    this.#initializing.set(projectId, task);
    return task;
  }

  public commitChangeSet(input: StoryKnowledgeChangeSetInput): Promise<StoryKnowledgeCommitResult> {
    const parsed = storyKnowledgeChangeSetInputSchema.parse(input);
    const key = `${parsed.projectId}:${parsed.idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) return running;
    const task = this.#commit(parsed).finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, task);
    return task;
  }

  public async getSnapshot(input: {
    readonly branchId: string;
    readonly projectId: string;
    readonly revisionId?: string | undefined;
    readonly worldOrdinal: number;
  }): Promise<StoryKnowledgeSnapshot> {
    const scope = await this.projectScopes.resolveProjectScope(input.projectId);
    const repository = await SqliteStoryKnowledgeRepository.open(scope);
    try {
      return repository.getSnapshot(input);
    } finally {
      await repository.close();
    }
  }

  async #initializeProject(projectId: string): Promise<StoryKnowledgeProjectHead> {
    const scope = await this.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteStoryKnowledgeRepository.open(scope);
    try {
      return repository.initialize({
        branchId: this.#ids.generate(),
        createdAt: this.#clock.now(),
        revisionId: this.#ids.generate(),
      });
    } finally {
      await repository.close();
    }
  }

  async #commit(input: StoryKnowledgeChangeSetInput): Promise<StoryKnowledgeCommitResult> {
    const scope = await this.projectScopes.resolveProjectScope(input.projectId);
    const repository = await SqliteStoryKnowledgeRepository.open(scope);
    try {
      return repository.commitChangeSet(input, {
        createdAt: this.#clock.now(),
        revisionId: this.#ids.generate(),
      });
    } finally {
      await repository.close();
    }
  }
}
