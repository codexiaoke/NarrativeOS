import type {
  DirectingKnowledgeBindingCollection,
  DirectingKnowledgeBindingVersion,
  ProjectBindDirectingKnowledgeRequest,
  ProjectGetDirectingKnowledgeBindingRequest,
  ProjectRollbackDirectingKnowledgeRequest,
} from '@narrativeos/contracts';
import type { DirectingKnowledgeLibraryService } from '../../library';
import {
  directingKnowledgeBindingIntentFingerprint,
  directingKnowledgeRollbackIntentFingerprint,
  normalizeDirectingKnowledgeBindingReason,
} from '../domain/directing-knowledge-binding';
import { WorkspaceProjectError } from '../domain/project';
import { SqliteDirectingKnowledgeBindingRepository } from '../infrastructure/sqlite-directing-knowledge-binding-repository';
import type { Clock, IdGenerator, ProjectScope, WorkspaceProjectLogger } from './ports';

interface ProjectScopeResolver {
  resolveProjectScope(projectId: string): Promise<ProjectScope>;
}

export class DirectingKnowledgeBindingService {
  readonly #inFlight = new Map<
    string,
    { readonly fingerprint: string; readonly task: Promise<DirectingKnowledgeBindingVersion> }
  >();

  public constructor(
    private readonly options: {
      readonly clock: Clock;
      readonly idGenerator: IdGenerator;
      readonly library: DirectingKnowledgeLibraryService;
      readonly logger: WorkspaceProjectLogger;
      readonly projectScopes: ProjectScopeResolver;
    },
  ) {}

  public bind(
    input: ProjectBindDirectingKnowledgeRequest['payload'],
  ): Promise<DirectingKnowledgeBindingVersion> {
    return this.#deduplicate(
      `${input.projectId}:${input.idempotencyKey}`,
      directingKnowledgeBindingIntentFingerprint(input),
      () => this.#executeBind(input),
    );
  }

  public rollback(
    input: ProjectRollbackDirectingKnowledgeRequest['payload'],
  ): Promise<DirectingKnowledgeBindingVersion> {
    return this.#deduplicate(
      `${input.projectId}:${input.idempotencyKey}`,
      directingKnowledgeRollbackIntentFingerprint(input),
      () => this.#executeRollback(input),
    );
  }

  public async get(
    input: ProjectGetDirectingKnowledgeBindingRequest['payload'],
  ): Promise<DirectingKnowledgeBindingCollection> {
    const repository = await this.#open(input.projectId);
    try {
      return repository.get(input);
    } finally {
      await repository.close();
    }
  }

  async #executeBind(
    input: ProjectBindDirectingKnowledgeRequest['payload'],
  ): Promise<DirectingKnowledgeBindingVersion> {
    this.#requireReleases(input.cinematicVocabularyReleaseId, input.directingRulePackReleaseId);
    const reason = normalizeDirectingKnowledgeBindingReason(input.reason);
    const normalized = { ...input, reason };
    const repository = await this.#open(input.projectId);
    try {
      const replay = repository.replayBind(normalized);
      if (replay !== undefined) return replay;
      const current = repository.getCurrent();
      if ((current?.bindingVersionId ?? null) !== input.expectedCurrentBindingVersionId) {
        throw new WorkspaceProjectError(
          'CONFLICT',
          'Directing Knowledge Binding changed concurrently.',
        );
      }
      if (
        current?.cinematicVocabularyReleaseId === input.cinematicVocabularyReleaseId &&
        current.directingRulePackReleaseId === input.directingRulePackReleaseId
      ) {
        throw new WorkspaceProjectError(
          'CONFLICT',
          'Directing Knowledge Binding has no release changes.',
        );
      }
      const result = repository.bind(normalized, this.#mutation(normalized, current));
      this.options.logger.info('workspace-project.directing-knowledge-bound', {
        bindingVersionId: result.bindingVersionId,
        projectId: result.projectId,
        version: result.version,
      });
      return result;
    } finally {
      await repository.close();
    }
  }

  async #executeRollback(
    input: ProjectRollbackDirectingKnowledgeRequest['payload'],
  ): Promise<DirectingKnowledgeBindingVersion> {
    const reason = normalizeDirectingKnowledgeBindingReason(input.reason);
    const normalized = { ...input, reason };
    const repository = await this.#open(input.projectId);
    try {
      const replay = repository.replayRollback(normalized);
      if (replay !== undefined) return replay;
      const current = repository.getCurrent();
      if (current?.bindingVersionId !== input.expectedCurrentBindingVersionId) {
        throw new WorkspaceProjectError(
          'CONFLICT',
          'Directing Knowledge Binding changed concurrently.',
        );
      }
      const target = repository.requireVersion(input.targetBindingVersionId);
      if (target.bindingVersionId === current.bindingVersionId) {
        throw new WorkspaceProjectError(
          'CONFLICT',
          'Cannot roll back to the current Directing Knowledge Binding.',
        );
      }
      this.#requireReleases(target.cinematicVocabularyReleaseId, target.directingRulePackReleaseId);
      const result = repository.rollback(normalized, target, this.#mutation(normalized, current));
      this.options.logger.info('workspace-project.directing-knowledge-rolled-back', {
        bindingVersionId: result.bindingVersionId,
        projectId: result.projectId,
        targetBindingVersionId: target.bindingVersionId,
        version: result.version,
      });
      return result;
    } finally {
      await repository.close();
    }
  }

  #requireReleases(vocabularyReleaseId: string, rulePackReleaseId: string): void {
    try {
      this.options.library.requireVocabularyRelease(vocabularyReleaseId);
      this.options.library.getRulePack(rulePackReleaseId);
    } catch (error) {
      throw new WorkspaceProjectError(
        error instanceof Error && 'code' in error && error.code === 'NOT_FOUND'
          ? 'VALIDATION_ERROR'
          : 'DEPENDENCY_ERROR',
        'Selected Directing Knowledge Release is unavailable.',
        false,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
  }

  #mutation(
    input:
      | ProjectBindDirectingKnowledgeRequest['payload']
      | ProjectRollbackDirectingKnowledgeRequest['payload'],
    current: DirectingKnowledgeBindingVersion | null,
  ) {
    return {
      auditId: this.options.idGenerator.generate(),
      bindingId: current?.bindingId ?? this.options.idGenerator.generate(),
      bindingVersionId: this.options.idGenerator.generate(),
      createdAt: this.options.clock.now(),
      eventId: this.options.idGenerator.generate(),
      intentFingerprint:
        'targetBindingVersionId' in input
          ? directingKnowledgeRollbackIntentFingerprint(input)
          : directingKnowledgeBindingIntentFingerprint(input),
    };
  }

  async #open(projectId: string): Promise<SqliteDirectingKnowledgeBindingRepository> {
    try {
      return SqliteDirectingKnowledgeBindingRepository.open(
        await this.options.projectScopes.resolveProjectScope(projectId),
      );
    } catch (error) {
      if (error instanceof WorkspaceProjectError) throw error;
      throw new WorkspaceProjectError(
        'DEPENDENCY_ERROR',
        'Project scope is unavailable for Directing Knowledge Binding.',
        false,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
  }

  #deduplicate(
    key: string,
    fingerprint: string,
    operation: () => Promise<DirectingKnowledgeBindingVersion>,
  ): Promise<DirectingKnowledgeBindingVersion> {
    const running = this.#inFlight.get(key);
    if (running !== undefined) {
      if (running.fingerprint !== fingerprint) {
        return Promise.reject(
          new WorkspaceProjectError(
            'CONFLICT',
            'Idempotency key was used for a different Directing Knowledge intent.',
          ),
        );
      }
      return running.task;
    }
    const task = operation().finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, { fingerprint, task });
    return task;
  }
}
