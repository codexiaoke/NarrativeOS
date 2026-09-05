import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

import Database from 'better-sqlite3';
import { Kysely, SqliteDialect, type Transaction } from 'kysely';

import {
  PROJECT_FORMAT_VERSION,
  normalizeProjectCreationIntent,
  WorkspaceProjectError,
  type ProjectLifecycleState,
  type ProjectRecord,
} from '../domain/project';
import {
  createDefaultTextModelSettings,
  createLegacyTextModelSettings,
  normalizeTextModelConfiguration,
  parseTextModelSettings,
  type TextModelConfiguration,
  type TextModelSettings,
} from '../domain/text-model-settings';
import type { ReserveProjectInput, WorkspaceRepository } from '../application/ports';
import { backupWorkspaceDatabaseBeforeMigrations } from './migration-backup';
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

interface ProjectCreationIntentTable {
  creative_brief_json: string | null;
  readonly aspect_ratio: string;
  readonly content_form_term_id: string;
  readonly creation_source: string;
  readonly delivery_classification_version_id: string;
  readonly intent_fingerprint: string;
  readonly language: string;
  readonly primary_platform: string;
  readonly privacy: string;
  readonly project_id: string;
  readonly quality: string;
  readonly rights: string;
  readonly structure_kind: string;
  readonly target_duration_seconds: number | null;
  readonly target_episode_count: number | null;
  readonly target_episode_duration_seconds: number | null;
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

interface WorkspaceTextModelSettingsTable {
  readonly base_url: string | null;
  readonly model_id: string;
  readonly provider_id: 'deepseek' | 'loopback_openai';
  readonly revision: number;
  readonly updated_at: string;
  readonly workspace_id: string;
}

interface WorkspaceTextModelSettingCommandTable {
  readonly idempotency_key: string;
  readonly occurred_at: string;
  readonly result_json: string;
  readonly selection_fingerprint: string;
  readonly workspace_id: string;
}

interface WorkspaceAiModelSettingsTable {
  readonly configuration_json: string;
  readonly revision: number;
  readonly updated_at: string;
  readonly workspace_id: string;
}

interface WorkspaceAiModelSettingCommandTable {
  readonly configuration_fingerprint: string;
  readonly idempotency_key: string;
  readonly occurred_at: string;
  readonly result_json: string;
  readonly workspace_id: string;
}

interface WorkspaceDatabase {
  readonly audit_log: AuditLogTable;
  readonly outbox: OutboxTable;
  readonly projects: ProjectTable;
  readonly project_creation_intents: ProjectCreationIntentTable;
  readonly workspaces: WorkspaceTable;
  readonly workspace_ai_model_setting_commands: WorkspaceAiModelSettingCommandTable;
  readonly workspace_ai_model_settings: WorkspaceAiModelSettingsTable;
  readonly workspace_text_model_setting_commands: WorkspaceTextModelSettingCommandTable;
  readonly workspace_text_model_settings: WorkspaceTextModelSettingsTable;
}

interface ProjectRecordRow {
  readonly creativeBriefJson: string | null;
  readonly aspectRatio: string;
  readonly contentFormTermId: string;
  readonly createdAt: string;
  readonly creationSource: string;
  readonly deliveryClassificationVersionId: string;
  readonly failureCode: string | null;
  readonly formatVersion: number;
  readonly idempotencyKey: string;
  readonly intentFingerprint: string;
  readonly language: string;
  readonly name: string;
  readonly primaryPlatform: string;
  readonly privacy: string;
  readonly projectId: string;
  readonly quality: string;
  readonly relativePath: string;
  readonly rights: string;
  readonly state: ProjectLifecycleState;
  readonly structureKind: string;
  readonly targetDurationSeconds: number | null;
  readonly targetEpisodeCount: number | null;
  readonly targetEpisodeDurationSeconds: number | null;
  readonly updatedAt: string;
  readonly workspaceId: string;
}

const PROJECT_RECORD_SELECTION = [
  'project_creation_intents.creative_brief_json as creativeBriefJson',
  'projects.created_at as createdAt',
  'projects.failure_code as failureCode',
  'projects.format_version as formatVersion',
  'projects.idempotency_key as idempotencyKey',
  'projects.name as name',
  'projects.project_id as projectId',
  'projects.relative_path as relativePath',
  'projects.state as state',
  'projects.updated_at as updatedAt',
  'projects.workspace_id as workspaceId',
  'project_creation_intents.aspect_ratio as aspectRatio',
  'project_creation_intents.content_form_term_id as contentFormTermId',
  'project_creation_intents.creation_source as creationSource',
  'project_creation_intents.delivery_classification_version_id as deliveryClassificationVersionId',
  'project_creation_intents.intent_fingerprint as intentFingerprint',
  'project_creation_intents.language as language',
  'project_creation_intents.primary_platform as primaryPlatform',
  'project_creation_intents.privacy as privacy',
  'project_creation_intents.quality as quality',
  'project_creation_intents.rights as rights',
  'project_creation_intents.structure_kind as structureKind',
  'project_creation_intents.target_duration_seconds as targetDurationSeconds',
  'project_creation_intents.target_episode_count as targetEpisodeCount',
  'project_creation_intents.target_episode_duration_seconds as targetEpisodeDurationSeconds',
] as const;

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
      await backupWorkspaceDatabaseBeforeMigrations(
        sqlite,
        databasePath,
        path.dirname(databasePath),
      );
      migrateWorkspaceDatabase(sqlite);
      const database = new Kysely<WorkspaceDatabase>({
        dialect: new SqliteDialect({ database: sqlite }),
      });
      const workspaceId = await ensureDefaultWorkspace(database, options);
      await ensureDefaultAiModelSettings(database, workspaceId, options.createdAt);
      return new SqliteWorkspaceRepository(database, workspaceId);
    } catch (error) {
      sqlite.close();
      throw error;
    }
  }

  public close(): Promise<void> {
    return this.#database.destroy();
  }

  public async getTextModelSettings(): Promise<TextModelSettings> {
    const row = await this.#database
      .selectFrom('workspace_ai_model_settings')
      .selectAll()
      .where('workspace_id', '=', this.#workspaceId)
      .executeTakeFirstOrThrow();
    return mapAiModelSettings(row);
  }

  public async setTextModelSettings(input: {
    readonly expectedRevision: number;
    readonly idempotencyKey: string;
    readonly configuration: TextModelConfiguration;
    readonly updatedAt: string;
  }): Promise<TextModelSettings> {
    const configuration = normalizeTextModelConfiguration(input.configuration);
    const configurationFingerprint = createHash('sha256')
      .update(JSON.stringify(configuration))
      .digest('hex');
    return this.#database.transaction().execute(async (transaction) => {
      const receipt = await transaction
        .selectFrom('workspace_ai_model_setting_commands')
        .select(['configuration_fingerprint', 'result_json'])
        .where('workspace_id', '=', this.#workspaceId)
        .where('idempotency_key', '=', input.idempotencyKey)
        .executeTakeFirst();
      if (receipt !== undefined) {
        if (receipt.configuration_fingerprint !== configurationFingerprint) {
          throw new WorkspaceProjectError(
            'CONFLICT',
            'Idempotency key was already used for a different AI model configuration.',
          );
        }
        return parseTextModelSettings(JSON.parse(receipt.result_json));
      }

      const currentRow = await transaction
        .selectFrom('workspace_ai_model_settings')
        .selectAll()
        .where('workspace_id', '=', this.#workspaceId)
        .executeTakeFirstOrThrow();
      if (currentRow.revision !== input.expectedRevision) {
        throw new WorkspaceProjectError('CONFLICT', 'Text model settings have changed.');
      }

      const next: TextModelSettings = {
        ...configuration,
        revision: currentRow.revision + 1,
        updatedAt: input.updatedAt,
      };
      await transaction
        .updateTable('workspace_ai_model_settings')
        .set({
          configuration_json: JSON.stringify(configuration),
          revision: next.revision,
          updated_at: next.updatedAt,
        })
        .where('workspace_id', '=', this.#workspaceId)
        .where('revision', '=', input.expectedRevision)
        .executeTakeFirstOrThrow();
      const resultJson = JSON.stringify(next);
      await transaction
        .insertInto('workspace_ai_model_setting_commands')
        .values({
          configuration_fingerprint: configurationFingerprint,
          idempotency_key: input.idempotencyKey,
          occurred_at: input.updatedAt,
          result_json: resultJson,
          workspace_id: this.#workspaceId,
        })
        .executeTakeFirstOrThrow();
      await this.#recordEvent(
        transaction,
        null,
        'WorkspaceTextModelSettingsChanged',
        input.updatedAt,
        {
          modelId: next.selection.modelId,
          profileCount: next.profiles.length,
          providerId: next.selection.providerId,
          revision: next.revision,
        },
        true,
      );
      return next;
    });
  }

  public async findActiveById(projectId: string): Promise<ProjectRecord | undefined> {
    const row = await this.#database
      .selectFrom('projects')
      .innerJoin(
        'project_creation_intents',
        'project_creation_intents.project_id',
        'projects.project_id',
      )
      .select(PROJECT_RECORD_SELECTION)
      .where('projects.workspace_id', '=', this.#workspaceId)
      .where('projects.project_id', '=', projectId)
      .where('projects.state', '=', 'active')
      .executeTakeFirst();
    return row === undefined ? undefined : mapProject(row);
  }

  public async listActive(limit: number): Promise<readonly ProjectRecord[]> {
    const rows = await this.#database
      .selectFrom('projects')
      .innerJoin(
        'project_creation_intents',
        'project_creation_intents.project_id',
        'projects.project_id',
      )
      .select(PROJECT_RECORD_SELECTION)
      .where('projects.workspace_id', '=', this.#workspaceId)
      .where('projects.state', '=', 'active')
      .orderBy('projects.created_at', 'desc')
      .orderBy('projects.project_id', 'asc')
      .limit(limit)
      .execute();
    return rows.map(mapProject);
  }

  public async listActiveForMaintenance(): Promise<readonly ProjectRecord[]> {
    const rows = await this.#database
      .selectFrom('projects')
      .innerJoin(
        'project_creation_intents',
        'project_creation_intents.project_id',
        'projects.project_id',
      )
      .select(PROJECT_RECORD_SELECTION)
      .where('projects.workspace_id', '=', this.#workspaceId)
      .where('projects.state', '=', 'active')
      .orderBy('projects.created_at', 'asc')
      .execute();
    return rows.map(mapProject);
  }

  public async listCreating(): Promise<readonly ProjectRecord[]> {
    const rows = await this.#database
      .selectFrom('projects')
      .innerJoin(
        'project_creation_intents',
        'project_creation_intents.project_id',
        'projects.project_id',
      )
      .select(PROJECT_RECORD_SELECTION)
      .where('projects.workspace_id', '=', this.#workspaceId)
      .where('projects.state', '=', 'creating')
      .orderBy('projects.created_at', 'asc')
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
        .innerJoin(
          'project_creation_intents',
          'project_creation_intents.project_id',
          'projects.project_id',
        )
        .select(PROJECT_RECORD_SELECTION)
        .where('projects.idempotency_key', '=', input.idempotencyKey)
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
            intent_name: input.name,
            name: input.name,
            project_id: input.projectId,
            relative_path: input.relativePath,
            state: 'creating',
            updated_at: input.createdAt,
            workspace_id: this.#workspaceId,
          })
          .executeTakeFirstOrThrow();
        const structure = mapStructureColumns(input.deliveryClassification.structure);
        await transaction
          .insertInto('project_creation_intents')
          .values({
            aspect_ratio: input.deliveryClassification.aspectRatio,
            content_form_term_id: input.deliveryClassification.contentFormTermId,
            creative_brief_json:
              input.creativeBrief === undefined ? null : JSON.stringify(input.creativeBrief),
            creation_source: input.creationSource,
            delivery_classification_version_id: input.deliveryClassificationVersionId,
            intent_fingerprint: input.intentFingerprint,
            language: input.deliveryClassification.language,
            primary_platform: input.deliveryClassification.primaryPlatform,
            privacy: input.deliveryClassification.privacy,
            project_id: input.projectId,
            quality: input.deliveryClassification.quality,
            rights: input.deliveryClassification.rights,
            structure_kind: input.deliveryClassification.structure.kind,
            ...structure,
          })
          .executeTakeFirstOrThrow();
      } catch (error) {
        const concurrent = await transaction
          .selectFrom('projects')
          .innerJoin(
            'project_creation_intents',
            'project_creation_intents.project_id',
            'projects.project_id',
          )
          .select(PROJECT_RECORD_SELECTION)
          .where('projects.idempotency_key', '=', input.idempotencyKey)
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
        {
          contentFormTermId: input.deliveryClassification.contentFormTermId,
          creationSource: input.creationSource,
          name: input.name,
          primaryPlatform: input.deliveryClassification.primaryPlatform,
        },
        true,
      );

      const created = await transaction
        .selectFrom('projects')
        .innerJoin(
          'project_creation_intents',
          'project_creation_intents.project_id',
          'projects.project_id',
        )
        .select(PROJECT_RECORD_SELECTION)
        .where('projects.project_id', '=', input.projectId)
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
        .innerJoin(
          'project_creation_intents',
          'project_creation_intents.project_id',
          'projects.project_id',
        )
        .select(PROJECT_RECORD_SELECTION)
        .where('projects.workspace_id', '=', this.#workspaceId)
        .where('projects.project_id', '=', projectId)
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
    projectId: string | null,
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

async function ensureDefaultAiModelSettings(
  database: Kysely<WorkspaceDatabase>,
  workspaceId: string,
  createdAt: string,
): Promise<void> {
  const existing = await database
    .selectFrom('workspace_ai_model_settings')
    .select('workspace_id')
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirst();
  if (existing !== undefined) return;

  const legacy = await database
    .selectFrom('workspace_text_model_settings')
    .selectAll()
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirst();
  const settings =
    legacy === undefined
      ? createDefaultTextModelSettings(createdAt)
      : createLegacyTextModelSettings({
          baseUrl: legacy.base_url,
          modelId: legacy.model_id,
          providerId: legacy.provider_id,
          revision: legacy.revision,
          updatedAt: legacy.updated_at,
        });
  await database
    .insertInto('workspace_ai_model_settings')
    .values({
      configuration_json: JSON.stringify({
        profiles: settings.profiles,
        selection: settings.selection,
      }),
      revision: settings.revision,
      updated_at: settings.updatedAt,
      workspace_id: workspaceId,
    })
    .executeTakeFirst();
}

function mapAiModelSettings(row: WorkspaceAiModelSettingsTable): TextModelSettings {
  if (!Number.isInteger(row.revision) || row.revision < 1) {
    throw new Error('Stored text model settings revision is invalid.');
  }
  const configuration: unknown = JSON.parse(row.configuration_json);
  return parseTextModelSettings({
    ...(typeof configuration === 'object' && configuration !== null ? configuration : {}),
    revision: row.revision,
    updatedAt: row.updated_at,
  });
}

function mapProject(row: ProjectRecordRow): ProjectRecord {
  if (row.formatVersion !== PROJECT_FORMAT_VERSION) {
    throw new Error('Unsupported project format version in workspace registry.');
  }

  const structure =
    row.structureKind === 'single'
      ? { kind: 'single' as const, targetDurationSeconds: row.targetDurationSeconds ?? 0 }
      : {
          kind: 'series' as const,
          targetEpisodeCount: row.targetEpisodeCount ?? 0,
          targetEpisodeDurationSeconds: row.targetEpisodeDurationSeconds ?? 0,
        };
  const intent = normalizeProjectCreationIntent({
    deliveryClassification: {
      aspectRatio: row.aspectRatio as ProjectRecord['deliveryClassification']['aspectRatio'],
      contentFormTermId:
        row.contentFormTermId as ProjectRecord['deliveryClassification']['contentFormTermId'],
      language: row.language as ProjectRecord['deliveryClassification']['language'],
      primaryPlatform:
        row.primaryPlatform as ProjectRecord['deliveryClassification']['primaryPlatform'],
      privacy: row.privacy as ProjectRecord['deliveryClassification']['privacy'],
      quality: row.quality as ProjectRecord['deliveryClassification']['quality'],
      rights: row.rights as ProjectRecord['deliveryClassification']['rights'],
      structure,
    },
    creativeBrief: row.creativeBriefJson === null ? undefined : JSON.parse(row.creativeBriefJson),
    creationSource: row.creationSource as ProjectRecord['creationSource'],
    name: row.name,
  });

  return {
    createdAt: row.createdAt,
    creativeBrief: intent.creativeBrief,
    creationSource: intent.creationSource,
    deliveryClassification: intent.deliveryClassification,
    deliveryClassificationVersionId: row.deliveryClassificationVersionId,
    failureCode: row.failureCode,
    formatVersion: PROJECT_FORMAT_VERSION,
    idempotencyKey: row.idempotencyKey,
    intentFingerprint: row.intentFingerprint,
    name: intent.name,
    projectId: row.projectId,
    relativePath: row.relativePath,
    state: row.state,
    updatedAt: row.updatedAt,
    workspaceId: row.workspaceId,
  };
}

function mapStructureColumns(structure: ProjectRecord['deliveryClassification']['structure']): {
  readonly target_duration_seconds: number | null;
  readonly target_episode_count: number | null;
  readonly target_episode_duration_seconds: number | null;
} {
  if (structure.kind === 'single') {
    return {
      target_duration_seconds: structure.targetDurationSeconds,
      target_episode_count: null,
      target_episode_duration_seconds: null,
    };
  }

  return {
    target_duration_seconds: null,
    target_episode_count: structure.targetEpisodeCount,
    target_episode_duration_seconds: structure.targetEpisodeDurationSeconds,
  };
}
