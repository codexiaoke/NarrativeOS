export const WORKSPACE_MEDIA_GENERATION_MIGRATION_SQL = `
  CREATE TABLE media_generation_connections (
    connection_id TEXT PRIMARY KEY NOT NULL,
    connector_type TEXT NOT NULL CHECK (connector_type = 'comfyui'),
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
    deployment_mode TEXT NOT NULL CHECK (
      deployment_mode IN ('local', 'remote_self_hosted', 'managed_cloud')
    ),
    base_url TEXT NOT NULL CHECK (length(trim(base_url)) BETWEEN 1 AND 2048),
    credential_ref TEXT,
    capability_snapshot_json TEXT NOT NULL CHECK (
      json_valid(capability_snapshot_json) AND json_type(capability_snapshot_json) = 'object'
    ),
    status TEXT NOT NULL CHECK (status IN ('unverified', 'available', 'unavailable')),
    is_default INTEGER NOT NULL CHECK (is_default IN (0, 1)),
    last_checked_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX media_generation_connections_default_idx
    ON media_generation_connections(is_default) WHERE is_default = 1;
  CREATE UNIQUE INDEX media_generation_connections_name_idx
    ON media_generation_connections(lower(name));
`;

export const WORKSPACE_MEDIA_GENERATION_CONNECTION_PROXY_MIGRATION_SQL = `
  ALTER TABLE media_generation_connections ADD COLUMN proxy_url TEXT;
  UPDATE media_generation_connections SET proxy_url = base_url WHERE proxy_url IS NULL;
`;

export const PROJECT_MEDIA_GENERATION_MIGRATION_SQL = `
  CREATE TABLE media_prompt_templates (
    template_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
    scope TEXT NOT NULL CHECK (scope IN ('character', 'scene', 'prop', 'storyboard')),
    media_kind TEXT NOT NULL CHECK (media_kind IN ('image', 'video', 'audio')),
    locale TEXT NOT NULL CHECK (locale IN ('zh-CN', 'zh-TW')),
    source_type TEXT NOT NULL CHECK (source_type IN ('builtin', 'user')),
    current_version_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, name)
  );

  CREATE TABLE media_prompt_template_versions (
    version_id TEXT PRIMARY KEY NOT NULL,
    template_id TEXT NOT NULL REFERENCES media_prompt_templates(template_id) ON DELETE CASCADE,
    parent_version_id TEXT REFERENCES media_prompt_template_versions(version_id),
    version_number INTEGER NOT NULL CHECK (version_number >= 1),
    positive_template TEXT NOT NULL CHECK (length(trim(positive_template)) BETWEEN 1 AND 100000),
    negative_template TEXT NOT NULL CHECK (length(negative_template) <= 100000),
    variable_schema_json TEXT NOT NULL CHECK (
      json_valid(variable_schema_json) AND json_type(variable_schema_json) = 'object'
    ),
    project_type_constraints_json TEXT NOT NULL CHECK (
      json_valid(project_type_constraints_json)
      AND json_type(project_type_constraints_json) = 'object'
    ),
    change_summary TEXT NOT NULL CHECK (length(trim(change_summary)) BETWEEN 1 AND 1000),
    created_at TEXT NOT NULL,
    UNIQUE(template_id, version_number)
  );

  CREATE INDEX media_prompt_templates_scope_idx
    ON media_prompt_templates(project_id, scope, media_kind, updated_at DESC);

  CREATE TABLE media_generation_presets (
    preset_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
    media_kind TEXT NOT NULL CHECK (media_kind IN ('image', 'video', 'audio')),
    current_version_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, name)
  );

  CREATE TABLE media_generation_preset_versions (
    version_id TEXT PRIMARY KEY NOT NULL,
    preset_id TEXT NOT NULL REFERENCES media_generation_presets(preset_id) ON DELETE CASCADE,
    parent_version_id TEXT REFERENCES media_generation_preset_versions(version_id),
    version_number INTEGER NOT NULL CHECK (version_number >= 1),
    prompt_template_version_id TEXT NOT NULL REFERENCES media_prompt_template_versions(version_id),
    workflow_profile_version_id TEXT,
    connection_id TEXT,
    default_parameters_json TEXT NOT NULL CHECK (
      json_valid(default_parameters_json) AND json_type(default_parameters_json) = 'object'
    ),
    supported_target_types_json TEXT NOT NULL CHECK (
      json_valid(supported_target_types_json)
      AND json_type(supported_target_types_json) = 'array'
    ),
    change_summary TEXT NOT NULL CHECK (length(trim(change_summary)) BETWEEN 1 AND 1000),
    created_at TEXT NOT NULL,
    UNIQUE(preset_id, version_number)
  );

  CREATE TABLE media_generation_jobs (
    job_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    idempotency_key TEXT NOT NULL UNIQUE,
    intent_fingerprint TEXT NOT NULL CHECK (length(intent_fingerprint) = 64),
    connector_type TEXT NOT NULL CHECK (connector_type = 'comfyui'),
    preset_version_id TEXT NOT NULL REFERENCES media_generation_preset_versions(version_id),
    workflow_profile_version_id TEXT NOT NULL,
    target_type TEXT NOT NULL CHECK (
      target_type IN ('character', 'scene', 'prop', 'storyboard_panel')
    ),
    target_id TEXT NOT NULL CHECK (length(trim(target_id)) BETWEEN 1 AND 240),
    role TEXT NOT NULL CHECK (length(trim(role)) BETWEEN 1 AND 120),
    context_snapshot_json TEXT NOT NULL CHECK (
      json_valid(context_snapshot_json) AND json_type(context_snapshot_json) = 'object'
    ),
    effective_positive_prompt TEXT NOT NULL CHECK (
      length(trim(effective_positive_prompt)) BETWEEN 1 AND 100000
    ),
    effective_negative_prompt TEXT NOT NULL CHECK (length(effective_negative_prompt) <= 100000),
    parameters_snapshot_json TEXT NOT NULL CHECK (
      json_valid(parameters_snapshot_json) AND json_type(parameters_snapshot_json) = 'object'
    ),
    status TEXT NOT NULL CHECK (status IN (
      'preparing', 'queued', 'submitted', 'running', 'collecting', 'completed',
      'failed', 'canceling', 'canceled', 'reconnect_required', 'unknown'
    )),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    finished_at TEXT
  );

  CREATE INDEX media_generation_jobs_project_status_idx
    ON media_generation_jobs(project_id, status, updated_at DESC);
  CREATE INDEX media_generation_jobs_target_idx
    ON media_generation_jobs(project_id, target_type, target_id, created_at DESC);

  CREATE TABLE media_generation_attempts (
    attempt_id TEXT PRIMARY KEY NOT NULL,
    job_id TEXT NOT NULL REFERENCES media_generation_jobs(job_id) ON DELETE CASCADE,
    attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
    external_job_id TEXT,
    status TEXT NOT NULL CHECK (status IN (
      'preparing', 'queued', 'submitted', 'running', 'collecting', 'completed',
      'failed', 'canceling', 'canceled', 'reconnect_required', 'unknown'
    )),
    progress REAL NOT NULL CHECK (progress BETWEEN 0 AND 1),
    error_code TEXT,
    error_message TEXT,
    external_metadata_json TEXT NOT NULL CHECK (
      json_valid(external_metadata_json) AND json_type(external_metadata_json) = 'object'
    ),
    started_at TEXT NOT NULL,
    finished_at TEXT,
    UNIQUE(job_id, attempt_number)
  );

  CREATE TABLE media_generation_candidates (
    candidate_id TEXT PRIMARY KEY NOT NULL,
    job_id TEXT NOT NULL REFERENCES media_generation_jobs(job_id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL CHECK (ordinal BETWEEN 0 AND 9999),
    artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
    media_kind TEXT NOT NULL CHECK (media_kind IN ('image', 'video', 'audio')),
    media_type TEXT NOT NULL,
    sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
    width INTEGER CHECK (width BETWEEN 1 AND 65536),
    height INTEGER CHECK (height BETWEEN 1 AND 65536),
    status TEXT NOT NULL CHECK (status IN ('pending', 'adopted', 'rejected')),
    created_at TEXT NOT NULL,
    UNIQUE(job_id, ordinal)
  );

  CREATE TABLE media_assets (
    asset_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 255),
    media_kind TEXT NOT NULL CHECK (media_kind IN ('image', 'video', 'audio')),
    state TEXT NOT NULL CHECK (state IN ('active', 'archived')),
    current_version_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE media_asset_versions (
    version_id TEXT PRIMARY KEY NOT NULL,
    asset_id TEXT NOT NULL REFERENCES media_assets(asset_id) ON DELETE CASCADE,
    parent_version_id TEXT REFERENCES media_asset_versions(version_id),
    version_number INTEGER NOT NULL CHECK (version_number >= 1),
    candidate_id TEXT NOT NULL REFERENCES media_generation_candidates(candidate_id),
    artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
    generation_snapshot_json TEXT NOT NULL CHECK (
      json_valid(generation_snapshot_json) AND json_type(generation_snapshot_json) = 'object'
    ),
    created_at TEXT NOT NULL,
    UNIQUE(asset_id, version_number)
  );

  CREATE TABLE media_asset_bindings (
    binding_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    asset_id TEXT NOT NULL REFERENCES media_assets(asset_id) ON DELETE CASCADE,
    target_type TEXT NOT NULL CHECK (
      target_type IN ('character', 'scene', 'prop', 'storyboard_panel')
    ),
    target_id TEXT NOT NULL CHECK (length(trim(target_id)) BETWEEN 1 AND 240),
    role TEXT NOT NULL CHECK (length(trim(role)) BETWEEN 1 AND 120),
    is_primary INTEGER NOT NULL CHECK (is_primary IN (0, 1)),
    bound_at TEXT NOT NULL,
    UNIQUE(project_id, asset_id, target_type, target_id, role)
  );

  CREATE UNIQUE INDEX media_asset_bindings_primary_idx
    ON media_asset_bindings(project_id, target_type, target_id, role)
    WHERE is_primary = 1;
  CREATE INDEX media_assets_project_updated_idx
    ON media_assets(project_id, state, updated_at DESC);

  CREATE TABLE media_generation_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    job_id TEXT REFERENCES media_generation_jobs(job_id) ON DELETE CASCADE,
    event_type TEXT NOT NULL CHECK (length(trim(event_type)) BETWEEN 1 AND 120),
    payload_json TEXT NOT NULL CHECK (
      json_valid(payload_json) AND json_type(payload_json) = 'object'
    ),
    occurred_at TEXT NOT NULL
  );

  CREATE INDEX media_generation_events_job_idx
    ON media_generation_events(project_id, job_id, occurred_at DESC);
`;
