export const STORY_CORE_WORKBENCH_MIGRATION_SQL = `
  ALTER TABLE story_design_versions ADD COLUMN story_core_json TEXT;

  CREATE TABLE narrative_story_core_messages (
    message_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    run_id TEXT NOT NULL REFERENCES agent_runs(run_id),
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 8000),
    candidate_id TEXT REFERENCES narrative_story_core_candidates(candidate_id),
    created_at TEXT NOT NULL,
    UNIQUE (run_id, role)
  );

  CREATE INDEX narrative_story_core_messages_project_created_idx
    ON narrative_story_core_messages(project_id, created_at, message_id);
`;
