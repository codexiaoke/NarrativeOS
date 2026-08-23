import { randomUUID } from 'node:crypto';

import type {
  AudienceDisclosureSnapshot,
  CharacterKnowledgeSnapshot,
  CognitionMutationResult,
  NarrativeCreatePropositionRequest,
  NarrativeGetAudienceDisclosureRequest,
  NarrativeGetCharacterKnowledgeRequest,
  NarrativeSetAudienceDisclosureStateRequest,
  NarrativeSetCharacterEpistemicStateRequest,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import { SqliteNarrativeCognitionRepository } from '../infrastructure/sqlite-narrative-cognition-repository';
import type { ProjectScopeResolver } from './ports';

export class NarrativeCognitionService {
  readonly #inFlight = new Map<string, Promise<CognitionMutationResult>>();

  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
    },
  ) {}

  public createProposition(
    input: NarrativeCreatePropositionRequest['payload'],
  ): Promise<CognitionMutationResult> {
    return this.#run(input.projectId, input.idempotencyKey, async (repository) =>
      repository.createProposition(input, mutationIds(input.evidence.length)),
    );
  }

  public setCharacterEpistemicState(
    input: NarrativeSetCharacterEpistemicStateRequest['payload'],
  ): Promise<CognitionMutationResult> {
    return this.#run(input.projectId, input.idempotencyKey, async (repository) =>
      repository.setCharacterEpistemicState(input, mutationIds(input.evidence.length)),
    );
  }

  public setAudienceDisclosureState(
    input: NarrativeSetAudienceDisclosureStateRequest['payload'],
  ): Promise<CognitionMutationResult> {
    return this.#run(input.projectId, input.idempotencyKey, async (repository) =>
      repository.setAudienceDisclosureState(input, mutationIds(input.evidence.length)),
    );
  }

  public async getCharacterKnowledge(
    input: NarrativeGetCharacterKnowledgeRequest['payload'],
  ): Promise<CharacterKnowledgeSnapshot> {
    return this.#query(input.projectId, (repository) => repository.getCharacterKnowledge(input));
  }

  public async getAudienceDisclosure(
    input: NarrativeGetAudienceDisclosureRequest['payload'],
  ): Promise<AudienceDisclosureSnapshot> {
    return this.#query(input.projectId, (repository) => repository.getAudienceDisclosure(input));
  }

  #run(
    projectId: string,
    idempotencyKey: string,
    action: (repository: SqliteNarrativeCognitionRepository) => Promise<CognitionMutationResult>,
  ): Promise<CognitionMutationResult> {
    const key = `${projectId}:${idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) return running;
    const task = this.#execute(projectId, action).finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, task);
    return task;
  }

  async #execute(
    projectId: string,
    action: (repository: SqliteNarrativeCognitionRepository) => Promise<CognitionMutationResult>,
  ): Promise<CognitionMutationResult> {
    const result = await this.#query(projectId, action);
    this.options.logger.info('narrative.cognition-mutated', {
      projectId,
      storyBaselineId: result.baseline.storyBaselineId,
    });
    return result;
  }

  async #query<T>(
    projectId: string,
    action: (repository: SqliteNarrativeCognitionRepository) => Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteNarrativeCognitionRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

export interface CognitionMutationIds {
  readonly auditId: string;
  readonly eventId: string;
  readonly evidenceIds: readonly string[];
  readonly factChangeSetId: string;
  readonly occurredAt: string;
  readonly recordId: string;
  readonly recordVersionId: string;
  readonly storyBaselineId: string;
  readonly terminationId: string;
}

function mutationIds(evidenceCount: number): CognitionMutationIds {
  return {
    auditId: randomUUID(),
    eventId: randomUUID(),
    evidenceIds: Array.from({ length: evidenceCount }, () => randomUUID()),
    factChangeSetId: randomUUID(),
    occurredAt: new Date().toISOString(),
    recordId: randomUUID(),
    recordVersionId: randomUUID(),
    storyBaselineId: randomUUID(),
    terminationId: randomUUID(),
  };
}
