export const CREATIVE_DOCUMENT_MIGRATION_SQL = `
  CREATE TABLE creative_documents (
    document_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    document_type TEXT NOT NULL CHECK (document_type IN (
      'project_brief', 'story_design', 'character_design', 'character_relationships',
      'episode_storyline', 'episode_screenplay', 'character_visual', 'directing_plan',
      'storyboard_plan', 'production_prompt'
    )),
    document_key TEXT NOT NULL CHECK (
      document_key = 'main' OR document_key GLOB 'episode:[0-9][0-9][0-9][0-9]'
    ),
    current_version_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, document_type, document_key),
    UNIQUE(document_id, project_id)
  );

  CREATE TABLE creative_document_versions (
    version_id TEXT PRIMARY KEY NOT NULL,
    document_id TEXT NOT NULL REFERENCES creative_documents(document_id) ON DELETE CASCADE,
    parent_version_id TEXT REFERENCES creative_document_versions(version_id),
    version_number INTEGER NOT NULL CHECK (version_number >= 1),
    content_json TEXT NOT NULL CHECK (json_valid(content_json) AND json_type(content_json) = 'object'),
    change_summary TEXT NOT NULL CHECK (length(change_summary) BETWEEN 1 AND 1000),
    change_set_json TEXT NOT NULL CHECK (
      json_valid(change_set_json) AND json_type(change_set_json) = 'object'
    ),
    author_type TEXT NOT NULL CHECK (author_type IN ('agent', 'system', 'user')),
    skill_name TEXT,
    skill_version TEXT,
    provider_id TEXT,
    model_id TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(document_id, version_number),
    UNIQUE(version_id, document_id),
    CHECK (
      author_type <> 'agent' OR (skill_name IS NOT NULL AND skill_version IS NOT NULL)
    )
  );

  CREATE INDEX creative_document_versions_document_created_idx
    ON creative_document_versions(document_id, version_number DESC);

  CREATE TABLE creative_document_dependencies (
    source_version_id TEXT NOT NULL
      REFERENCES creative_document_versions(version_id) ON DELETE CASCADE,
    target_document_id TEXT NOT NULL REFERENCES creative_documents(document_id),
    target_version_id TEXT NOT NULL REFERENCES creative_document_versions(version_id),
    dependency_kind TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY(source_version_id, target_document_id, dependency_kind),
    FOREIGN KEY(target_version_id, target_document_id)
      REFERENCES creative_document_versions(version_id, document_id)
  );

  CREATE INDEX creative_document_dependencies_target_idx
    ON creative_document_dependencies(target_document_id, target_version_id);

  CREATE TABLE creative_document_commits (
    project_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    input_hash TEXT NOT NULL,
    document_id TEXT NOT NULL REFERENCES creative_documents(document_id),
    version_id TEXT NOT NULL REFERENCES creative_document_versions(version_id),
    created_at TEXT NOT NULL,
    PRIMARY KEY(project_id, idempotency_key)
  );

  CREATE TABLE creative_document_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    document_id TEXT NOT NULL REFERENCES creative_documents(document_id),
    version_id TEXT NOT NULL REFERENCES creative_document_versions(version_id),
    event_type TEXT NOT NULL CHECK (event_type = 'creative-document.committed'),
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json) AND json_type(payload_json) = 'object'),
    occurred_at TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX creative_document_outbox_unpublished_idx
    ON creative_document_outbox(published_at, occurred_at);
`;
