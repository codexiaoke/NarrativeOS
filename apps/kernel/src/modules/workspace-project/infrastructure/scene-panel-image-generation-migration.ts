export const SCENE_PANEL_IMAGE_GENERATION_MIGRATION_SQL = `
  PRAGMA legacy_alter_table = ON;

  DROP INDEX production_storyboard_panel_versions_shot_idx;
  ALTER TABLE production_storyboard_panel_versions
    RENAME TO production_storyboard_panel_versions_before_ai_images;

  CREATE TABLE production_storyboard_panel_versions (
    panel_version_id TEXT PRIMARY KEY NOT NULL,
    panel_id TEXT NOT NULL REFERENCES production_storyboard_panels(panel_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    shot_id TEXT NOT NULL REFERENCES production_shots(shot_id),
    shot_plan_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    parent_version_id TEXT REFERENCES production_storyboard_panel_versions(panel_version_id),
    panel_kind TEXT NOT NULL CHECK (panel_kind IN (
      'camera_key', 'end', 'key_action', 'start', 'transition'
    )),
    relative_frame INTEGER NOT NULL CHECK (relative_frame >= 0),
    artifact_id TEXT REFERENCES artifacts(artifact_id),
    artifact_sha256 TEXT,
    artifact_media_type TEXT,
    artifact_source TEXT,
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (panel_id, version),
    UNIQUE (panel_id, panel_version_id),
    UNIQUE (project_id, panel_version_id),
    CHECK (
      (artifact_id IS NULL AND artifact_sha256 IS NULL
        AND artifact_media_type IS NULL AND artifact_source IS NULL)
      OR
      (artifact_id IS NOT NULL AND length(artifact_sha256) = 64
        AND artifact_media_type IN ('image/gif', 'image/jpeg', 'image/png', 'image/webp')
        AND artifact_source IN ('ai_generated', 'hand_drawn', 'imported'))
    )
  );

  INSERT INTO production_storyboard_panel_versions (
    panel_version_id, panel_id, project_id, shot_id, shot_plan_version_id,
    version, parent_version_id, panel_kind, relative_frame, artifact_id,
    artifact_sha256, artifact_media_type, artifact_source, content_hash,
    snapshot_json, reason, created_by, created_at
  )
  SELECT
    panel_version_id, panel_id, project_id, shot_id, shot_plan_version_id,
    version, parent_version_id, panel_kind, relative_frame, artifact_id,
    artifact_sha256, artifact_media_type, artifact_source, content_hash,
    snapshot_json, reason, created_by, created_at
  FROM production_storyboard_panel_versions_before_ai_images;

  DROP TABLE production_storyboard_panel_versions_before_ai_images;

  CREATE INDEX production_storyboard_panel_versions_shot_idx
    ON production_storyboard_panel_versions(project_id, shot_id, created_at DESC);

  PRAGMA legacy_alter_table = OFF;

  CREATE TABLE production_scene_panel_image_runs (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    generation_handoff_version_id TEXT NOT NULL
      REFERENCES production_scene_media_generation_handoff_versions(generation_handoff_version_id),
    generation_handoff_content_hash TEXT NOT NULL CHECK (
      length(generation_handoff_content_hash) = 64
      AND generation_handoff_content_hash = lower(generation_handoff_content_hash)
      AND generation_handoff_content_hash NOT GLOB '*[^0-9a-f]*'
    ),
    current_timing_plan_version_id TEXT NOT NULL
      REFERENCES production_storyboard_timing_plan_versions(timing_plan_version_id),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (
      length(intent_hash) = 64
      AND intent_hash = lower(intent_hash)
      AND intent_hash NOT GLOB '*[^0-9a-f]*'
    ),
    status TEXT NOT NULL CHECK (status IN (
      'queued', 'running', 'blocked', 'completed', 'cancelled', 'failed'
    )),
    active_unit_id TEXT,
    completed_unit_count INTEGER NOT NULL DEFAULT 0 CHECK (completed_unit_count >= 0),
    total_unit_count INTEGER NOT NULL CHECK (total_unit_count BETWEEN 1 AND 10000),
    resume_count INTEGER NOT NULL DEFAULT 0 CHECK (resume_count BETWEEN 0 AND 100),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    block_code TEXT,
    block_message TEXT,
    block_retryable INTEGER CHECK (block_retryable IN (0, 1)),
    failure_code TEXT,
    failure_message TEXT,
    failure_retryable INTEGER CHECK (failure_retryable IN (0, 1)),
    cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, idempotency_key),
    CHECK (completed_unit_count <= total_unit_count),
    CHECK (
      (status = 'blocked' AND block_code IS NOT NULL AND block_message IS NOT NULL
        AND block_retryable IS NOT NULL)
      OR
      (status != 'blocked' AND block_code IS NULL AND block_message IS NULL
        AND block_retryable IS NULL)
    ),
    CHECK (
      (status = 'failed' AND failure_code IS NOT NULL AND failure_message IS NOT NULL
        AND failure_retryable IS NOT NULL)
      OR
      (status != 'failed' AND failure_code IS NULL AND failure_message IS NULL
        AND failure_retryable IS NULL)
    ),
    CHECK (
      (status IN ('completed', 'cancelled', 'failed') AND completed_at IS NOT NULL
        AND active_unit_id IS NULL)
      OR
      (status IN ('queued', 'running', 'blocked') AND completed_at IS NULL
        AND active_unit_id IS NOT NULL)
    ),
    CHECK (status != 'completed' OR completed_unit_count = total_unit_count),
    CHECK (status != 'cancelled' OR cancel_requested = 1)
  );

  CREATE UNIQUE INDEX production_scene_panel_image_active_scene_idx
    ON production_scene_panel_image_runs(project_id, script_scene_id)
    WHERE status IN ('queued', 'running', 'blocked');

  CREATE INDEX production_scene_panel_image_runs_project_updated_idx
    ON production_scene_panel_image_runs(project_id, script_scene_id, updated_at DESC);

  CREATE TABLE production_scene_panel_image_units (
    run_id TEXT NOT NULL REFERENCES production_scene_panel_image_runs(run_id),
    unit_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    ordinal INTEGER NOT NULL CHECK (ordinal BETWEEN 0 AND 9999),
    original_panel_version_id TEXT NOT NULL
      REFERENCES production_storyboard_panel_versions(panel_version_id),
    execution_request_id TEXT NOT NULL UNIQUE,
    unit_json TEXT NOT NULL CHECK (json_valid(unit_json)),
    prompt_text TEXT NOT NULL CHECK (length(prompt_text) BETWEEN 1 AND 30000),
    prompt_hash TEXT NOT NULL CHECK (
      length(prompt_hash) = 64
      AND prompt_hash = lower(prompt_hash)
      AND prompt_hash NOT GLOB '*[^0-9a-f]*'
    ),
    status TEXT NOT NULL CHECK (status IN (
      'queued', 'running', 'blocked', 'completed', 'cancelled', 'failed'
    )),
    attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 10),
    provider_id TEXT,
    model_id TEXT,
    external_execution_ref TEXT,
    artifact_id TEXT REFERENCES artifacts(artifact_id),
    bound_panel_version_id TEXT REFERENCES production_storyboard_panel_versions(panel_version_id),
    bound_timing_plan_version_id TEXT
      REFERENCES production_storyboard_timing_plan_versions(timing_plan_version_id),
    failure_code TEXT,
    failure_message TEXT,
    failure_retryable INTEGER CHECK (failure_retryable IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    PRIMARY KEY (run_id, unit_id),
    UNIQUE (run_id, ordinal),
    UNIQUE (project_id, run_id, unit_id),
    CHECK (
      (status = 'completed' AND artifact_id IS NOT NULL
        AND bound_panel_version_id IS NOT NULL AND bound_timing_plan_version_id IS NOT NULL
        AND provider_id IS NOT NULL AND model_id IS NOT NULL
        AND failure_code IS NULL AND failure_message IS NULL AND failure_retryable IS NULL
        AND completed_at IS NOT NULL)
      OR
      (status IN ('blocked', 'failed') AND artifact_id IS NULL
        AND bound_panel_version_id IS NULL AND bound_timing_plan_version_id IS NULL
        AND failure_code IS NOT NULL AND failure_message IS NOT NULL
        AND failure_retryable IS NOT NULL
        AND (status != 'failed' OR completed_at IS NOT NULL))
      OR
      (status IN ('queued', 'running', 'cancelled') AND artifact_id IS NULL
        AND bound_panel_version_id IS NULL AND bound_timing_plan_version_id IS NULL
        AND failure_code IS NULL AND failure_message IS NULL AND failure_retryable IS NULL
        AND ((status = 'cancelled') = (completed_at IS NOT NULL)))
    )
  );

  CREATE INDEX production_scene_panel_image_units_run_status_idx
    ON production_scene_panel_image_units(run_id, status, ordinal);

  CREATE TABLE production_generated_panel_adoptions (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    generation_run_id TEXT REFERENCES production_scene_panel_image_runs(run_id),
    unit_id TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (
      length(intent_hash) = 64
      AND intent_hash = lower(intent_hash)
      AND intent_hash NOT GLOB '*[^0-9a-f]*'
    ),
    source_panel_version_id TEXT NOT NULL
      REFERENCES production_storyboard_panel_versions(panel_version_id),
    artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
    result_panel_version_id TEXT NOT NULL UNIQUE
      REFERENCES production_storyboard_panel_versions(panel_version_id),
    result_timing_plan_version_id TEXT NOT NULL
      REFERENCES production_storyboard_timing_plan_versions(timing_plan_version_id),
    result_json TEXT NOT NULL CHECK (json_valid(result_json)),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_scene_panel_image_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    run_id TEXT NOT NULL REFERENCES production_scene_panel_image_runs(run_id),
    operation TEXT NOT NULL CHECK (operation IN ('cancel', 'retry')),
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    occurred_at TEXT NOT NULL
  );

  CREATE TABLE production_scene_panel_image_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES production_scene_panel_image_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    unit_id TEXT,
    event_type TEXT NOT NULL CHECK (event_type IN (
      'RunCreated', 'RunStarted', 'RunResumed', 'UnitStarted', 'UnitCompleted',
      'RunBlocked', 'RunRetried', 'CancelRequested', 'RunCancelled',
      'RunCompleted', 'RunFailed'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );

  CREATE INDEX production_scene_panel_image_events_run_idx
    ON production_scene_panel_image_events(run_id, occurred_at, event_id);
`;
