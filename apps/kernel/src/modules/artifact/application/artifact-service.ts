import { createHash } from 'node:crypto';

import {
  ArtifactError,
  artifactGeneratedIntentFingerprint,
  artifactImportIntentFingerprint,
  normalizeGeneratedArtifactIntent,
  normalizeArtifactImportIntent,
  projectArtifactStoreId,
  toPublicArtifactRecord,
  type ArtifactListState,
  type ArtifactMediaType,
  type GeneratedArtifactProvenance,
  type GeneratedArtifactMediaType,
  type PublicArtifactRecord,
  type TrustedFileGrant,
} from '../domain/artifact';
import type {
  ArtifactLogger,
  ArtifactObjectStore,
  ArtifactRepository,
  ArtifactRepositoryFactory,
  Clock,
  IdGenerator,
  ProjectScope,
  ProjectScopeResolver,
} from './ports';

export interface ImportArtifactInput {
  readonly fileGrantId: string;
  readonly grant: TrustedFileGrant;
  readonly idempotencyKey: string;
  readonly projectId: string;
}

export interface MutateArtifactInput {
  readonly artifactId: string;
  readonly idempotencyKey: string;
  readonly projectId: string;
}

export interface PersistGeneratedArtifactInput {
  readonly bytes: Uint8Array;
  readonly displayName: string;
  readonly idempotencyKey: string;
  readonly mediaType: GeneratedArtifactMediaType;
  readonly projectId: string;
  readonly provenance: GeneratedArtifactProvenance;
}

const MAXIMUM_IMAGE_PREVIEW_BYTE_SIZE = 33_554_432;
const MAXIMUM_MEDIA_PREVIEW_BYTE_SIZE = 134_217_728;

export class ArtifactService {
  readonly #clock: Clock;
  readonly #idGenerator: IdGenerator;
  readonly #inFlight = new Map<string, Promise<PublicArtifactRecord>>();
  readonly #logger: ArtifactLogger;
  readonly #objectStore: ArtifactObjectStore;
  readonly #projectScopes: ProjectScopeResolver;
  readonly #repositories: ArtifactRepositoryFactory;

  public constructor(options: {
    readonly clock: Clock;
    readonly idGenerator: IdGenerator;
    readonly logger: ArtifactLogger;
    readonly objectStore: ArtifactObjectStore;
    readonly projectScopes: ProjectScopeResolver;
    readonly repositories: ArtifactRepositoryFactory;
  }) {
    this.#clock = options.clock;
    this.#idGenerator = options.idGenerator;
    this.#logger = options.logger;
    this.#objectStore = options.objectStore;
    this.#projectScopes = options.projectScopes;
    this.#repositories = options.repositories;
  }

  public importArtifact(input: ImportArtifactInput): Promise<PublicArtifactRecord> {
    const key = `import:${input.projectId}:${input.idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) return running;

    const task = this.#importArtifact(input).finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, task);
    return task;
  }

  public persistGeneratedArtifact(
    input: PersistGeneratedArtifactInput,
  ): Promise<PublicArtifactRecord> {
    const key = `generated:${input.projectId}:${input.idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) return running;
    const task = this.#persistGeneratedArtifact(input).finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, task);
    return task;
  }

  public async listArtifacts(
    projectId: string,
    state: ArtifactListState,
    limit: number,
  ): Promise<readonly PublicArtifactRecord[]> {
    const { repository } = await this.#openProject(projectId);
    try {
      return (await repository.list(limit, state)).map(toPublicArtifactRecord);
    } finally {
      await repository.close();
    }
  }

  public async resolveActiveArtifactRef(
    projectId: string,
    artifactId: string,
  ): Promise<PublicArtifactRecord> {
    const { repository } = await this.#openProject(projectId);
    try {
      const artifact = await repository.findArtifact(artifactId);
      if (artifact === undefined) {
        throw new ArtifactError('NOT_FOUND', 'Artifact was not found.');
      }
      if (artifact.state !== 'active') {
        throw new ArtifactError('CONFLICT', 'Artifact is not active.');
      }
      return toPublicArtifactRecord(artifact);
    } finally {
      await repository.close();
    }
  }

  public async readVerifiedJsonArtifact(
    projectId: string,
    artifactId: string,
    maximumByteSize = 2_097_152,
  ): Promise<{ readonly artifact: PublicArtifactRecord; readonly text: string }> {
    const { repository, scope } = await this.#openProject(projectId);
    try {
      const artifact = await repository.findArtifact(artifactId);
      if (artifact === undefined) {
        throw new ArtifactError('NOT_FOUND', 'Artifact was not found.');
      }
      const text = await this.#objectStore.readVerifiedText(
        scope.projectRoot,
        artifact,
        maximumByteSize,
      );
      try {
        const parsed = JSON.parse(text) as unknown;
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          throw new Error('JSON root must be an object.');
        }
      } catch (error) {
        throw new ArtifactError('VALIDATION_ERROR', 'Artifact is not a valid JSON object.', false, {
          cause: error,
        });
      }
      return { artifact: toPublicArtifactRecord(artifact), text };
    } finally {
      await repository.close();
    }
  }

  public async readImagePreview(
    projectId: string,
    artifactId: string,
  ): Promise<{
    readonly bytes: Uint8Array;
    readonly mediaType: Extract<
      ArtifactMediaType,
      'image/gif' | 'image/jpeg' | 'image/png' | 'image/webp'
    >;
    readonly sha256: string;
  }> {
    const { repository, scope } = await this.#openProject(projectId);
    try {
      const artifact = await repository.findArtifact(artifactId);
      if (artifact === undefined) {
        throw new ArtifactError('NOT_FOUND', 'Artifact was not found.');
      }
      if (artifact.state !== 'active') {
        throw new ArtifactError('CONFLICT', 'Artifact is not active.');
      }
      if (
        !['image/gif', 'image/jpeg', 'image/png', 'image/webp'].includes(artifact.mediaType) ||
        artifact.byteSize > MAXIMUM_IMAGE_PREVIEW_BYTE_SIZE
      ) {
        throw new ArtifactError('VALIDATION_ERROR', 'Artifact is not an eligible image preview.');
      }
      const mediaType = artifact.mediaType as Extract<
        ArtifactMediaType,
        'image/gif' | 'image/jpeg' | 'image/png' | 'image/webp'
      >;
      return {
        bytes: await this.#objectStore.readVerifiedBytes(
          scope.projectRoot,
          artifact,
          MAXIMUM_IMAGE_PREVIEW_BYTE_SIZE,
        ),
        mediaType,
        sha256: artifact.sha256,
      };
    } finally {
      await repository.close();
    }
  }

  public async readMediaPreview(
    projectId: string,
    artifactId: string,
  ): Promise<{
    readonly bytes: Uint8Array;
    readonly mediaType: Extract<
      ArtifactMediaType,
      'audio/mpeg' | 'audio/wav' | 'video/mp4' | 'video/quicktime'
    >;
    readonly sha256: string;
  }> {
    const { repository, scope } = await this.#openProject(projectId);
    try {
      const artifact = await repository.findArtifact(artifactId);
      if (artifact === undefined) {
        throw new ArtifactError('NOT_FOUND', 'Artifact was not found.');
      }
      if (artifact.state !== 'active') {
        throw new ArtifactError('CONFLICT', 'Artifact is not active.');
      }
      if (
        !['audio/mpeg', 'audio/wav', 'video/mp4', 'video/quicktime'].includes(artifact.mediaType) ||
        artifact.byteSize > MAXIMUM_MEDIA_PREVIEW_BYTE_SIZE
      ) {
        throw new ArtifactError('VALIDATION_ERROR', 'Artifact is not an eligible media preview.');
      }
      const mediaType = artifact.mediaType as Extract<
        ArtifactMediaType,
        'audio/mpeg' | 'audio/wav' | 'video/mp4' | 'video/quicktime'
      >;
      return {
        bytes: await this.#objectStore.readVerifiedBytes(
          scope.projectRoot,
          artifact,
          MAXIMUM_MEDIA_PREVIEW_BYTE_SIZE,
        ),
        mediaType,
        sha256: artifact.sha256,
      };
    } finally {
      await repository.close();
    }
  }

  public trashArtifact(input: MutateArtifactInput): Promise<PublicArtifactRecord> {
    return this.#mutateArtifact(input, 'trash');
  }

  public restoreArtifact(input: MutateArtifactInput): Promise<PublicArtifactRecord> {
    return this.#mutateArtifact(input, 'restore');
  }

  public async reconcileProjects(): Promise<void> {
    const scopes = await this.#projectScopes.listProjectScopesForMaintenance();
    for (const scope of scopes) {
      try {
        await this.#reconcileProject(scope);
      } catch {
        this.#logger.error('artifact.reconcile-project-failed', { projectId: scope.projectId });
      }
    }
  }

  async #importArtifact(input: ImportArtifactInput): Promise<PublicArtifactRecord> {
    if (
      input.fileGrantId !== input.grant.grantId ||
      Date.parse(input.grant.expiresAt) <= Date.parse(this.#clock.now())
    ) {
      throw new ArtifactError('VALIDATION_ERROR', 'File grant is invalid or expired.');
    }

    const intent = normalizeArtifactImportIntent({
      displayName: input.grant.displayName,
      expectedByteSize: input.grant.byteSize,
      expectedModifiedAtMilliseconds: input.grant.modifiedAtMilliseconds,
    });
    const scope = await this.#projectScopes.resolveProjectScope(input.projectId);
    const repository = await this.#repositories.open(scope);
    const now = this.#clock.now();
    const operationId = this.#idGenerator.generate();
    let reservedOperationId: string | undefined;

    try {
      const operation = await repository.reserveImport({
        createdAt: now,
        ...intent,
        grantId: input.grant.grantId,
        idempotencyKey: input.idempotencyKey,
        intentFingerprint: artifactImportIntentFingerprint(intent),
        operationId,
        projectId: scope.projectId,
        stagingFileName: `${operationId}.part`,
      });
      reservedOperationId = operation.operationId;

      if (operation.intentFingerprint !== artifactImportIntentFingerprint(intent)) {
        throw new ArtifactError(
          'CONFLICT',
          'Idempotency key was already used for another Artifact import.',
        );
      }

      if (operation.state === 'succeeded' && operation.artifactId !== null) {
        const artifact = await repository.findArtifact(operation.artifactId);
        if (artifact === undefined) {
          throw new ArtifactError('DEPENDENCY_ERROR', 'Imported Artifact record is missing.');
        }
        return toPublicArtifactRecord(artifact);
      }

      await repository.markImportProcessing(operation.operationId, this.#clock.now());
      const object = await this.#objectStore.ingest(scope.projectRoot, operation, input.grant);
      const artifact = await repository.completeImport({
        ...object,
        artifactId: this.#idGenerator.generate(),
        auditId: this.#idGenerator.generate(),
        eventId: this.#idGenerator.generate(),
        occurredAt: this.#clock.now(),
        operationId: operation.operationId,
        projectId: scope.projectId,
        storeId: projectArtifactStoreId(scope.projectId),
      });
      try {
        await this.#objectStore.finalize(scope.projectRoot, operation);
      } catch {
        this.#logger.error('artifact.staging-cleanup-failed', {
          operationId: operation.operationId,
          projectId: scope.projectId,
        });
      }
      this.#logger.info('artifact.imported', {
        artifactId: artifact.artifactId,
        projectId: scope.projectId,
      });
      return toPublicArtifactRecord(artifact);
    } catch (error) {
      if (reservedOperationId !== undefined) {
        await repository.failImport(
          reservedOperationId,
          error instanceof ArtifactError ? `ARTIFACT_${error.code}` : 'ARTIFACT_IMPORT_FAILED',
          this.#clock.now(),
        );
      }
      throw error instanceof ArtifactError
        ? error
        : new ArtifactError('DEPENDENCY_ERROR', 'Artifact could not be imported.', true, {
            cause: error,
          });
    } finally {
      await repository.close();
    }
  }

  async #persistGeneratedArtifact(
    input: PersistGeneratedArtifactInput,
  ): Promise<PublicArtifactRecord> {
    const intent = normalizeGeneratedArtifactIntent({
      displayName: input.displayName,
      expectedByteSize: input.bytes.byteLength,
      expectedMediaType: input.mediaType,
      expectedSha256: createHash('sha256').update(input.bytes).digest('hex'),
      provenance: input.provenance,
    });
    const scope = await this.#projectScopes.resolveProjectScope(input.projectId);
    const repository = await this.#repositories.open(scope);
    const now = this.#clock.now();
    const operationId = this.#idGenerator.generate();
    let reservedOperationId: string | undefined;
    try {
      const operation = await repository.reserveGenerated({
        createdAt: now,
        displayName: intent.displayName,
        expectedByteSize: intent.expectedByteSize,
        expectedMediaType: intent.expectedMediaType,
        expectedSha256: intent.expectedSha256,
        idempotencyKey: input.idempotencyKey,
        intentFingerprint: artifactGeneratedIntentFingerprint(intent),
        modelId: intent.provenance.modelId,
        operationId,
        projectId: scope.projectId,
        promptHash: intent.provenance.promptHash,
        providerId: intent.provenance.providerId,
        sourceKind: intent.provenance.source,
        sourceRef: intent.provenance.sourceRef,
        stagingFileName: `generated-${operationId}.part`,
      });
      reservedOperationId = operation.operationId;
      if (operation.intentFingerprint !== artifactGeneratedIntentFingerprint(intent)) {
        throw new ArtifactError(
          'CONFLICT',
          'Idempotency key was already used for different generated media.',
        );
      }
      if (operation.state === 'succeeded' && operation.artifactId !== null) {
        const artifact = await repository.findArtifact(operation.artifactId);
        if (artifact === undefined) {
          throw new ArtifactError('DEPENDENCY_ERROR', 'Generated Artifact record is missing.');
        }
        return toPublicArtifactRecord(artifact);
      }
      await repository.markGeneratedProcessing(operation.operationId, this.#clock.now());
      const object = await this.#objectStore.ingestGenerated(
        scope.projectRoot,
        operation,
        input.bytes,
      );
      const artifact = await repository.completeGenerated({
        ...object,
        artifactId: this.#idGenerator.generate(),
        auditId: this.#idGenerator.generate(),
        eventId: this.#idGenerator.generate(),
        occurredAt: this.#clock.now(),
        operationId: operation.operationId,
        projectId: scope.projectId,
        storeId: projectArtifactStoreId(scope.projectId),
      });
      try {
        await this.#objectStore.finalize(scope.projectRoot, operation);
      } catch {
        this.#logger.error('artifact.generated-staging-cleanup-failed', {
          operationId: operation.operationId,
          projectId: scope.projectId,
        });
      }
      this.#logger.info('artifact.generated', {
        artifactId: artifact.artifactId,
        projectId: scope.projectId,
      });
      return toPublicArtifactRecord(artifact);
    } catch (error) {
      if (reservedOperationId !== undefined) {
        await repository.failGenerated(
          reservedOperationId,
          error instanceof ArtifactError ? `ARTIFACT_${error.code}` : 'ARTIFACT_GENERATION_FAILED',
          this.#clock.now(),
        );
      }
      throw error instanceof ArtifactError
        ? error
        : new ArtifactError('DEPENDENCY_ERROR', 'Generated media could not be stored.', true, {
            cause: error,
          });
    } finally {
      await repository.close();
    }
  }

  async #mutateArtifact(
    input: MutateArtifactInput,
    operation: 'restore' | 'trash',
  ): Promise<PublicArtifactRecord> {
    const { repository, scope } = await this.#openProject(input.projectId);
    try {
      const artifact = await repository.mutate({
        artifactId: input.artifactId,
        auditId: this.#idGenerator.generate(),
        eventId: this.#idGenerator.generate(),
        idempotencyKey: input.idempotencyKey,
        occurredAt: this.#clock.now(),
        operation,
        projectId: scope.projectId,
      });
      return toPublicArtifactRecord(artifact);
    } finally {
      await repository.close();
    }
  }

  async #openProject(projectId: string): Promise<{
    readonly repository: ArtifactRepository;
    readonly scope: ProjectScope;
  }> {
    const scope = await this.#projectScopes.resolveProjectScope(projectId);
    return { repository: await this.#repositories.open(scope), scope };
  }

  async #reconcileProject(scope: ProjectScope): Promise<void> {
    const repository = await this.#repositories.open(scope);
    try {
      for (const operation of await repository.listImportsForMaintenance()) {
        if (operation.state === 'succeeded') {
          await this.#objectStore.finalize(scope.projectRoot, operation);
          continue;
        }
        const object = await this.#objectStore.reconcile(scope.projectRoot, operation);
        if (object === undefined) {
          await repository.failImport(
            operation.operationId,
            'ARTIFACT_STAGING_INCOMPLETE',
            this.#clock.now(),
          );
          continue;
        }
        await repository.completeImport({
          ...object,
          artifactId: this.#idGenerator.generate(),
          auditId: this.#idGenerator.generate(),
          eventId: this.#idGenerator.generate(),
          occurredAt: this.#clock.now(),
          operationId: operation.operationId,
          projectId: scope.projectId,
          storeId: projectArtifactStoreId(scope.projectId),
        });
        await this.#objectStore.finalize(scope.projectRoot, operation);
        this.#logger.info('artifact.import-recovered', {
          operationId: operation.operationId,
          projectId: scope.projectId,
        });
      }
      for (const operation of await repository.listGeneratedForMaintenance()) {
        if (operation.state === 'succeeded') {
          await this.#objectStore.finalize(scope.projectRoot, operation);
          continue;
        }
        const object = await this.#objectStore.reconcileGenerated(scope.projectRoot, operation);
        if (object === undefined) {
          await repository.failGenerated(
            operation.operationId,
            'ARTIFACT_STAGING_INCOMPLETE',
            this.#clock.now(),
          );
          continue;
        }
        await repository.completeGenerated({
          ...object,
          artifactId: this.#idGenerator.generate(),
          auditId: this.#idGenerator.generate(),
          eventId: this.#idGenerator.generate(),
          occurredAt: this.#clock.now(),
          operationId: operation.operationId,
          projectId: scope.projectId,
          storeId: projectArtifactStoreId(scope.projectId),
        });
        await this.#objectStore.finalize(scope.projectRoot, operation);
        this.#logger.info('artifact.generated-recovered', {
          operationId: operation.operationId,
          projectId: scope.projectId,
        });
      }
    } finally {
      await repository.close();
    }
  }
}
