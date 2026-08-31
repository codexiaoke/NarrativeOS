export const AUTONOMOUS_STORY_CREATION_MIGRATION_SQL = `
  ALTER TABLE narrative_story_workflow_stage_completions
    RENAME TO narrative_story_workflow_stage_completions_0052_legacy;

  CREATE TABLE narrative_story_workflow_stage_completions (
    completion_id TEXT PRIMARY KEY NOT NULL,
    workflow_run_id TEXT NOT NULL REFERENCES narrative_story_workflow_runs(workflow_run_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN (
      'creative_brief', 'story_core', 'world_building', 'storyline',
      'plot_structure', 'scene_planning', 'validation', 'script_handoff'
    )),
    workflow_version INTEGER NOT NULL CHECK (workflow_version >= 1),
    completed_by TEXT NOT NULL CHECK (completed_by IN ('user', 'automation')),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    output_fingerprint TEXT NOT NULL CHECK (length(output_fingerprint) = 64),
    output_refs_json TEXT NOT NULL CHECK (json_valid(output_refs_json)),
    output_metrics_json TEXT NOT NULL CHECK (json_valid(output_metrics_json)),
    completed_at TEXT NOT NULL,
    UNIQUE (workflow_run_id, workflow_version)
  );

  INSERT INTO narrative_story_workflow_stage_completions (
    completion_id, workflow_run_id, stage_id, workflow_version, completed_by,
    reason, output_fingerprint, output_refs_json, output_metrics_json, completed_at
  )
  SELECT
    completion_id, workflow_run_id, stage_id, workflow_version, completed_by,
    reason, output_fingerprint, output_refs_json, output_metrics_json, completed_at
  FROM narrative_story_workflow_stage_completions_0052_legacy;

  DROP TABLE narrative_story_workflow_stage_completions_0052_legacy;

  CREATE INDEX narrative_story_workflow_completions_stage_idx
    ON narrative_story_workflow_stage_completions(
      workflow_run_id, stage_id, workflow_version DESC
    );

  CREATE TABLE narrative_autonomous_story_creation_runs (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target TEXT NOT NULL CHECK (target = 'story_handoff'),
    policy TEXT NOT NULL CHECK (policy = 'auto_adopt_with_gates'),
    authorization TEXT NOT NULL CHECK (authorization = 'user_scoped_auto_adopt'),
    instruction TEXT NOT NULL CHECK (length(instruction) BETWEEN 1 AND 4000),
    provider_json TEXT NOT NULL CHECK (json_valid(provider_json)),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'queued', 'running', 'blocked', 'completed', 'cancelled', 'failed'
    )),
    active_stage_id TEXT CHECK (active_stage_id IN (
      'creative_brief', 'story_core', 'world_building', 'storyline',
      'plot_structure', 'scene_planning', 'validation', 'script_handoff'
    )),
    child_run_id TEXT,
    completed_stage_ids_json TEXT NOT NULL CHECK (json_valid(completed_stage_ids_json)),
    stage_attempt INTEGER NOT NULL DEFAULT 0 CHECK (stage_attempt BETWEEN 0 AND 3),
    resume_count INTEGER NOT NULL DEFAULT 0 CHECK (resume_count BETWEEN 0 AND 100),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    block_code TEXT,
    block_message TEXT,
    failure_code TEXT,
    failure_message TEXT,
    remediation_stage_id TEXT CHECK (remediation_stage_id IN (
      'creative_brief', 'story_core', 'world_building', 'storyline',
      'plot_structure', 'scene_planning', 'validation', 'script_handoff'
    )),
    cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0, 1)),
    cancel_idempotency_key TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, idempotency_key),
    CHECK (
      (status = 'blocked' AND block_code IS NOT NULL AND block_message IS NOT NULL)
      OR
      (status != 'blocked' AND block_code IS NULL AND block_message IS NULL
        AND remediation_stage_id IS NULL)
    ),
    CHECK (
      (status = 'failed' AND failure_code IS NOT NULL AND failure_message IS NOT NULL)
      OR
      (status != 'failed' AND failure_code IS NULL AND failure_message IS NULL)
    ),
    CHECK (
      (status IN ('completed', 'cancelled', 'failed') AND completed_at IS NOT NULL)
      OR
      (status NOT IN ('completed', 'cancelled', 'failed') AND completed_at IS NULL)
    )
  );

  CREATE UNIQUE INDEX narrative_autonomous_story_creation_active_project_idx
    ON narrative_autonomous_story_creation_runs(project_id)
    WHERE status IN ('queued', 'running');

  CREATE INDEX narrative_autonomous_story_creation_project_updated_idx
    ON narrative_autonomous_story_creation_runs(project_id, updated_at DESC);

  CREATE TABLE narrative_autonomous_story_creation_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES narrative_autonomous_story_creation_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'RunCreated', 'RunStarted', 'RunResumed', 'StageStarted', 'StageCompleted',
      'RunBlocked', 'RunCompleted', 'RunFailed', 'CancelRequested', 'RunCancelled'
    )),
    stage_id TEXT CHECK (stage_id IN (
      'creative_brief', 'story_core', 'world_building', 'storyline',
      'plot_structure', 'scene_planning', 'validation', 'script_handoff'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );

  CREATE INDEX narrative_autonomous_story_creation_events_run_idx
    ON narrative_autonomous_story_creation_events(run_id, occurred_at, event_id);
`;
