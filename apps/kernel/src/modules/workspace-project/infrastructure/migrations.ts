import { createHash } from 'node:crypto';

import type Database from 'better-sqlite3';

interface SqlMigration {
  readonly id: string;
  readonly sql: string;
}

const WORKSPACE_MIGRATIONS: readonly SqlMigration[] = [
  {
    id: '0001_workspace_project_registry',
    sql: `
      CREATE TABLE workspaces (
        workspace_id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        is_default INTEGER NOT NULL UNIQUE CHECK (is_default = 1),
        created_at TEXT NOT NULL
      );

      CREATE TABLE projects (
        project_id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id),
        name TEXT NOT NULL,
        relative_path TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL CHECK (state IN ('creating', 'active', 'failed')),
        format_version INTEGER NOT NULL CHECK (format_version = 1),
        idempotency_key TEXT NOT NULL UNIQUE,
        intent_name TEXT NOT NULL,
        failure_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (relative_path NOT LIKE '/%'),
        CHECK (instr(relative_path, '..') = 0)
      );

      CREATE INDEX projects_workspace_state_created_idx
        ON projects(workspace_id, state, created_at DESC);

      CREATE TABLE audit_log (
        audit_id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id),
        project_id TEXT,
        event_type TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id),
        project_id TEXT,
        event_type TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        published_at TEXT
      );

      CREATE INDEX outbox_unpublished_idx ON outbox(published_at, occurred_at);
    `,
  },
  {
    id: '0002_workspace_project_creation_intents',
    sql: `
      CREATE TABLE project_creation_intents (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
        intent_fingerprint TEXT NOT NULL,
        creation_source TEXT NOT NULL CHECK (creation_source = 'blank'),
        content_type TEXT NOT NULL CHECK (content_type IN (
          'advertisement', 'dynamic-comic', 'film-previsualization', 'interactive-story',
          'short-drama', 'story-video', 'unspecified'
        )),
        primary_platform TEXT NOT NULL CHECK (primary_platform IN (
          'bilibili', 'douyin', 'kuaishou', 'other', 'tiktok', 'undecided',
          'wechat-channels', 'xiaohongshu', 'youtube'
        )),
        language TEXT NOT NULL CHECK (language IN ('en', 'ja', 'ko', 'other', 'zh-CN', 'zh-TW')),
        aspect_ratio TEXT NOT NULL CHECK (aspect_ratio IN ('1:1', '4:3', '9:16', '16:9', 'other')),
        structure_kind TEXT NOT NULL CHECK (structure_kind IN ('single', 'series')),
        target_duration_seconds INTEGER,
        target_episode_count INTEGER,
        target_episode_duration_seconds INTEGER,
        quality TEXT NOT NULL CHECK (quality IN ('draft', 'premium', 'standard')),
        privacy TEXT NOT NULL CHECK (privacy IN ('cloud-allowed', 'hybrid', 'local-only')),
        rights TEXT NOT NULL CHECK (rights IN ('authorized', 'original', 'pending', 'unknown')),
        CHECK (
          (structure_kind = 'single'
            AND target_duration_seconds BETWEEN 15 AND 14400
            AND target_episode_count IS NULL
            AND target_episode_duration_seconds IS NULL)
          OR
          (structure_kind = 'series'
            AND target_duration_seconds IS NULL
            AND target_episode_count BETWEEN 1 AND 1000
            AND target_episode_duration_seconds BETWEEN 15 AND 3600)
        )
      );

      INSERT INTO project_creation_intents (
        project_id, intent_fingerprint, creation_source, content_type, primary_platform,
        language, aspect_ratio, structure_kind, target_duration_seconds,
        target_episode_count, target_episode_duration_seconds, quality, privacy, rights
      )
      SELECT
        project_id, 'legacy:' || project_id, 'blank', 'unspecified', 'undecided',
        'zh-CN', '16:9', 'single', 60, NULL, NULL, 'standard', 'local-only', 'unknown'
      FROM projects;
    `,
  },
];

const PROJECT_MIGRATIONS: readonly SqlMigration[] = [
  {
    id: '0001_project_metadata',
    sql: `
      CREATE TABLE project_metadata (
        project_id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status = 'active'),
        format_version INTEGER NOT NULL CHECK (format_version = 1),
        created_at TEXT NOT NULL
      );
    `,
  },
  {
    id: '0002_project_setting_snapshots',
    sql: `
      CREATE TABLE project_setting_snapshots (
        setting_snapshot_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        version INTEGER NOT NULL CHECK (version >= 1),
        creation_source TEXT NOT NULL CHECK (creation_source = 'blank'),
        content_type TEXT NOT NULL CHECK (content_type IN (
          'advertisement', 'dynamic-comic', 'film-previsualization', 'interactive-story',
          'short-drama', 'story-video', 'unspecified'
        )),
        primary_platform TEXT NOT NULL CHECK (primary_platform IN (
          'bilibili', 'douyin', 'kuaishou', 'other', 'tiktok', 'undecided',
          'wechat-channels', 'xiaohongshu', 'youtube'
        )),
        language TEXT NOT NULL CHECK (language IN ('en', 'ja', 'ko', 'other', 'zh-CN', 'zh-TW')),
        aspect_ratio TEXT NOT NULL CHECK (aspect_ratio IN ('1:1', '4:3', '9:16', '16:9', 'other')),
        structure_kind TEXT NOT NULL CHECK (structure_kind IN ('single', 'series')),
        target_duration_seconds INTEGER,
        target_episode_count INTEGER,
        target_episode_duration_seconds INTEGER,
        quality TEXT NOT NULL CHECK (quality IN ('draft', 'premium', 'standard')),
        privacy TEXT NOT NULL CHECK (privacy IN ('cloud-allowed', 'hybrid', 'local-only')),
        rights TEXT NOT NULL CHECK (rights IN ('authorized', 'original', 'pending', 'unknown')),
        created_at TEXT NOT NULL,
        UNIQUE (project_id, version),
        CHECK (
          (structure_kind = 'single'
            AND target_duration_seconds BETWEEN 15 AND 14400
            AND target_episode_count IS NULL
            AND target_episode_duration_seconds IS NULL)
          OR
          (structure_kind = 'series'
            AND target_duration_seconds IS NULL
            AND target_episode_count BETWEEN 1 AND 1000
            AND target_episode_duration_seconds BETWEEN 15 AND 3600)
        )
      );

      CREATE TABLE project_settings (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
        current_setting_snapshot_id TEXT NOT NULL UNIQUE
          REFERENCES project_setting_snapshots(setting_snapshot_id)
      );

      INSERT INTO project_setting_snapshots (
        setting_snapshot_id, project_id, version, creation_source, content_type,
        primary_platform, language, aspect_ratio, structure_kind, target_duration_seconds,
        target_episode_count, target_episode_duration_seconds, quality, privacy, rights, created_at
      )
      SELECT
        project_id || ':settings:1', project_id, 1, 'blank', 'unspecified',
        'undecided', 'zh-CN', '16:9', 'single', 60, NULL, NULL,
        'standard', 'local-only', 'unknown', created_at
      FROM project_metadata;

      INSERT INTO project_settings (project_id, current_setting_snapshot_id)
      SELECT project_id, project_id || ':settings:1' FROM project_metadata;
    `,
  },
  {
    id: '0003_project_setting_snapshot_ownership',
    sql: `
      CREATE UNIQUE INDEX project_setting_snapshots_project_snapshot_idx
        ON project_setting_snapshots(project_id, setting_snapshot_id);

      CREATE TABLE project_settings_v2 (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
        current_setting_snapshot_id TEXT NOT NULL UNIQUE,
        FOREIGN KEY (project_id, current_setting_snapshot_id)
          REFERENCES project_setting_snapshots(project_id, setting_snapshot_id)
      );

      INSERT INTO project_settings_v2 (project_id, current_setting_snapshot_id)
      SELECT project_id, current_setting_snapshot_id FROM project_settings;

      DROP TABLE project_settings;
      ALTER TABLE project_settings_v2 RENAME TO project_settings;
    `,
  },
  {
    id: '0004_project_artifact_store',
    sql: `
      CREATE TABLE artifacts (
        artifact_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        store_id TEXT NOT NULL,
        sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
        byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 67108864),
        media_type TEXT NOT NULL CHECK (media_type IN (
          'application/pdf', 'audio/mpeg', 'audio/wav', 'image/gif', 'image/jpeg',
          'image/png', 'image/webp', 'text/markdown', 'text/plain', 'video/mp4',
          'video/quicktime'
        )),
        display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 255),
        relative_path TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL CHECK (state IN ('active', 'trashed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        trashed_at TEXT,
        UNIQUE (store_id, sha256),
        CHECK (relative_path NOT LIKE '/%'),
        CHECK (instr(relative_path, '..') = 0),
        CHECK (
          (state = 'active' AND trashed_at IS NULL)
          OR (state = 'trashed' AND trashed_at IS NOT NULL)
        )
      );

      CREATE INDEX artifacts_project_state_created_idx
        ON artifacts(project_id, state, created_at DESC, artifact_id);

      CREATE TABLE artifact_import_operations (
        operation_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        idempotency_key TEXT NOT NULL UNIQUE,
        intent_fingerprint TEXT NOT NULL,
        grant_id TEXT NOT NULL,
        display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 255),
        expected_byte_size INTEGER NOT NULL CHECK (expected_byte_size BETWEEN 1 AND 67108864),
        expected_modified_at_ms INTEGER NOT NULL CHECK (expected_modified_at_ms >= 0),
        staging_file_name TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL CHECK (state IN ('pending', 'processing', 'succeeded', 'failed')),
        artifact_id TEXT REFERENCES artifacts(artifact_id),
        failure_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (instr(staging_file_name, '/') = 0),
        CHECK (instr(staging_file_name, '\\') = 0),
        CHECK (
          (state = 'succeeded' AND artifact_id IS NOT NULL AND failure_code IS NULL)
          OR (state = 'failed' AND artifact_id IS NULL AND failure_code IS NOT NULL)
          OR (state IN ('pending', 'processing') AND artifact_id IS NULL AND failure_code IS NULL)
        )
      );

      CREATE INDEX artifact_import_operations_project_state_idx
        ON artifact_import_operations(project_id, state, updated_at);

      CREATE TABLE artifact_mutations (
        idempotency_key TEXT PRIMARY KEY NOT NULL,
        artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
        operation TEXT NOT NULL CHECK (operation IN ('restore', 'trash')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE artifact_audit_log (
        audit_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
        event_type TEXT NOT NULL CHECK (event_type IN (
          'ArtifactImported', 'ArtifactRestored', 'ArtifactTrashed'
        )),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE artifact_outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
        event_type TEXT NOT NULL CHECK (event_type IN (
          'ArtifactImported', 'ArtifactRestored', 'ArtifactTrashed'
        )),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        published_at TEXT
      );

      CREATE INDEX artifact_outbox_unpublished_idx
        ON artifact_outbox(published_at, occurred_at);
    `,
  },
];

export const WORKSPACE_CREATION_INTENTS_MIGRATION_ID = '0002_workspace_project_creation_intents';
export const PROJECT_SETTINGS_MIGRATION_ID = '0002_project_setting_snapshots';
export const PROJECT_SETTINGS_OWNERSHIP_MIGRATION_ID = '0003_project_setting_snapshot_ownership';
export const PROJECT_ARTIFACT_STORE_MIGRATION_ID = '0004_project_artifact_store';

export function migrateWorkspaceDatabase(database: Database.Database): void {
  applyMigrations(database, WORKSPACE_MIGRATIONS);
}

export function migrateProjectDatabase(database: Database.Database): void {
  applyMigrations(database, PROJECT_MIGRATIONS);
}

export function hasAppliedMigration(database: Database.Database, migrationId: string): boolean {
  const migrationsTable = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
    )
    .get() as { readonly present: number } | undefined;

  if (migrationsTable === undefined) {
    return false;
  }

  return (
    database
      .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
      .get(migrationId) !== undefined
  );
}

function applyMigrations(database: Database.Database, migrations: readonly SqlMigration[]): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      migration_id TEXT PRIMARY KEY NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const findMigration = database.prepare(
    'SELECT checksum FROM schema_migrations WHERE migration_id = ?',
  );
  const recordMigration = database.prepare(
    'INSERT INTO schema_migrations (migration_id, checksum, applied_at) VALUES (?, ?, ?)',
  );

  for (const migration of migrations) {
    const checksum = checksumSql(migration.sql);
    const existing = findMigration.get(migration.id) as { readonly checksum: string } | undefined;

    if (existing !== undefined) {
      if (existing.checksum !== checksum) {
        throw new Error(`Migration checksum mismatch for ${migration.id}.`);
      }

      continue;
    }

    database.transaction(() => {
      database.exec(migration.sql);
      recordMigration.run(migration.id, checksum, new Date().toISOString());
    })();
  }
}

function checksumSql(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}
