export const EPISODIC_SCREENPLAY_MIGRATION_SQL = `
  CREATE TABLE narrative_screenplay_episode_bindings (
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    episode_contract_id TEXT NOT NULL,
    narrative_realization_id TEXT NOT NULL UNIQUE
      REFERENCES narrative_realizations(narrative_realization_id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (project_id, episode_contract_id)
  );

  INSERT INTO narrative_screenplay_episode_bindings (
    project_id, episode_contract_id, narrative_realization_id, created_at, updated_at
  )
  SELECT project_id, episode_contract_id, narrative_realization_id, created_at, created_at
  FROM (
    SELECT
      version.project_id,
      episode.episode_contract_id,
      script.narrative_realization_id,
      version.created_at,
      row_number() OVER (
        PARTITION BY version.project_id, episode.episode_contract_id
        ORDER BY version.created_at DESC, version.structured_script_version_id DESC
      ) AS binding_order
    FROM narrative_structured_scripts script
    JOIN narrative_structured_script_versions version
      ON version.structured_script_version_id = script.current_structured_script_version_id
    JOIN narrative_episode_contracts episode
      ON episode.plot_plan_version_id = version.plot_plan_version_id
      AND episode.list_order = 0
  ) current_episode_scripts
  WHERE binding_order = 1;

  CREATE TABLE narrative_screenplay_agent_run_episodes (
    run_id TEXT PRIMARY KEY NOT NULL REFERENCES narrative_screenplay_agent_runs(run_id),
    episode_contract_id TEXT NOT NULL
  );

  INSERT INTO narrative_screenplay_agent_run_episodes (run_id, episode_contract_id)
  SELECT run.run_id, (
    SELECT episode.episode_contract_id
    FROM narrative_episode_contracts episode
    WHERE episode.plot_plan_version_id = run.base_plot_plan_version_id
    ORDER BY episode.list_order
    LIMIT 1
  )
  FROM narrative_screenplay_agent_runs run
  WHERE EXISTS (
    SELECT 1 FROM narrative_episode_contracts episode
    WHERE episode.plot_plan_version_id = run.base_plot_plan_version_id
  );

  CREATE INDEX narrative_screenplay_agent_run_episodes_idx
    ON narrative_screenplay_agent_run_episodes(episode_contract_id, run_id);

  CREATE TABLE narrative_screenplay_generation_batches (
    batch_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    base_script_handoff_version_id TEXT NOT NULL
      REFERENCES narrative_script_handoff_versions(script_handoff_version_id),
    base_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    base_plot_plan_version_id TEXT NOT NULL
      REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    provider_kind TEXT NOT NULL CHECK (provider_kind IN ('deepseek', 'loopback_openai')),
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
  CREATE UNIQUE INDEX narrative_screenplay_generation_one_active_idx
    ON narrative_screenplay_generation_batches(project_id)
    WHERE status IN ('queued', 'running');

  CREATE TABLE narrative_screenplay_generation_entries (
    entry_id TEXT PRIMARY KEY NOT NULL,
    batch_id TEXT NOT NULL REFERENCES narrative_screenplay_generation_batches(batch_id),
    episode_contract_id TEXT NOT NULL,
    list_order INTEGER NOT NULL CHECK (list_order >= 0),
    status TEXT NOT NULL CHECK (status IN (
      'queued', 'running', 'reviewable', 'failed', 'cancelled', 'needs_attention'
    )),
    current_run_id TEXT REFERENCES narrative_screenplay_agent_runs(run_id),
    candidate_id TEXT REFERENCES narrative_screenplay_agent_candidates(candidate_id),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
    error_code TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (batch_id, episode_contract_id),
    UNIQUE (batch_id, list_order)
  );

  CREATE TABLE narrative_screenplay_generation_attempts (
    attempt_id TEXT PRIMARY KEY NOT NULL,
    entry_id TEXT NOT NULL REFERENCES narrative_screenplay_generation_entries(entry_id),
    attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 10),
    run_id TEXT NOT NULL UNIQUE REFERENCES narrative_screenplay_agent_runs(run_id),
    created_at TEXT NOT NULL,
    completed_at TEXT,
    outcome TEXT CHECK (outcome IN ('reviewable', 'failed', 'cancelled', 'needs_attention')),
    UNIQUE (entry_id, attempt_number)
  );

  CREATE TABLE narrative_screenplay_generation_retry_commands (
    idempotency_key TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    entry_id TEXT NOT NULL REFERENCES narrative_screenplay_generation_entries(entry_id),
    batch_id TEXT NOT NULL REFERENCES narrative_screenplay_generation_batches(batch_id),
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, idempotency_key)
  );

  CREATE INDEX narrative_screenplay_generation_entries_batch_idx
    ON narrative_screenplay_generation_entries(batch_id, list_order);
`;
