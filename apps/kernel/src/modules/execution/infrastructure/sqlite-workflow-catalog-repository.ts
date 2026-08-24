import path from 'node:path';

import {
  workflowDependencyReviewSchema,
  workflowImportCandidateSchema,
  workflowProfileVersionSchema,
  workflowValidationReportSchema,
  type WorkflowCatalog,
  type WorkflowDependencyReview,
  type WorkflowImportCandidate,
  type WorkflowProfileVersion,
  type WorkflowValidationReport,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import { WorkflowCatalogError } from '../domain/workflow-catalog';

export type WorkflowCommandOperation = 'import' | 'publish' | 'review' | 'revoke' | 'validate';
export type WorkflowCommandResult =
  | WorkflowDependencyReview
  | WorkflowImportCandidate
  | WorkflowProfileVersion
  | WorkflowValidationReport;

interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly operation: WorkflowCommandOperation;
  readonly resultJson: string;
  readonly resultKind: 'candidate' | 'profile' | 'review' | 'validation';
}

export interface WorkflowPersistenceIds {
  readonly auditId: string;
  readonly eventId: string;
}

export class SqliteWorkflowCatalogRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteWorkflowCatalogRepository {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    if (
      database
        .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
        .get('0022_project_workflow_catalog') === undefined
    ) {
      database.close();
      throw new WorkflowCatalogError(
        'DEPENDENCY_ERROR',
        'Workflow Catalog storage is unavailable.',
      );
    }
    return new SqliteWorkflowCatalogRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public replay(
    operation: WorkflowCommandOperation,
    idempotencyKey: string,
    fingerprint: string,
  ): WorkflowCommandResult | undefined {
    const row = this.database
      .prepare(
        `SELECT operation, intent_fingerprint AS intentFingerprint,
          result_kind AS resultKind, result_json AS resultJson
        FROM execution_workflow_commands WHERE idempotency_key = ?`,
      )
      .get(idempotencyKey) as ReceiptRow | undefined;
    if (row === undefined) return undefined;
    if (row.operation !== operation || row.intentFingerprint !== fingerprint) {
      throw new WorkflowCatalogError(
        'CONFLICT',
        'Idempotency key was used for another Workflow Catalog intent.',
      );
    }
    return parseResult(row.resultKind, row.resultJson);
  }

  public getCandidate(candidateId: string): WorkflowImportCandidate {
    return this.#getSnapshot(
      `SELECT project_id AS projectId, snapshot_json AS snapshotJson
       FROM execution_workflow_import_candidates WHERE candidate_id = ?`,
      candidateId,
      workflowImportCandidateSchema,
      'Workflow Import Candidate was not found.',
    );
  }

  public getLatestValidation(candidateId: string): WorkflowValidationReport | null {
    const row = this.database
      .prepare(
        `SELECT snapshot_json AS snapshotJson FROM execution_workflow_validation_reports
         WHERE project_id = ? AND candidate_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      )
      .get(this.projectId, candidateId) as { readonly snapshotJson: string } | undefined;
    return row === undefined ? null : parseJson(row.snapshotJson, workflowValidationReportSchema);
  }

  public listReviews(candidateId: string): readonly WorkflowDependencyReview[] {
    return this.#listSnapshots(
      `SELECT snapshot_json AS snapshotJson FROM execution_workflow_dependency_reviews
       WHERE project_id = ? AND candidate_id = ? ORDER BY created_at ASC, rowid ASC`,
      [candidateId],
      workflowDependencyReviewSchema,
    );
  }

  public getProfile(profileVersionId: string): WorkflowProfileVersion {
    return this.#getSnapshot(
      `SELECT project_id AS projectId, snapshot_json AS snapshotJson
       FROM execution_workflow_profile_versions WHERE profile_version_id = ?`,
      profileVersionId,
      workflowProfileVersionSchema,
      'Workflow Profile Version was not found.',
    );
  }

  public getLatestProfile(profileId: string): WorkflowProfileVersion | null {
    const row = this.database
      .prepare(
        `SELECT snapshot_json AS snapshotJson FROM execution_workflow_profile_versions
         WHERE project_id = ? AND profile_id = ? ORDER BY version DESC LIMIT 1`,
      )
      .get(this.projectId, profileId) as { readonly snapshotJson: string } | undefined;
    return row === undefined ? null : parseJson(row.snapshotJson, workflowProfileVersionSchema);
  }

  public getCatalog(limit = 2_000): WorkflowCatalog {
    const candidates = this.#listSnapshots(
      `SELECT snapshot_json AS snapshotJson FROM execution_workflow_import_candidates
       WHERE project_id = ? ORDER BY created_at DESC, candidate_id DESC LIMIT ?`,
      [limit + 1],
      workflowImportCandidateSchema,
    );
    const dependencyReviews = this.#listSnapshots(
      `SELECT snapshot_json AS snapshotJson FROM execution_workflow_dependency_reviews
       WHERE project_id = ? ORDER BY created_at DESC, review_id DESC LIMIT ?`,
      [limit + 1],
      workflowDependencyReviewSchema,
    );
    const profiles = this.#listSnapshots(
      `SELECT snapshot_json AS snapshotJson FROM execution_workflow_profile_versions
       WHERE project_id = ? ORDER BY published_at DESC, profile_version_id DESC LIMIT ?`,
      [limit + 1],
      workflowProfileVersionSchema,
    );
    const validationReports = this.#listSnapshots(
      `SELECT snapshot_json AS snapshotJson FROM execution_workflow_validation_reports
       WHERE project_id = ? ORDER BY created_at DESC, validation_report_id DESC LIMIT ?`,
      [limit + 1],
      workflowValidationReportSchema,
    );
    return {
      candidates: [...candidates.slice(0, limit)],
      dependencyReviews: [...dependencyReviews.slice(0, limit)],
      isTruncated: [candidates, dependencyReviews, profiles, validationReports].some(
        (items) => items.length > limit,
      ),
      profiles: [...profiles.slice(0, limit)],
      projectId: this.projectId,
      validationReports: [...validationReports.slice(0, limit)],
    };
  }

  public saveCandidate(input: {
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: WorkflowPersistenceIds;
    readonly result: WorkflowImportCandidate;
  }): WorkflowImportCandidate {
    this.database.transaction(() => {
      const result = input.result;
      this.database
        .prepare(
          `INSERT INTO execution_workflow_import_candidates (
            candidate_id, project_id, author_workflow_artifact_id, api_workflow_artifact_id,
            status, created_at, snapshot_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          result.candidateId,
          this.projectId,
          result.manifest.authorWorkflowArtifact.artifactId,
          result.manifest.apiWorkflowArtifact.artifactId,
          result.status,
          result.createdAt,
          JSON.stringify(result),
        );
      this.#complete({
        aggregateId: result.candidateId,
        eventType: 'WorkflowImportCandidateCreated',
        fingerprint: input.fingerprint,
        idempotencyKey: input.idempotencyKey,
        occurredAt: result.createdAt,
        operation: 'import',
        persistenceIds: input.persistenceIds,
        result,
        resultKind: 'candidate',
      });
    })();
    return input.result;
  }

  public saveValidation(input: {
    readonly candidate: WorkflowImportCandidate;
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: WorkflowPersistenceIds;
    readonly result: WorkflowValidationReport;
  }): WorkflowValidationReport {
    this.database.transaction(() => {
      const result = input.result;
      this.database
        .prepare(
          `INSERT INTO execution_workflow_validation_reports (
            validation_report_id, candidate_id, project_id, status, runtime_status,
            created_at, snapshot_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          result.validationReportId,
          result.candidateId,
          this.projectId,
          result.status,
          result.runtime.status,
          result.createdAt,
          JSON.stringify(result),
        );
      this.database
        .prepare(
          `UPDATE execution_workflow_import_candidates SET status = ?, snapshot_json = ?
           WHERE candidate_id = ? AND project_id = ?`,
        )
        .run(
          input.candidate.status,
          JSON.stringify(input.candidate),
          result.candidateId,
          this.projectId,
        );
      this.#complete({
        aggregateId: result.candidateId,
        eventType: 'WorkflowValidationCompleted',
        fingerprint: input.fingerprint,
        idempotencyKey: input.idempotencyKey,
        occurredAt: result.createdAt,
        operation: 'validate',
        persistenceIds: input.persistenceIds,
        result,
        resultKind: 'validation',
      });
    })();
    return input.result;
  }

  public saveReview(input: {
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: WorkflowPersistenceIds;
    readonly result: WorkflowDependencyReview;
  }): WorkflowDependencyReview {
    this.database.transaction(() => {
      const result = input.result;
      this.database
        .prepare(
          `INSERT INTO execution_workflow_dependency_reviews (
            review_id, candidate_id, dependency_id, project_id, decision, created_at, snapshot_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          result.reviewId,
          result.candidateId,
          result.dependencyId,
          this.projectId,
          result.decision,
          result.createdAt,
          JSON.stringify(result),
        );
      this.#complete({
        aggregateId: result.candidateId,
        eventType: 'WorkflowDependencyReviewed',
        fingerprint: input.fingerprint,
        idempotencyKey: input.idempotencyKey,
        occurredAt: result.createdAt,
        operation: 'review',
        persistenceIds: input.persistenceIds,
        result,
        resultKind: 'review',
      });
    })();
    return input.result;
  }

  public saveProfile(input: {
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: WorkflowPersistenceIds;
    readonly result: WorkflowProfileVersion;
  }): WorkflowProfileVersion {
    this.database.transaction(() => {
      const result = input.result;
      this.database
        .prepare(
          `INSERT INTO execution_workflow_profiles (profile_id, project_id, created_at)
           VALUES (?, ?, ?) ON CONFLICT(profile_id) DO NOTHING`,
        )
        .run(result.profileId, this.projectId, result.createdAt);
      this.database
        .prepare(
          `INSERT INTO execution_workflow_profile_versions (
            profile_version_id, profile_id, candidate_id, validation_report_id, project_id,
            version, status, content_hash, published_at, revoked_at, snapshot_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        )
        .run(
          result.profileVersionId,
          result.profileId,
          result.candidateId,
          result.validationReportId,
          this.projectId,
          result.version,
          result.status,
          result.contentHash,
          result.publishedAt,
          JSON.stringify(result),
        );
      this.#complete({
        aggregateId: result.profileVersionId,
        eventType: 'WorkflowProfilePublished',
        fingerprint: input.fingerprint,
        idempotencyKey: input.idempotencyKey,
        occurredAt: result.publishedAt,
        operation: 'publish',
        persistenceIds: input.persistenceIds,
        result,
        resultKind: 'profile',
      });
    })();
    return input.result;
  }

  public saveRevocation(input: {
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: WorkflowPersistenceIds;
    readonly result: WorkflowProfileVersion;
  }): WorkflowProfileVersion {
    const revocation = input.result.revocation;
    if (revocation === null) {
      throw new WorkflowCatalogError('INTERNAL_ERROR', 'Revocation details are missing.');
    }
    this.database.transaction(() => {
      this.database
        .prepare(
          `UPDATE execution_workflow_profile_versions
           SET status = 'revoked', revoked_at = ?, snapshot_json = ?
           WHERE profile_version_id = ? AND project_id = ?`,
        )
        .run(
          revocation.revokedAt,
          JSON.stringify(input.result),
          input.result.profileVersionId,
          this.projectId,
        );
      this.#complete({
        aggregateId: input.result.profileVersionId,
        eventType: 'WorkflowProfileRevoked',
        fingerprint: input.fingerprint,
        idempotencyKey: input.idempotencyKey,
        occurredAt: revocation.revokedAt,
        operation: 'revoke',
        persistenceIds: input.persistenceIds,
        result: input.result,
        resultKind: 'profile',
      });
    })();
    return input.result;
  }

  #complete(input: {
    readonly aggregateId: string;
    readonly eventType:
      | 'WorkflowDependencyReviewed'
      | 'WorkflowImportCandidateCreated'
      | 'WorkflowProfilePublished'
      | 'WorkflowProfileRevoked'
      | 'WorkflowValidationCompleted';
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly occurredAt: string;
    readonly operation: WorkflowCommandOperation;
    readonly persistenceIds: WorkflowPersistenceIds;
    readonly result: WorkflowCommandResult;
    readonly resultKind: ReceiptRow['resultKind'];
  }): void {
    const resultJson = JSON.stringify(input.result);
    this.database
      .prepare(
        `INSERT INTO execution_workflow_commands (
          idempotency_key, project_id, operation, intent_fingerprint, result_kind,
          result_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.idempotencyKey,
        this.projectId,
        input.operation,
        input.fingerprint,
        input.resultKind,
        resultJson,
        input.occurredAt,
      );
    const payload = JSON.stringify({ aggregateId: input.aggregateId });
    this.database
      .prepare(
        `INSERT INTO execution_workflow_audit_log (
          audit_id, project_id, aggregate_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.persistenceIds.auditId,
        this.projectId,
        input.aggregateId,
        input.eventType,
        input.occurredAt,
        payload,
      );
    this.database
      .prepare(
        `INSERT INTO execution_workflow_outbox (
          event_id, project_id, aggregate_id, event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        input.persistenceIds.eventId,
        this.projectId,
        input.aggregateId,
        input.eventType,
        input.occurredAt,
        payload,
      );
  }

  #getSnapshot<T>(
    sql: string,
    id: string,
    schema: { parse(value: unknown): T },
    message: string,
  ): T {
    const row = this.database.prepare(sql).get(id) as
      { readonly projectId: string; readonly snapshotJson: string } | undefined;
    if (row === undefined || row.projectId !== this.projectId) {
      throw new WorkflowCatalogError('NOT_FOUND', message);
    }
    return parseJson(row.snapshotJson, schema);
  }

  #listSnapshots<T>(
    sql: string,
    parameters: readonly unknown[],
    schema: { parse(value: unknown): T },
  ): readonly T[] {
    const rows = this.database.prepare(sql).all(this.projectId, ...parameters) as readonly {
      readonly snapshotJson: string;
    }[];
    return rows.map((row) => parseJson(row.snapshotJson, schema));
  }
}

function parseResult(kind: ReceiptRow['resultKind'], json: string): WorkflowCommandResult {
  switch (kind) {
    case 'candidate':
      return parseJson(json, workflowImportCandidateSchema);
    case 'profile':
      return parseJson(json, workflowProfileVersionSchema);
    case 'review':
      return parseJson(json, workflowDependencyReviewSchema);
    case 'validation':
      return parseJson(json, workflowValidationReportSchema);
  }
}

function parseJson<T>(json: string, schema: { parse(value: unknown): T }): T {
  try {
    return schema.parse(JSON.parse(json) as unknown);
  } catch (error) {
    throw new WorkflowCatalogError(
      'DEPENDENCY_ERROR',
      'Workflow Catalog contains invalid persisted data.',
      false,
      { cause: error },
    );
  }
}
