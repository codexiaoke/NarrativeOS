const PROVIDER_PROFILE_ID_CHECK = `CHECK (
      length(provider_kind) BETWEEN 1 AND 80
      AND provider_kind = trim(provider_kind)
      AND substr(provider_kind, 1, 1) GLOB '[A-Za-z0-9]'
      AND provider_kind NOT GLOB '*[^A-Za-z0-9._-]*'
    )`;

export const AGENT_PROVIDER_PROFILE_IDS_MIGRATION_SQL = `
  CREATE TABLE agent_runs_provider_profile_ids (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    base_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    context_snapshot_id TEXT NOT NULL REFERENCES agent_context_snapshots(context_snapshot_id),
    compiled_prompt_id TEXT NOT NULL REFERENCES agent_compiled_prompts(compiled_prompt_id),
    agent_preset_version_id TEXT NOT NULL,
    prompt_template_version_id TEXT NOT NULL,
    provider_base_url TEXT NOT NULL,
    model_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'prepared', 'running', 'reviewable', 'failed', 'cancelled', 'interrupted'
    )),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
    error_code TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    provider_kind TEXT NOT NULL DEFAULT 'loopback_openai' ${PROVIDER_PROFILE_ID_CHECK},
    credential_ref TEXT CHECK (credential_ref IS NULL OR length(credential_ref) BETWEEN 1 AND 160),
    data_outbound_approved INTEGER NOT NULL DEFAULT 0
      CHECK (data_outbound_approved IN (0, 1))
  );
  INSERT INTO agent_runs_provider_profile_ids (
    run_id, project_id, base_story_baseline_id, context_snapshot_id, compiled_prompt_id,
    agent_preset_version_id, prompt_template_version_id, provider_base_url, model_id,
    idempotency_key, intent_hash, status, attempt_count, error_code, created_at, completed_at,
    provider_kind, credential_ref, data_outbound_approved
  )
  SELECT
    run_id, project_id, base_story_baseline_id, context_snapshot_id, compiled_prompt_id,
    agent_preset_version_id, prompt_template_version_id, provider_base_url, model_id,
    idempotency_key, intent_hash, status, attempt_count, error_code, created_at, completed_at,
    provider_kind, credential_ref, data_outbound_approved
  FROM agent_runs;
  DROP TABLE agent_runs;
  ALTER TABLE agent_runs_provider_profile_ids RENAME TO agent_runs;
  CREATE UNIQUE INDEX agent_runs_project_idempotency_idx
    ON agent_runs(project_id, idempotency_key);
  CREATE UNIQUE INDEX agent_runs_one_active_per_project_idx
    ON agent_runs(project_id) WHERE status IN ('prepared', 'running');
  CREATE INDEX agent_runs_project_created_idx ON agent_runs(project_id, created_at DESC);
  CREATE INDEX agent_runs_project_provider_created_idx
    ON agent_runs(project_id, provider_kind, created_at DESC);

  CREATE TABLE narrative_stage_agent_runs_provider_profile_ids (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('world_building', 'storyline')),
    base_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    context_snapshot_id TEXT NOT NULL
      REFERENCES narrative_stage_agent_context_snapshots(context_snapshot_id),
    compiled_prompt_id TEXT NOT NULL
      REFERENCES narrative_stage_agent_compiled_prompts(compiled_prompt_id),
    agent_preset_version_id TEXT NOT NULL,
    prompt_template_version_id TEXT NOT NULL,
    provider_kind TEXT NOT NULL ${PROVIDER_PROFILE_ID_CHECK},
    provider_base_url TEXT NOT NULL,
    model_id TEXT NOT NULL,
    credential_ref TEXT,
    data_outbound_approved INTEGER NOT NULL CHECK (data_outbound_approved IN (0, 1)),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'prepared', 'running', 'reviewable', 'failed', 'cancelled', 'interrupted'
    )),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
    error_code TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    instruction TEXT CHECK (instruction IS NULL OR length(trim(instruction)) BETWEEN 1 AND 4000),
    UNIQUE (project_id, stage_id, idempotency_key)
  );
  INSERT INTO narrative_stage_agent_runs_provider_profile_ids (
    run_id, project_id, stage_id, base_story_baseline_id, context_snapshot_id,
    compiled_prompt_id, agent_preset_version_id, prompt_template_version_id, provider_kind,
    provider_base_url, model_id, credential_ref, data_outbound_approved, idempotency_key,
    intent_hash, status, attempt_count, error_code, created_at, completed_at, instruction
  )
  SELECT
    run_id, project_id, stage_id, base_story_baseline_id, context_snapshot_id,
    compiled_prompt_id, agent_preset_version_id, prompt_template_version_id, provider_kind,
    provider_base_url, model_id, credential_ref, data_outbound_approved, idempotency_key,
    intent_hash, status, attempt_count, error_code, created_at, completed_at, instruction
  FROM narrative_stage_agent_runs;
  DROP TABLE narrative_stage_agent_runs;
  ALTER TABLE narrative_stage_agent_runs_provider_profile_ids RENAME TO narrative_stage_agent_runs;
  CREATE UNIQUE INDEX narrative_stage_agent_one_active_idx
    ON narrative_stage_agent_runs(project_id) WHERE status IN ('prepared', 'running');
  CREATE INDEX narrative_stage_agent_runs_stage_created_idx
    ON narrative_stage_agent_runs(project_id, stage_id, created_at DESC);

  CREATE TABLE narrative_plot_stage_agent_runs_provider_profile_ids (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('plot_structure', 'scene_planning')),
    base_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    base_plot_plan_version_id TEXT REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    context_snapshot_id TEXT NOT NULL,
    context_json TEXT NOT NULL CHECK (json_valid(context_json)),
    context_hash TEXT NOT NULL CHECK (length(context_hash) = 64),
    agent_preset_version_id TEXT NOT NULL,
    prompt_template_version_id TEXT NOT NULL,
    tool_policy_version_id TEXT NOT NULL,
    output_contract_version_id TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    user_prompt TEXT NOT NULL,
    prompt_hash TEXT NOT NULL CHECK (length(prompt_hash) = 64),
    provider_kind TEXT NOT NULL ${PROVIDER_PROFILE_ID_CHECK},
    provider_base_url TEXT NOT NULL,
    model_id TEXT NOT NULL,
    credential_ref TEXT,
    data_outbound_approved INTEGER NOT NULL CHECK (data_outbound_approved IN (0, 1)),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'prepared', 'running', 'reviewable', 'failed', 'cancelled', 'interrupted'
    )),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
    error_code TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, stage_id, idempotency_key)
  );
  INSERT INTO narrative_plot_stage_agent_runs_provider_profile_ids (
    run_id, project_id, stage_id, base_story_baseline_id, base_plot_plan_version_id,
    context_snapshot_id, context_json, context_hash, agent_preset_version_id,
    prompt_template_version_id, tool_policy_version_id, output_contract_version_id,
    system_prompt, user_prompt, prompt_hash, provider_kind, provider_base_url, model_id,
    credential_ref, data_outbound_approved, idempotency_key, intent_hash, status,
    attempt_count, error_code, created_at, completed_at
  )
  SELECT
    run_id, project_id, stage_id, base_story_baseline_id, base_plot_plan_version_id,
    context_snapshot_id, context_json, context_hash, agent_preset_version_id,
    prompt_template_version_id, tool_policy_version_id, output_contract_version_id,
    system_prompt, user_prompt, prompt_hash, provider_kind, provider_base_url, model_id,
    credential_ref, data_outbound_approved, idempotency_key, intent_hash, status,
    attempt_count, error_code, created_at, completed_at
  FROM narrative_plot_stage_agent_runs;
  DROP TABLE narrative_plot_stage_agent_runs;
  ALTER TABLE narrative_plot_stage_agent_runs_provider_profile_ids
    RENAME TO narrative_plot_stage_agent_runs;
  CREATE UNIQUE INDEX narrative_plot_stage_agent_one_active_idx
    ON narrative_plot_stage_agent_runs(project_id) WHERE status IN ('prepared', 'running');
  CREATE INDEX narrative_plot_stage_agent_runs_stage_idx
    ON narrative_plot_stage_agent_runs(project_id, stage_id, created_at DESC);

  CREATE TABLE narrative_screenplay_agent_runs_provider_profile_ids (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    base_script_handoff_version_id TEXT NOT NULL
      REFERENCES narrative_script_handoff_versions(script_handoff_version_id),
    base_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    base_plot_plan_version_id TEXT NOT NULL
      REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    base_structured_script_version_id TEXT
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    context_snapshot_id TEXT NOT NULL,
    context_json TEXT NOT NULL CHECK (json_valid(context_json)),
    context_hash TEXT NOT NULL CHECK (length(context_hash) = 64),
    agent_preset_version_id TEXT NOT NULL,
    prompt_template_version_id TEXT NOT NULL,
    tool_policy_version_id TEXT NOT NULL,
    output_contract_version_id TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    user_prompt TEXT NOT NULL,
    prompt_hash TEXT NOT NULL CHECK (length(prompt_hash) = 64),
    provider_kind TEXT NOT NULL ${PROVIDER_PROFILE_ID_CHECK},
    provider_base_url TEXT NOT NULL,
    model_id TEXT NOT NULL,
    credential_ref TEXT,
    data_outbound_approved INTEGER NOT NULL CHECK (data_outbound_approved IN (0, 1)),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'prepared', 'running', 'reviewable', 'failed', 'cancelled', 'interrupted'
    )),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
    error_code TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, idempotency_key)
  );
  INSERT INTO narrative_screenplay_agent_runs_provider_profile_ids (
    run_id, project_id, base_script_handoff_version_id, base_story_baseline_id,
    base_plot_plan_version_id, base_structured_script_version_id, context_snapshot_id,
    context_json, context_hash, agent_preset_version_id, prompt_template_version_id,
    tool_policy_version_id, output_contract_version_id, system_prompt, user_prompt, prompt_hash,
    provider_kind, provider_base_url, model_id, credential_ref, data_outbound_approved,
    idempotency_key, intent_hash, status, attempt_count, error_code, created_at, completed_at
  )
  SELECT
    run_id, project_id, base_script_handoff_version_id, base_story_baseline_id,
    base_plot_plan_version_id, base_structured_script_version_id, context_snapshot_id,
    context_json, context_hash, agent_preset_version_id, prompt_template_version_id,
    tool_policy_version_id, output_contract_version_id, system_prompt, user_prompt, prompt_hash,
    provider_kind, provider_base_url, model_id, credential_ref, data_outbound_approved,
    idempotency_key, intent_hash, status, attempt_count, error_code, created_at, completed_at
  FROM narrative_screenplay_agent_runs;
  DROP TABLE narrative_screenplay_agent_runs;
  ALTER TABLE narrative_screenplay_agent_runs_provider_profile_ids
    RENAME TO narrative_screenplay_agent_runs;
  CREATE UNIQUE INDEX narrative_screenplay_agent_one_active_idx
    ON narrative_screenplay_agent_runs(project_id) WHERE status IN ('prepared', 'running');
  CREATE INDEX narrative_screenplay_agent_runs_project_idx
    ON narrative_screenplay_agent_runs(project_id, created_at DESC);

  CREATE TABLE narrative_screenplay_generation_batches_provider_profile_ids (
    batch_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    base_script_handoff_version_id TEXT NOT NULL
      REFERENCES narrative_script_handoff_versions(script_handoff_version_id),
    base_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    base_plot_plan_version_id TEXT NOT NULL
      REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    provider_kind TEXT NOT NULL ${PROVIDER_PROFILE_ID_CHECK},
    provider_base_url TEXT NOT NULL,
    model_id TEXT NOT NULL,
    credential_ref TEXT,
    instruction TEXT NOT NULL CHECK (length(trim(instruction)) BETWEEN 1 AND 4000),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'queued', 'running', 'completed', 'cancelled', 'needs_attention'
    )),
    created_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, idempotency_key)
  );
  INSERT INTO narrative_screenplay_generation_batches_provider_profile_ids (
    batch_id, project_id, base_script_handoff_version_id, base_story_baseline_id,
    base_plot_plan_version_id, provider_kind, provider_base_url, model_id, credential_ref,
    instruction, idempotency_key, intent_hash, status, created_at, completed_at
  )
  SELECT
    batch_id, project_id, base_script_handoff_version_id, base_story_baseline_id,
    base_plot_plan_version_id, provider_kind, provider_base_url, model_id, credential_ref,
    instruction, idempotency_key, intent_hash, status, created_at, completed_at
  FROM narrative_screenplay_generation_batches;
  DROP TABLE narrative_screenplay_generation_batches;
  ALTER TABLE narrative_screenplay_generation_batches_provider_profile_ids
    RENAME TO narrative_screenplay_generation_batches;
  CREATE UNIQUE INDEX narrative_screenplay_generation_one_active_idx
    ON narrative_screenplay_generation_batches(project_id)
    WHERE status IN ('queued', 'running');

  CREATE TABLE production_scene_directing_agent_runs_provider_profile_ids (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    script_scene_version INTEGER NOT NULL CHECK (script_scene_version >= 1),
    upstream_json TEXT NOT NULL CHECK (json_valid(upstream_json)),
    base_directing_profile_version_id TEXT
      REFERENCES production_directing_plan_versions(version_id),
    base_scene_dramatic_analysis_version_id TEXT
      REFERENCES production_directing_plan_versions(version_id),
    base_staging_plan_version_id TEXT
      REFERENCES production_directing_plan_versions(version_id),
    base_coverage_plan_version_id TEXT
      REFERENCES production_directing_plan_versions(version_id),
    context_snapshot_id TEXT NOT NULL,
    context_json TEXT NOT NULL CHECK (json_valid(context_json)),
    context_hash TEXT NOT NULL CHECK (length(context_hash) = 64),
    agent_preset_version_id TEXT NOT NULL,
    prompt_template_version_id TEXT NOT NULL,
    tool_policy_version_id TEXT NOT NULL,
    output_contract_version_id TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    user_prompt TEXT NOT NULL,
    prompt_hash TEXT NOT NULL CHECK (length(prompt_hash) = 64),
    provider_kind TEXT NOT NULL ${PROVIDER_PROFILE_ID_CHECK},
    provider_base_url TEXT NOT NULL,
    model_id TEXT NOT NULL,
    credential_ref TEXT,
    data_outbound_approved INTEGER NOT NULL CHECK (data_outbound_approved IN (0, 1)),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'prepared', 'running', 'reviewable', 'failed', 'cancelled', 'interrupted'
    )),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
    error_code TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, idempotency_key)
  );
  INSERT INTO production_scene_directing_agent_runs_provider_profile_ids (
    run_id, project_id, script_scene_id, script_scene_version, upstream_json,
    base_directing_profile_version_id, base_scene_dramatic_analysis_version_id,
    base_staging_plan_version_id, base_coverage_plan_version_id, context_snapshot_id,
    context_json, context_hash, agent_preset_version_id, prompt_template_version_id,
    tool_policy_version_id, output_contract_version_id, system_prompt, user_prompt, prompt_hash,
    provider_kind, provider_base_url, model_id, credential_ref, data_outbound_approved,
    idempotency_key, intent_hash, status, attempt_count, error_code, created_at, completed_at
  )
  SELECT
    run_id, project_id, script_scene_id, script_scene_version, upstream_json,
    base_directing_profile_version_id, base_scene_dramatic_analysis_version_id,
    base_staging_plan_version_id, base_coverage_plan_version_id, context_snapshot_id,
    context_json, context_hash, agent_preset_version_id, prompt_template_version_id,
    tool_policy_version_id, output_contract_version_id, system_prompt, user_prompt, prompt_hash,
    provider_kind, provider_base_url, model_id, credential_ref, data_outbound_approved,
    idempotency_key, intent_hash, status, attempt_count, error_code, created_at, completed_at
  FROM production_scene_directing_agent_runs;
  DROP TABLE production_scene_directing_agent_runs;
  ALTER TABLE production_scene_directing_agent_runs_provider_profile_ids
    RENAME TO production_scene_directing_agent_runs;
  CREATE UNIQUE INDEX production_scene_directing_agent_one_active_idx
    ON production_scene_directing_agent_runs(project_id, script_scene_id)
    WHERE status IN ('prepared', 'running');
  CREATE INDEX production_scene_directing_agent_runs_project_scene_idx
    ON production_scene_directing_agent_runs(project_id, script_scene_id, created_at DESC);

  CREATE TABLE production_scene_shot_agent_runs_provider_profile_ids (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    script_scene_version INTEGER NOT NULL CHECK (script_scene_version >= 1),
    upstream_json TEXT NOT NULL CHECK (json_valid(upstream_json)),
    base_shot_sequence_version_id TEXT
      REFERENCES production_shot_sequence_versions(shot_sequence_version_id),
    context_snapshot_id TEXT NOT NULL,
    context_json TEXT NOT NULL CHECK (json_valid(context_json)),
    context_hash TEXT NOT NULL CHECK (length(context_hash) = 64),
    agent_preset_version_id TEXT NOT NULL,
    prompt_template_version_id TEXT NOT NULL,
    tool_policy_version_id TEXT NOT NULL,
    output_contract_version_id TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    user_prompt TEXT NOT NULL,
    prompt_hash TEXT NOT NULL CHECK (length(prompt_hash) = 64),
    provider_kind TEXT NOT NULL ${PROVIDER_PROFILE_ID_CHECK},
    provider_base_url TEXT NOT NULL,
    model_id TEXT NOT NULL,
    credential_ref TEXT,
    data_outbound_approved INTEGER NOT NULL CHECK (data_outbound_approved IN (0, 1)),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'prepared', 'running', 'reviewable', 'failed', 'cancelled', 'interrupted'
    )),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
    error_code TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, idempotency_key)
  );
  INSERT INTO production_scene_shot_agent_runs_provider_profile_ids (
    run_id, project_id, script_scene_id, script_scene_version, upstream_json,
    base_shot_sequence_version_id, context_snapshot_id, context_json, context_hash,
    agent_preset_version_id, prompt_template_version_id, tool_policy_version_id,
    output_contract_version_id, system_prompt, user_prompt, prompt_hash, provider_kind,
    provider_base_url, model_id, credential_ref, data_outbound_approved, idempotency_key,
    intent_hash, status, attempt_count, error_code, created_at, completed_at
  )
  SELECT
    run_id, project_id, script_scene_id, script_scene_version, upstream_json,
    base_shot_sequence_version_id, context_snapshot_id, context_json, context_hash,
    agent_preset_version_id, prompt_template_version_id, tool_policy_version_id,
    output_contract_version_id, system_prompt, user_prompt, prompt_hash, provider_kind,
    provider_base_url, model_id, credential_ref, data_outbound_approved, idempotency_key,
    intent_hash, status, attempt_count, error_code, created_at, completed_at
  FROM production_scene_shot_agent_runs;
  DROP TABLE production_scene_shot_agent_runs;
  ALTER TABLE production_scene_shot_agent_runs_provider_profile_ids
    RENAME TO production_scene_shot_agent_runs;
  CREATE UNIQUE INDEX production_scene_shot_agent_one_active_idx
    ON production_scene_shot_agent_runs(project_id, script_scene_id)
    WHERE status IN ('prepared', 'running');
  CREATE INDEX production_scene_shot_agent_runs_project_scene_idx
    ON production_scene_shot_agent_runs(project_id, script_scene_id, created_at DESC);

  CREATE TABLE production_storyboard_panel_agent_runs_provider_profile_ids (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    script_scene_version INTEGER NOT NULL CHECK (script_scene_version >= 1),
    upstream_json TEXT NOT NULL CHECK (json_valid(upstream_json)),
    context_snapshot_id TEXT NOT NULL,
    context_json TEXT NOT NULL CHECK (json_valid(context_json)),
    context_hash TEXT NOT NULL CHECK (length(context_hash) = 64),
    agent_preset_version_id TEXT NOT NULL,
    prompt_template_version_id TEXT NOT NULL,
    tool_policy_version_id TEXT NOT NULL,
    output_contract_version_id TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    user_prompt TEXT NOT NULL,
    prompt_hash TEXT NOT NULL CHECK (length(prompt_hash) = 64),
    provider_kind TEXT NOT NULL ${PROVIDER_PROFILE_ID_CHECK},
    provider_base_url TEXT NOT NULL,
    model_id TEXT NOT NULL,
    credential_ref TEXT,
    data_outbound_approved INTEGER NOT NULL CHECK (data_outbound_approved IN (0, 1)),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'prepared', 'running', 'reviewable', 'failed', 'cancelled', 'interrupted'
    )),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
    error_code TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, idempotency_key)
  );
  INSERT INTO production_storyboard_panel_agent_runs_provider_profile_ids (
    run_id, project_id, script_scene_id, script_scene_version, upstream_json,
    context_snapshot_id, context_json, context_hash, agent_preset_version_id,
    prompt_template_version_id, tool_policy_version_id, output_contract_version_id,
    system_prompt, user_prompt, prompt_hash, provider_kind, provider_base_url, model_id,
    credential_ref, data_outbound_approved, idempotency_key, intent_hash, status,
    attempt_count, error_code, created_at, completed_at
  )
  SELECT
    run_id, project_id, script_scene_id, script_scene_version, upstream_json,
    context_snapshot_id, context_json, context_hash, agent_preset_version_id,
    prompt_template_version_id, tool_policy_version_id, output_contract_version_id,
    system_prompt, user_prompt, prompt_hash, provider_kind, provider_base_url, model_id,
    credential_ref, data_outbound_approved, idempotency_key, intent_hash, status,
    attempt_count, error_code, created_at, completed_at
  FROM production_storyboard_panel_agent_runs;
  DROP TABLE production_storyboard_panel_agent_runs;
  ALTER TABLE production_storyboard_panel_agent_runs_provider_profile_ids
    RENAME TO production_storyboard_panel_agent_runs;
  CREATE UNIQUE INDEX production_storyboard_panel_agent_one_active_idx
    ON production_storyboard_panel_agent_runs(project_id, script_scene_id)
    WHERE status IN ('prepared', 'running');
  CREATE INDEX production_storyboard_panel_agent_runs_project_scene_idx
    ON production_storyboard_panel_agent_runs(project_id, script_scene_id, created_at DESC);
`;
