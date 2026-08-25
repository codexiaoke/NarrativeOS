export const CREATIVE_BRIEF_CONVERSATION_MIGRATION_SQL = `
  CREATE TABLE narrative_creative_brief_messages (
    message_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    run_id TEXT NOT NULL REFERENCES narrative_creative_brief_agent_runs(run_id),
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 8000),
    candidate_id TEXT REFERENCES narrative_creative_brief_candidates(candidate_id),
    created_at TEXT NOT NULL,
    UNIQUE (run_id, role)
  );

  CREATE INDEX narrative_creative_brief_messages_project_created_idx
    ON narrative_creative_brief_messages(project_id, created_at, message_id);
`;
