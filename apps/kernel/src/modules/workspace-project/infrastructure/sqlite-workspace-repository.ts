import { randomUUID } from 'node:crypto';

import Database from 'better-sqlite3';
import { Kysely, SqliteDialect, type Transaction } from 'kysely';

import {
  PROJECT_FORMAT_VERSION,
  WorkspaceProjectError,
  type ProjectLifecycleState,
  type ProjectRecord,
} from '../domain/project';
import type { ReserveProjectInput, WorkspaceRepository } from '../application/ports';
import { migrateWorkspaceDatabase } from './migrations';

interface WorkspaceTable {
  readonly created_at: string;
  readonly is_default: number;
  readonly name: string;
  readonly workspace_id: string;
}

interface ProjectTable {
  readonly created_at: string;
  readonly failure_code: string | null;
  readonly format_version: number;
  readonly idempotency_key: string;
  readonly intent_name: string;
  readonly name: string;
  readonly project_id: string;
  readonly relative_path: string;
  readonly state: ProjectLifecycleState;
  readonly updated_at: string;
  readonly workspace_id: string;
}

interface AuditLogTable {
  readonly audit_id: string;
  readonly event_type: string;
  readonly occurred_at: string;
  readonly payload_json: string;
  readonly project_id: string | null;
  readonly workspace_id: string;
}

interface OutboxTable {
  readonly event_id: string;
  readonly event_type: string;
  readonly occurred_at: string;
  readonly payload_json: string;
  readonly project_id: string | null;
  readonly published_at: string | null;
  readonly workspace_id: string;
}

interface WorkspaceDatabase {
  readonly audit_log: AuditLogTable;
  readonly outbox: OutboxTable;
  readonly projects: ProjectTable;
  readonly workspaces: WorkspaceTable;
}

export class SqliteWorkspaceRepository implements WorkspaceRepository {
  readonly #database: Kysely<WorkspaceDatabase>;
  readonly #workspaceId: string;

  private constructor(database: Kysely<WorkspaceDatabase>, workspaceId: string) {
    this.#database = database;
    this.#workspaceId = workspaceId;
  }

  public static async open(
    databasePath: string,
    options: { readonly createdAt: string; readonly workspaceId: string },
  ): Promise<SqliteWorkspaceRepository> {
    const sqlite = new Database(databasePath);

    try {
      configureDatabase(sqlite);
      migrateWorkspaceDatabase(sqlite);
      const database = new Kysely<WorkspaceDatabase>({
        dialect: new SqliteDialect({ database: sqlite }),
      });
      const workspaceId = await ensureDefaultWorkspace(database, options);
      return new SqliteWorkspaceRepository(database, workspaceId);
    } catch (error) {
      sqlite.close();
      throw error;
    }
  }

  public close(): Promise<void> {
    return this.#database.destroy();
  }

  public async findActiveById(projectId: string): Promise<ProjectRecord | undefined> {
    const row = await this.#database
      .selectFrom('projects')
      .selectAll()
      .where('workspace_id', '=', this.#workspaceId)
      .where('project_id', '=', projectId)
      .where('state', '=', 'active')
      .executeTakeFirst();
    return row === undefined ? undefined : mapProject(row);
  }

  public async listActive(limit: number): Promise<readonly ProjectRecord[]> {
    const rows = await this.#database
      .selectFrom('projects')
      .selectAll()
      .where('workspace_id', '=', this.#workspaceId)
      .where('state', '=', 'active')
      .orderBy('created_at', 'desc')
      .orderBy('project_id', 'asc')
      .limit(limit)
      .execute();
    return rows.map(mapProject);
  }

  public async listCreating(): Promise<readonly ProjectRecord[]> {
    const rows = await this.#database
      .selectFrom('projects')
      .selectAll()
      .where('workspace_id', '=', this.#workspaceId)
      .where('state', '=', 'creating')
      .orderBy('created_at', 'asc')
      .execute();
    return rows.map(mapProject);
  }

  public markActive(projectId: string, occurredAt: string): Promise<ProjectRecord> {
    return this.#transition(projectId, 'creating', 'active', occurredAt, 'ProjectCreated');
  }

  public markCreating(projectId: string, occurredAt: string): Promise<ProjectRecord> {
    return this.#transition(projectId, 'failed', 'creating', occurredAt, 'ProjectCreationRetried');
  }

  public async markFailed(
    projectId: string,
    failureCode: string,
    occurredAt: string,
  ): Promise<void> {
    await this.#database.transaction().execute(async (transaction) => {
      const result = await transaction
        .updateTable('projects')
        .set({ failure_code: failureCode, state: 'failed', updated_at: occurredAt })
        .where('workspace_id', '=', this.#workspaceId)
        .where('project_id', '=', projectId)
        .where('state', '!=', 'active')
        .executeTakeFirst();

      if (Number(result.numUpdatedRows) === 0) {
        return;
      }

      await this.#recordEvent(
        transaction,
        projectId,
        'ProjectCreationFailed',
        occurredAt,
        { failureCode },
        true,
      );
    });
  }

  public async reserveProject(input: ReserveProjectInput): Promise<ProjectRecord> {
    return this.#database.transaction().execute(async (transaction) => {
      const existing = await transaction
        .selectFrom('projects')
        .selectAll()
        .where('idempotency_key', '=', input.idempotencyKey)
        .executeTakeFirst();

      if (existing !== undefined) {
        return mapProject(existing);
      }

      try {
        await transaction
          .insertInto('projects')
          .values({
            created_at: input.createdAt,
            failure_code: null,
            format_version: PROJECT_FORMAT_VERSION,
            idempotency_key: input.idempotencyKey,
            intent_name: input.intentName,
            name: input.name,
            project_id: input.projectId,
            relative_path: input.relativePath,
            state: 'creating',
            updated_at: input.createdAt,
            workspace_id: this.#workspaceId,
          })
          .executeTakeFirstOrThrow();
      } catch (error) {
        const concurrent = await transaction
          .selectFrom('projects')
          .selectAll()
          .where('idempotency_key', '=', input.idempotencyKey)
          .executeTakeFirst();

        if (concurrent !== undefined) {
          return mapProject(concurrent);
        }

        throw error;
      }

      await this.#recordEvent(
        transaction,
        input.projectId,
        'ProjectCreationStarted',
        input.createdAt,
        { name: input.name },
        true,
      );

      const created = await transaction
        .selectFrom('projects')
        .selectAll()
        .where('project_id', '=', input.projectId)
        .executeTakeFirstOrThrow();
      return mapProject(created);
    });
  }

  async #transition(
    projectId: string,
    expectedState: ProjectLifecycleState,
    nextState: ProjectLifecycleState,
    occurredAt: string,
    eventType: string,
  ): Promise<ProjectRecord> {
    return this.#database.transaction().execute(async (transaction) => {
      const result = await transaction
        .updateTable('projects')
        .set({ failure_code: null, state: nextState, updated_at: occurredAt })
        .where('workspace_id', '=', this.#workspaceId)
        .where('project_id', '=', projectId)
        .where('state', '=', expectedState)
        .executeTakeFirst();
      const row = await transaction
        .selectFrom('projects')
        .selectAll()
        .where('workspace_id', '=', this.#workspaceId)
        .where('project_id', '=', projectId)
        .executeTakeFirst();

      if (row === undefined) {
        throw new WorkspaceProjectError('NOT_FOUND', 'Project was not found.');
      }

      if (Number(result.numUpdatedRows) === 0) {
        if (row.state !== nextState) {
          throw new WorkspaceProjectError(
            'INTERNAL_ERROR',
            'Project lifecycle transition is invalid.',
          );
        }

        return mapProject(row);
      }

      await this.#recordEvent(transaction, projectId, eventType, occurredAt, {}, true);
      return mapProject(row);
    });
  }

  async #recordEvent(
    transaction: Transaction<WorkspaceDatabase>,
    projectId: string,
    eventType: string,
    occurredAt: string,
    payload: Readonly<Record<string, unknown>>,
    addToOutbox: boolean,
  ): Promise<void> {
    const payloadJson = JSON.stringify(payload);
    await transaction
      .insertInto('audit_log')
      .values({
        audit_id: randomUUID(),
        event_type: eventType,
        occurred_at: occurredAt,
        payload_json: payloadJson,
        project_id: projectId,
        workspace_id: this.#workspaceId,
      })
      .executeTakeFirstOrThrow();

    if (addToOutbox) {
      await transaction
        .insertInto('outbox')
        .values({
          event_id: randomUUID(),
          event_type: eventType,
          occurred_at: occurredAt,
          payload_json: payloadJson,
          project_id: projectId,
          published_at: null,
          workspace_id: this.#workspaceId,
        })
        .executeTakeFirstOrThrow();
    }
  }
}

function configureDatabase(database: Database.Database): void {
  database.pragma('journal_mode = WAL');
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 5000');
  database.pragma('synchronous = NORMAL');
}

async function ensureDefaultWorkspace(
  database: Kysely<WorkspaceDatabase>,
  options: { readonly createdAt: string; readonly workspaceId: string },
): Promise<string> {
  const existing = await database
    .selectFrom('workspaces')
    .select('workspace_id')
    .where('is_default', '=', 1)
    .executeTakeFirst();

  if (existing !== undefined) {
    return existing.workspace_id;
  }

  await database
    .insertInto('workspaces')
    .values({
      created_at: options.createdAt,
      is_default: 1,
      name: '本地工作区',
      workspace_id: options.workspaceId,
    })
    .executeTakeFirstOrThrow();
  return options.workspaceId;
}

function mapProject(row: ProjectTable): ProjectRecord {
  if (row.format_version !== PROJECT_FORMAT_VERSION) {
    throw new Error('Unsupported project format version in workspace registry.');
  }

  return {
    createdAt: row.created_at,
    failureCode: row.failure_code,
    formatVersion: PROJECT_FORMAT_VERSION,
    idempotencyKey: row.idempotency_key,
    intentName: row.intent_name,
    name: row.name,
    projectId: row.project_id,
    relativePath: row.relative_path,
    state: row.state,
    updatedAt: row.updated_at,
    workspaceId: row.workspace_id,
  };
}
