const SHARED_SCHEMA_SQL = `
  CREATE TABLE creative_assets (
    asset_id TEXT PRIMARY KEY NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('system', 'user', 'project')),
    scope_owner_id TEXT NOT NULL,
    asset_type TEXT NOT NULL,
    asset_key TEXT NOT NULL,
    current_asset_version_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(scope, scope_owner_id, asset_key)
  );

  CREATE TABLE creative_asset_versions (
    asset_version_id TEXT PRIMARY KEY NOT NULL,
    asset_id TEXT NOT NULL REFERENCES creative_assets(asset_id) ON DELETE CASCADE,
    parent_version_id TEXT REFERENCES creative_asset_versions(asset_version_id),
    version_number INTEGER NOT NULL CHECK (version_number >= 1),
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 200000),
    metadata_json TEXT NOT NULL CHECK (json_valid(metadata_json) AND json_type(metadata_json) = 'object'),
    change_summary TEXT NOT NULL CHECK (length(change_summary) BETWEEN 1 AND 1000),
    created_at TEXT NOT NULL,
    UNIQUE(asset_id, version_number)
  );

  CREATE INDEX creative_assets_scope_type_key_idx
    ON creative_assets(scope, scope_owner_id, asset_type, asset_key);

  CREATE TABLE prompt_templates (
    template_id TEXT PRIMARY KEY NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('system', 'user', 'project')),
    scope_owner_id TEXT NOT NULL,
    template_key TEXT NOT NULL,
    current_template_version_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(scope, scope_owner_id, template_key)
  );

  CREATE TABLE prompt_template_versions (
    template_version_id TEXT PRIMARY KEY NOT NULL,
    template_id TEXT NOT NULL REFERENCES prompt_templates(template_id) ON DELETE CASCADE,
    parent_version_id TEXT REFERENCES prompt_template_versions(template_version_id),
    version_number INTEGER NOT NULL CHECK (version_number >= 1),
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 200000),
    variable_schema_json TEXT NOT NULL CHECK (
      json_valid(variable_schema_json) AND json_type(variable_schema_json) = 'object'
    ),
    max_output_characters INTEGER NOT NULL CHECK (max_output_characters BETWEEN 1 AND 1000000),
    change_summary TEXT NOT NULL CHECK (length(change_summary) BETWEEN 1 AND 1000),
    created_at TEXT NOT NULL,
    UNIQUE(template_id, version_number)
  );

  CREATE INDEX prompt_templates_scope_key_idx
    ON prompt_templates(scope, scope_owner_id, template_key);
`;

export const WORKSPACE_PROMPT_ASSET_MIGRATION_SQL = SHARED_SCHEMA_SQL;

export const PROJECT_PROMPT_ASSET_MIGRATION_SQL = `${SHARED_SCHEMA_SQL}
  CREATE TABLE prompt_template_bindings (
    binding_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    purpose TEXT NOT NULL,
    template_id TEXT NOT NULL,
    template_version_id TEXT NOT NULL,
    bound_at TEXT NOT NULL,
    UNIQUE(project_id, purpose)
  );

  CREATE TABLE prompt_compilations (
    compilation_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    template_version_id TEXT NOT NULL,
    asset_version_ids_json TEXT NOT NULL CHECK (
      json_valid(asset_version_ids_json) AND json_type(asset_version_ids_json) = 'array'
    ),
    variable_snapshot_json TEXT NOT NULL CHECK (
      json_valid(variable_snapshot_json) AND json_type(variable_snapshot_json) = 'object'
    ),
    final_prompt TEXT NOT NULL CHECK (length(final_prompt) BETWEEN 1 AND 1000000),
    target_model_id TEXT NOT NULL,
    model_parameters_json TEXT NOT NULL CHECK (
      json_valid(model_parameters_json) AND json_type(model_parameters_json) = 'object'
    ),
    validation_json TEXT NOT NULL CHECK (
      json_valid(validation_json) AND json_type(validation_json) = 'object'
    ),
    output_ref TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX prompt_compilations_project_time_idx
    ON prompt_compilations(project_id, created_at DESC);
`;
