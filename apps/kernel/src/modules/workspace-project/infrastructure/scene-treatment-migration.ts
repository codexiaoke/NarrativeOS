export const SCENE_TREATMENT_MIGRATION_SQL = `
  CREATE TABLE narrative_scene_treatments (
    plot_plan_version_id TEXT NOT NULL
      REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    scene_treatment_id TEXT NOT NULL,
    scene_contract_id TEXT NOT NULL,
    list_order INTEGER NOT NULL CHECK (list_order >= 0),
    heading TEXT NOT NULL CHECK (length(trim(heading)) BETWEEN 1 AND 200),
    atmosphere TEXT NOT NULL CHECK (length(trim(atmosphere)) BETWEEN 1 AND 1000),
    dramatic_action TEXT NOT NULL CHECK (length(trim(dramatic_action)) BETWEEN 1 AND 4000),
    participants_json TEXT NOT NULL CHECK (json_valid(participants_json)),
    elements_json TEXT NOT NULL CHECK (json_valid(elements_json)),
    turn TEXT NOT NULL CHECK (length(trim(turn)) BETWEEN 1 AND 2000),
    exit_hook TEXT NOT NULL CHECK (length(trim(exit_hook)) BETWEEN 1 AND 2000),
    PRIMARY KEY (plot_plan_version_id, scene_treatment_id),
    UNIQUE (plot_plan_version_id, scene_contract_id),
    UNIQUE (plot_plan_version_id, list_order),
    FOREIGN KEY (plot_plan_version_id, scene_contract_id)
      REFERENCES narrative_scene_contracts(plot_plan_version_id, scene_contract_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE INDEX narrative_scene_treatments_scene_idx
    ON narrative_scene_treatments(plot_plan_version_id, scene_contract_id);
`;
