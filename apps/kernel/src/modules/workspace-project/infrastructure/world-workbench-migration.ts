export const WORLD_WORKBENCH_MIGRATION_SQL = `
  ALTER TABLE narrative_stage_agent_runs ADD COLUMN instruction TEXT
    CHECK (instruction IS NULL OR length(trim(instruction)) BETWEEN 1 AND 4000);

  CREATE TABLE narrative_stage_agent_messages (
    message_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('world_building', 'storyline')),
    run_id TEXT NOT NULL REFERENCES narrative_stage_agent_runs(run_id),
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 8000),
    candidate_id TEXT REFERENCES narrative_stage_agent_candidates(candidate_id),
    created_at TEXT NOT NULL,
    UNIQUE (run_id, role)
  );

  CREATE INDEX narrative_stage_agent_messages_project_stage_created_idx
    ON narrative_stage_agent_messages(project_id, stage_id, created_at, message_id);
`;
