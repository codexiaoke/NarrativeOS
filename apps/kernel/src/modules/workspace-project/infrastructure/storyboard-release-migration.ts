export const STORYBOARD_RELEASE_MIGRATION_SQL = `
  CREATE TABLE production_storyboard_continuity_reports (
    continuity_report_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    current_report_version_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, script_scene_id),
    FOREIGN KEY (continuity_report_id, current_report_version_id)
      REFERENCES production_storyboard_continuity_report_versions(
        continuity_report_id, continuity_report_version_id
      ) DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE production_storyboard_continuity_report_versions (
    continuity_report_version_id TEXT PRIMARY KEY NOT NULL,
    continuity_report_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_reports(continuity_report_id),
    evaluation_run_id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    shot_sequence_version_id TEXT NOT NULL
      REFERENCES production_shot_sequence_versions(shot_sequence_version_id),
    timing_plan_version_id TEXT NOT NULL
      REFERENCES production_storyboard_timing_plan_versions(timing_plan_version_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    parent_version_id TEXT
      REFERENCES production_storyboard_continuity_report_versions(continuity_report_version_id),
    overall_result TEXT NOT NULL CHECK (overall_result IN ('fail', 'pass', 'unknown', 'warning')),
    rule_version TEXT NOT NULL
      CHECK (rule_version = 'nos.storyboard.continuity.pre-generation:v1'),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_by TEXT NOT NULL CHECK (created_by = 'system'),
    created_at TEXT NOT NULL,
    UNIQUE (continuity_report_id, version),
    UNIQUE (continuity_report_id, continuity_report_version_id),
    UNIQUE (project_id, continuity_report_version_id)
  );

  CREATE TABLE production_storyboard_continuity_states (
    continuity_state_snapshot_id TEXT PRIMARY KEY NOT NULL,
    continuity_report_version_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_report_versions(continuity_report_version_id),
    evaluation_run_id TEXT NOT NULL,
    sequence_item_id TEXT NOT NULL,
    shot_plan_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    boundary TEXT NOT NULL CHECK (boundary IN ('entry', 'exit')),
    dimension TEXT NOT NULL CHECK (dimension IN (
      'action', 'camera', 'eyeline', 'lighting', 'look', 'prop', 'screen_direction',
      'sound', 'spatial', 'story_state'
    )),
    state_value TEXT,
    source_kind TEXT NOT NULL CHECK (source_kind IN (
      'shot_plan_intent', 'shot_plan_missing_intent'
    )),
    source_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    confidence TEXT NOT NULL CHECK (confidence IN ('declared', 'unknown')),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    UNIQUE (continuity_report_version_id, sequence_item_id, boundary, dimension),
    UNIQUE (continuity_report_version_id, ordinal)
  );

  CREATE TABLE production_storyboard_continuity_edges (
    continuity_edge_id TEXT PRIMARY KEY NOT NULL,
    continuity_report_version_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_report_versions(continuity_report_version_id),
    evaluation_run_id TEXT NOT NULL,
    from_sequence_item_id TEXT NOT NULL,
    to_sequence_item_id TEXT NOT NULL,
    cut_frame INTEGER NOT NULL CHECK (cut_frame >= 1),
    from_panel_version_id TEXT NOT NULL
      REFERENCES production_storyboard_panel_versions(panel_version_id),
    to_panel_version_id TEXT NOT NULL
      REFERENCES production_storyboard_panel_versions(panel_version_id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    UNIQUE (continuity_report_version_id, from_sequence_item_id, to_sequence_item_id),
    UNIQUE (continuity_report_version_id, ordinal),
    CHECK (from_sequence_item_id <> to_sequence_item_id)
  );

  CREATE TABLE production_storyboard_continuity_obligation_versions (
    continuity_obligation_version_id TEXT PRIMARY KEY NOT NULL,
    continuity_obligation_id TEXT NOT NULL,
    continuity_report_version_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_report_versions(continuity_report_version_id),
    continuity_edge_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_edges(continuity_edge_id),
    evaluation_run_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    parent_version_id TEXT
      REFERENCES production_storyboard_continuity_obligation_versions(
        continuity_obligation_version_id
      ),
    dimension TEXT NOT NULL CHECK (dimension IN (
      'action', 'camera', 'eyeline', 'lighting', 'look', 'prop', 'screen_direction',
      'sound', 'spatial', 'story_state'
    )),
    constraint_kind TEXT NOT NULL CHECK (constraint_kind IN (
      'must_be_compatible', 'must_change', 'must_equal', 'unconstrained'
    )),
    allow_intentional_deviation INTEGER NOT NULL
      CHECK (allow_intentional_deviation IN (0, 1)),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    source_shot_plan_a_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    source_shot_plan_b_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    created_by TEXT NOT NULL CHECK (created_by = 'system'),
    created_at TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    UNIQUE (continuity_obligation_id, version),
    UNIQUE (continuity_report_version_id, continuity_obligation_version_id),
    UNIQUE (continuity_report_version_id, continuity_edge_id, dimension),
    UNIQUE (continuity_report_version_id, ordinal)
  );

  CREATE TABLE production_storyboard_continuity_report_items (
    continuity_report_version_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_report_versions(continuity_report_version_id),
    continuity_obligation_version_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_obligation_versions(
        continuity_obligation_version_id
      ),
    continuity_edge_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_edges(continuity_edge_id),
    outcome TEXT NOT NULL CHECK (outcome IN (
      'fail', 'intentional_deviation', 'pass', 'unknown', 'warning'
    )),
    deviation_version_id TEXT,
    dimension TEXT NOT NULL,
    from_value TEXT,
    to_value TEXT,
    message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 1000),
    suggestion TEXT,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (continuity_report_version_id, continuity_obligation_version_id),
    UNIQUE (continuity_report_version_id, ordinal)
  );

  CREATE TABLE production_storyboard_intentional_deviations (
    intentional_deviation_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    continuity_obligation_id TEXT NOT NULL,
    current_deviation_version_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, continuity_obligation_id),
    FOREIGN KEY (intentional_deviation_id, current_deviation_version_id)
      REFERENCES production_storyboard_intentional_deviation_versions(
        intentional_deviation_id, intentional_deviation_version_id
      ) DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE production_storyboard_intentional_deviation_versions (
    intentional_deviation_version_id TEXT PRIMARY KEY NOT NULL,
    intentional_deviation_id TEXT NOT NULL
      REFERENCES production_storyboard_intentional_deviations(intentional_deviation_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    continuity_report_version_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_report_versions(continuity_report_version_id),
    continuity_obligation_version_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_obligation_versions(
        continuity_obligation_version_id
      ),
    continuity_edge_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_edges(continuity_edge_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    parent_version_id TEXT
      REFERENCES production_storyboard_intentional_deviation_versions(
        intentional_deviation_version_id
      ),
    dimension TEXT NOT NULL,
    creative_intent TEXT NOT NULL CHECK (length(creative_intent) BETWEEN 1 AND 1000),
    evidence_panel_version_ids_json TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    snapshot_json TEXT NOT NULL,
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (intentional_deviation_id, version),
    UNIQUE (intentional_deviation_id, intentional_deviation_version_id),
    UNIQUE (project_id, intentional_deviation_version_id)
  );

  CREATE TABLE production_storyboard_animatic_timelines (
    animatic_timeline_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    current_animatic_timeline_version_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, script_scene_id),
    FOREIGN KEY (animatic_timeline_id, current_animatic_timeline_version_id)
      REFERENCES production_storyboard_animatic_timeline_versions(
        animatic_timeline_id, animatic_timeline_version_id
      ) DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE production_storyboard_animatic_timeline_versions (
    animatic_timeline_version_id TEXT PRIMARY KEY NOT NULL,
    animatic_timeline_id TEXT NOT NULL
      REFERENCES production_storyboard_animatic_timelines(animatic_timeline_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    shot_sequence_version_id TEXT NOT NULL
      REFERENCES production_shot_sequence_versions(shot_sequence_version_id),
    timing_plan_version_id TEXT NOT NULL
      REFERENCES production_storyboard_timing_plan_versions(timing_plan_version_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    parent_version_id TEXT
      REFERENCES production_storyboard_animatic_timeline_versions(animatic_timeline_version_id),
    total_duration_frames INTEGER NOT NULL CHECK (total_duration_frames >= 1),
    frame_rate_numerator INTEGER NOT NULL CHECK (frame_rate_numerator >= 1),
    frame_rate_denominator INTEGER NOT NULL CHECK (frame_rate_denominator >= 1),
    preview_artifact_id TEXT REFERENCES artifacts(artifact_id),
    preview_artifact_sha256 TEXT,
    preview_artifact_media_type TEXT,
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (animatic_timeline_id, version),
    UNIQUE (animatic_timeline_id, animatic_timeline_version_id),
    UNIQUE (project_id, animatic_timeline_version_id),
    CHECK (
      (preview_artifact_id IS NULL AND preview_artifact_sha256 IS NULL
        AND preview_artifact_media_type IS NULL)
      OR
      (preview_artifact_id IS NOT NULL AND length(preview_artifact_sha256) = 64
        AND preview_artifact_media_type IN (
          'audio/mpeg', 'audio/wav', 'image/gif', 'image/jpeg', 'image/png', 'image/webp',
          'video/mp4', 'video/quicktime'
        ))
    )
  );

  CREATE TABLE production_storyboard_animatic_clips (
    animatic_timeline_version_id TEXT NOT NULL
      REFERENCES production_storyboard_animatic_timeline_versions(animatic_timeline_version_id),
    panel_version_id TEXT NOT NULL
      REFERENCES production_storyboard_panel_versions(panel_version_id),
    sequence_item_id TEXT NOT NULL,
    shot_plan_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    record_start_frame INTEGER NOT NULL CHECK (record_start_frame >= 0),
    record_end_frame_exclusive INTEGER NOT NULL CHECK (record_end_frame_exclusive >= 1),
    source_start_frame INTEGER NOT NULL CHECK (source_start_frame >= 0),
    source_end_frame_exclusive INTEGER NOT NULL CHECK (source_end_frame_exclusive >= 1),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (animatic_timeline_version_id, ordinal),
    UNIQUE (animatic_timeline_version_id, sequence_item_id, panel_version_id)
  );

  CREATE TABLE production_storyboard_animatic_occurrence_transitions (
    animatic_timeline_version_id TEXT NOT NULL
      REFERENCES production_storyboard_animatic_timeline_versions(animatic_timeline_version_id),
    sequence_item_id TEXT NOT NULL,
    record_start_frame INTEGER NOT NULL CHECK (record_start_frame >= 0),
    record_end_frame_exclusive INTEGER NOT NULL CHECK (record_end_frame_exclusive >= 1),
    transition_in_frames INTEGER NOT NULL CHECK (transition_in_frames >= 0),
    transition_out_frames INTEGER NOT NULL CHECK (transition_out_frames >= 0),
    source_kind TEXT NOT NULL CHECK (source_kind = 'storyboard_timing_plan'),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (animatic_timeline_version_id, sequence_item_id),
    UNIQUE (animatic_timeline_version_id, ordinal),
    CHECK (record_end_frame_exclusive > record_start_frame),
    CHECK (transition_in_frames <= record_end_frame_exclusive - record_start_frame),
    CHECK (transition_out_frames <= record_end_frame_exclusive - record_start_frame)
  );

  CREATE TABLE production_storyboard_animatic_cues (
    cue_id TEXT NOT NULL,
    animatic_timeline_version_id TEXT NOT NULL
      REFERENCES production_storyboard_animatic_timeline_versions(animatic_timeline_version_id),
    sequence_item_id TEXT NOT NULL,
    cue_kind TEXT NOT NULL CHECK (cue_kind IN ('ambience', 'dialogue', 'sound')),
    record_start_frame INTEGER NOT NULL CHECK (record_start_frame >= 0),
    record_end_frame_exclusive INTEGER NOT NULL CHECK (record_end_frame_exclusive >= 1),
    script_dialogue_line_id TEXT,
    sound_intent_ordinal INTEGER,
    label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 500),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (animatic_timeline_version_id, cue_id),
    UNIQUE (animatic_timeline_version_id, ordinal)
  );

  CREATE TABLE production_storyboard_releases (
    storyboard_release_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    release_sequence INTEGER NOT NULL CHECK (release_sequence >= 1),
    lifecycle TEXT NOT NULL CHECK (lifecycle IN ('released', 'revoked', 'superseded')),
    shot_sequence_version_id TEXT NOT NULL
      REFERENCES production_shot_sequence_versions(shot_sequence_version_id),
    timing_plan_version_id TEXT NOT NULL
      REFERENCES production_storyboard_timing_plan_versions(timing_plan_version_id),
    continuity_report_version_id TEXT NOT NULL
      REFERENCES production_storyboard_continuity_report_versions(continuity_report_version_id),
    animatic_timeline_version_id TEXT NOT NULL
      REFERENCES production_storyboard_animatic_timeline_versions(animatic_timeline_version_id),
    manifest_hash TEXT NOT NULL CHECK (length(manifest_hash) = 64),
    snapshot_json TEXT NOT NULL,
    released_at TEXT NOT NULL,
    revoked_at TEXT,
    superseded_at TEXT,
    UNIQUE (project_id, script_scene_id, release_sequence),
    UNIQUE (project_id, storyboard_release_id)
  );

  CREATE TABLE production_storyboard_release_bindings (
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    current_storyboard_release_id TEXT NOT NULL UNIQUE
      REFERENCES production_storyboard_releases(storyboard_release_id),
    PRIMARY KEY (project_id, script_scene_id)
  );

  CREATE TABLE production_storyboard_release_refs (
    storyboard_release_id TEXT NOT NULL
      REFERENCES production_storyboard_releases(storyboard_release_id),
    ref_kind TEXT NOT NULL CHECK (ref_kind IN (
      'continuity_obligation', 'continuity_state', 'deviation', 'panel',
      'sequence_item', 'shot_plan'
    )),
    ref_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (storyboard_release_id, ref_kind, ref_id),
    UNIQUE (storyboard_release_id, ref_kind, ordinal)
  );

  CREATE TABLE production_storyboard_release_change_sets (
    change_set_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target_kind TEXT NOT NULL CHECK (target_kind IN (
      'animatic', 'continuity_report', 'deviation'
    )),
    target_id TEXT NOT NULL,
    from_version_id TEXT,
    to_version_id TEXT NOT NULL UNIQUE,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_storyboard_release_change_fields (
    change_set_id TEXT NOT NULL
      REFERENCES production_storyboard_release_change_sets(change_set_id),
    field_id TEXT NOT NULL CHECK (length(field_id) BETWEEN 1 AND 120),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (change_set_id, field_id),
    UNIQUE (change_set_id, ordinal)
  );

  CREATE TABLE production_storyboard_release_impact_assessments (
    impact_assessment_id TEXT PRIMARY KEY NOT NULL,
    change_set_id TEXT NOT NULL UNIQUE
      REFERENCES production_storyboard_release_change_sets(change_set_id),
    rule_version TEXT NOT NULL CHECK (rule_version = 'nos.storyboard.release-impact:v1'),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_storyboard_release_impact_items (
    impact_item_id TEXT PRIMARY KEY NOT NULL,
    impact_assessment_id TEXT NOT NULL
      REFERENCES production_storyboard_release_impact_assessments(impact_assessment_id),
    area TEXT NOT NULL CHECK (area IN (
      'audio', 'candidates', 'prompts', 'release', 'timeline', 'workflows'
    )),
    severity TEXT NOT NULL CHECK (severity IN ('advisory', 'review')),
    requires_review INTEGER NOT NULL CHECK (requires_review IN (0, 1)),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    UNIQUE (impact_assessment_id, ordinal)
  );

  CREATE TABLE production_storyboard_release_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation TEXT NOT NULL CHECK (operation IN (
      'animatic', 'deviation', 'evaluate', 'publish', 'revoke'
    )),
    intent_fingerprint TEXT NOT NULL CHECK (length(intent_fingerprint) = 64),
    result_kind TEXT NOT NULL CHECK (result_kind IN (
      'animatic', 'deviation', 'release', 'report'
    )),
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_storyboard_release_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
      'AnimaticTimelineVersionCreated', 'ContinuityDeviationRecorded',
      'ContinuityEvaluated', 'StoryboardReleased', 'StoryboardReleaseRevoked'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE production_storyboard_release_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
      'AnimaticTimelineVersionCreated', 'ContinuityDeviationRecorded',
      'ContinuityEvaluated', 'StoryboardReleased', 'StoryboardReleaseRevoked'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX production_storyboard_continuity_reports_scene_idx
    ON production_storyboard_continuity_report_versions(project_id, script_scene_id, created_at DESC);
  CREATE INDEX production_storyboard_animatics_scene_idx
    ON production_storyboard_animatic_timeline_versions(project_id, script_scene_id, created_at DESC);
  CREATE INDEX production_storyboard_releases_scene_idx
    ON production_storyboard_releases(project_id, script_scene_id, release_sequence DESC);
  CREATE INDEX production_storyboard_release_outbox_unpublished_idx
    ON production_storyboard_release_outbox(published_at, occurred_at);
`;
