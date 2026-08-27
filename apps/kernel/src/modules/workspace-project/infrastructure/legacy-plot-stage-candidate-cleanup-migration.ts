export const LEGACY_PLOT_STAGE_CANDIDATE_CLEANUP_MIGRATION_SQL = `
  DROP TABLE IF EXISTS temp_legacy_plot_stage_candidates;

  CREATE TEMP TABLE temp_legacy_plot_stage_candidates (
    candidate_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL UNIQUE
  );

  INSERT INTO temp_legacy_plot_stage_candidates (candidate_id, run_id)
  SELECT candidate_id, run_id
  FROM narrative_plot_stage_agent_candidates
  WHERE stage_id = 'plot_structure'
    AND json_type(content_json, '$.plan.episodeContracts') IS NULL;

  DELETE FROM narrative_plot_stage_agent_audit_log
  WHERE json_extract(payload_json, '$.candidateId') IN (
    SELECT candidate_id FROM temp_legacy_plot_stage_candidates
  );

  DELETE FROM narrative_plot_stage_agent_outbox
  WHERE json_extract(payload_json, '$.candidateId') IN (
    SELECT candidate_id FROM temp_legacy_plot_stage_candidates
  );

  DELETE FROM narrative_plot_stage_agent_review_commands
  WHERE candidate_id IN (
    SELECT candidate_id FROM temp_legacy_plot_stage_candidates
  );

  DELETE FROM narrative_plot_stage_agent_adoptions
  WHERE candidate_id IN (
    SELECT candidate_id FROM temp_legacy_plot_stage_candidates
  );

  DELETE FROM narrative_plot_stage_agent_messages
  WHERE run_id IN (
    SELECT run_id FROM temp_legacy_plot_stage_candidates
  );

  DELETE FROM narrative_plot_stage_agent_candidates
  WHERE candidate_id IN (
    SELECT candidate_id FROM temp_legacy_plot_stage_candidates
  );

  DELETE FROM narrative_plot_stage_agent_runs
  WHERE run_id IN (
    SELECT run_id FROM temp_legacy_plot_stage_candidates
  );

  DROP TABLE temp_legacy_plot_stage_candidates;
`;
