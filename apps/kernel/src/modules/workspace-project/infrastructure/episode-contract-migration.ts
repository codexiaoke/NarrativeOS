export const EPISODE_CONTRACT_MIGRATION_SQL = `
  CREATE TABLE narrative_episode_contracts (
    plot_plan_version_id TEXT NOT NULL
      REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    episode_contract_id TEXT NOT NULL,
    list_order INTEGER NOT NULL CHECK (list_order >= 0),
    season_number INTEGER NOT NULL CHECK (season_number BETWEEN 1 AND 99),
    episode_number INTEGER NOT NULL CHECK (episode_number BETWEEN 1 AND 1000),
    title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
    logline TEXT NOT NULL CHECK (length(trim(logline)) BETWEEN 1 AND 2000),
    opening_hook TEXT NOT NULL CHECK (length(trim(opening_hook)) BETWEEN 1 AND 2000),
    ending_hook TEXT NOT NULL CHECK (length(trim(ending_hook)) BETWEEN 1 AND 2000),
    target_duration_seconds INTEGER NOT NULL
      CHECK (target_duration_seconds BETWEEN 15 AND 14400),
    scene_contract_ids_json TEXT NOT NULL CHECK (json_valid(scene_contract_ids_json)),
    PRIMARY KEY (plot_plan_version_id, episode_contract_id),
    UNIQUE (plot_plan_version_id, list_order),
    UNIQUE (plot_plan_version_id, season_number, episode_number)
  );

  INSERT INTO narrative_episode_contracts (
    plot_plan_version_id, episode_contract_id, list_order, season_number, episode_number,
    title, logline, opening_hook, ending_hook, target_duration_seconds,
    scene_contract_ids_json
  )
  SELECT version.plot_plan_version_id, version.plot_plan_version_id, 0, 1, 1,
    '第 1 集', '现有剧情计划。', '从当前剧情冲突开始。', '推进到当前剧情钩子。', 60,
    COALESCE((
      SELECT json_group_array(scene_contract_id)
      FROM (
        SELECT scene_contract_id
        FROM narrative_scene_contracts scene
        WHERE scene.plot_plan_version_id = version.plot_plan_version_id
        ORDER BY list_order
      )
    ), '[]')
  FROM narrative_plot_plan_versions version;

  CREATE INDEX narrative_episode_contracts_sequence_idx
    ON narrative_episode_contracts(plot_plan_version_id, season_number, episode_number);
`;
