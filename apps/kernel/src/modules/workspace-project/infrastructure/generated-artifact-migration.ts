export const GENERATED_ARTIFACT_MIGRATION_SQL = `
  CREATE TABLE artifact_generated_operations (
    operation_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    idempotency_key TEXT NOT NULL UNIQUE,
    intent_fingerprint TEXT NOT NULL CHECK (length(intent_fingerprint) BETWEEN 1 AND 16384),
    source_kind TEXT NOT NULL CHECK (source_kind = 'media_generation'),
    source_ref TEXT NOT NULL CHECK (length(trim(source_ref)) BETWEEN 1 AND 180),
    provider_id TEXT NOT NULL CHECK (length(trim(provider_id)) BETWEEN 1 AND 120),
    model_id TEXT NOT NULL CHECK (length(trim(model_id)) BETWEEN 1 AND 240),
    prompt_hash TEXT NOT NULL CHECK (
      length(prompt_hash) = 64
      AND prompt_hash = lower(prompt_hash)
      AND prompt_hash NOT GLOB '*[^0-9a-f]*'
    ),
    display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 255),
    expected_byte_size INTEGER NOT NULL CHECK (expected_byte_size BETWEEN 1 AND 2147483648),
    expected_media_type TEXT NOT NULL CHECK (expected_media_type IN (
      'audio/mpeg', 'audio/wav', 'image/gif', 'image/jpeg', 'image/png',
      'image/webp', 'video/mp4', 'video/quicktime'
    )),
    expected_sha256 TEXT NOT NULL CHECK (
      length(expected_sha256) = 64
      AND expected_sha256 = lower(expected_sha256)
      AND expected_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
    staging_file_name TEXT NOT NULL UNIQUE,
    state TEXT NOT NULL CHECK (state IN ('pending', 'processing', 'succeeded', 'failed')),
    artifact_id TEXT REFERENCES artifacts(artifact_id),
    failure_code TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (instr(staging_file_name, '/') = 0),
    CHECK (instr(staging_file_name, '\\') = 0),
    CHECK (staging_file_name NOT IN ('.', '..')),
    CHECK (
      staging_file_name GLOB
        'generated-????????-????-4???-[89ab]???-????????????.part'
    ),
    CHECK (
      (state = 'succeeded' AND artifact_id IS NOT NULL AND failure_code IS NULL)
      OR (state = 'failed' AND artifact_id IS NULL AND failure_code IS NOT NULL)
      OR (state IN ('pending', 'processing') AND artifact_id IS NULL AND failure_code IS NULL)
    )
  );

  CREATE INDEX artifact_generated_operations_project_state_idx
    ON artifact_generated_operations(project_id, state, updated_at);

  ALTER TABLE artifact_audit_log RENAME TO artifact_audit_log_v1;

  CREATE TABLE artifact_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'ArtifactGenerated', 'ArtifactImported', 'ArtifactRestored', 'ArtifactTrashed'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  INSERT INTO artifact_audit_log (
    audit_id, project_id, artifact_id, event_type, occurred_at, payload_json
  )
  SELECT audit_id, project_id, artifact_id, event_type, occurred_at, payload_json
  FROM artifact_audit_log_v1;

  DROP TABLE artifact_audit_log_v1;

  DROP INDEX artifact_outbox_unpublished_idx;
  ALTER TABLE artifact_outbox RENAME TO artifact_outbox_v1;

  CREATE TABLE artifact_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'ArtifactGenerated', 'ArtifactImported', 'ArtifactRestored', 'ArtifactTrashed'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );

  INSERT INTO artifact_outbox (
    event_id, project_id, artifact_id, event_type, occurred_at, payload_json, published_at
  )
  SELECT event_id, project_id, artifact_id, event_type, occurred_at, payload_json, published_at
  FROM artifact_outbox_v1;

  DROP TABLE artifact_outbox_v1;

  CREATE INDEX artifact_outbox_unpublished_idx
    ON artifact_outbox(published_at, occurred_at);
`;
