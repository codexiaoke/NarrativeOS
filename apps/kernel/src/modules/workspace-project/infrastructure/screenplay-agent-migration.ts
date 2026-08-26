export const SCREENPLAY_AGENT_MIGRATION_SQL = `
  CREATE TABLE narrative_screenplay_agent_runs (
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
  CREATE UNIQUE INDEX narrative_screenplay_agent_one_active_idx
    ON narrative_screenplay_agent_runs(project_id) WHERE status IN ('prepared', 'running');
  CREATE INDEX narrative_screenplay_agent_runs_project_idx
    ON narrative_screenplay_agent_runs(project_id, created_at DESC);

  CREATE TABLE narrative_screenplay_agent_candidates (
    candidate_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL UNIQUE REFERENCES narrative_screenplay_agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    content_json TEXT NOT NULL CHECK (json_valid(content_json)),
    status TEXT NOT NULL CHECK (status IN ('pending', 'adopted', 'rejected')),
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );
  CREATE INDEX narrative_screenplay_agent_candidates_project_idx
    ON narrative_screenplay_agent_candidates(project_id, created_at DESC);

  CREATE TABLE narrative_screenplay_agent_messages (
    message_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    run_id TEXT NOT NULL REFERENCES narrative_screenplay_agent_runs(run_id),
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 8000),
    candidate_id TEXT REFERENCES narrative_screenplay_agent_candidates(candidate_id),
    created_at TEXT NOT NULL
  );
  CREATE INDEX narrative_screenplay_agent_messages_project_idx
    ON narrative_screenplay_agent_messages(project_id, created_at, message_id);

  CREATE TABLE narrative_screenplay_agent_adoptions (
    adoption_id TEXT PRIMARY KEY NOT NULL,
    candidate_id TEXT NOT NULL UNIQUE REFERENCES narrative_screenplay_agent_candidates(candidate_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    idempotency_key TEXT NOT NULL UNIQUE,
    command_idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('running', 'completed')),
    from_structured_script_version_id TEXT
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    result_structured_script_version_id TEXT
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    created_at TEXT NOT NULL,
    completed_at TEXT
  );

  CREATE TABLE narrative_screenplay_agent_review_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    candidate_id TEXT NOT NULL REFERENCES narrative_screenplay_agent_candidates(candidate_id),
    operation TEXT NOT NULL CHECK (operation IN ('adopt', 'reject')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_screenplay_agent_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'ScreenplayCandidateCreated', 'ScreenplayCandidateRejected', 'ScreenplayCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );
  CREATE TABLE narrative_screenplay_agent_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'ScreenplayCandidateCreated', 'ScreenplayCandidateRejected', 'ScreenplayCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );
  CREATE INDEX narrative_screenplay_agent_outbox_idx
    ON narrative_screenplay_agent_outbox(published_at, occurred_at);
`;
