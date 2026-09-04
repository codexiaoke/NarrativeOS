export const MEDIA_ARTIFACT_CAPACITY_MIGRATION_SQL = `
  CREATE TABLE artifacts_v2 (
    artifact_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    store_id TEXT NOT NULL,
    sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
    byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 2147483648),
    media_type TEXT NOT NULL CHECK (media_type IN (
      'application/pdf', 'audio/mpeg', 'audio/wav', 'image/gif', 'image/jpeg',
      'image/png', 'image/webp', 'text/markdown', 'text/plain', 'video/mp4',
      'video/quicktime'
    )),
    display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 255),
    relative_path TEXT NOT NULL UNIQUE,
    state TEXT NOT NULL CHECK (state IN ('active', 'trashed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    trashed_at TEXT,
    UNIQUE (store_id, sha256),
    CHECK (relative_path NOT LIKE '/%'),
    CHECK (instr(relative_path, '..') = 0),
    CHECK (
      (state = 'active' AND trashed_at IS NULL)
      OR (state = 'trashed' AND trashed_at IS NOT NULL)
    )
  );

  INSERT INTO artifacts_v2 SELECT * FROM artifacts;
  DROP TABLE artifacts;
  ALTER TABLE artifacts_v2 RENAME TO artifacts;
  CREATE INDEX artifacts_project_state_created_idx
    ON artifacts(project_id, state, created_at DESC, artifact_id);

  CREATE TABLE artifact_import_operations_v2 (
    operation_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    idempotency_key TEXT NOT NULL UNIQUE,
    intent_fingerprint TEXT NOT NULL,
    grant_id TEXT NOT NULL,
    display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 255),
    expected_byte_size INTEGER NOT NULL CHECK (expected_byte_size BETWEEN 1 AND 2147483648),
    expected_modified_at_ms INTEGER NOT NULL CHECK (expected_modified_at_ms >= 0),
    staging_file_name TEXT NOT NULL UNIQUE,
    state TEXT NOT NULL CHECK (state IN ('pending', 'processing', 'succeeded', 'failed')),
    artifact_id TEXT REFERENCES artifacts(artifact_id),
    failure_code TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (instr(staging_file_name, '/') = 0),
    CHECK (instr(staging_file_name, '\\') = 0),
    CHECK (
      (state = 'succeeded' AND artifact_id IS NOT NULL AND failure_code IS NULL)
      OR (state = 'failed' AND artifact_id IS NULL AND failure_code IS NOT NULL)
      OR (state IN ('pending', 'processing') AND artifact_id IS NULL AND failure_code IS NULL)
    )
  );

  INSERT INTO artifact_import_operations_v2 SELECT * FROM artifact_import_operations;
  DROP TABLE artifact_import_operations;
  ALTER TABLE artifact_import_operations_v2 RENAME TO artifact_import_operations;
  CREATE INDEX artifact_import_operations_project_state_idx
    ON artifact_import_operations(project_id, state, updated_at);

  CREATE TABLE artifact_generated_operations_v2 (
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

  INSERT INTO artifact_generated_operations_v2 SELECT * FROM artifact_generated_operations;
  DROP TABLE artifact_generated_operations;
  ALTER TABLE artifact_generated_operations_v2 RENAME TO artifact_generated_operations;
  CREATE INDEX artifact_generated_operations_project_state_idx
    ON artifact_generated_operations(project_id, state, updated_at);
`;
