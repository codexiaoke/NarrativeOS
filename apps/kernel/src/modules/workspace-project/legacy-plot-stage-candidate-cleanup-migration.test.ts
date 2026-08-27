import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { LEGACY_PLOT_STAGE_CANDIDATE_CLEANUP_MIGRATION_SQL } from './infrastructure/legacy-plot-stage-candidate-cleanup-migration';
import { LEGACY_SCENE_PLANNING_CANDIDATE_CLEANUP_MIGRATION_SQL } from './infrastructure/legacy-scene-planning-candidate-cleanup-migration';

describe('legacy plot-stage candidate cleanup migration', () => {
  let database: Database.Database | undefined;

  afterEach(() => database?.close());

  it('removes incompatible plot-structure history without touching current or scene-planning data', () => {
    database = new Database(':memory:');
    database.pragma('foreign_keys = ON');
    database.exec(`
      CREATE TABLE narrative_plot_stage_agent_runs (
        run_id TEXT PRIMARY KEY NOT NULL,
        stage_id TEXT NOT NULL
      );
      CREATE TABLE narrative_plot_stage_agent_candidates (
        candidate_id TEXT PRIMARY KEY NOT NULL,
        run_id TEXT NOT NULL UNIQUE REFERENCES narrative_plot_stage_agent_runs(run_id),
        stage_id TEXT NOT NULL,
        content_json TEXT NOT NULL CHECK (json_valid(content_json))
      );
      CREATE TABLE narrative_plot_stage_agent_messages (
        message_id TEXT PRIMARY KEY NOT NULL,
        run_id TEXT NOT NULL REFERENCES narrative_plot_stage_agent_runs(run_id),
        candidate_id TEXT REFERENCES narrative_plot_stage_agent_candidates(candidate_id)
      );
      CREATE TABLE narrative_plot_stage_agent_adoptions (
        adoption_id TEXT PRIMARY KEY NOT NULL,
        candidate_id TEXT NOT NULL REFERENCES narrative_plot_stage_agent_candidates(candidate_id)
      );
      CREATE TABLE narrative_plot_stage_agent_review_commands (
        idempotency_key TEXT PRIMARY KEY NOT NULL,
        candidate_id TEXT NOT NULL REFERENCES narrative_plot_stage_agent_candidates(candidate_id)
      );
      CREATE TABLE narrative_plot_stage_agent_audit_log (
        audit_id TEXT PRIMARY KEY NOT NULL,
        payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
      );
      CREATE TABLE narrative_plot_stage_agent_outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
      );

      INSERT INTO narrative_plot_stage_agent_runs VALUES
        ('legacy-run', 'plot_structure'),
        ('current-run', 'plot_structure'),
        ('scene-run', 'scene_planning');
      INSERT INTO narrative_plot_stage_agent_candidates VALUES
        ('legacy-candidate', 'legacy-run', 'plot_structure', '{"plan":{"sceneContracts":[]}}'),
        ('current-candidate', 'current-run', 'plot_structure', '{"plan":{"episodeContracts":[]}}'),
        ('scene-candidate', 'scene-run', 'scene_planning', '{}');
      INSERT INTO narrative_plot_stage_agent_messages VALUES
        ('legacy-message', 'legacy-run', 'legacy-candidate'),
        ('current-message', 'current-run', 'current-candidate');
      INSERT INTO narrative_plot_stage_agent_adoptions VALUES
        ('legacy-adoption', 'legacy-candidate'),
        ('current-adoption', 'current-candidate');
      INSERT INTO narrative_plot_stage_agent_review_commands VALUES
        ('legacy-review', 'legacy-candidate'),
        ('current-review', 'current-candidate');
      INSERT INTO narrative_plot_stage_agent_audit_log VALUES
        ('legacy-audit', '{"candidateId":"legacy-candidate"}'),
        ('current-audit', '{"candidateId":"current-candidate"}');
      INSERT INTO narrative_plot_stage_agent_outbox VALUES
        ('legacy-event', '{"candidateId":"legacy-candidate"}'),
        ('current-event', '{"candidateId":"current-candidate"}');
    `);

    database.exec(LEGACY_PLOT_STAGE_CANDIDATE_CLEANUP_MIGRATION_SQL);

    expect(selectIds(database, 'narrative_plot_stage_agent_runs', 'run_id')).toEqual([
      'current-run',
      'scene-run',
    ]);
    expect(selectIds(database, 'narrative_plot_stage_agent_candidates', 'candidate_id')).toEqual([
      'current-candidate',
      'scene-candidate',
    ]);
    expect(selectIds(database, 'narrative_plot_stage_agent_messages', 'message_id')).toEqual([
      'current-message',
    ]);
    expect(selectIds(database, 'narrative_plot_stage_agent_adoptions', 'adoption_id')).toEqual([
      'current-adoption',
    ]);
    expect(
      selectIds(database, 'narrative_plot_stage_agent_review_commands', 'idempotency_key'),
    ).toEqual(['current-review']);
    expect(selectIds(database, 'narrative_plot_stage_agent_audit_log', 'audit_id')).toEqual([
      'current-audit',
    ]);
    expect(selectIds(database, 'narrative_plot_stage_agent_outbox', 'event_id')).toEqual([
      'current-event',
    ]);
  });

  it('removes scene-planning history that predates episode ownership', () => {
    database = new Database(':memory:');
    database.pragma('foreign_keys = ON');
    database.exec(`
      CREATE TABLE narrative_plot_stage_agent_runs (
        run_id TEXT PRIMARY KEY NOT NULL,
        stage_id TEXT NOT NULL
      );
      CREATE TABLE narrative_plot_stage_agent_candidates (
        candidate_id TEXT PRIMARY KEY NOT NULL,
        run_id TEXT NOT NULL UNIQUE REFERENCES narrative_plot_stage_agent_runs(run_id),
        stage_id TEXT NOT NULL,
        content_json TEXT NOT NULL CHECK (json_valid(content_json))
      );
      CREATE TABLE narrative_plot_stage_agent_messages (
        message_id TEXT PRIMARY KEY NOT NULL,
        run_id TEXT NOT NULL REFERENCES narrative_plot_stage_agent_runs(run_id),
        candidate_id TEXT REFERENCES narrative_plot_stage_agent_candidates(candidate_id)
      );
      CREATE TABLE narrative_plot_stage_agent_adoptions (
        adoption_id TEXT PRIMARY KEY NOT NULL,
        candidate_id TEXT NOT NULL REFERENCES narrative_plot_stage_agent_candidates(candidate_id)
      );
      CREATE TABLE narrative_plot_stage_agent_review_commands (
        idempotency_key TEXT PRIMARY KEY NOT NULL,
        candidate_id TEXT NOT NULL REFERENCES narrative_plot_stage_agent_candidates(candidate_id)
      );
      CREATE TABLE narrative_plot_stage_agent_audit_log (
        audit_id TEXT PRIMARY KEY NOT NULL,
        payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
      );
      CREATE TABLE narrative_plot_stage_agent_outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
      );

      INSERT INTO narrative_plot_stage_agent_runs VALUES
        ('legacy-scene-run', 'scene_planning'),
        ('current-scene-run', 'scene_planning'),
        ('treatment-run', 'scene_planning');
      INSERT INTO narrative_plot_stage_agent_candidates VALUES
        ('legacy-scene-candidate', 'legacy-scene-run', 'scene_planning',
          '{"changeSet":{"sceneContractUpserts":[{"sceneContractId":"scene-1"}]}}'),
        ('current-scene-candidate', 'current-scene-run', 'scene_planning',
          '{"changeSet":{"sceneContractUpserts":[{"episodeContractId":"episode-1"}]}}'),
        ('treatment-candidate', 'treatment-run', 'scene_planning',
          '{"changeSet":{"sceneContractUpserts":[],"sceneTreatmentUpserts":[{}]}}');
      INSERT INTO narrative_plot_stage_agent_messages VALUES
        ('legacy-scene-message', 'legacy-scene-run', 'legacy-scene-candidate'),
        ('current-scene-message', 'current-scene-run', 'current-scene-candidate');
      INSERT INTO narrative_plot_stage_agent_adoptions VALUES
        ('legacy-scene-adoption', 'legacy-scene-candidate'),
        ('current-scene-adoption', 'current-scene-candidate');
      INSERT INTO narrative_plot_stage_agent_review_commands VALUES
        ('legacy-scene-review', 'legacy-scene-candidate'),
        ('current-scene-review', 'current-scene-candidate');
      INSERT INTO narrative_plot_stage_agent_audit_log VALUES
        ('legacy-scene-audit', '{"candidateId":"legacy-scene-candidate"}'),
        ('current-scene-audit', '{"candidateId":"current-scene-candidate"}');
      INSERT INTO narrative_plot_stage_agent_outbox VALUES
        ('legacy-scene-event', '{"candidateId":"legacy-scene-candidate"}'),
        ('current-scene-event', '{"candidateId":"current-scene-candidate"}');
    `);

    database.exec(LEGACY_SCENE_PLANNING_CANDIDATE_CLEANUP_MIGRATION_SQL);

    expect(selectIds(database, 'narrative_plot_stage_agent_runs', 'run_id')).toEqual([
      'current-scene-run',
      'treatment-run',
    ]);
    expect(selectIds(database, 'narrative_plot_stage_agent_candidates', 'candidate_id')).toEqual([
      'current-scene-candidate',
      'treatment-candidate',
    ]);
    expect(selectIds(database, 'narrative_plot_stage_agent_messages', 'message_id')).toEqual([
      'current-scene-message',
    ]);
    expect(selectIds(database, 'narrative_plot_stage_agent_adoptions', 'adoption_id')).toEqual([
      'current-scene-adoption',
    ]);
    expect(
      selectIds(database, 'narrative_plot_stage_agent_review_commands', 'idempotency_key'),
    ).toEqual(['current-scene-review']);
    expect(selectIds(database, 'narrative_plot_stage_agent_audit_log', 'audit_id')).toEqual([
      'current-scene-audit',
    ]);
    expect(selectIds(database, 'narrative_plot_stage_agent_outbox', 'event_id')).toEqual([
      'current-scene-event',
    ]);
  });
});

function selectIds(database: Database.Database, table: string, column: string): string[] {
  return (
    database.prepare(`SELECT ${column} AS id FROM ${table} ORDER BY ${column}`).all() as Array<{
      readonly id: string;
    }>
  ).map((row) => row.id);
}
