export const PLOT_SCENE_STAGE_AGENT_MIGRATION_SQL = `
  ALTER TABLE narrative_plot_plan_versions ADD COLUMN structure_content_hash TEXT
    CHECK (structure_content_hash IS NULL OR length(structure_content_hash) = 64);
  ALTER TABLE narrative_plot_plan_versions ADD COLUMN scene_content_hash TEXT
    CHECK (scene_content_hash IS NULL OR length(scene_content_hash) = 64);

  CREATE TABLE narrative_plot_stage_agent_runs (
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
  CREATE UNIQUE INDEX narrative_plot_stage_agent_one_active_idx
    ON narrative_plot_stage_agent_runs(project_id) WHERE status IN ('prepared', 'running');
  CREATE INDEX narrative_plot_stage_agent_runs_stage_idx
    ON narrative_plot_stage_agent_runs(project_id, stage_id, created_at DESC);

  CREATE TABLE narrative_plot_stage_agent_candidates (
    candidate_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL UNIQUE REFERENCES narrative_plot_stage_agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('plot_structure', 'scene_planning')),
    content_json TEXT NOT NULL CHECK (json_valid(content_json)),
    status TEXT NOT NULL CHECK (status IN ('pending', 'adopted', 'rejected')),
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );
  CREATE INDEX narrative_plot_stage_agent_candidates_stage_idx
    ON narrative_plot_stage_agent_candidates(project_id, stage_id, created_at DESC);

  CREATE TABLE narrative_plot_stage_agent_adoptions (
    adoption_id TEXT PRIMARY KEY NOT NULL,
    candidate_id TEXT NOT NULL UNIQUE REFERENCES narrative_plot_stage_agent_candidates(candidate_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('plot_structure', 'scene_planning')),
    idempotency_key TEXT NOT NULL UNIQUE,
    command_idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('running', 'completed')),
    from_plot_plan_version_id TEXT REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    result_plot_plan_version_id TEXT REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    created_at TEXT NOT NULL,
    completed_at TEXT
  );

  CREATE TABLE narrative_plot_stage_agent_review_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    candidate_id TEXT NOT NULL REFERENCES narrative_plot_stage_agent_candidates(candidate_id),
    operation TEXT NOT NULL CHECK (operation IN ('adopt', 'reject')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_plot_stage_agent_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('plot_structure', 'scene_planning')),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryPlotStageCandidateCreated', 'StoryPlotStageCandidateRejected',
      'StoryPlotStageCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );

  CREATE TABLE narrative_plot_stage_agent_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN ('plot_structure', 'scene_planning')),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryPlotStageCandidateCreated', 'StoryPlotStageCandidateRejected',
      'StoryPlotStageCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );
  CREATE INDEX narrative_plot_stage_agent_outbox_idx
    ON narrative_plot_stage_agent_outbox(published_at, occurred_at);
`;
