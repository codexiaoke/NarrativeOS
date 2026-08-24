export const STORY_ARCHITECT_AGENT_MIGRATION_SQL = `
  ALTER TABLE story_design_versions ADD COLUMN theme_direction TEXT;

  CREATE TABLE agent_context_snapshots (
    context_snapshot_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    ontology_release_id TEXT NOT NULL REFERENCES narrative_ontology_releases(ontology_release_id),
    branch_id TEXT NOT NULL REFERENCES narrative_story_branches(branch_id),
    reality_frame_id TEXT NOT NULL REFERENCES narrative_reality_frames(reality_frame_id),
    content_json TEXT NOT NULL,
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    created_at TEXT NOT NULL
  );

  CREATE TABLE agent_compiled_prompts (
    compiled_prompt_id TEXT PRIMARY KEY NOT NULL,
    context_snapshot_id TEXT NOT NULL REFERENCES agent_context_snapshots(context_snapshot_id),
    agent_preset_version_id TEXT NOT NULL,
    skill_version_id TEXT NOT NULL,
    context_policy_version_id TEXT NOT NULL,
    tool_policy_version_id TEXT NOT NULL,
    prompt_template_version_id TEXT NOT NULL,
    output_contract_version_id TEXT NOT NULL,
    layers_json TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    user_prompt TEXT NOT NULL,
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    created_at TEXT NOT NULL
  );

  CREATE TABLE agent_runs (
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
    completed_at TEXT
  );

  CREATE UNIQUE INDEX agent_runs_project_idempotency_idx
    ON agent_runs(project_id, idempotency_key);

  CREATE UNIQUE INDEX agent_runs_one_active_per_project_idx
    ON agent_runs(project_id) WHERE status IN ('prepared', 'running');
  CREATE INDEX agent_runs_project_created_idx ON agent_runs(project_id, created_at DESC);

  CREATE TABLE agent_attempts (
    attempt_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES agent_runs(run_id),
    attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 10),
    runtime_adapter_version TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'cancelled')),
    error_code TEXT,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (run_id, attempt_number)
  );

  CREATE TABLE narrative_story_core_candidates (
    candidate_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL UNIQUE REFERENCES agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    content_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'adopted', 'rejected')),
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );

  CREATE TABLE narrative_story_core_adoptions (
    adoption_id TEXT PRIMARY KEY NOT NULL,
    candidate_id TEXT NOT NULL UNIQUE REFERENCES narrative_story_core_candidates(candidate_id),
    run_id TEXT NOT NULL REFERENCES agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    from_story_design_version_id TEXT NOT NULL REFERENCES story_design_versions(story_design_version_id),
    to_story_design_version_id TEXT NOT NULL UNIQUE REFERENCES story_design_versions(story_design_version_id),
    from_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    to_story_baseline_id TEXT NOT NULL UNIQUE REFERENCES story_baselines(story_baseline_id),
    compiled_prompt_id TEXT NOT NULL REFERENCES agent_compiled_prompts(compiled_prompt_id),
    context_snapshot_id TEXT NOT NULL REFERENCES agent_context_snapshots(context_snapshot_id),
    idempotency_key TEXT NOT NULL UNIQUE,
    adopted_by TEXT NOT NULL CHECK (adopted_by = 'user'),
    adopted_at TEXT NOT NULL
  );

  CREATE TABLE narrative_story_agent_review_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    candidate_id TEXT NOT NULL REFERENCES narrative_story_core_candidates(candidate_id),
    operation TEXT NOT NULL CHECK (operation IN ('adopt', 'reject')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_story_agent_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryAgentCandidateCreated', 'StoryAgentCandidateRejected', 'StoryAgentCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE narrative_story_agent_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryAgentCandidateCreated', 'StoryAgentCandidateRejected', 'StoryAgentCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );
`;
