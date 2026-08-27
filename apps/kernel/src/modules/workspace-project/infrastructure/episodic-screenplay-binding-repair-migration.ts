export const EPISODIC_SCREENPLAY_BINDING_REPAIR_MIGRATION_SQL = `
  INSERT OR IGNORE INTO narrative_screenplay_episode_bindings (
    project_id, episode_contract_id, narrative_realization_id, created_at, updated_at
  )
  SELECT project_id, episode_contract_id, narrative_realization_id, created_at, created_at
  FROM (
    SELECT
      version.project_id,
      episode.episode_contract_id,
      script.narrative_realization_id,
      version.created_at,
      row_number() OVER (
        PARTITION BY version.project_id, episode.episode_contract_id
        ORDER BY version.created_at DESC, version.structured_script_version_id DESC
      ) AS binding_order
    FROM narrative_structured_scripts script
    JOIN narrative_structured_script_versions version
      ON version.structured_script_version_id = script.current_structured_script_version_id
    JOIN narrative_episode_contracts episode
      ON episode.plot_plan_version_id = version.plot_plan_version_id
      AND episode.list_order = 0
  ) current_episode_scripts
  WHERE binding_order = 1;
`;
