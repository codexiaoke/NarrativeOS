export const LEGACY_SCENE_PLANNING_CANDIDATE_CLEANUP_MIGRATION_SQL = `
  DROP TABLE IF EXISTS temp_legacy_scene_planning_candidates;

  CREATE TEMP TABLE temp_legacy_scene_planning_candidates (
    candidate_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL UNIQUE
  );

  INSERT INTO temp_legacy_scene_planning_candidates (candidate_id, run_id)
  SELECT candidate_id, run_id
  FROM narrative_plot_stage_agent_candidates candidate
  WHERE stage_id = 'scene_planning'
    AND EXISTS (
      SELECT 1
      FROM json_each(candidate.content_json, '$.changeSet.sceneContractUpserts') scene
      WHERE json_type(scene.value, '$.episodeContractId') IS NULL
    );

  DELETE FROM narrative_plot_stage_agent_audit_log
  WHERE json_extract(payload_json, '$.candidateId') IN (
    SELECT candidate_id FROM temp_legacy_scene_planning_candidates
  );

  DELETE FROM narrative_plot_stage_agent_outbox
  WHERE json_extract(payload_json, '$.candidateId') IN (
    SELECT candidate_id FROM temp_legacy_scene_planning_candidates
  );

  DELETE FROM narrative_plot_stage_agent_review_commands
  WHERE candidate_id IN (
    SELECT candidate_id FROM temp_legacy_scene_planning_candidates
  );

  DELETE FROM narrative_plot_stage_agent_adoptions
  WHERE candidate_id IN (
    SELECT candidate_id FROM temp_legacy_scene_planning_candidates
  );

  DELETE FROM narrative_plot_stage_agent_messages
  WHERE run_id IN (
    SELECT run_id FROM temp_legacy_scene_planning_candidates
  );

  DELETE FROM narrative_plot_stage_agent_candidates
  WHERE candidate_id IN (
    SELECT candidate_id FROM temp_legacy_scene_planning_candidates
  );

  DELETE FROM narrative_plot_stage_agent_runs
  WHERE run_id IN (
    SELECT run_id FROM temp_legacy_scene_planning_candidates
  );

  DROP TABLE temp_legacy_scene_planning_candidates;
`;
