export const AUTONOMOUS_PRODUCTION_CREATION_MIGRATION_SQL = `
  CREATE TABLE production_autonomous_scene_creation_runs (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    target TEXT NOT NULL CHECK (target = 'storyboard_formal'),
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
      'directing', 'shots', 'storyboard_panels'
    )),
    child_run_id TEXT,
    completed_stage_ids_json TEXT NOT NULL CHECK (
      json_valid(completed_stage_ids_json)
      AND json_type(completed_stage_ids_json) = 'array'
      AND json_array_length(completed_stage_ids_json) BETWEEN 0 AND 3
      AND (
        json_array_length(completed_stage_ids_json) = 0
        OR (
          json_extract(completed_stage_ids_json, '$[0]') = 'directing'
          AND (
            json_array_length(completed_stage_ids_json) = 1
            OR (
              json_extract(completed_stage_ids_json, '$[1]') = 'shots'
              AND (
                json_array_length(completed_stage_ids_json) = 2
                OR json_extract(completed_stage_ids_json, '$[2]') = 'storyboard_panels'
              )
            )
          )
        )
      )
    ),
    stage_attempt INTEGER NOT NULL DEFAULT 0 CHECK (stage_attempt BETWEEN 0 AND 3),
    resume_count INTEGER NOT NULL DEFAULT 0 CHECK (resume_count BETWEEN 0 AND 100),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    block_code TEXT,
    block_message TEXT,
    failure_code TEXT,
    failure_message TEXT,
    cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0, 1)),
    cancel_idempotency_key TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, idempotency_key),
    CHECK (
      (status = 'blocked' AND block_code IS NOT NULL AND block_message IS NOT NULL)
      OR
      (status != 'blocked' AND block_code IS NULL AND block_message IS NULL)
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
    ),
    CHECK (
      (status IN ('queued', 'running', 'blocked') AND active_stage_id = CASE
        json_array_length(completed_stage_ids_json)
        WHEN 0 THEN 'directing'
        WHEN 1 THEN 'shots'
        WHEN 2 THEN 'storyboard_panels'
      END)
      OR
      (status IN ('completed', 'cancelled', 'failed') AND active_stage_id IS NULL)
    ),
    CHECK (
      (status = 'completed' AND json_array_length(completed_stage_ids_json) = 3)
      OR status != 'completed'
    ),
    CHECK (status NOT IN ('completed', 'cancelled', 'failed') OR child_run_id IS NULL),
    CHECK (child_run_id IS NULL OR (status = 'running' AND stage_attempt >= 1)),
    CHECK (status != 'cancelled' OR cancel_requested = 1)
  );

  CREATE UNIQUE INDEX production_autonomous_scene_creation_active_scene_idx
    ON production_autonomous_scene_creation_runs(project_id, script_scene_id)
    WHERE status IN ('queued', 'running');

  CREATE INDEX production_autonomous_scene_creation_project_updated_idx
    ON production_autonomous_scene_creation_runs(project_id, script_scene_id, updated_at DESC);

  CREATE TABLE production_autonomous_scene_creation_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES production_autonomous_scene_creation_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
      'RunCreated', 'RunStarted', 'RunResumed', 'StageStarted', 'StageCompleted',
      'StageRetried', 'RunBlocked', 'RunCompleted', 'RunFailed',
      'CancelRequested', 'RunCancelled'
    )),
    stage_id TEXT CHECK (stage_id IN ('directing', 'shots', 'storyboard_panels')),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );

  CREATE INDEX production_autonomous_scene_creation_events_run_idx
    ON production_autonomous_scene_creation_events(run_id, occurred_at, event_id);
`;
