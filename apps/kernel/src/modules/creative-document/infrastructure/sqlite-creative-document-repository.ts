import path from 'node:path';

import Database from 'better-sqlite3';

import {
  CreativeDocumentError,
  canonicalJson,
  type CreativeDocument,
  type CreativeDocumentAuthorType,
  type CreativeDocumentCommittedEvent,
  type CreativeDocumentDependency,
  type CreativeDocumentType,
  type CreativeDocumentVersion,
  type JsonObject,
} from '../domain/creative-document';
import type {
  CommitCreativeDocumentRecordInput,
  CommitCreativeDocumentResult,
  CreativeDocumentRepository,
  CreativeDocumentRepositoryFactory,
  CreativeDocumentCommandReceiptKey,
  ProjectScope,
} from '../application/ports';

const MIGRATION_ID = '0064_project_creative_documents';

interface DocumentRow {
  readonly createdAt: string;
  readonly currentVersionId: string;
  readonly documentId: string;
  readonly documentKey: string;
  readonly documentType: CreativeDocumentType;
  readonly projectId: string;
  readonly updatedAt: string;
}

interface VersionRow {
  readonly authorType: CreativeDocumentAuthorType;
  readonly changeSetJson: string;
  readonly changeSummary: string;
  readonly contentJson: string;
  readonly createdAt: string;
  readonly documentId: string;
  readonly modelId: string | null;
  readonly parentVersionId: string | null;
  readonly providerId: string | null;
  readonly skillName: string | null;
  readonly skillVersion: string | null;
  readonly versionId: string;
  readonly versionNumber: number;
}

interface DependencyRow {
  readonly dependencyKind: string;
  readonly targetDocumentId: string;
  readonly targetVersionId: string;
}

interface CommitRow {
  readonly documentId: string;
  readonly eventId: string;
  readonly inputHash: string;
  readonly occurredAt: string;
  readonly versionId: string;
}

export class SqliteCreativeDocumentRepositoryFactory implements CreativeDocumentRepositoryFactory {
  public open(scope: ProjectScope): Promise<CreativeDocumentRepository> {
    return Promise.resolve(SqliteCreativeDocumentRepository.open(scope));
  }
}

class SqliteCreativeDocumentRepository implements CreativeDocumentRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteCreativeDocumentRepository {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('journal_mode = WAL');
    database.pragma('foreign_keys = ON');
    database.pragma('busy_timeout = 5000');
    database.pragma('synchronous = NORMAL');
    const migration = database
      .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
      .get(MIGRATION_ID);
    if (migration === undefined) {
      database.close();
      throw new CreativeDocumentError(
        'DEPENDENCY_ERROR',
        'Creative document storage is not initialized.',
      );
    }
    return new SqliteCreativeDocumentRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public commit(input: CommitCreativeDocumentRecordInput): Promise<CommitCreativeDocumentResult> {
    return this.commitBatch([input], {
      projectId: input.projectId,
      operation: 'creative-document.write',
      idempotencyKey: input.idempotencyKey,
      intentHash: input.inputHash,
    }).then((results) => results[0]!);
  }

  public commitBatch(
    inputs: readonly CommitCreativeDocumentRecordInput[],
    command?: CreativeDocumentCommandReceiptKey,
  ): Promise<readonly CommitCreativeDocumentResult[]> {
    if (inputs.some((input) => input.projectId !== this.projectId)) {
      throw new CreativeDocumentError('NOT_FOUND', 'Project was not found.');
    }
    if (command === undefined && inputs.some((input) => input.skipIfUnchanged)) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        'Reusing an unchanged version requires a durable command receipt.',
      );
    }
    try {
      return Promise.resolve(
        this.database
          .transaction(() => {
            const replay = command === undefined ? undefined : this.readCommand(command);
            if (replay !== undefined) return replay;
            const results: CommitCreativeDocumentResult[] = [];
            for (const input of inputs) {
              const dependencies = input.batchDependencies.map((dependency) => {
                const target = results[dependency.inputIndex]?.document;
                if (target === undefined) {
                  throw new CreativeDocumentError(
                    'VALIDATION_ERROR',
                    'Batch dependency must reference an earlier document.',
                  );
                }
                return {
                  dependencyKind: dependency.dependencyKind,
                  targetDocumentId: target.documentId,
                  targetVersionId: target.current.versionId,
                };
              });
              results.push(
                this.commitInTransaction({
                  ...input,
                  dependencies: [...input.dependencies, ...dependencies],
                }),
              );
            }
            if (command !== undefined) {
              this.database
                .prepare(
                  `INSERT INTO creative_document_command_receipts
              (project_id, operation, idempotency_key, intent_hash, result_json, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
                )
                .run(
                  command.projectId,
                  command.operation,
                  command.idempotencyKey,
                  command.intentHash,
                  JSON.stringify(results),
                  inputs[0]!.createdAt,
                );
            }
            return results;
          })
          .immediate(),
      );
    } catch (error) {
      if (error instanceof CreativeDocumentError) throw error;
      throw new CreativeDocumentError(
        'INTERNAL_ERROR',
        'Creative document batch could not be saved.',
        { cause: error },
      );
    }
  }

  public findCommand(
    command: CreativeDocumentCommandReceiptKey,
  ): Promise<readonly CommitCreativeDocumentResult[] | undefined> {
    return Promise.resolve(this.readCommand(command));
  }

  private readCommand(
    command: CreativeDocumentCommandReceiptKey,
  ): readonly CommitCreativeDocumentResult[] | undefined {
    if (command.projectId !== this.projectId)
      throw new CreativeDocumentError('NOT_FOUND', 'Project was not found.');
    const row = this.database
      .prepare(
        `SELECT intent_hash AS intentHash, result_json AS resultJson
      FROM creative_document_command_receipts WHERE project_id = ? AND operation = ? AND idempotency_key = ?`,
      )
      .get(command.projectId, command.operation, command.idempotencyKey) as
      { intentHash: string; resultJson: string } | undefined;
    if (row === undefined) return undefined;
    if (row.intentHash !== command.intentHash) {
      throw new CreativeDocumentError(
        'CONFLICT',
        '同一操作标识已用于另一项修改，请为新的修改使用新的操作标识。',
      );
    }
    return (JSON.parse(row.resultJson) as CommitCreativeDocumentResult[]).map((result) => ({
      ...result,
      replayed: true,
    }));
  }

  public findCurrentById(documentId: string): Promise<CreativeDocument | undefined> {
    const row = this.database
      .prepare(`${documentSelectSql()} WHERE d.project_id = ? AND d.document_id = ?`)
      .get(this.projectId, documentId) as DocumentRow | undefined;
    return Promise.resolve(row === undefined ? undefined : this.hydrateDocument(row));
  }

  public findCurrentByKey(
    documentType: CreativeDocumentType,
    documentKey: string,
  ): Promise<CreativeDocument | undefined> {
    const row = this.database
      .prepare(
        `${documentSelectSql()}
        WHERE d.project_id = ? AND d.document_type = ? AND d.document_key = ?`,
      )
      .get(this.projectId, documentType, documentKey) as DocumentRow | undefined;
    return Promise.resolve(row === undefined ? undefined : this.hydrateDocument(row));
  }

  public findVersion(versionId: string): Promise<CreativeDocumentVersion | undefined> {
    const row = this.findVersionRow(versionId);
    if (row === undefined || !this.versionBelongsToProject(versionId)) {
      return Promise.resolve(undefined);
    }
    return Promise.resolve(this.hydrateVersion(row));
  }

  public listCurrentByType(
    documentType: CreativeDocumentType,
  ): Promise<readonly CreativeDocument[]> {
    const rows = this.database
      .prepare(
        `${documentSelectSql()}
        WHERE d.project_id = ? AND d.document_type = ?
        ORDER BY d.document_key`,
      )
      .all(this.projectId, documentType) as DocumentRow[];
    return Promise.resolve(rows.map((row) => this.hydrateDocument(row)));
  }

  public listVersions(documentId: string): Promise<readonly CreativeDocumentVersion[]> {
    const owner = this.database
      .prepare('SELECT 1 FROM creative_documents WHERE project_id = ? AND document_id = ?')
      .get(this.projectId, documentId);
    if (owner === undefined) return Promise.resolve([]);
    const rows = this.database
      .prepare(`${versionSelectSql()} WHERE v.document_id = ? ORDER BY v.version_number DESC`)
      .all(documentId) as VersionRow[];
    return Promise.resolve(rows.map((row) => this.hydrateVersion(row)));
  }

  private commitInTransaction(
    input: CommitCreativeDocumentRecordInput,
  ): CommitCreativeDocumentResult {
    const priorCommit = this.database
      .prepare(
        `SELECT c.input_hash AS inputHash, c.document_id AS documentId,
          c.version_id AS versionId, o.event_id AS eventId, o.occurred_at AS occurredAt
        FROM creative_document_commits c
        JOIN creative_document_outbox o ON o.version_id = c.version_id
        WHERE c.project_id = ? AND c.idempotency_key = ?`,
      )
      .get(input.projectId, input.idempotencyKey) as CommitRow | undefined;
    if (priorCommit !== undefined) {
      if (priorCommit.inputHash !== input.inputHash) {
        throw new CreativeDocumentError(
          'CONFLICT',
          'Idempotency key was already used for another creative document change.',
        );
      }
      return {
        document: this.requireDocument(priorCommit.documentId, priorCommit.versionId),
        event: this.committedEvent(
          priorCommit.documentId,
          priorCommit.versionId,
          priorCommit.eventId,
          priorCommit.occurredAt,
        ),
        replayed: true,
      };
    }

    const existing = this.database
      .prepare(
        `SELECT document_id AS documentId, current_version_id AS currentVersionId
        FROM creative_documents
        WHERE project_id = ? AND document_type = ? AND document_key = ?`,
      )
      .get(input.projectId, input.documentType, input.documentKey) as
      { readonly currentVersionId: string; readonly documentId: string } | undefined;
    if (existing === undefined && input.expectedCurrentVersionId !== null) {
      throw new CreativeDocumentError(
        'CONFLICT',
        'Creative document does not exist at expected version.',
      );
    }
    if (existing !== undefined && existing.currentVersionId !== input.expectedCurrentVersionId) {
      throw new CreativeDocumentError(
        'CONFLICT',
        'Creative document has changed since it was read.',
      );
    }
    if (input.requestedDocumentId !== null && existing?.documentId !== input.requestedDocumentId) {
      throw new CreativeDocumentError('CONFLICT', 'Creative document ID does not match its key.');
    }

    if (input.expectedSourceVersions) {
      const head = this.database.prepare(
        'SELECT current_version_id AS versionId FROM creative_documents WHERE project_id = ? AND document_id = ?',
      );
      for (const expected of input.expectedSourceVersions) {
        const actual = head.get(input.projectId, expected.documentId) as
          { versionId: string } | undefined;
        if (actual?.versionId !== expected.versionId)
          throw new CreativeDocumentError(
            'CONFLICT',
            '生成使用的正式来源已变化，未保存旧结果；请重新准备上下文。',
          );
      }
    }

    this.validateDependencies(input.dependencies);
    if (input.requireCurrentDependencies) {
      const head = this.database.prepare(
        'SELECT current_version_id AS versionId FROM creative_documents WHERE project_id = ? AND document_id = ?',
      );
      for (const dependency of input.dependencies) {
        const current = head.get(input.projectId, dependency.targetDocumentId) as
          { versionId: string } | undefined;
        if (current?.versionId !== dependency.targetVersionId)
          throw new CreativeDocumentError(
            'CONFLICT',
            '复核过的来源在保存前发生变化，请重新读取和核对。',
          );
      }
    }
    if (input.skipIfUnchanged && existing !== undefined) {
      const document = this.requireDocument(existing.documentId, existing.currentVersionId);
      const dependencyKeys = (dependencies: readonly CreativeDocumentDependency[]) =>
        dependencies
          .map(({ dependencyKind, targetDocumentId, targetVersionId }) =>
            JSON.stringify([dependencyKind, targetDocumentId, targetVersionId]),
          )
          .sort();
      if (
        canonicalJson(document.current.content) === canonicalJson(input.content) &&
        JSON.stringify(dependencyKeys(document.current.dependencies)) ===
          JSON.stringify(dependencyKeys(input.dependencies))
      ) {
        // The head check and reuse occur under the same write transaction. The
        // command receipt preserves this outcome even after a later real edit.
        return { document, event: null, replayed: false };
      }
    }

    const documentId = existing?.documentId ?? input.documentId;
    if (existing === undefined) {
      this.database
        .prepare(
          `INSERT INTO creative_documents (
            document_id, project_id, document_type, document_key,
            current_version_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, NULL, ?, ?)`,
        )
        .run(
          documentId,
          input.projectId,
          input.documentType,
          input.documentKey,
          input.createdAt,
          input.createdAt,
        );
    }

    const versionNumber =
      existing === undefined
        ? 1
        : (
            this.database
              .prepare(
                'SELECT version_number AS versionNumber FROM creative_document_versions WHERE version_id = ?',
              )
              .get(existing.currentVersionId) as { readonly versionNumber: number }
          ).versionNumber + 1;
    this.database
      .prepare(
        `INSERT INTO creative_document_versions (
          version_id, document_id, parent_version_id, version_number, content_json,
          change_summary, change_set_json, author_type, skill_name, skill_version,
          provider_id, model_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.versionId,
        documentId,
        existing?.currentVersionId ?? null,
        versionNumber,
        canonicalJson(input.content),
        input.changeSummary,
        canonicalJson(input.changeSet),
        input.authorType,
        input.skillName,
        input.skillVersion,
        input.providerId,
        input.modelId,
        input.createdAt,
      );
    const insertDependency = this.database.prepare(
      `INSERT INTO creative_document_dependencies (
        source_version_id, target_document_id, target_version_id, dependency_kind, created_at
      ) VALUES (?, ?, ?, ?, ?)`,
    );
    for (const dependency of input.dependencies) {
      insertDependency.run(
        input.versionId,
        dependency.targetDocumentId,
        dependency.targetVersionId,
        dependency.dependencyKind,
        input.createdAt,
      );
    }
    this.database
      .prepare(
        `UPDATE creative_documents
        SET current_version_id = ?, updated_at = ?
        WHERE project_id = ? AND document_id = ?`,
      )
      .run(input.versionId, input.createdAt, input.projectId, documentId);
    this.database
      .prepare(
        `INSERT INTO creative_document_commits (
          project_id, idempotency_key, input_hash, document_id, version_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.projectId,
        input.idempotencyKey,
        input.inputHash,
        documentId,
        input.versionId,
        input.createdAt,
      );
    this.database
      .prepare(
        `INSERT INTO creative_document_outbox (
          event_id, project_id, document_id, version_id, event_type,
          payload_json, occurred_at, published_at
        ) VALUES (?, ?, ?, ?, 'creative-document.committed', ?, ?, NULL)`,
      )
      .run(
        input.eventId,
        input.projectId,
        documentId,
        input.versionId,
        canonicalJson({
          documentId,
          documentKey: input.documentKey,
          documentType: input.documentType,
          projectId: input.projectId,
          versionId: input.versionId,
          versionNumber,
        }),
        input.createdAt,
      );
    return {
      document: this.requireDocument(documentId, input.versionId),
      event: this.committedEvent(documentId, input.versionId, input.eventId, input.createdAt),
      replayed: false,
    };
  }

  private committedEvent(
    documentId: string,
    versionId: string,
    eventId: string,
    occurredAt: string,
  ): CreativeDocumentCommittedEvent {
    const document = this.requireDocument(documentId, versionId);
    return {
      documentId,
      documentKey: document.documentKey,
      documentType: document.documentType,
      eventId,
      eventType: 'creative-document.committed',
      occurredAt,
      projectId: this.projectId,
      versionId,
      versionNumber: document.current.versionNumber,
    };
  }

  private validateDependencies(dependencies: readonly CreativeDocumentDependency[]): void {
    const findTarget = this.database.prepare(
      `SELECT 1
      FROM creative_document_versions v
      JOIN creative_documents d ON d.document_id = v.document_id
      WHERE d.project_id = ? AND d.document_id = ? AND v.version_id = ?`,
    );
    for (const dependency of dependencies) {
      if (
        findTarget.get(this.projectId, dependency.targetDocumentId, dependency.targetVersionId) ===
        undefined
      ) {
        throw new CreativeDocumentError(
          'DEPENDENCY_ERROR',
          'Creative document dependency does not exist in this project.',
        );
      }
    }
  }

  private requireDocument(documentId: string, versionId: string): CreativeDocument {
    const row = this.database
      .prepare(`${documentSelectSql()} WHERE d.project_id = ? AND d.document_id = ?`)
      .get(this.projectId, documentId) as DocumentRow | undefined;
    if (row === undefined) {
      throw new CreativeDocumentError('INTERNAL_ERROR', 'Committed creative document is missing.');
    }
    const versionRow = this.findVersionRow(versionId);
    if (versionRow === undefined || versionRow.documentId !== documentId) {
      throw new CreativeDocumentError(
        'INTERNAL_ERROR',
        'Committed creative document version is missing.',
      );
    }
    return { ...documentFromRow(row, this.hydrateVersion(versionRow)) };
  }

  private hydrateDocument(row: DocumentRow): CreativeDocument {
    const version = this.findVersionRow(row.currentVersionId);
    if (version === undefined) {
      throw new CreativeDocumentError('INTERNAL_ERROR', 'Creative document head is invalid.');
    }
    return documentFromRow(row, this.hydrateVersion(version));
  }

  private hydrateVersion(row: VersionRow): CreativeDocumentVersion {
    const dependencies = this.database
      .prepare(
        `SELECT dependency_kind AS dependencyKind,
          target_document_id AS targetDocumentId,
          target_version_id AS targetVersionId
        FROM creative_document_dependencies
        WHERE source_version_id = ?
        ORDER BY dependency_kind, target_document_id`,
      )
      .all(row.versionId) as DependencyRow[];
    return {
      authorType: row.authorType,
      changeSet: JSON.parse(row.changeSetJson) as JsonObject,
      changeSummary: row.changeSummary,
      content: JSON.parse(row.contentJson) as JsonObject,
      createdAt: row.createdAt,
      dependencies,
      documentId: row.documentId,
      modelId: row.modelId,
      parentVersionId: row.parentVersionId,
      providerId: row.providerId,
      skillName: row.skillName,
      skillVersion: row.skillVersion,
      versionId: row.versionId,
      versionNumber: row.versionNumber,
    };
  }

  private findVersionRow(versionId: string): VersionRow | undefined {
    return this.database.prepare(`${versionSelectSql()} WHERE v.version_id = ?`).get(versionId) as
      VersionRow | undefined;
  }

  private versionBelongsToProject(versionId: string): boolean {
    return (
      this.database
        .prepare(
          `SELECT 1
          FROM creative_document_versions v
          JOIN creative_documents d ON d.document_id = v.document_id
          WHERE d.project_id = ? AND v.version_id = ?`,
        )
        .get(this.projectId, versionId) !== undefined
    );
  }
}

function documentSelectSql(): string {
  return `SELECT d.document_id AS documentId, d.project_id AS projectId,
    d.document_type AS documentType, d.document_key AS documentKey,
    d.current_version_id AS currentVersionId,
    d.created_at AS createdAt, d.updated_at AS updatedAt
  FROM creative_documents d`;
}

function versionSelectSql(): string {
  return `SELECT v.version_id AS versionId, v.document_id AS documentId,
    v.parent_version_id AS parentVersionId, v.version_number AS versionNumber,
    v.content_json AS contentJson, v.change_summary AS changeSummary,
    v.change_set_json AS changeSetJson, v.author_type AS authorType,
    v.skill_name AS skillName, v.skill_version AS skillVersion,
    v.provider_id AS providerId, v.model_id AS modelId, v.created_at AS createdAt
  FROM creative_document_versions v`;
}

function documentFromRow(row: DocumentRow, current: CreativeDocumentVersion): CreativeDocument {
  return {
    createdAt: row.createdAt,
    current,
    documentId: row.documentId,
    documentKey: row.documentKey,
    documentType: row.documentType,
    projectId: row.projectId,
    updatedAt: row.updatedAt,
  };
}
