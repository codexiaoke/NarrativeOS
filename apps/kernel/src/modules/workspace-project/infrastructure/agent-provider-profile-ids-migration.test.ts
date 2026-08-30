import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';

import { AGENT_PROVIDER_PROFILE_IDS_MIGRATION_SQL } from './agent-provider-profile-ids-migration';

const RUN_TABLES = [
  { idColumn: 'run_id', name: 'agent_runs' },
  { idColumn: 'run_id', name: 'narrative_stage_agent_runs' },
  { idColumn: 'run_id', name: 'narrative_plot_stage_agent_runs' },
  { idColumn: 'run_id', name: 'narrative_screenplay_agent_runs' },
  { idColumn: 'batch_id', name: 'narrative_screenplay_generation_batches' },
  { idColumn: 'run_id', name: 'production_scene_directing_agent_runs' },
  { idColumn: 'run_id', name: 'production_scene_shot_agent_runs' },
  { idColumn: 'run_id', name: 'production_storyboard_panel_agent_runs' },
] as const;

const EXPECTED_INDEXES = [
  'agent_runs_one_active_per_project_idx',
  'agent_runs_project_created_idx',
  'agent_runs_project_idempotency_idx',
  'agent_runs_project_provider_created_idx',
  'narrative_plot_stage_agent_one_active_idx',
  'narrative_plot_stage_agent_runs_stage_idx',
  'narrative_screenplay_agent_one_active_idx',
  'narrative_screenplay_agent_runs_project_idx',
  'narrative_screenplay_generation_one_active_idx',
  'narrative_stage_agent_one_active_idx',
  'narrative_stage_agent_runs_stage_created_idx',
  'production_scene_directing_agent_one_active_idx',
  'production_scene_directing_agent_runs_project_scene_idx',
  'production_scene_shot_agent_one_active_idx',
  'production_scene_shot_agent_runs_project_scene_idx',
  'production_storyboard_panel_agent_one_active_idx',
  'production_storyboard_panel_agent_runs_project_scene_idx',
] as const;

describe('0049 Agent Provider Profile ID migration', () => {
  it('preserves populated legacy rows, indexes, and dependent foreign keys', () => {
    const database = new Database(':memory:');
    try {
      database.pragma('foreign_keys = ON');
      createMinimalParentTables(database);
      createLegacyRunTables(database);
      createLegacyIndexes(database);

      for (const table of RUN_TABLES) {
        insertRunRow(database, table.name);
        database.exec(`
          CREATE TABLE child_${table.name} (
            child_id TEXT PRIMARY KEY NOT NULL,
            parent_id TEXT NOT NULL REFERENCES ${table.name}(${table.idColumn})
          );
        `);
        database
          .prepare(`INSERT INTO child_${table.name} (child_id, parent_id) VALUES (?, ?)`)
          .run(`child-${table.name}`, rowId(table.name));
      }

      expect(database.pragma('foreign_key_check')).toEqual([]);
      for (const table of RUN_TABLES) {
        const sql = tableSql(database, table.name);
        expect(sql).toMatch(/provider_kind\s+IN\s*\('deepseek',\s*'loopback_openai'\)/u);
      }

      database.pragma('foreign_keys = OFF');
      database.transaction(() => {
        database.exec(AGENT_PROVIDER_PROFILE_IDS_MIGRATION_SQL);
        expect(database.pragma('foreign_key_check')).toEqual([]);
      })();
      database.pragma('foreign_keys = ON');

      for (const table of RUN_TABLES) {
        expect(
          database.prepare(`SELECT provider_kind AS providerKind FROM ${table.name}`).get(),
        ).toEqual({ providerKind: 'deepseek' });
        expect(
          database.prepare(`SELECT parent_id AS parentId FROM child_${table.name}`).get(),
        ).toEqual({ parentId: rowId(table.name) });
        expect(tableSql(database, table.name)).toContain('length(provider_kind) BETWEEN 1 AND 80');
        expect(() =>
          database.prepare(`UPDATE ${table.name} SET provider_kind = ?`).run('openai-main'),
        ).not.toThrow();
      }
      expect(() =>
        database.prepare('UPDATE agent_runs SET provider_kind = ?').run('invalid profile'),
      ).toThrow(/CHECK constraint failed/u);
      const indexes = database
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL")
        .all()
        .map((row) => (row as { readonly name: string }).name);
      expect(indexes).toEqual(expect.arrayContaining([...EXPECTED_INDEXES]));
      expect(database.pragma('foreign_key_check')).toEqual([]);
      expect(database.pragma('integrity_check', { simple: true })).toBe('ok');
    } finally {
      database.close();
    }
  });
});

function createMinimalParentTables(database: Database.Database): void {
  database.exec(`
    CREATE TABLE project_metadata (project_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE story_baselines (story_baseline_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE agent_context_snapshots (context_snapshot_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE agent_compiled_prompts (compiled_prompt_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE narrative_stage_agent_context_snapshots (
      context_snapshot_id TEXT PRIMARY KEY NOT NULL
    );
    CREATE TABLE narrative_stage_agent_compiled_prompts (
      compiled_prompt_id TEXT PRIMARY KEY NOT NULL
    );
    CREATE TABLE narrative_plot_plan_versions (plot_plan_version_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE narrative_script_handoff_versions (
      script_handoff_version_id TEXT PRIMARY KEY NOT NULL
    );
    CREATE TABLE narrative_structured_script_versions (
      structured_script_version_id TEXT PRIMARY KEY NOT NULL
    );
    CREATE TABLE production_directing_plan_versions (version_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE production_shot_sequence_versions (
      shot_sequence_version_id TEXT PRIMARY KEY NOT NULL
    );

    INSERT INTO project_metadata VALUES ('project');
    INSERT INTO story_baselines VALUES ('baseline');
    INSERT INTO agent_context_snapshots VALUES ('agent-context');
    INSERT INTO agent_compiled_prompts VALUES ('agent-prompt');
    INSERT INTO narrative_stage_agent_context_snapshots VALUES ('stage-context');
    INSERT INTO narrative_stage_agent_compiled_prompts VALUES ('stage-prompt');
    INSERT INTO narrative_plot_plan_versions VALUES ('plot');
    INSERT INTO narrative_script_handoff_versions VALUES ('handoff');
  `);
}

function createLegacyRunTables(database: Database.Database): void {
  const createTableStatements = [
    ...AGENT_PROVIDER_PROFILE_IDS_MIGRATION_SQL.matchAll(
      /CREATE TABLE ([a-z_]+)_provider_profile_ids \(([\s\S]*?)\n {2}\);/gu,
    ),
  ];
  expect(createTableStatements).toHaveLength(RUN_TABLES.length);

  for (const match of createTableStatements) {
    const [, tableName, columns] = match;
    if (tableName === undefined || columns === undefined) {
      throw new Error('Unable to derive a legacy run table fixture.');
    }
    const legacyColumns = columns.replace(
      /CHECK \(\n\s+length\(provider_kind\)[\s\S]*?provider_kind NOT GLOB '\*\[\^A-Za-z0-9\._-\]\*'\n\s+\)/u,
      "CHECK (provider_kind IN ('deepseek', 'loopback_openai'))",
    );
    database.exec(`CREATE TABLE ${tableName} (${legacyColumns}\n  );`);
  }
}

function createLegacyIndexes(database: Database.Database): void {
  const statements = AGENT_PROVIDER_PROFILE_IDS_MIGRATION_SQL.match(
    /CREATE (?:UNIQUE )?INDEX[\s\S]*?;/gu,
  );
  if (statements === null || statements.length !== EXPECTED_INDEXES.length) {
    throw new Error('Unable to derive the legacy run-table index fixture.');
  }
  database.exec(statements.join('\n'));
}

function insertRunRow(database: Database.Database, tableName: string): void {
  const columns = database.pragma(`table_info('${tableName}')`) as readonly TableColumn[];
  const names = columns.map((column) => column.name);
  const values = columns.map((column) => columnValue(tableName, column));
  database
    .prepare(
      `INSERT INTO ${tableName} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
    )
    .run(...values);
}

function columnValue(tableName: string, column: TableColumn): string | number | null {
  const values: Readonly<Record<string, string | number>> = {
    agent_preset_version_id: 'preset',
    attempt_count: 1,
    base_plot_plan_version_id: 'plot',
    base_script_handoff_version_id: 'handoff',
    base_story_baseline_id: 'baseline',
    batch_id: rowId(tableName),
    compiled_prompt_id: tableName === 'agent_runs' ? 'agent-prompt' : 'stage-prompt',
    context_hash: 'b'.repeat(64),
    context_snapshot_id:
      tableName === 'agent_runs'
        ? 'agent-context'
        : tableName === 'narrative_stage_agent_runs'
          ? 'stage-context'
          : 'context',
    created_at: '2026-08-31T00:00:00.000Z',
    data_outbound_approved: 1,
    idempotency_key: `key-${tableName}`,
    instruction: '生成内容',
    intent_hash: 'a'.repeat(64),
    model_id: 'deepseek-v4-flash',
    output_contract_version_id: 'output-contract',
    project_id: 'project',
    prompt_hash: 'c'.repeat(64),
    prompt_template_version_id: 'prompt-template',
    provider_base_url: 'https://api.deepseek.com',
    provider_kind: 'deepseek',
    run_id: rowId(tableName),
    script_scene_id: 'scene',
    script_scene_version: 1,
    stage_id: tableName === 'narrative_stage_agent_runs' ? 'world_building' : 'plot_structure',
    status: tableName === 'narrative_screenplay_generation_batches' ? 'queued' : 'reviewable',
    tool_policy_version_id: 'tool-policy',
  };
  const value = values[column.name];
  if (value !== undefined) return value;
  if (column.notnull === 0) return null;
  if (column.type === 'INTEGER') return 1;
  if (column.name.endsWith('_json')) return '{}';
  return `value-${column.name}`;
}

function rowId(tableName: string): string {
  return `row-${tableName}`;
}

function tableSql(database: Database.Database, tableName: string): string {
  const row = database
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { readonly sql: string } | undefined;
  if (row === undefined) throw new Error(`Missing table ${tableName}.`);
  return row.sql;
}

interface TableColumn {
  readonly name: string;
  readonly notnull: 0 | 1;
  readonly type: string;
}
