import type {
  CreativeVocabularyRelease,
  NarrativeClassificationScopeSnapshot,
  NarrativeClassificationVersion,
  NarrativeOverview,
  NarrativeOntologySnapshot,
  NarrativeSetClassificationRequest,
} from '@narrativeos/contracts';

import {
  NarrativeError,
  assertDocumentArtifact,
  narrativeIntentFingerprint,
  normalizeNarrativeLogline,
  normalizeNarrativeTitle,
  type InitializeNarrativeIntent,
  type NarrativeOperation,
  type RegisterSourceDocumentIntent,
  type RegisterTargetRealizationIntent,
} from '../domain/narrative';
import {
  assessClassificationChanges,
  createClassificationChanges,
  normalizeClassificationReason,
  normalizeNarrativeClassificationSelection,
} from '../domain/classification';
import type {
  ArtifactReferenceResolver,
  Clock,
  IdGenerator,
  NarrativeLogger,
  NarrativeRepository,
  NarrativeRepositoryFactory,
  ProjectScopeResolver,
} from './ports';

interface WithIdempotencyKey {
  readonly idempotencyKey: string;
}

export interface NarrativeClassificationSnapshotData {
  readonly scopes: readonly NarrativeClassificationScopeSnapshot[];
  readonly vocabularyRelease: CreativeVocabularyRelease;
}

export class NarrativeService {
  readonly #artifacts: ArtifactReferenceResolver;
  readonly #clock: Clock;
  readonly #classificationInFlight = new Map<string, Promise<NarrativeClassificationVersion>>();
  readonly #idGenerator: IdGenerator;
  readonly #inFlight = new Map<string, Promise<NarrativeOverview>>();
  readonly #logger: NarrativeLogger;
  readonly #projectScopes: ProjectScopeResolver;
  readonly #repositories: NarrativeRepositoryFactory;

  public constructor(options: {
    readonly artifacts: ArtifactReferenceResolver;
    readonly clock: Clock;
    readonly idGenerator: IdGenerator;
    readonly logger: NarrativeLogger;
    readonly projectScopes: ProjectScopeResolver;
    readonly repositories: NarrativeRepositoryFactory;
  }) {
    this.#artifacts = options.artifacts;
    this.#clock = options.clock;
    this.#idGenerator = options.idGenerator;
    this.#logger = options.logger;
    this.#projectScopes = options.projectScopes;
    this.#repositories = options.repositories;
  }

  public initialize(
    input: InitializeNarrativeIntent & WithIdempotencyKey,
  ): Promise<NarrativeOverview> {
    const intent: InitializeNarrativeIntent = {
      logline: normalizeNarrativeLogline(input.logline),
      mode: input.mode,
      projectId: input.projectId,
      title: normalizeNarrativeTitle(input.title),
    };
    return this.#runIdempotent(
      input.idempotencyKey,
      'initialize',
      intent,
      async (repository, fingerprint) => {
        const createdAt = this.#clock.now();
        return repository.initialize({
          ...intent,
          auditId: this.#idGenerator.generate(),
          createdAt,
          eventId: this.#idGenerator.generate(),
          idempotencyKey: input.idempotencyKey,
          intentFingerprint: fingerprint,
          mainBranchId: this.#idGenerator.generate(),
          mainRealityFrameId: this.#idGenerator.generate(),
          narrativeProjectId: this.#idGenerator.generate(),
          ontologyAuditId: this.#idGenerator.generate(),
          ontologyBindingVersionId: this.#idGenerator.generate(),
          ontologyEventId: this.#idGenerator.generate(),
          storyBaselineId: this.#idGenerator.generate(),
          storyDesignVersionId: this.#idGenerator.generate(),
          targetCanonScopeId: this.#idGenerator.generate(),
        });
      },
    );
  }

  public async getOverview(projectId: string): Promise<NarrativeOverview | null> {
    const scope = await this.#projectScopes.resolveProjectScope(projectId);
    const repository = await this.#repositories.open(scope);
    try {
      return await repository.getOverview();
    } finally {
      await repository.close();
    }
  }

  public async getOntology(projectId: string): Promise<NarrativeOntologySnapshot> {
    const scope = await this.#projectScopes.resolveProjectScope(projectId);
    const repository = await this.#repositories.open(scope);
    try {
      return await repository.getOntologySnapshot();
    } finally {
      await repository.close();
    }
  }

  public async getClassificationSnapshotData(
    projectId: string,
  ): Promise<NarrativeClassificationSnapshotData> {
    const scope = await this.#projectScopes.resolveProjectScope(projectId);
    const repository = await this.#repositories.open(scope);
    try {
      const [scopes, vocabularyRelease] = await Promise.all([
        repository.getClassificationScopes(),
        repository.getVocabularyRelease(),
      ]);
      return { scopes, vocabularyRelease };
    } finally {
      await repository.close();
    }
  }

  public setClassification(
    input: NarrativeSetClassificationRequest['payload'],
  ): Promise<NarrativeClassificationVersion> {
    const key = `${input.projectId}:${input.idempotencyKey}`;
    const running = this.#classificationInFlight.get(key);
    if (running !== undefined) return running;

    const task = this.#executeSetClassification(input).finally(() =>
      this.#classificationInFlight.delete(key),
    );
    this.#classificationInFlight.set(key, task);
    return task;
  }

  public registerSourceDocument(
    input: RegisterSourceDocumentIntent & WithIdempotencyKey,
  ): Promise<NarrativeOverview> {
    const intent: RegisterSourceDocumentIntent = {
      artifactId: input.artifactId,
      projectId: input.projectId,
      sourceDocumentType: input.sourceDocumentType,
      title: normalizeNarrativeTitle(input.title),
    };
    return this.#runIdempotent(
      input.idempotencyKey,
      'registerSourceDocument',
      intent,
      async (repository, fingerprint) => {
        const overview = await repository.getOverview();
        if (overview === null)
          throw new NarrativeError('CONFLICT', 'Narrative is not initialized.');
        if (overview.mode !== 'adaptation') {
          throw new NarrativeError('CONFLICT', 'Source documents require an adaptation Narrative.');
        }
        const artifact = await resolveDocumentArtifact(
          this.#artifacts,
          input.projectId,
          input.artifactId,
        );
        return repository.registerSourceDocument({
          ...intent,
          artifact,
          auditId: this.#idGenerator.generate(),
          canonScopeId: this.#idGenerator.generate(),
          createdAt: this.#clock.now(),
          eventId: this.#idGenerator.generate(),
          idempotencyKey: input.idempotencyKey,
          intentFingerprint: fingerprint,
          sourceDocumentVersionId: this.#idGenerator.generate(),
          sourceWorkId: this.#idGenerator.generate(),
        });
      },
    );
  }

  public registerTargetRealization(
    input: RegisterTargetRealizationIntent & WithIdempotencyKey,
  ): Promise<NarrativeOverview> {
    const intent: RegisterTargetRealizationIntent = {
      artifactId: input.artifactId,
      projectId: input.projectId,
      realizationType: input.realizationType,
      title: normalizeNarrativeTitle(input.title),
    };
    return this.#runIdempotent(
      input.idempotencyKey,
      'registerTargetRealization',
      intent,
      async (repository, fingerprint) => {
        const overview = await repository.getOverview();
        if (overview === null)
          throw new NarrativeError('CONFLICT', 'Narrative is not initialized.');
        if (overview.mode !== 'original') {
          throw new NarrativeError(
            'CONFLICT',
            'Adaptation target realization requires an Adaptation Plan.',
          );
        }
        const artifact = await resolveDocumentArtifact(
          this.#artifacts,
          input.projectId,
          input.artifactId,
        );
        return repository.registerTargetRealization({
          ...intent,
          artifact,
          auditId: this.#idGenerator.generate(),
          createdAt: this.#clock.now(),
          eventId: this.#idGenerator.generate(),
          idempotencyKey: input.idempotencyKey,
          intentFingerprint: fingerprint,
          narrativeRealizationId: this.#idGenerator.generate(),
          narrativeRealizationVersionId: this.#idGenerator.generate(),
        });
      },
    );
  }

  #runIdempotent<TIntent extends { readonly projectId: string }>(
    idempotencyKey: string,
    operation: NarrativeOperation,
    intent: TIntent,
    write: (repository: NarrativeRepository, fingerprint: string) => Promise<NarrativeOverview>,
  ): Promise<NarrativeOverview> {
    const key = `${intent.projectId}:${idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) return running;

    const task = this.#executeIdempotent(idempotencyKey, operation, intent, write).finally(() =>
      this.#inFlight.delete(key),
    );
    this.#inFlight.set(key, task);
    return task;
  }

  async #executeIdempotent<TIntent extends { readonly projectId: string }>(
    idempotencyKey: string,
    operation: NarrativeOperation,
    intent: TIntent,
    write: (repository: NarrativeRepository, fingerprint: string) => Promise<NarrativeOverview>,
  ): Promise<NarrativeOverview> {
    const projectId = intent.projectId;
    const scope = await this.#projectScopes.resolveProjectScope(projectId);
    const repository = await this.#repositories.open(scope);
    const fingerprint = narrativeIntentFingerprint(intent);
    try {
      const receipt = await repository.findCommand(idempotencyKey);
      if (receipt !== undefined) {
        if (receipt.operation !== operation || receipt.intentFingerprint !== fingerprint) {
          throw new NarrativeError(
            'CONFLICT',
            'Idempotency key was already used for another Narrative request.',
          );
        }
        const overview = await repository.getOverview();
        if (overview === null)
          throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative receipt has no result.');
        return overview;
      }
      const result = await write(repository, fingerprint);
      this.#logger.info(`narrative.${operation}`, { projectId });
      return result;
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      if (isConstraintError(error)) {
        throw new NarrativeError('CONFLICT', 'Narrative request conflicts with existing state.');
      }
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative storage request failed.', false, {
        cause: error,
      });
    } finally {
      await repository.close();
    }
  }

  async #executeSetClassification(
    input: NarrativeSetClassificationRequest['payload'],
  ): Promise<NarrativeClassificationVersion> {
    const scope = await this.#projectScopes.resolveProjectScope(input.projectId);
    const repository = await this.#repositories.open(scope);
    try {
      const vocabularyRelease = await repository.getVocabularyRelease();
      if (input.vocabularyReleaseId !== vocabularyRelease.vocabularyReleaseId) {
        throw new NarrativeError('VALIDATION_ERROR', 'Vocabulary Release is not available.');
      }
      const selection = normalizeNarrativeClassificationSelection(
        input.selection,
        vocabularyRelease.terms,
      );
      const reason = normalizeClassificationReason(input.reason);
      const intent = {
        canonScopeId: input.canonScopeId,
        expectedCurrentVersionId: input.expectedCurrentVersionId,
        projectId: input.projectId,
        reason,
        selection,
        vocabularyReleaseId: input.vocabularyReleaseId,
      };
      const fingerprint = narrativeIntentFingerprint(intent);
      const receipt = await repository.findClassificationCommand(input.idempotencyKey);
      if (receipt !== undefined) {
        if (receipt.intentFingerprint !== fingerprint) {
          throw new NarrativeError(
            'CONFLICT',
            'Idempotency key was already used for another Narrative classification request.',
          );
        }
        const replay = await repository.getClassificationVersion(
          receipt.resultClassificationVersionId,
        );
        if (replay === undefined) {
          throw new NarrativeError(
            'DEPENDENCY_ERROR',
            'Narrative classification receipt has no result.',
          );
        }
        return replay;
      }

      const scopes = await repository.getClassificationScopes();
      const targetScope = scopes.find(
        (item) => item.canonScope.canonScopeId === input.canonScopeId,
      );
      if (targetScope === undefined) {
        throw new NarrativeError('NOT_FOUND', 'Canon Scope was not found.');
      }
      const current = targetScope.currentClassification;
      if ((current?.narrativeClassificationVersionId ?? null) !== input.expectedCurrentVersionId) {
        throw new NarrativeError('CONFLICT', 'Narrative classification version has changed.');
      }
      const changes = createClassificationChanges(current?.selection ?? null, selection);
      if (changes.length === 0) {
        throw new NarrativeError('CONFLICT', 'Narrative classification has no changes.');
      }
      const impacts = assessClassificationChanges(changes);
      const createdAt = this.#clock.now();
      const result = await repository.setClassification({
        auditId: this.#idGenerator.generate(),
        canonScopeId: input.canonScopeId,
        changeSetId: this.#idGenerator.generate(),
        changes,
        createdAt,
        eventId: this.#idGenerator.generate(),
        expectedCurrentVersionId: input.expectedCurrentVersionId,
        idempotencyKey: input.idempotencyKey,
        impactAssessmentId: this.#idGenerator.generate(),
        impacts,
        intentFingerprint: fingerprint,
        narrativeClassificationVersionId: this.#idGenerator.generate(),
        projectId: input.projectId,
        reason,
        selection,
        vocabularyReleaseId: input.vocabularyReleaseId,
      });
      this.#logger.info('narrative.setClassification', {
        canonScopeId: input.canonScopeId,
        projectId: input.projectId,
      });
      return result;
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      if (isConstraintError(error)) {
        throw new NarrativeError(
          'CONFLICT',
          'Narrative classification conflicts with existing state.',
        );
      }
      throw new NarrativeError(
        'DEPENDENCY_ERROR',
        'Narrative classification storage request failed.',
        false,
        { cause: error },
      );
    } finally {
      await repository.close();
    }
  }
}

function isConstraintError(error: unknown): boolean {
  return error instanceof Error && error.message.includes('SQLITE_CONSTRAINT');
}

async function resolveDocumentArtifact(
  artifacts: ArtifactReferenceResolver,
  projectId: string,
  artifactId: string,
) {
  try {
    return assertDocumentArtifact(await artifacts.resolveActiveArtifactRef(projectId, artifactId));
  } catch (error) {
    if (error instanceof NarrativeError) throw error;
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error.code === 'CONFLICT' || error.code === 'NOT_FOUND' || error.code === 'VALIDATION_ERROR')
    ) {
      throw new NarrativeError(
        error.code,
        error instanceof Error ? error.message : 'Artifact cannot be used by Narrative.',
      );
    }
    throw error;
  }
}
