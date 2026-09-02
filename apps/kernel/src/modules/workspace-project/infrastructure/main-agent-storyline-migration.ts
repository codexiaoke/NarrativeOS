export const MAIN_AGENT_STORYLINE_MIGRATION_SQL = `
  CREATE TABLE narrative_storyline_design_versions (
    storyline_design_version_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    story_design_version_id TEXT NOT NULL REFERENCES story_design_versions(story_design_version_id),
    character_design_version_id TEXT NOT NULL
      REFERENCES narrative_character_design_versions(character_design_version_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    content_json TEXT NOT NULL CHECK (json_valid(content_json)),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (narrative_project_id, version)
  );

  CREATE TABLE narrative_storyline_design_bindings (
    narrative_project_id TEXT PRIMARY KEY NOT NULL REFERENCES narrative_projects(narrative_project_id),
    current_storyline_design_version_id TEXT NOT NULL UNIQUE
      REFERENCES narrative_storyline_design_versions(storyline_design_version_id)
  );

  CREATE TABLE narrative_storyline_event_members (
    storyline_design_version_id TEXT NOT NULL
      REFERENCES narrative_storyline_design_versions(storyline_design_version_id),
    event_key TEXT NOT NULL,
    event_id TEXT NOT NULL REFERENCES story_knowledge_events(event_id),
    event_revision_id TEXT NOT NULL REFERENCES story_knowledge_event_revisions(event_revision_id),
    PRIMARY KEY (storyline_design_version_id, event_key),
    UNIQUE (storyline_design_version_id, event_id)
  );

  CREATE TABLE narrative_main_agent_storyline_commits (
    commit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    input_hash TEXT NOT NULL,
    skill_name TEXT NOT NULL CHECK (skill_name = 'storyline-design'),
    skill_version TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    from_story_knowledge_revision_id TEXT NOT NULL,
    to_story_knowledge_revision_id TEXT NOT NULL UNIQUE,
    to_storyline_design_version_id TEXT NOT NULL UNIQUE,
    result_json TEXT NOT NULL CHECK (json_valid(result_json)),
    committed_at TEXT NOT NULL,
    UNIQUE(project_id, idempotency_key)
  );

  CREATE INDEX narrative_storyline_design_versions_project_time_idx
    ON narrative_storyline_design_versions(narrative_project_id, created_at DESC);
  CREATE INDEX narrative_main_agent_storyline_commits_project_time_idx
    ON narrative_main_agent_storyline_commits(project_id, committed_at DESC);
`;
