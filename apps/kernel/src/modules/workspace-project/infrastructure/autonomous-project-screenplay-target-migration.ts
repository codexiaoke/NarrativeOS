export const AUTONOMOUS_PROJECT_SCREENPLAY_TARGET_MIGRATION_SQL = `
  PRAGMA legacy_alter_table = ON;

  DROP INDEX project_autonomous_creation_active_project_idx;
  DROP INDEX project_autonomous_creation_project_updated_idx;
  ALTER TABLE project_autonomous_creation_runs
    RENAME TO project_autonomous_creation_runs_before_screenplay_target;

  CREATE TABLE project_autonomous_creation_runs (
    run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target TEXT NOT NULL CHECK (target IN ('formal_screenplays', 'formal_storyboards')),
    policy TEXT NOT NULL CHECK (policy = 'auto_adopt_with_gates'),
    authorization TEXT NOT NULL CHECK (authorization = 'user_scoped_auto_adopt'),
    instruction TEXT NOT NULL CHECK (length(instruction) BETWEEN 1 AND 4000),
    provider_json TEXT NOT NULL CHECK (json_valid(provider_json)),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'queued', 'running', 'blocked', 'completed', 'cancelled', 'failed'
    )),
    active_stage_id TEXT CHECK (active_stage_id IN ('story', 'screenplays', 'storyboards')),
    completed_stage_ids_json TEXT NOT NULL CHECK (
      json_valid(completed_stage_ids_json)
      AND json_type(completed_stage_ids_json) = 'array'
      AND json_array_length(completed_stage_ids_json) BETWEEN 0 AND 3
      AND (
        json_array_length(completed_stage_ids_json) = 0
        OR (
          json_extract(completed_stage_ids_json, '$[0]') = 'story'
          AND (
            json_array_length(completed_stage_ids_json) = 1
            OR (
              json_extract(completed_stage_ids_json, '$[1]') = 'screenplays'
              AND (
                json_array_length(completed_stage_ids_json) = 2
                OR json_extract(completed_stage_ids_json, '$[2]') = 'storyboards'
              )
            )
          )
        )
      )
    ),
    child_kind TEXT CHECK (child_kind IN ('story', 'screenplay_batch', 'scene')),
    child_id TEXT,
    child_episode_contract_id TEXT,
    child_script_scene_id TEXT,
    child_structured_script_version_id TEXT,
    completed_episode_count INTEGER NOT NULL DEFAULT 0 CHECK (completed_episode_count >= 0),
    total_episode_count INTEGER NOT NULL DEFAULT 0 CHECK (
      total_episode_count >= 0 AND completed_episode_count <= total_episode_count
    ),
    completed_scene_count INTEGER NOT NULL DEFAULT 0 CHECK (completed_scene_count >= 0),
    total_scene_count INTEGER NOT NULL DEFAULT 0 CHECK (
      total_scene_count >= 0 AND completed_scene_count <= total_scene_count
    ),
    resume_count INTEGER NOT NULL DEFAULT 0 CHECK (resume_count BETWEEN 0 AND 100),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    block_code TEXT,
    block_message TEXT,
    block_stage_id TEXT CHECK (block_stage_id IN ('story', 'screenplays', 'storyboards')),
    block_episode_contract_id TEXT,
    block_script_scene_id TEXT,
    failure_code TEXT,
    failure_message TEXT,
    cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0, 1)),
    cancel_idempotency_key TEXT,
    resume_idempotency_key TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, idempotency_key),
    CHECK (
      (status = 'blocked' AND block_code IS NOT NULL AND block_message IS NOT NULL
        AND block_stage_id = active_stage_id)
      OR
      (status != 'blocked' AND block_code IS NULL AND block_message IS NULL
        AND block_stage_id IS NULL AND block_episode_contract_id IS NULL
        AND block_script_scene_id IS NULL)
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
      (
        target = 'formal_screenplays'
        AND (
          (status IN ('queued', 'running', 'blocked') AND active_stage_id = CASE
            json_array_length(completed_stage_ids_json)
            WHEN 0 THEN 'story'
            WHEN 1 THEN 'screenplays'
          END)
          OR
          (status IN ('completed', 'cancelled', 'failed') AND active_stage_id IS NULL)
        )
      )
      OR
      (
        target = 'formal_storyboards'
        AND (
          (status IN ('queued', 'running', 'blocked') AND active_stage_id = CASE
            json_array_length(completed_stage_ids_json)
            WHEN 0 THEN 'story'
            WHEN 1 THEN 'screenplays'
            WHEN 2 THEN 'storyboards'
          END)
          OR
          (status IN ('completed', 'cancelled', 'failed') AND active_stage_id IS NULL)
        )
      )
    ),
    CHECK (
      status != 'completed'
      OR (target = 'formal_screenplays' AND json_array_length(completed_stage_ids_json) = 2)
      OR (target = 'formal_storyboards' AND json_array_length(completed_stage_ids_json) = 3)
    ),
    CHECK (
      json_array_length(completed_stage_ids_json) < 2
      OR (total_episode_count > 0 AND completed_episode_count = total_episode_count)
    ),
    CHECK (
      target != 'formal_storyboards'
      OR json_array_length(completed_stage_ids_json) < 3
      OR (total_scene_count > 0 AND completed_scene_count = total_scene_count)
    ),
    CHECK (
      (child_kind IS NULL AND child_id IS NULL AND child_episode_contract_id IS NULL
        AND child_script_scene_id IS NULL AND child_structured_script_version_id IS NULL)
      OR
      (status = 'running' AND child_kind = 'story' AND child_id IS NOT NULL
        AND child_episode_contract_id IS NULL AND child_script_scene_id IS NULL
        AND child_structured_script_version_id IS NULL)
      OR
      (status = 'running' AND child_kind = 'screenplay_batch' AND child_id IS NOT NULL
        AND child_episode_contract_id IS NULL AND child_script_scene_id IS NULL
        AND child_structured_script_version_id IS NULL)
      OR
      (target = 'formal_storyboards' AND status = 'running' AND child_kind = 'scene'
        AND child_id IS NOT NULL AND child_episode_contract_id IS NOT NULL
        AND child_script_scene_id IS NOT NULL AND child_structured_script_version_id IS NOT NULL)
    ),
    CHECK (status != 'cancelled' OR cancel_requested = 1)
  );

  INSERT INTO project_autonomous_creation_runs (
    run_id, project_id, target, policy, authorization, instruction, provider_json,
    idempotency_key, intent_hash, status, active_stage_id, completed_stage_ids_json,
    child_kind, child_id, child_episode_contract_id, child_script_scene_id,
    child_structured_script_version_id, completed_episode_count, total_episode_count,
    completed_scene_count, total_scene_count, resume_count, version, block_code,
    block_message, block_stage_id, block_episode_contract_id, block_script_scene_id,
    failure_code, failure_message, cancel_requested, cancel_idempotency_key,
    resume_idempotency_key, created_at, updated_at, completed_at
  )
  SELECT
    run_id, project_id, target, policy, authorization, instruction, provider_json,
    idempotency_key, intent_hash, status, active_stage_id, completed_stage_ids_json,
    child_kind, child_id, child_episode_contract_id, child_script_scene_id,
    child_structured_script_version_id, completed_episode_count, total_episode_count,
    completed_scene_count, total_scene_count, resume_count, version, block_code,
    block_message, block_stage_id, block_episode_contract_id, block_script_scene_id,
    failure_code, failure_message, cancel_requested, cancel_idempotency_key,
    resume_idempotency_key, created_at, updated_at, completed_at
  FROM project_autonomous_creation_runs_before_screenplay_target;

  DROP TABLE project_autonomous_creation_runs_before_screenplay_target;

  CREATE UNIQUE INDEX project_autonomous_creation_active_project_idx
    ON project_autonomous_creation_runs(project_id)
    WHERE status IN ('queued', 'running', 'blocked');
  CREATE INDEX project_autonomous_creation_project_updated_idx
    ON project_autonomous_creation_runs(project_id, updated_at DESC, run_id);

  PRAGMA legacy_alter_table = OFF;
`;
