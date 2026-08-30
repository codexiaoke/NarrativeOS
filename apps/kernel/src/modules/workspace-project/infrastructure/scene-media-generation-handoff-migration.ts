export const SCENE_MEDIA_GENERATION_HANDOFF_MIGRATION_SQL = `
  CREATE TABLE production_scene_media_generation_handoff_heads (
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    generation_handoff_id TEXT NOT NULL UNIQUE,
    current_version_id TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, script_scene_id)
  );

  CREATE TABLE production_scene_media_generation_handoff_versions (
    generation_handoff_version_id TEXT PRIMARY KEY NOT NULL,
    generation_handoff_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    readiness TEXT NOT NULL CHECK (readiness IN ('blocked', 'ready')),
    snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json)),
    created_at TEXT NOT NULL,
    UNIQUE (generation_handoff_id, version),
    UNIQUE (generation_handoff_id, content_hash)
  );
  CREATE INDEX production_scene_media_generation_handoff_versions_scene_idx
    ON production_scene_media_generation_handoff_versions(
      project_id, script_scene_id, created_at DESC
    );

  CREATE TABLE production_scene_media_generation_handoff_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    generation_handoff_version_id TEXT NOT NULL
      REFERENCES production_scene_media_generation_handoff_versions(generation_handoff_version_id),
    occurred_at TEXT NOT NULL
  );

  CREATE TABLE production_scene_media_generation_handoff_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type = 'SceneMediaGenerationHandoffPrepared'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );
  CREATE TABLE production_scene_media_generation_handoff_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type = 'SceneMediaGenerationHandoffPrepared'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );
  CREATE INDEX production_scene_media_generation_handoff_outbox_idx
    ON production_scene_media_generation_handoff_outbox(published_at, occurred_at);
`;
