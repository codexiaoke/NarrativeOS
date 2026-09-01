import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { AUTONOMOUS_PROJECT_CREATION_MIGRATION_SQL } from './autonomous-project-creation-migration';
import { AUTONOMOUS_PROJECT_SCREENPLAY_TARGET_MIGRATION_SQL } from './autonomous-project-screenplay-target-migration';

const PROJECT_ID = 'legacy-project';
const LEGACY_RUN_ID = 'legacy-storyboard-run';

let database: Database.Database | null = null;

afterEach(() => {
  database?.close();
  database = null;
});

describe('autonomous project screenplay target migration', () => {
  it('preserves legacy storyboard history and accepts a completed screenplay-only run', () => {
    database = new Database(':memory:');
    database.pragma('foreign_keys = ON');
    database.exec(`
      CREATE TABLE project_metadata (project_id TEXT PRIMARY KEY NOT NULL);
      INSERT INTO project_metadata (project_id) VALUES ('${PROJECT_ID}');
      ${AUTONOMOUS_PROJECT_CREATION_MIGRATION_SQL}
    `);
    database
      .prepare(
        `INSERT INTO project_autonomous_creation_runs (
          run_id, project_id, target, policy, authorization, instruction, provider_json,
          idempotency_key, intent_hash, status, active_stage_id, completed_stage_ids_json,
          completed_episode_count, total_episode_count, completed_scene_count, total_scene_count,
          created_at, updated_at, completed_at
        ) VALUES (?, ?, 'formal_storyboards', 'auto_adopt_with_gates',
          'user_scoped_auto_adopt', ?, '{}', ?, ?, 'completed', NULL,
          '["story","screenplays","storyboards"]', 1, 1, 1, 1, ?, ?, ?)`,
      )
      .run(
        LEGACY_RUN_ID,
        PROJECT_ID,
        '保留旧分镜任务。',
        'legacy-idempotency',
        'a'.repeat(64),
        '2026-09-01T00:00:00.000Z',
        '2026-09-01T00:10:00.000Z',
        '2026-09-01T00:10:00.000Z',
      );
    database
      .prepare(
        `INSERT INTO project_autonomous_creation_items (
          run_id, project_id, item_kind, item_id, episode_contract_id, order_index,
          structured_script_version_id, status, created_at, updated_at
        ) VALUES (?, ?, 'scene', 'scene-1', 'episode-1', 0, 'script-1', 'completed', ?, ?)`,
      )
      .run(LEGACY_RUN_ID, PROJECT_ID, '2026-09-01T00:05:00.000Z', '2026-09-01T00:10:00.000Z');
    database
      .prepare(
        `INSERT INTO project_autonomous_creation_events (
          event_id, run_id, project_id, event_type, stage_id, occurred_at, payload_json
        ) VALUES ('legacy-event', ?, ?, 'RunCompleted', 'storyboards', ?, '{}')`,
      )
      .run(LEGACY_RUN_ID, PROJECT_ID, '2026-09-01T00:10:00.000Z');

    database.pragma('foreign_keys = OFF');
    database.exec(AUTONOMOUS_PROJECT_SCREENPLAY_TARGET_MIGRATION_SQL);
    database.pragma('foreign_keys = ON');

    expect(
      database
        .prepare(
          `SELECT target, completed_stage_ids_json AS completedStageIds
          FROM project_autonomous_creation_runs WHERE run_id = ?`,
        )
        .get(LEGACY_RUN_ID),
    ).toEqual({
      completedStageIds: '["story","screenplays","storyboards"]',
      target: 'formal_storyboards',
    });
    expect(
      database
        .prepare('SELECT count(*) AS count FROM project_autonomous_creation_items WHERE run_id = ?')
        .get(LEGACY_RUN_ID),
    ).toEqual({ count: 1 });
    expect(
      database
        .prepare(
          'SELECT count(*) AS count FROM project_autonomous_creation_events WHERE run_id = ?',
        )
        .get(LEGACY_RUN_ID),
    ).toEqual({ count: 1 });
    expect(database.pragma('foreign_key_check')).toEqual([]);

    expect(() =>
      database
        ?.prepare(
          `INSERT INTO project_autonomous_creation_runs (
            run_id, project_id, target, policy, authorization, instruction, provider_json,
            idempotency_key, intent_hash, status, active_stage_id, completed_stage_ids_json,
            completed_episode_count, total_episode_count, completed_scene_count, total_scene_count,
            created_at, updated_at, completed_at
          ) VALUES ('screenplay-run', ?, 'formal_screenplays', 'auto_adopt_with_gates',
            'user_scoped_auto_adopt', ?, '{}', 'screenplay-idempotency', ?, 'completed', NULL,
            '["story","screenplays"]', 1, 1, 0, 0, ?, ?, ?)`,
        )
        .run(
          PROJECT_ID,
          '完成故事与剧本。',
          'b'.repeat(64),
          '2026-09-01T01:00:00.000Z',
          '2026-09-01T01:10:00.000Z',
          '2026-09-01T01:10:00.000Z',
        ),
    ).not.toThrow();
  });
});
