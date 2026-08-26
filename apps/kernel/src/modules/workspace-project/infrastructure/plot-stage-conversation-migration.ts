export const PLOT_STAGE_CONVERSATION_MIGRATION_SQL = `
  CREATE TABLE narrative_plot_stage_agent_messages (
    message_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('plot_structure', 'scene_planning')),
    run_id TEXT NOT NULL REFERENCES narrative_plot_stage_agent_runs(run_id),
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 8000),
    candidate_id TEXT REFERENCES narrative_plot_stage_agent_candidates(candidate_id),
    created_at TEXT NOT NULL,
    UNIQUE (run_id, role)
  );

  CREATE INDEX narrative_plot_stage_agent_messages_stage_created_idx
    ON narrative_plot_stage_agent_messages(project_id, stage_id, created_at, message_id);
`;
