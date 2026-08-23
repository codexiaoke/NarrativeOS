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
];

export function migrateWorkspaceDatabase(database: Database.Database): void {
  applyMigrations(database, WORKSPACE_MIGRATIONS);
}

export function migrateProjectDatabase(database: Database.Database): void {
  applyMigrations(database, PROJECT_MIGRATIONS);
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
