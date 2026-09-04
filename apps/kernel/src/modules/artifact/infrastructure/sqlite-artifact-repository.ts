import path from 'node:path';

import Database from 'better-sqlite3';

import {
  ArtifactError,
  type ArtifactGeneratedOperation,
  type ArtifactImportOperation,
  type ArtifactListState,
  type ArtifactMediaType,
  type ArtifactRecord,
  type ArtifactState,
  type GeneratedArtifactMediaType,
} from '../domain/artifact';
import type {
  ArtifactRepository,
  ArtifactRepositoryFactory,
  CompleteArtifactImportInput,
  MutateArtifactInput,
  ProjectScope,
  ReserveArtifactImportInput,
  ReserveGeneratedArtifactInput,
} from '../application/ports';

interface ArtifactRow {
  readonly artifactId: string;
  readonly byteSize: number;
  readonly displayName: string;
  readonly importedAt: string;
  readonly mediaType: string;
  readonly relativePath: string;
  readonly sha256: string;
  readonly state: string;
  readonly storeId: string;
  readonly trashedAt: string | null;
}

interface ImportOperationRow {
  readonly artifactId: string | null;
  readonly displayName: string;
  readonly expectedByteSize: number;
  readonly expectedModifiedAtMilliseconds: number;
  readonly failureCode: string | null;
  readonly idempotencyKey: string;
  readonly intentFingerprint: string;
  readonly operationId: string;
  readonly projectId: string;
  readonly stagingFileName: string;
  readonly state: string;
}

interface GeneratedOperationRow {
  readonly artifactId: string | null;
  readonly displayName: string;
  readonly expectedByteSize: number;
  readonly expectedMediaType: GeneratedArtifactMediaType;
  readonly expectedSha256: string;
  readonly failureCode: string | null;
  readonly idempotencyKey: string;
  readonly intentFingerprint: string;
  readonly modelId: string;
  readonly operationId: string;
  readonly projectId: string;
  readonly promptHash: string;
  readonly providerId: string;
  readonly sourceKind: 'media_generation';
  readonly sourceRef: string;
  readonly stagingFileName: string;
  readonly state: string;
}

export class SqliteArtifactRepositoryFactory implements ArtifactRepositoryFactory {
  public async open(scope: ProjectScope): Promise<ArtifactRepository> {
    return SqliteArtifactRepository.open(scope);
  }
}

class SqliteArtifactRepository implements ArtifactRepository {
  readonly #database: Database.Database;
  readonly #projectId: string;

  private constructor(database: Database.Database, projectId: string) {
    this.#database = database;
    this.#projectId = projectId;
  }

  public static async open(scope: ProjectScope): Promise<SqliteArtifactRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('journal_mode = WAL');
    database.pragma('foreign_keys = ON');
    database.pragma('busy_timeout = 5000');
    database.pragma('synchronous = NORMAL');
    const migration = database
      .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
      .get('0004_project_artifact_store');

    if (migration === undefined) {
      database.close();
      throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact storage is not initialized.');
    }

    return new SqliteArtifactRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.#database.close();
    return Promise.resolve();
  }

  public async reserveGenerated(
    input: ReserveGeneratedArtifactInput,
  ): Promise<ArtifactGeneratedOperation> {
    if (input.projectId !== this.#projectId) {
      throw new ArtifactError('NOT_FOUND', 'Project was not found.');
    }
    this.#database
      .prepare(
        `INSERT INTO artifact_generated_operations (
          operation_id, project_id, idempotency_key, intent_fingerprint,
          source_kind, source_ref, provider_id, model_id, prompt_hash,
          display_name, expected_byte_size, expected_media_type, expected_sha256,
          staging_file_name,
          state, artifact_id, failure_code, created_at, updated_at
        ) VALUES (
          @operationId, @projectId, @idempotencyKey, @intentFingerprint,
          @sourceKind, @sourceRef, @providerId, @modelId, @promptHash,
          @displayName, @expectedByteSize, @expectedMediaType, @expectedSha256,
          @stagingFileName,
          'pending', NULL, NULL, @createdAt, @createdAt
        ) ON CONFLICT(idempotency_key) DO NOTHING`,
      )
      .run(input);
    const operation = this.#readGeneratedByIdempotencyKey(input.idempotencyKey);
    if (operation === undefined) {
      throw new ArtifactError('INTERNAL_ERROR', 'Generated Artifact could not be reserved.');
    }
    return operation;
  }

  public async reserveImport(input: ReserveArtifactImportInput): Promise<ArtifactImportOperation> {
    if (input.projectId !== this.#projectId) {
      throw new ArtifactError('NOT_FOUND', 'Project was not found.');
    }

    this.#database
      .prepare(
        `INSERT INTO artifact_import_operations (
          operation_id, project_id, idempotency_key, intent_fingerprint, grant_id,
          display_name, expected_byte_size, expected_modified_at_ms, staging_file_name,
          state, artifact_id, failure_code, created_at, updated_at
        ) VALUES (
          @operationId, @projectId, @idempotencyKey, @intentFingerprint, @grantId,
          @displayName, @expectedByteSize, @expectedModifiedAtMilliseconds, @stagingFileName,
          'pending', NULL, NULL, @createdAt, @createdAt
        ) ON CONFLICT(idempotency_key) DO NOTHING`,
      )
      .run(input);
    const operation = this.#readImportByIdempotencyKey(input.idempotencyKey);

    if (operation === undefined) {
      throw new ArtifactError('INTERNAL_ERROR', 'Artifact import could not be reserved.');
    }

    return operation;
  }

  public async markImportProcessing(operationId: string, occurredAt: string): Promise<void> {
    const result = this.#database
      .prepare(
        `UPDATE artifact_import_operations
        SET state = 'processing', failure_code = NULL, updated_at = ?
        WHERE operation_id = ? AND project_id = ? AND state IN ('pending', 'failed', 'processing')`,
      )
      .run(occurredAt, operationId, this.#projectId);

    if (result.changes === 0) {
      const operation = this.#readImportByOperationId(operationId);
      if (operation?.state !== 'succeeded') {
        throw new ArtifactError('CONFLICT', 'Artifact import cannot be resumed.');
      }
    }
  }

  public async markGeneratedProcessing(operationId: string, occurredAt: string): Promise<void> {
    const result = this.#database
      .prepare(
        `UPDATE artifact_generated_operations
        SET state = 'processing', failure_code = NULL, updated_at = ?
        WHERE operation_id = ? AND project_id = ? AND state IN ('pending', 'failed', 'processing')`,
      )
      .run(occurredAt, operationId, this.#projectId);
    if (result.changes === 0) {
      const operation = this.#readGeneratedByOperationId(operationId);
      if (operation?.state !== 'succeeded') {
        throw new ArtifactError('CONFLICT', 'Generated Artifact cannot be resumed.');
      }
    }
  }

  public async completeImport(input: CompleteArtifactImportInput): Promise<ArtifactRecord> {
    if (input.projectId !== this.#projectId) {
      throw new ArtifactError('NOT_FOUND', 'Project was not found.');
    }

    return this.#database.transaction(() => {
      const operation = this.#readImportByOperationId(input.operationId);

      if (operation === undefined) {
        throw new ArtifactError('NOT_FOUND', 'Artifact import was not found.');
      }

      if (operation.state === 'succeeded' && operation.artifactId !== null) {
        return this.#requireArtifact(operation.artifactId);
      }

      let artifact = this.#findByHash(input.storeId, input.sha256);

      if (artifact === undefined) {
        this.#database
          .prepare(
            `INSERT INTO artifacts (
              artifact_id, project_id, store_id, sha256, byte_size, media_type,
              display_name, relative_path, state, created_at, updated_at, trashed_at
            ) VALUES (
              @artifactId, @projectId, @storeId, @sha256, @byteSize, @mediaType,
              @displayName, @relativePath, 'active', @occurredAt, @occurredAt, NULL
            )`,
          )
          .run({ ...input, displayName: operation.displayName });
        artifact = this.#requireArtifact(input.artifactId);
      } else {
        if (
          artifact.byteSize !== input.byteSize ||
          artifact.mediaType !== input.mediaType ||
          artifact.relativePath !== input.relativePath
        ) {
          throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact metadata integrity check failed.');
        }

        this.#database
          .prepare(
            `UPDATE artifacts
            SET display_name = ?, state = 'active', updated_at = ?, trashed_at = NULL
            WHERE artifact_id = ? AND project_id = ?`,
          )
          .run(operation.displayName, input.occurredAt, artifact.artifactId, this.#projectId);
        artifact = this.#requireArtifact(artifact.artifactId);
      }

      this.#database
        .prepare(
          `UPDATE artifact_import_operations
          SET state = 'succeeded', artifact_id = ?, failure_code = NULL, updated_at = ?
          WHERE operation_id = ? AND project_id = ?`,
        )
        .run(artifact.artifactId, input.occurredAt, operation.operationId, this.#projectId);
      this.#insertEvent(
        input.auditId,
        input.eventId,
        artifact.artifactId,
        'ArtifactImported',
        input.occurredAt,
        { reusedObject: artifact.artifactId !== input.artifactId },
      );
      return artifact;
    })();
  }

  public async completeGenerated(input: CompleteArtifactImportInput): Promise<ArtifactRecord> {
    if (input.projectId !== this.#projectId) {
      throw new ArtifactError('NOT_FOUND', 'Project was not found.');
    }
    return this.#database.transaction(() => {
      const operation = this.#readGeneratedByOperationId(input.operationId);
      if (operation === undefined) {
        throw new ArtifactError('NOT_FOUND', 'Generated Artifact operation was not found.');
      }
      if (operation.state === 'succeeded' && operation.artifactId !== null) {
        return this.#requireArtifact(operation.artifactId);
      }
      if (
        operation.expectedByteSize !== input.byteSize ||
        operation.expectedMediaType !== input.mediaType ||
        operation.expectedSha256 !== input.sha256
      ) {
        throw new ArtifactError('DEPENDENCY_ERROR', 'Generated Artifact content changed.');
      }
      let artifact = this.#findByHash(input.storeId, input.sha256);
      if (artifact === undefined) {
        this.#database
          .prepare(
            `INSERT INTO artifacts (
              artifact_id, project_id, store_id, sha256, byte_size, media_type,
              display_name, relative_path, state, created_at, updated_at, trashed_at
            ) VALUES (
              @artifactId, @projectId, @storeId, @sha256, @byteSize, @mediaType,
              @displayName, @relativePath, 'active', @occurredAt, @occurredAt, NULL
            )`,
          )
          .run({ ...input, displayName: operation.displayName });
        artifact = this.#requireArtifact(input.artifactId);
      } else {
        if (
          artifact.byteSize !== input.byteSize ||
          artifact.mediaType !== input.mediaType ||
          artifact.relativePath !== input.relativePath
        ) {
          throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact metadata integrity check failed.');
        }
        this.#database
          .prepare(
            `UPDATE artifacts
            SET display_name = ?, state = 'active', updated_at = ?, trashed_at = NULL
            WHERE artifact_id = ? AND project_id = ?`,
          )
          .run(operation.displayName, input.occurredAt, artifact.artifactId, this.#projectId);
        artifact = this.#requireArtifact(artifact.artifactId);
      }
      this.#database
        .prepare(
          `UPDATE artifact_generated_operations
          SET state = 'succeeded', artifact_id = ?, failure_code = NULL, updated_at = ?
          WHERE operation_id = ? AND project_id = ?`,
        )
        .run(artifact.artifactId, input.occurredAt, operation.operationId, this.#projectId);
      this.#insertEvent(
        input.auditId,
        input.eventId,
        artifact.artifactId,
        'ArtifactGenerated',
        input.occurredAt,
        {
          modelId: operation.provenance.modelId,
          promptHash: operation.provenance.promptHash,
          providerId: operation.provenance.providerId,
          reusedObject: artifact.artifactId !== input.artifactId,
          source: operation.provenance.source,
          sourceRef: operation.provenance.sourceRef,
        },
      );
      return artifact;
    })();
  }

  public async failImport(
    operationId: string,
    failureCode: string,
    occurredAt: string,
  ): Promise<void> {
    this.#database
      .prepare(
        `UPDATE artifact_import_operations
        SET state = 'failed', artifact_id = NULL, failure_code = ?, updated_at = ?
        WHERE operation_id = ? AND project_id = ? AND state != 'succeeded'`,
      )
      .run(failureCode, occurredAt, operationId, this.#projectId);
  }

  public async failGenerated(
    operationId: string,
    failureCode: string,
    occurredAt: string,
  ): Promise<void> {
    this.#database
      .prepare(
        `UPDATE artifact_generated_operations
        SET state = 'failed', artifact_id = NULL, failure_code = ?, updated_at = ?
        WHERE operation_id = ? AND project_id = ? AND state != 'succeeded'`,
      )
      .run(failureCode, occurredAt, operationId, this.#projectId);
  }

  public async findArtifact(artifactId: string): Promise<ArtifactRecord | undefined> {
    const row = this.#readArtifactRow(artifactId);
    return row === undefined ? undefined : mapArtifactRow(row);
  }

  public async list(limit: number, state: ArtifactListState): Promise<readonly ArtifactRecord[]> {
    const rows = this.#database
      .prepare(
        `SELECT
          artifact_id AS artifactId, byte_size AS byteSize, display_name AS displayName,
          created_at AS importedAt, media_type AS mediaType, relative_path AS relativePath,
          sha256, state, store_id AS storeId, trashed_at AS trashedAt
        FROM artifacts
        WHERE project_id = @projectId
          AND (@state = 'all' OR state = @state)
        ORDER BY created_at DESC, artifact_id ASC
        LIMIT @limit`,
      )
      .all({ limit, projectId: this.#projectId, state }) as readonly ArtifactRow[];
    return rows.map(mapArtifactRow);
  }

  public async listImportsForMaintenance(): Promise<readonly ArtifactImportOperation[]> {
    const rows = this.#database
      .prepare(
        `SELECT
          operation_id AS operationId, project_id AS projectId,
          idempotency_key AS idempotencyKey, intent_fingerprint AS intentFingerprint,
          display_name AS displayName, expected_byte_size AS expectedByteSize,
          expected_modified_at_ms AS expectedModifiedAtMilliseconds,
          staging_file_name AS stagingFileName, state, artifact_id AS artifactId,
          failure_code AS failureCode
        FROM artifact_import_operations
        WHERE project_id = ? AND state IN ('failed', 'pending', 'processing', 'succeeded')
        ORDER BY created_at, operation_id`,
      )
      .all(this.#projectId) as readonly ImportOperationRow[];
    return rows.map(mapImportRow);
  }

  public async listGeneratedForMaintenance(): Promise<readonly ArtifactGeneratedOperation[]> {
    const rows = this.#database
      .prepare(
        `${GENERATED_OPERATION_SELECTION}
        WHERE project_id = ? AND state IN ('failed', 'pending', 'processing', 'succeeded')
        ORDER BY created_at, operation_id`,
      )
      .all(this.#projectId) as readonly GeneratedOperationRow[];
    return rows.map(mapGeneratedRow);
  }

  public async mutate(input: MutateArtifactInput): Promise<ArtifactRecord> {
    if (input.projectId !== this.#projectId) {
      throw new ArtifactError('NOT_FOUND', 'Project was not found.');
    }

    return this.#database.transaction(() => {
      const existing = this.#database
        .prepare(
          `SELECT artifact_id AS artifactId, operation
          FROM artifact_mutations WHERE idempotency_key = ?`,
        )
        .get(input.idempotencyKey) as
        { readonly artifactId: string; readonly operation: string } | undefined;

      if (existing !== undefined) {
        if (existing.artifactId !== input.artifactId || existing.operation !== input.operation) {
          throw new ArtifactError(
            'CONFLICT',
            'Idempotency key was already used for another Artifact request.',
          );
        }
        return this.#requireArtifact(input.artifactId);
      }

      const artifact = this.#requireArtifact(input.artifactId);
      const targetState: ArtifactState = input.operation === 'trash' ? 'trashed' : 'active';
      const trashedAt = targetState === 'trashed' ? input.occurredAt : null;
      this.#database
        .prepare(
          `UPDATE artifacts SET state = ?, trashed_at = ?, updated_at = ?
          WHERE artifact_id = ? AND project_id = ?`,
        )
        .run(targetState, trashedAt, input.occurredAt, artifact.artifactId, this.#projectId);
      this.#database
        .prepare(
          `INSERT INTO artifact_mutations
            (idempotency_key, artifact_id, operation, created_at)
          VALUES (?, ?, ?, ?)`,
        )
        .run(input.idempotencyKey, artifact.artifactId, input.operation, input.occurredAt);
      this.#insertEvent(
        input.auditId,
        input.eventId,
        artifact.artifactId,
        input.operation === 'trash' ? 'ArtifactTrashed' : 'ArtifactRestored',
        input.occurredAt,
        {},
      );
      return this.#requireArtifact(artifact.artifactId);
    })();
  }

  #findByHash(storeId: string, sha256: string): ArtifactRecord | undefined {
    const row = this.#database
      .prepare(
        `SELECT
          artifact_id AS artifactId, byte_size AS byteSize, display_name AS displayName,
          created_at AS importedAt, media_type AS mediaType, relative_path AS relativePath,
          sha256, state, store_id AS storeId, trashed_at AS trashedAt
        FROM artifacts WHERE project_id = ? AND store_id = ? AND sha256 = ?`,
      )
      .get(this.#projectId, storeId, sha256) as ArtifactRow | undefined;
    return row === undefined ? undefined : mapArtifactRow(row);
  }

  #readArtifactRow(artifactId: string): ArtifactRow | undefined {
    return this.#database
      .prepare(
        `SELECT
          artifact_id AS artifactId, byte_size AS byteSize, display_name AS displayName,
          created_at AS importedAt, media_type AS mediaType, relative_path AS relativePath,
          sha256, state, store_id AS storeId, trashed_at AS trashedAt
        FROM artifacts WHERE project_id = ? AND artifact_id = ?`,
      )
      .get(this.#projectId, artifactId) as ArtifactRow | undefined;
  }

  #requireArtifact(artifactId: string): ArtifactRecord {
    const row = this.#readArtifactRow(artifactId);
    if (row === undefined) throw new ArtifactError('NOT_FOUND', 'Artifact was not found.');
    return mapArtifactRow(row);
  }

  #readImportByIdempotencyKey(idempotencyKey: string): ArtifactImportOperation | undefined {
    const row = this.#database
      .prepare(
        `SELECT
          operation_id AS operationId, project_id AS projectId,
          idempotency_key AS idempotencyKey, intent_fingerprint AS intentFingerprint,
          display_name AS displayName, expected_byte_size AS expectedByteSize,
          expected_modified_at_ms AS expectedModifiedAtMilliseconds,
          staging_file_name AS stagingFileName, state, artifact_id AS artifactId,
          failure_code AS failureCode
        FROM artifact_import_operations WHERE idempotency_key = ?`,
      )
      .get(idempotencyKey) as ImportOperationRow | undefined;
    return row === undefined ? undefined : mapImportRow(row);
  }

  #readImportByOperationId(operationId: string): ArtifactImportOperation | undefined {
    const row = this.#database
      .prepare(
        `SELECT
          operation_id AS operationId, project_id AS projectId,
          idempotency_key AS idempotencyKey, intent_fingerprint AS intentFingerprint,
          display_name AS displayName, expected_byte_size AS expectedByteSize,
          expected_modified_at_ms AS expectedModifiedAtMilliseconds,
          staging_file_name AS stagingFileName, state, artifact_id AS artifactId,
          failure_code AS failureCode
        FROM artifact_import_operations WHERE project_id = ? AND operation_id = ?`,
      )
      .get(this.#projectId, operationId) as ImportOperationRow | undefined;
    return row === undefined ? undefined : mapImportRow(row);
  }

  #readGeneratedByIdempotencyKey(idempotencyKey: string): ArtifactGeneratedOperation | undefined {
    const row = this.#database
      .prepare(`${GENERATED_OPERATION_SELECTION} WHERE idempotency_key = ?`)
      .get(idempotencyKey) as GeneratedOperationRow | undefined;
    return row === undefined ? undefined : mapGeneratedRow(row);
  }

  #readGeneratedByOperationId(operationId: string): ArtifactGeneratedOperation | undefined {
    const row = this.#database
      .prepare(`${GENERATED_OPERATION_SELECTION} WHERE project_id = ? AND operation_id = ?`)
      .get(this.#projectId, operationId) as GeneratedOperationRow | undefined;
    return row === undefined ? undefined : mapGeneratedRow(row);
  }

  #insertEvent(
    auditId: string,
    eventId: string,
    artifactId: string,
    eventType: 'ArtifactGenerated' | 'ArtifactImported' | 'ArtifactRestored' | 'ArtifactTrashed',
    occurredAt: string,
    payload: Readonly<Record<string, unknown>>,
  ): void {
    const payloadJson = JSON.stringify(payload);
    this.#database
      .prepare(
        `INSERT INTO artifact_audit_log
          (audit_id, project_id, artifact_id, event_type, occurred_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(auditId, this.#projectId, artifactId, eventType, occurredAt, payloadJson);
    this.#database
      .prepare(
        `INSERT INTO artifact_outbox
          (event_id, project_id, artifact_id, event_type, occurred_at, payload_json, published_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(eventId, this.#projectId, artifactId, eventType, occurredAt, payloadJson);
  }
}

const GENERATED_OPERATION_SELECTION = `SELECT
  operation_id AS operationId, project_id AS projectId,
  idempotency_key AS idempotencyKey, intent_fingerprint AS intentFingerprint,
  source_kind AS sourceKind, source_ref AS sourceRef, provider_id AS providerId,
  model_id AS modelId, prompt_hash AS promptHash, display_name AS displayName,
  expected_byte_size AS expectedByteSize, expected_media_type AS expectedMediaType,
  expected_sha256 AS expectedSha256,
  staging_file_name AS stagingFileName, state, artifact_id AS artifactId,
  failure_code AS failureCode
FROM artifact_generated_operations`;

function mapArtifactRow(row: ArtifactRow): ArtifactRecord {
  if (
    (row.state !== 'active' && row.state !== 'trashed') ||
    (row.state === 'active' && row.trashedAt !== null) ||
    (row.state === 'trashed' && row.trashedAt === null)
  ) {
    throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact state is invalid.');
  }

  return {
    ...row,
    mediaType: row.mediaType as ArtifactMediaType,
    state: row.state,
  };
}

function mapImportRow(row: ImportOperationRow): ArtifactImportOperation {
  if (!['failed', 'pending', 'processing', 'succeeded'].includes(row.state)) {
    throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact import state is invalid.');
  }

  return {
    ...row,
    state: row.state as ArtifactImportOperation['state'],
  };
}

function mapGeneratedRow(row: GeneratedOperationRow): ArtifactGeneratedOperation {
  if (!['failed', 'pending', 'processing', 'succeeded'].includes(row.state)) {
    throw new ArtifactError('DEPENDENCY_ERROR', 'Generated Artifact state is invalid.');
  }
  return {
    artifactId: row.artifactId,
    displayName: row.displayName,
    expectedByteSize: row.expectedByteSize,
    expectedMediaType: row.expectedMediaType,
    expectedSha256: row.expectedSha256,
    failureCode: row.failureCode,
    idempotencyKey: row.idempotencyKey,
    intentFingerprint: row.intentFingerprint,
    operationId: row.operationId,
    projectId: row.projectId,
    provenance: {
      modelId: row.modelId,
      promptHash: row.promptHash,
      providerId: row.providerId,
      source: row.sourceKind,
      sourceRef: row.sourceRef,
    },
    stagingFileName: row.stagingFileName,
    state: row.state as ArtifactGeneratedOperation['state'],
  };
}
