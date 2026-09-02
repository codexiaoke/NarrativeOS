export const MAIN_AGENT_STORY_MIGRATION_SQL = `
  CREATE TABLE narrative_main_agent_story_commits (
    commit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    input_hash TEXT NOT NULL,
    skill_name TEXT NOT NULL CHECK (skill_name = 'story-design'),
    skill_version TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    from_story_baseline_id TEXT NOT NULL,
    to_story_baseline_id TEXT NOT NULL UNIQUE,
    to_story_design_version_id TEXT NOT NULL UNIQUE,
    result_json TEXT NOT NULL,
    committed_at TEXT NOT NULL,
    UNIQUE(project_id, idempotency_key)
  );

  CREATE INDEX narrative_main_agent_story_commits_project_time_idx
    ON narrative_main_agent_story_commits(project_id, committed_at DESC);
`;
