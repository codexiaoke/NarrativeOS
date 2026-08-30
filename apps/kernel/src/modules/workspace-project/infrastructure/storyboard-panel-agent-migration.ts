export const STORYBOARD_PANEL_AGENT_MIGRATION_SQL = `
  CREATE TABLE production_storyboard_panel_agent_runs (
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
    provider_kind TEXT NOT NULL CHECK (provider_kind IN ('deepseek', 'loopback_openai')),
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
  CREATE UNIQUE INDEX production_storyboard_panel_agent_one_active_idx
    ON production_storyboard_panel_agent_runs(project_id, script_scene_id)
    WHERE status IN ('prepared', 'running');
  CREATE INDEX production_storyboard_panel_agent_runs_project_scene_idx
    ON production_storyboard_panel_agent_runs(project_id, script_scene_id, created_at DESC);

  CREATE TABLE production_storyboard_panel_agent_attempts (
    attempt_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES production_storyboard_panel_agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    adapter_version TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'aborted')),
    error_code TEXT,
    started_at TEXT NOT NULL,
    completed_at TEXT
  );
  CREATE INDEX production_storyboard_panel_agent_attempts_run_idx
    ON production_storyboard_panel_agent_attempts(run_id, started_at);

  CREATE TABLE production_storyboard_panel_agent_candidates (
    candidate_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL UNIQUE REFERENCES production_storyboard_panel_agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    proposal_json TEXT NOT NULL CHECK (json_valid(proposal_json)),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    status TEXT NOT NULL CHECK (status IN ('pending', 'adopted', 'rejected')),
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );
  CREATE INDEX production_storyboard_panel_agent_candidates_project_idx
    ON production_storyboard_panel_agent_candidates(project_id, created_at DESC);

  CREATE TABLE production_storyboard_panel_agent_adoptions (
    adoption_id TEXT PRIMARY KEY NOT NULL,
    candidate_id TEXT NOT NULL UNIQUE
      REFERENCES production_storyboard_panel_agent_candidates(candidate_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    idempotency_key TEXT NOT NULL UNIQUE,
    result_timing_plan_version_id TEXT NOT NULL
      REFERENCES production_storyboard_timing_plan_versions(timing_plan_version_id),
    created_at TEXT NOT NULL,
    completed_at TEXT NOT NULL
  );
  CREATE TABLE production_storyboard_panel_agent_adoption_panels (
    adoption_id TEXT NOT NULL REFERENCES production_storyboard_panel_agent_adoptions(adoption_id),
    panel_version_id TEXT NOT NULL
      REFERENCES production_storyboard_panel_versions(panel_version_id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (adoption_id, panel_version_id),
    UNIQUE (adoption_id, ordinal)
  );

  CREATE TABLE production_storyboard_panel_agent_review_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    candidate_id TEXT NOT NULL REFERENCES production_storyboard_panel_agent_candidates(candidate_id),
    operation TEXT NOT NULL CHECK (operation IN ('adopt', 'reject')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_storyboard_panel_agent_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryboardPanelCandidateCreated',
      'StoryboardPanelCandidateRejected',
      'StoryboardPanelCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );
  CREATE TABLE production_storyboard_panel_agent_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryboardPanelCandidateCreated',
      'StoryboardPanelCandidateRejected',
      'StoryboardPanelCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );
  CREATE INDEX production_storyboard_panel_agent_outbox_idx
    ON production_storyboard_panel_agent_outbox(published_at, occurred_at);
`;
