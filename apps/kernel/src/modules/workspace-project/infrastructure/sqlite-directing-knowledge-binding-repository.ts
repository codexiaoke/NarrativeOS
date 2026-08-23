import path from 'node:path';

import {
  directingKnowledgeBindingCollectionSchema,
  directingKnowledgeBindingVersionSchema,
  type DirectingKnowledgeBindingCollection,
  type DirectingKnowledgeBindingVersion,
  type ProjectBindDirectingKnowledgeRequest,
  type ProjectGetDirectingKnowledgeBindingRequest,
  type ProjectRollbackDirectingKnowledgeRequest,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import {
  directingKnowledgeBindingIntentFingerprint,
  directingKnowledgeRollbackIntentFingerprint,
} from '../domain/directing-knowledge-binding';
import { WorkspaceProjectError } from '../domain/project';

interface BindingMutation {
  readonly auditId: string;
  readonly bindingId: string;
  readonly bindingVersionId: string;
  readonly createdAt: string;
  readonly eventId: string;
  readonly intentFingerprint: string;
}

interface BindingRow {
  readonly bindingId: string;
  readonly bindingVersionId: string;
  readonly changeKind: DirectingKnowledgeBindingVersion['changeKind'];
  readonly cinematicVocabularyReleaseId: string;
  readonly createdAt: string;
  readonly createdBy: 'user';
  readonly directingRulePackReleaseId: string;
  readonly parentBindingVersionId: string | null;
  readonly projectId: string;
  readonly reason: string;
  readonly rolledBackToBindingVersionId: string | null;
  readonly version: number;
}

interface CommandRow {
  readonly intentFingerprint: string;
  readonly operation: 'bind' | 'rollback';
  readonly resultBindingVersionId: string;
}

export class SqliteDirectingKnowledgeBindingRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteDirectingKnowledgeBindingRepository {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    if (
      database
        .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
        .get('0016_project_directing_knowledge') === undefined
    ) {
      database.close();
      throw new WorkspaceProjectError(
        'DEPENDENCY_ERROR',
        'Directing Knowledge Binding storage is unavailable.',
      );
    }
    return new SqliteDirectingKnowledgeBindingRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public replayBind(
    input: ProjectBindDirectingKnowledgeRequest['payload'],
  ): DirectingKnowledgeBindingVersion | undefined {
    return this.#replay(
      input.idempotencyKey,
      'bind',
      directingKnowledgeBindingIntentFingerprint(input),
    );
  }

  public replayRollback(
    input: ProjectRollbackDirectingKnowledgeRequest['payload'],
  ): DirectingKnowledgeBindingVersion | undefined {
    return this.#replay(
      input.idempotencyKey,
      'rollback',
      directingKnowledgeRollbackIntentFingerprint(input),
    );
  }

  public getCurrent(): DirectingKnowledgeBindingVersion | null {
    const row = this.database
      .prepare(
        `SELECT current_binding_version_id AS bindingVersionId
        FROM project_directing_knowledge_current_bindings WHERE project_id = ?`,
      )
      .get(this.projectId) as { readonly bindingVersionId: string } | undefined;
    return row === undefined ? null : this.#readVersion(row.bindingVersionId);
  }

  public get(
    input: ProjectGetDirectingKnowledgeBindingRequest['payload'],
  ): DirectingKnowledgeBindingCollection {
    this.#assertProject(input.projectId);
    const currentBindingVersionId = this.getCurrent()?.bindingVersionId ?? null;
    const items =
      input.bindingVersionId === null
        ? (
            this.database
              .prepare(
                `SELECT binding_version_id AS bindingVersionId
                FROM project_directing_knowledge_binding_versions
                WHERE project_id = ? ORDER BY version DESC LIMIT 100`,
              )
              .all(this.projectId) as readonly { readonly bindingVersionId: string }[]
          ).map((row) => this.#readVersion(row.bindingVersionId))
        : [this.#readVersion(input.bindingVersionId)];
    return directingKnowledgeBindingCollectionSchema.parse({
      currentBindingVersionId,
      items,
      projectId: this.projectId,
      state: items.length === 0 ? 'empty' : 'ready',
    });
  }

  public bind(
    input: ProjectBindDirectingKnowledgeRequest['payload'],
    mutation: BindingMutation,
  ): DirectingKnowledgeBindingVersion {
    this.#assertProject(input.projectId);
    return this.#store(
      {
        changeKind: this.getCurrent() === null ? 'initial' : 'rebind',
        cinematicVocabularyReleaseId: input.cinematicVocabularyReleaseId,
        directingRulePackReleaseId: input.directingRulePackReleaseId,
        expectedCurrentBindingVersionId: input.expectedCurrentBindingVersionId,
        idempotencyKey: input.idempotencyKey,
        operation: 'bind',
        reason: input.reason,
        rolledBackToBindingVersionId: null,
      },
      mutation,
    );
  }

  public rollback(
    input: ProjectRollbackDirectingKnowledgeRequest['payload'],
    target: DirectingKnowledgeBindingVersion,
    mutation: BindingMutation,
  ): DirectingKnowledgeBindingVersion {
    this.#assertProject(input.projectId);
    return this.#store(
      {
        changeKind: 'rollback',
        cinematicVocabularyReleaseId: target.cinematicVocabularyReleaseId,
        directingRulePackReleaseId: target.directingRulePackReleaseId,
        expectedCurrentBindingVersionId: input.expectedCurrentBindingVersionId,
        idempotencyKey: input.idempotencyKey,
        operation: 'rollback',
        reason: input.reason,
        rolledBackToBindingVersionId: target.bindingVersionId,
      },
      mutation,
    );
  }

  public requireVersion(bindingVersionId: string): DirectingKnowledgeBindingVersion {
    return this.#readVersion(bindingVersionId);
  }

  #store(
    input: {
      readonly changeKind: DirectingKnowledgeBindingVersion['changeKind'];
      readonly cinematicVocabularyReleaseId: string;
      readonly directingRulePackReleaseId: string;
      readonly expectedCurrentBindingVersionId: string | null;
      readonly idempotencyKey: string;
      readonly operation: 'bind' | 'rollback';
      readonly reason: string;
      readonly rolledBackToBindingVersionId: string | null;
    },
    mutation: BindingMutation,
  ): DirectingKnowledgeBindingVersion {
    try {
      return this.database.transaction(() => {
        const replay = this.#replay(
          input.idempotencyKey,
          input.operation,
          mutation.intentFingerprint,
        );
        if (replay !== undefined) return replay;
        const current = this.getCurrent();
        if ((current?.bindingVersionId ?? null) !== input.expectedCurrentBindingVersionId) {
          throw new WorkspaceProjectError(
            'CONFLICT',
            'Directing Knowledge Binding changed concurrently.',
          );
        }
        const bindingId = current?.bindingId ?? mutation.bindingId;
        if (current === null) {
          this.database
            .prepare(
              `INSERT INTO project_directing_knowledge_bindings (
                binding_id, project_id, created_at
              ) VALUES (?, ?, ?)`,
            )
            .run(bindingId, this.projectId, mutation.createdAt);
        }
        const version = (current?.version ?? 0) + 1;
        this.database
          .prepare(
            `INSERT INTO project_directing_knowledge_binding_versions (
              binding_version_id, binding_id, project_id, version,
              cinematic_vocabulary_release_id, directing_rule_pack_release_id,
              parent_binding_version_id, change_kind, rolled_back_to_binding_version_id,
              reason, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
          )
          .run(
            mutation.bindingVersionId,
            bindingId,
            this.projectId,
            version,
            input.cinematicVocabularyReleaseId,
            input.directingRulePackReleaseId,
            current?.bindingVersionId ?? null,
            input.changeKind,
            input.rolledBackToBindingVersionId,
            input.reason,
            mutation.createdAt,
          );
        if (current === null) {
          this.database
            .prepare(
              `INSERT INTO project_directing_knowledge_current_bindings (
                binding_id, project_id, current_binding_version_id
              ) VALUES (?, ?, ?)`,
            )
            .run(bindingId, this.projectId, mutation.bindingVersionId);
        } else {
          const update = this.database
            .prepare(
              `UPDATE project_directing_knowledge_current_bindings
              SET current_binding_version_id = ?
              WHERE project_id = ? AND current_binding_version_id = ?`,
            )
            .run(mutation.bindingVersionId, this.projectId, input.expectedCurrentBindingVersionId);
          if (update.changes !== 1) {
            throw new WorkspaceProjectError(
              'CONFLICT',
              'Directing Knowledge Binding changed concurrently.',
            );
          }
        }
        const eventType =
          input.changeKind === 'rollback'
            ? 'DirectingKnowledgeBindingRolledBack'
            : 'DirectingKnowledgeBound';
        const payload = JSON.stringify({
          bindingVersionId: mutation.bindingVersionId,
          changeKind: input.changeKind,
          cinematicVocabularyReleaseId: input.cinematicVocabularyReleaseId,
          directingRulePackReleaseId: input.directingRulePackReleaseId,
          version,
        });
        this.database
          .prepare(
            `INSERT INTO project_directing_knowledge_commands (
              idempotency_key, project_id, operation, intent_fingerprint,
              result_binding_version_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(
            input.idempotencyKey,
            this.projectId,
            input.operation,
            mutation.intentFingerprint,
            mutation.bindingVersionId,
            mutation.createdAt,
          );
        this.database
          .prepare(
            `INSERT INTO project_directing_knowledge_audit_log (
              audit_id, project_id, event_type, occurred_at, payload_json
            ) VALUES (?, ?, ?, ?, ?)`,
          )
          .run(mutation.auditId, this.projectId, eventType, mutation.createdAt, payload);
        this.database
          .prepare(
            `INSERT INTO project_directing_knowledge_outbox (
              event_id, project_id, event_type, occurred_at, payload_json, published_at
            ) VALUES (?, ?, ?, ?, ?, NULL)`,
          )
          .run(mutation.eventId, this.projectId, eventType, mutation.createdAt, payload);
        return this.#readVersion(mutation.bindingVersionId);
      })();
    } catch (error) {
      if (error instanceof WorkspaceProjectError) throw error;
      if (error instanceof Error && error.message.includes('SQLITE_CONSTRAINT')) {
        throw new WorkspaceProjectError(
          'CONFLICT',
          'Directing Knowledge Binding conflicts with existing state.',
        );
      }
      throw new WorkspaceProjectError(
        'INTERNAL_ERROR',
        'Directing Knowledge Binding storage request failed.',
        false,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
  }

  #replay(
    idempotencyKey: string,
    operation: 'bind' | 'rollback',
    fingerprint: string,
  ): DirectingKnowledgeBindingVersion | undefined {
    const row = this.database
      .prepare(
        `SELECT operation, intent_fingerprint AS intentFingerprint,
          result_binding_version_id AS resultBindingVersionId
        FROM project_directing_knowledge_commands WHERE idempotency_key = ?`,
      )
      .get(idempotencyKey) as CommandRow | undefined;
    if (row === undefined) return undefined;
    if (row.operation !== operation || row.intentFingerprint !== fingerprint) {
      throw new WorkspaceProjectError(
        'CONFLICT',
        'Idempotency key was used for a different Directing Knowledge intent.',
      );
    }
    return this.#readVersion(row.resultBindingVersionId);
  }

  #readVersion(bindingVersionId: string): DirectingKnowledgeBindingVersion {
    const row = this.database
      .prepare(
        `SELECT binding_version_id AS bindingVersionId, binding_id AS bindingId,
          project_id AS projectId, version,
          cinematic_vocabulary_release_id AS cinematicVocabularyReleaseId,
          directing_rule_pack_release_id AS directingRulePackReleaseId,
          parent_binding_version_id AS parentBindingVersionId, change_kind AS changeKind,
          rolled_back_to_binding_version_id AS rolledBackToBindingVersionId,
          reason, created_by AS createdBy, created_at AS createdAt
        FROM project_directing_knowledge_binding_versions
        WHERE binding_version_id = ? AND project_id = ?`,
      )
      .get(bindingVersionId, this.projectId) as BindingRow | undefined;
    if (row === undefined) {
      throw new WorkspaceProjectError(
        'NOT_FOUND',
        'Directing Knowledge Binding Version was not found.',
      );
    }
    return directingKnowledgeBindingVersionSchema.parse(row);
  }

  #assertProject(projectId: string): void {
    if (projectId !== this.projectId) {
      throw new WorkspaceProjectError(
        'VALIDATION_ERROR',
        'Directing Knowledge project scope is invalid.',
      );
    }
  }
}
