export const WORLD_STORYLINE_STAGE_AGENT_MIGRATION_SQL = `
  CREATE TABLE narrative_stage_agent_context_snapshots (
    context_snapshot_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('world_building', 'storyline')),
    story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    ontology_release_id TEXT NOT NULL REFERENCES narrative_ontology_releases(ontology_release_id),
    branch_id TEXT NOT NULL REFERENCES narrative_story_branches(branch_id),
    reality_frame_id TEXT NOT NULL REFERENCES narrative_reality_frames(reality_frame_id),
    content_json TEXT NOT NULL CHECK (json_valid(content_json)),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_stage_agent_compiled_prompts (
    compiled_prompt_id TEXT PRIMARY KEY NOT NULL,
    context_snapshot_id TEXT NOT NULL REFERENCES narrative_stage_agent_context_snapshots(context_snapshot_id),
    agent_preset_version_id TEXT NOT NULL,
    prompt_template_version_id TEXT NOT NULL,
    tool_policy_version_id TEXT NOT NULL,
    output_contract_version_id TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    user_prompt TEXT NOT NULL,
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_stage_agent_runs (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('world_building', 'storyline')),
    base_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    context_snapshot_id TEXT NOT NULL REFERENCES narrative_stage_agent_context_snapshots(context_snapshot_id),
    compiled_prompt_id TEXT NOT NULL REFERENCES narrative_stage_agent_compiled_prompts(compiled_prompt_id),
    agent_preset_version_id TEXT NOT NULL,
    prompt_template_version_id TEXT NOT NULL,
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
    UNIQUE (project_id, stage_id, idempotency_key)
  );

  CREATE UNIQUE INDEX narrative_stage_agent_one_active_idx
    ON narrative_stage_agent_runs(project_id) WHERE status IN ('prepared', 'running');
  CREATE INDEX narrative_stage_agent_runs_stage_created_idx
    ON narrative_stage_agent_runs(project_id, stage_id, created_at DESC);

  CREATE TABLE narrative_stage_agent_attempts (
    attempt_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES narrative_stage_agent_runs(run_id),
    attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 10),
    runtime_adapter_version TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'cancelled')),
    error_code TEXT,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (run_id, attempt_number)
  );

  CREATE TABLE narrative_stage_agent_candidates (
    candidate_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL UNIQUE REFERENCES narrative_stage_agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('world_building', 'storyline')),
    content_json TEXT NOT NULL CHECK (json_valid(content_json)),
    status TEXT NOT NULL CHECK (status IN ('pending', 'adopted', 'rejected')),
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );

  CREATE INDEX narrative_stage_agent_candidates_stage_created_idx
    ON narrative_stage_agent_candidates(project_id, stage_id, created_at DESC);

  CREATE TABLE narrative_stage_agent_adoptions (
    adoption_id TEXT PRIMARY KEY NOT NULL,
    candidate_id TEXT NOT NULL UNIQUE REFERENCES narrative_stage_agent_candidates(candidate_id),
    run_id TEXT NOT NULL REFERENCES narrative_stage_agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('world_building', 'storyline')),
    idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
    from_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    final_story_baseline_id TEXT REFERENCES story_baselines(story_baseline_id),
    changed_record_ids_json TEXT CHECK (
      changed_record_ids_json IS NULL OR json_valid(changed_record_ids_json)
    ),
    adopted_by TEXT NOT NULL CHECK (adopted_by = 'user'),
    created_at TEXT NOT NULL,
    completed_at TEXT
  );

  CREATE TABLE narrative_stage_agent_adoption_steps (
    adoption_id TEXT NOT NULL REFERENCES narrative_stage_agent_adoptions(adoption_id),
    step_index INTEGER NOT NULL CHECK (step_index >= 0),
    step_kind TEXT NOT NULL CHECK (step_kind IN ('create_entity', 'assert_fact', 'record_event')),
    proposal_key TEXT,
    command_idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'completed')),
    result_record_id TEXT,
    result_story_baseline_id TEXT REFERENCES story_baselines(story_baseline_id),
    completed_at TEXT,
    PRIMARY KEY (adoption_id, step_index)
  );

  CREATE TABLE narrative_stage_agent_review_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    candidate_id TEXT NOT NULL REFERENCES narrative_stage_agent_candidates(candidate_id),
    operation TEXT NOT NULL CHECK (operation IN ('adopt', 'reject')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_stage_agent_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('world_building', 'storyline')),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryStageAgentCandidateCreated', 'StoryStageAgentCandidateRejected',
      'StoryStageAgentCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );

  CREATE TABLE narrative_stage_agent_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('world_building', 'storyline')),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryStageAgentCandidateCreated', 'StoryStageAgentCandidateRejected',
      'StoryStageAgentCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );

  CREATE INDEX narrative_stage_agent_outbox_unpublished_idx
    ON narrative_stage_agent_outbox(published_at, occurred_at);
`;
