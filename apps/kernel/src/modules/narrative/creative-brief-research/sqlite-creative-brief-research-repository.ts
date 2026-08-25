import path from 'node:path';

import {
  creativeResearchDossierSchema,
  type CreativeResearchDossier,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import { NarrativeError } from '../domain/narrative';

interface OperationRow {
  readonly attemptCount: number;
  readonly completedAt: string | null;
  readonly errorCode: string | null;
  readonly operationId: string;
  readonly status: 'cancelled' | 'failed' | 'leased' | 'needs_attention' | 'queued' | 'succeeded';
}

interface TaskRow extends OperationRow {
  readonly createdAt: string;
  readonly dossierId: string;
  readonly purpose: string;
  readonly queryLanguage: 'en' | 'ja' | 'ko' | 'zh';
  readonly question: string;
  readonly taskId: string;
}

interface SourceRow {
  readonly contentHash: string;
  readonly excerpt: string;
  readonly language: 'en' | 'ja' | 'ko' | 'zh';
  readonly providerId: 'bing_web';
  readonly retrievedAt: string;
  readonly sourceId: string;
  readonly taskId: string;
  readonly title: string;
  readonly url: string;
}

export interface ClaimedResearchTask {
  readonly attemptId: string;
  readonly attemptNumber: number;
  readonly fencingToken: string;
  readonly language: 'en' | 'ja' | 'ko' | 'zh';
  readonly operationId: string;
  readonly question: string;
  readonly taskId: string;
}

export interface ResearchTaskSeed {
  readonly inputHash: string;
  readonly inputSnapshotJson: string;
  readonly operationId: string;
  readonly purpose: string;
  readonly question: string;
  readonly taskId: string;
}

export interface ResearchSourceSeed {
  readonly contentHash: string;
  readonly excerpt: string;
  readonly language: 'en' | 'ja' | 'ko' | 'zh';
  readonly retrievedAt: string;
  readonly sourceId: string;
  readonly title: string;
  readonly url: string;
}

const TASK_SELECTION = `
  SELECT task.task_id AS taskId, task.dossier_id AS dossierId,
    task.question, task.purpose, task.query_language AS queryLanguage,
    task.created_at AS createdAt, operation.operation_id AS operationId,
    operation.status, operation.attempt_count AS attemptCount,
    operation.error_code AS errorCode, operation.completed_at AS completedAt
  FROM narrative_creative_research_tasks task
  JOIN durable_operations operation ON operation.operation_id = task.operation_id
`;

export class SqliteCreativeBriefResearchRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(scope: ProjectScope): Promise<SqliteCreativeBriefResearchRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0032_project_creative_brief_research');
    if (ready === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Creative research storage is unavailable.');
    }
    return new SqliteCreativeBriefResearchRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public ensureDossier(input: {
    readonly candidateId: string;
    readonly createdAt: string;
    readonly dossierId: string;
    readonly attentionEventIds: { readonly auditId: string; readonly eventId: string };
    readonly eventIds: { readonly auditId: string; readonly eventId: string };
    readonly language: 'en' | 'ja' | 'ko' | 'zh';
    readonly outboundAllowed: boolean;
    readonly tasks: readonly ResearchTaskSeed[];
  }): void {
    this.database.transaction(() => {
      const existing = this.database
        .prepare(
          `SELECT dossier_id FROM narrative_creative_research_dossiers
          WHERE project_id = ? AND candidate_id = ?`,
        )
        .get(this.projectId, input.candidateId);
      if (existing !== undefined) return;
      this.database
        .prepare(
          `INSERT INTO narrative_creative_research_dossiers (
            dossier_id, project_id, candidate_id, provider_id, created_at
          ) VALUES (?, ?, ?, 'bing_web', ?)`,
        )
        .run(input.dossierId, this.projectId, input.candidateId, input.createdAt);
      for (const task of input.tasks) {
        const status = input.outboundAllowed ? 'queued' : 'needs_attention';
        const errorCode = input.outboundAllowed ? null : 'RESEARCH_PRIVACY_BLOCKED';
        this.database
          .prepare(
            `INSERT INTO durable_operations (
              operation_id, project_id, operation_type, owner_context, intent_ref,
              input_snapshot_json, input_hash, status, attempt_count, max_attempts,
              next_attempt_at, lease_token, lease_expires_at, error_code,
              created_at, updated_at, completed_at
            ) VALUES (?, ?, 'narrative.creative_brief.research', 'narrative', ?, ?, ?, ?, 0, 3,
              ?, NULL, NULL, ?, ?, ?, ?)`,
          )
          .run(
            task.operationId,
            this.projectId,
            task.taskId,
            task.inputSnapshotJson,
            task.inputHash,
            status,
            input.createdAt,
            errorCode,
            input.createdAt,
            input.createdAt,
            input.outboundAllowed ? null : input.createdAt,
          );
        this.database
          .prepare(
            `INSERT INTO narrative_creative_research_tasks (
              task_id, dossier_id, project_id, candidate_id, operation_id,
              question, purpose, query_language, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            task.taskId,
            input.dossierId,
            this.projectId,
            input.candidateId,
            task.operationId,
            task.question,
            task.purpose,
            input.language,
            input.createdAt,
          );
      }
      this.#insertEvent(input.eventIds, 'CreativeResearchDossierCreated', input.createdAt, {
        candidateId: input.candidateId,
        dossierId: input.dossierId,
      });
      if (!input.outboundAllowed) {
        this.#insertEvent(
          input.attentionEventIds,
          'CreativeResearchTaskNeedsAttention',
          input.createdAt,
          {
            candidateId: input.candidateId,
            errorCode: 'RESEARCH_PRIVACY_BLOCKED',
            taskCount: String(input.tasks.length),
          },
        );
      }
    })();
  }

  public reconcileExpiredLeases(
    now: string,
    nextEventIds: () => { readonly auditId: string; readonly eventId: string },
  ): number {
    return this.database.transaction(() => {
      const rows = this.database
        .prepare(
          `SELECT operation_id AS operationId, intent_ref AS taskId,
            lease_token AS leaseToken, attempt_count AS attemptCount,
            max_attempts AS maxAttempts
          FROM durable_operations
          WHERE project_id = ? AND operation_type = 'narrative.creative_brief.research'
            AND status = 'leased' AND lease_expires_at <= ?`,
        )
        .all(this.projectId, now) as readonly {
        readonly attemptCount: number;
        readonly leaseToken: string;
        readonly maxAttempts: number;
        readonly operationId: string;
        readonly taskId: string;
      }[];
      for (const row of rows) {
        this.database
          .prepare(
            `UPDATE durable_operation_attempts
            SET status = 'interrupted', completed_at = ?, error_code = 'RESEARCH_LEASE_EXPIRED'
            WHERE operation_id = ? AND fencing_token = ? AND status = 'running'`,
          )
          .run(now, row.operationId, row.leaseToken);
        const exhausted = row.attemptCount >= row.maxAttempts;
        this.database
          .prepare(
            `UPDATE durable_operations SET status = ?, lease_token = NULL,
              lease_expires_at = NULL, error_code = 'RESEARCH_LEASE_EXPIRED',
              next_attempt_at = ?, updated_at = ?, completed_at = ?
            WHERE operation_id = ? AND status = 'leased' AND lease_token = ?`,
          )
          .run(
            exhausted ? 'needs_attention' : 'queued',
            now,
            now,
            exhausted ? now : null,
            row.operationId,
            row.leaseToken,
          );
        if (exhausted) {
          this.#insertEvent(nextEventIds(), 'CreativeResearchTaskNeedsAttention', now, {
            errorCode: 'RESEARCH_LEASE_EXPIRED',
            taskId: row.taskId,
          });
        }
      }
      return rows.length;
    })();
  }

  public claimNext(input: {
    readonly attemptId: string;
    readonly fencingToken: string;
    readonly leaseExpiresAt: string;
    readonly now: string;
  }): ClaimedResearchTask | undefined {
    return this.database.transaction(() => {
      const row = this.database
        .prepare(
          `${TASK_SELECTION}
          WHERE task.project_id = ? AND operation.status = 'queued'
            AND operation.next_attempt_at <= ?
            AND operation.attempt_count < operation.max_attempts
          ORDER BY operation.next_attempt_at, operation.created_at, operation.operation_id
          LIMIT 1`,
        )
        .get(this.projectId, input.now) as TaskRow | undefined;
      if (row === undefined) return undefined;
      const changed = this.database
        .prepare(
          `UPDATE durable_operations SET status = 'leased', attempt_count = attempt_count + 1,
            lease_token = ?, lease_expires_at = ?, error_code = NULL, updated_at = ?
          WHERE operation_id = ? AND project_id = ? AND status = 'queued'`,
        )
        .run(
          input.fencingToken,
          input.leaseExpiresAt,
          input.now,
          row.operationId,
          this.projectId,
        ).changes;
      if (changed !== 1) return undefined;
      const attemptNumber = row.attemptCount + 1;
      this.database
        .prepare(
          `INSERT INTO durable_operation_attempts (
            attempt_id, operation_id, attempt_number, fencing_token, status, started_at
          ) VALUES (?, ?, ?, ?, 'running', ?)`,
        )
        .run(input.attemptId, row.operationId, attemptNumber, input.fencingToken, input.now);
      return {
        attemptId: input.attemptId,
        attemptNumber,
        fencingToken: input.fencingToken,
        language: row.queryLanguage,
        operationId: row.operationId,
        question: row.question,
        taskId: row.taskId,
      };
    })();
  }

  public completeTask(input: {
    readonly claimed: ClaimedResearchTask;
    readonly completedAt: string;
    readonly eventIds: { readonly auditId: string; readonly eventId: string };
    readonly sources: readonly ResearchSourceSeed[];
  }): void {
    this.database.transaction(() => {
      const status = input.sources.length === 0 ? 'needs_attention' : 'succeeded';
      const errorCode = input.sources.length === 0 ? 'RESEARCH_NO_SOURCES' : null;
      const changed = this.database
        .prepare(
          `UPDATE durable_operations SET status = ?, lease_token = NULL,
            lease_expires_at = NULL, error_code = ?, completed_at = ?, updated_at = ?
          WHERE operation_id = ? AND project_id = ? AND status = 'leased' AND lease_token = ?`,
        )
        .run(
          status,
          errorCode,
          input.completedAt,
          input.completedAt,
          input.claimed.operationId,
          this.projectId,
          input.claimed.fencingToken,
        ).changes;
      if (changed !== 1) throw new NarrativeError('CONFLICT', 'Research lease is no longer valid.');
      this.database
        .prepare(
          `UPDATE durable_operation_attempts SET status = ?, completed_at = ?, error_code = ?
          WHERE attempt_id = ? AND operation_id = ? AND fencing_token = ? AND status = 'running'`,
        )
        .run(
          input.sources.length === 0 ? 'failed' : 'succeeded',
          input.completedAt,
          errorCode,
          input.claimed.attemptId,
          input.claimed.operationId,
          input.claimed.fencingToken,
        );
      for (const source of input.sources) {
        this.database
          .prepare(
            `INSERT INTO narrative_creative_research_sources (
              source_id, task_id, provider_id, title, canonical_url,
              excerpt, language, retrieved_at, content_hash
            ) VALUES (?, ?, 'bing_web', ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            source.sourceId,
            input.claimed.taskId,
            source.title,
            source.url,
            source.excerpt,
            source.language,
            source.retrievedAt,
            source.contentHash,
          );
      }
      this.#insertEvent(
        input.eventIds,
        input.sources.length === 0
          ? 'CreativeResearchTaskNeedsAttention'
          : 'CreativeResearchTaskSucceeded',
        input.completedAt,
        { sourceCount: String(input.sources.length), taskId: input.claimed.taskId },
      );
    })();
  }

  public failTask(input: {
    readonly claimed: ClaimedResearchTask;
    readonly errorCode: string;
    readonly eventIds: { readonly auditId: string; readonly eventId: string };
    readonly failedAt: string;
    readonly nextAttemptAt: string;
    readonly retryable: boolean;
  }): { readonly willRetry: boolean } {
    return this.database.transaction(() => {
      const operation = this.database
        .prepare(
          `SELECT attempt_count AS attemptCount, max_attempts AS maxAttempts
          FROM durable_operations WHERE operation_id = ? AND project_id = ?`,
        )
        .get(input.claimed.operationId, this.projectId) as
        { readonly attemptCount: number; readonly maxAttempts: number } | undefined;
      if (operation === undefined)
        throw new NarrativeError('NOT_FOUND', 'Research operation was not found.');
      const willRetry = input.retryable && operation.attemptCount < operation.maxAttempts;
      const changed = this.database
        .prepare(
          `UPDATE durable_operations SET status = ?, lease_token = NULL,
            lease_expires_at = NULL, error_code = ?, next_attempt_at = ?, updated_at = ?,
            completed_at = ?
          WHERE operation_id = ? AND project_id = ? AND status = 'leased' AND lease_token = ?`,
        )
        .run(
          willRetry ? 'queued' : 'needs_attention',
          input.errorCode,
          willRetry ? input.nextAttemptAt : input.failedAt,
          input.failedAt,
          willRetry ? null : input.failedAt,
          input.claimed.operationId,
          this.projectId,
          input.claimed.fencingToken,
        ).changes;
      if (changed !== 1) throw new NarrativeError('CONFLICT', 'Research lease is no longer valid.');
      this.database
        .prepare(
          `UPDATE durable_operation_attempts SET status = 'failed', completed_at = ?, error_code = ?
          WHERE attempt_id = ? AND operation_id = ? AND fencing_token = ? AND status = 'running'`,
        )
        .run(
          input.failedAt,
          input.errorCode,
          input.claimed.attemptId,
          input.claimed.operationId,
          input.claimed.fencingToken,
        );
      if (!willRetry) {
        this.#insertEvent(input.eventIds, 'CreativeResearchTaskNeedsAttention', input.failedAt, {
          errorCode: input.errorCode,
          taskId: input.claimed.taskId,
        });
      }
      return { willRetry };
    })();
  }

  public getDossier(candidateId: string): CreativeResearchDossier | null {
    const dossier = this.database
      .prepare(
        `SELECT dossier_id AS dossierId, candidate_id AS candidateId,
          provider_id AS providerId, created_at AS createdAt
        FROM narrative_creative_research_dossiers
        WHERE project_id = ? AND candidate_id = ?`,
      )
      .get(this.projectId, candidateId) as
      | {
          readonly candidateId: string;
          readonly createdAt: string;
          readonly dossierId: string;
          readonly providerId: 'bing_web';
        }
      | undefined;
    if (dossier === undefined) return null;
    const rows = this.database
      .prepare(`${TASK_SELECTION} WHERE task.dossier_id = ? ORDER BY task.created_at, task.task_id`)
      .all(dossier.dossierId) as TaskRow[];
    const sourceRows = this.database
      .prepare(
        `SELECT source_id AS sourceId, task_id AS taskId, provider_id AS providerId,
          title, canonical_url AS url, excerpt, language,
          retrieved_at AS retrievedAt, content_hash AS contentHash
        FROM narrative_creative_research_sources
        WHERE task_id IN (
          SELECT task_id FROM narrative_creative_research_tasks WHERE dossier_id = ?
        ) ORDER BY retrieved_at, source_id`,
      )
      .all(dossier.dossierId) as SourceRow[];
    const sourcesByTask = new Map<string, SourceRow[]>();
    for (const source of sourceRows) {
      const current = sourcesByTask.get(source.taskId) ?? [];
      current.push(source);
      sourcesByTask.set(source.taskId, current);
    }
    const tasks = rows.map((row) => ({
      attemptCount: row.attemptCount,
      completedAt: row.completedAt,
      createdAt: row.createdAt,
      errorCode: row.errorCode,
      purpose: row.purpose,
      question: row.question,
      sources: (sourcesByTask.get(row.taskId) ?? []).map((source) => ({
        contentHash: source.contentHash,
        excerpt: source.excerpt,
        language: source.language,
        providerId: source.providerId,
        retrievedAt: source.retrievedAt,
        sourceId: source.sourceId,
        title: source.title,
        url: source.url,
      })),
      status: mapTaskStatus(row.status),
      taskId: row.taskId,
    }));
    const status = dossierStatus(rows);
    return creativeResearchDossierSchema.parse({
      ...dossier,
      completedTaskCount: rows.filter(({ status: taskStatus }) => taskStatus === 'succeeded')
        .length,
      status,
      tasks,
      totalTaskCount: rows.length,
    });
  }

  #insertEvent(
    ids: { readonly auditId: string; readonly eventId: string },
    eventType:
      | 'CreativeResearchDossierCreated'
      | 'CreativeResearchTaskNeedsAttention'
      | 'CreativeResearchTaskSucceeded',
    occurredAt: string,
    payload: Readonly<Record<string, string>>,
  ): void {
    const payloadJson = JSON.stringify(payload);
    this.database
      .prepare(
        `INSERT INTO narrative_creative_research_audit_log (
          audit_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(ids.auditId, this.projectId, eventType, occurredAt, payloadJson);
    this.database
      .prepare(
        `INSERT INTO narrative_creative_research_outbox (
          event_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(ids.eventId, this.projectId, eventType, occurredAt, payloadJson);
  }
}

function mapTaskStatus(
  status: OperationRow['status'],
): CreativeResearchDossier['tasks'][number]['status'] {
  if (status === 'leased') return 'running';
  if (status === 'succeeded') return 'succeeded';
  if (status === 'queued') return 'queued';
  return 'needs_attention';
}

function dossierStatus(rows: readonly OperationRow[]): CreativeResearchDossier['status'] {
  if (rows.some(({ status }) => ['cancelled', 'failed', 'needs_attention'].includes(status))) {
    return 'needs_attention';
  }
  if (rows.some(({ status }) => status === 'leased')) return 'running';
  if (rows.some(({ status }) => status === 'queued')) return 'queued';
  return 'succeeded';
}
