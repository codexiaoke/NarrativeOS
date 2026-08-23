export const STORYBOARD_PANELS_MIGRATION_SQL = `
  CREATE TABLE production_storyboard_draft_sessions (
    draft_session_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    script_scene_version INTEGER NOT NULL CHECK (script_scene_version >= 1),
    base_shot_sequence_version_id TEXT NOT NULL
      REFERENCES production_shot_sequence_versions(shot_sequence_version_id),
    frame_rate_numerator INTEGER NOT NULL CHECK (frame_rate_numerator >= 1),
    frame_rate_denominator INTEGER NOT NULL CHECK (frame_rate_denominator >= 1),
    draft_revision INTEGER NOT NULL CHECK (draft_revision >= 0),
    state TEXT NOT NULL CHECK (state IN ('open', 'submitted')),
    current_checkpoint_id TEXT UNIQUE,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    submitted_at TEXT,
    UNIQUE (project_id, script_scene_id, draft_session_id),
    CHECK ((state = 'open' AND submitted_at IS NULL)
      OR (state = 'submitted' AND submitted_at IS NOT NULL)),
    FOREIGN KEY (draft_session_id, current_checkpoint_id)
      REFERENCES production_storyboard_draft_checkpoints(draft_session_id, checkpoint_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE UNIQUE INDEX production_storyboard_single_open_draft_idx
    ON production_storyboard_draft_sessions(project_id, script_scene_id)
    WHERE state = 'open';

  CREATE TABLE production_storyboard_draft_checkpoints (
    checkpoint_id TEXT PRIMARY KEY NOT NULL,
    draft_session_id TEXT NOT NULL
      REFERENCES production_storyboard_draft_sessions(draft_session_id),
    draft_revision INTEGER NOT NULL CHECK (draft_revision >= 0),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (draft_session_id, draft_revision),
    UNIQUE (draft_session_id, checkpoint_id)
  );

  CREATE TABLE production_storyboard_panels (
    panel_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    shot_id TEXT NOT NULL REFERENCES production_shots(shot_id),
    current_panel_version_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, panel_id),
    FOREIGN KEY (panel_id, current_panel_version_id)
      REFERENCES production_storyboard_panel_versions(panel_id, panel_version_id)
      DEFERRABLE INITIALLY DEFERRED
  );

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
        AND artifact_source IN ('hand_drawn', 'imported'))
    )
  );

  CREATE TABLE production_storyboard_panel_anchor_refs (
    panel_version_id TEXT NOT NULL
      REFERENCES production_storyboard_panel_versions(panel_version_id),
    anchor_kind TEXT NOT NULL CHECK (anchor_kind IN (
      'action_block', 'beat', 'dialogue_line', 'sound_intent'
    )),
    anchor_value TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (panel_version_id, anchor_kind, anchor_value),
    UNIQUE (panel_version_id, ordinal)
  );

  CREATE TABLE production_storyboard_timing_plans (
    timing_plan_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    current_timing_plan_version_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, script_scene_id),
    FOREIGN KEY (timing_plan_id, current_timing_plan_version_id)
      REFERENCES production_storyboard_timing_plan_versions(timing_plan_id, timing_plan_version_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE production_storyboard_timing_plan_versions (
    timing_plan_version_id TEXT PRIMARY KEY NOT NULL,
    timing_plan_id TEXT NOT NULL REFERENCES production_storyboard_timing_plans(timing_plan_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    shot_sequence_version_id TEXT NOT NULL
      REFERENCES production_shot_sequence_versions(shot_sequence_version_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    parent_version_id TEXT
      REFERENCES production_storyboard_timing_plan_versions(timing_plan_version_id),
    total_duration_frames INTEGER NOT NULL CHECK (total_duration_frames >= 1),
    frame_rate_numerator INTEGER NOT NULL CHECK (frame_rate_numerator >= 1),
    frame_rate_denominator INTEGER NOT NULL CHECK (frame_rate_denominator >= 1),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (timing_plan_id, version),
    UNIQUE (timing_plan_id, timing_plan_version_id),
    UNIQUE (project_id, timing_plan_version_id)
  );

  CREATE TABLE production_storyboard_timing_items (
    timing_plan_version_id TEXT NOT NULL
      REFERENCES production_storyboard_timing_plan_versions(timing_plan_version_id),
    shot_sequence_version_id TEXT NOT NULL,
    sequence_item_id TEXT NOT NULL,
    shot_plan_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    record_start_frame INTEGER NOT NULL CHECK (record_start_frame >= 0),
    record_end_frame_exclusive INTEGER NOT NULL CHECK (record_end_frame_exclusive >= 1),
    duration_frames INTEGER NOT NULL CHECK (duration_frames >= 1),
    transition_in_frames INTEGER NOT NULL CHECK (transition_in_frames >= 0),
    transition_out_frames INTEGER NOT NULL CHECK (transition_out_frames >= 0),
    PRIMARY KEY (timing_plan_version_id, sequence_item_id),
    UNIQUE (timing_plan_version_id, ordinal),
    FOREIGN KEY (shot_sequence_version_id, sequence_item_id)
      REFERENCES production_shot_sequence_items(shot_sequence_version_id, sequence_item_id)
  );

  CREATE TABLE production_storyboard_timing_panel_refs (
    timing_plan_version_id TEXT NOT NULL,
    sequence_item_id TEXT NOT NULL,
    panel_version_id TEXT NOT NULL
      REFERENCES production_storyboard_panel_versions(panel_version_id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (timing_plan_version_id, sequence_item_id, panel_version_id),
    UNIQUE (timing_plan_version_id, sequence_item_id, ordinal),
    FOREIGN KEY (timing_plan_version_id, sequence_item_id)
      REFERENCES production_storyboard_timing_items(timing_plan_version_id, sequence_item_id)
  );

  CREATE TABLE production_storyboard_change_sets (
    change_set_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target_kind TEXT NOT NULL CHECK (target_kind IN ('panel', 'timing_plan')),
    target_id TEXT NOT NULL,
    from_version_id TEXT,
    to_version_id TEXT NOT NULL UNIQUE,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_storyboard_change_fields (
    change_set_id TEXT NOT NULL REFERENCES production_storyboard_change_sets(change_set_id),
    field_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (change_set_id, field_id),
    UNIQUE (change_set_id, ordinal)
  );

  CREATE TABLE production_storyboard_impact_assessments (
    impact_assessment_id TEXT PRIMARY KEY NOT NULL,
    change_set_id TEXT NOT NULL UNIQUE REFERENCES production_storyboard_change_sets(change_set_id),
    rule_version TEXT NOT NULL CHECK (rule_version = 'nos.storyboard.impact:v1'),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_storyboard_impact_items (
    impact_item_id TEXT PRIMARY KEY NOT NULL,
    impact_assessment_id TEXT NOT NULL
      REFERENCES production_storyboard_impact_assessments(impact_assessment_id),
    area TEXT NOT NULL CHECK (area IN (
      'animatic', 'audio', 'candidates', 'continuity', 'prompts', 'timeline'
    )),
    severity TEXT NOT NULL CHECK (severity IN ('advisory', 'review')),
    requires_review INTEGER NOT NULL CHECK (requires_review IN (0, 1)),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    UNIQUE (impact_assessment_id, ordinal)
  );

  CREATE TABLE production_storyboard_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation TEXT NOT NULL CHECK (operation IN ('createDraft', 'saveDraft', 'submitDraft')),
    intent_fingerprint TEXT NOT NULL CHECK (length(intent_fingerprint) = 64),
    result_kind TEXT NOT NULL CHECK (result_kind IN ('draft', 'submit')),
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_storyboard_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    draft_session_id TEXT NOT NULL
      REFERENCES production_storyboard_draft_sessions(draft_session_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryboardDraftCreated', 'StoryboardDraftSaved', 'StoryboardDraftSubmitted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE production_storyboard_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    draft_session_id TEXT NOT NULL
      REFERENCES production_storyboard_draft_sessions(draft_session_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryboardDraftCreated', 'StoryboardDraftSaved', 'StoryboardDraftSubmitted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX production_storyboard_checkpoints_session_idx
    ON production_storyboard_draft_checkpoints(draft_session_id, draft_revision DESC);
  CREATE INDEX production_storyboard_panel_versions_shot_idx
    ON production_storyboard_panel_versions(project_id, shot_id, created_at DESC);
  CREATE INDEX production_storyboard_timing_versions_scene_idx
    ON production_storyboard_timing_plan_versions(project_id, script_scene_id, created_at DESC);
  CREATE INDEX production_storyboard_outbox_unpublished_idx
    ON production_storyboard_outbox(published_at, occurred_at);
`;
