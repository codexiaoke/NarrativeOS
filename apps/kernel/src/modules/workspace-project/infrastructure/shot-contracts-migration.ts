export const SHOT_CONTRACTS_MIGRATION_SQL = `
  CREATE TABLE production_shots (
    shot_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    current_shot_plan_version_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, shot_id),
    FOREIGN KEY (shot_id, current_shot_plan_version_id)
      REFERENCES production_shot_plan_versions(shot_id, shot_plan_version_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE production_shot_plan_versions (
    shot_plan_version_id TEXT PRIMARY KEY NOT NULL,
    shot_id TEXT NOT NULL REFERENCES production_shots(shot_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    parent_version_id TEXT REFERENCES production_shot_plan_versions(shot_plan_version_id),
    base_sequence_version_id TEXT,
    review_state TEXT NOT NULL CHECK (review_state IN ('approved', 'draft', 'in_review')),
    readiness TEXT NOT NULL CHECK (readiness IN ('blocked', 'ready', 'stale', 'unknown')),
    target_duration_frames INTEGER NOT NULL CHECK (target_duration_frames >= 1),
    frame_rate_numerator INTEGER NOT NULL CHECK (frame_rate_numerator >= 1),
    frame_rate_denominator INTEGER NOT NULL CHECK (frame_rate_denominator >= 1),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (shot_id, version),
    UNIQUE (shot_id, shot_plan_version_id),
    UNIQUE (project_id, shot_plan_version_id)
  );

  CREATE TABLE production_shot_plan_dependencies (
    shot_plan_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    dependency_kind TEXT NOT NULL,
    dependency_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (shot_plan_version_id, dependency_kind),
    UNIQUE (shot_plan_version_id, ordinal)
  );

  CREATE TABLE production_shot_plan_anchor_refs (
    shot_plan_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    anchor_kind TEXT NOT NULL CHECK (anchor_kind IN (
      'action_block', 'beat', 'coverage_unit', 'dialogue_line', 'proposition', 'spatial_anchor'
    )),
    anchor_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (shot_plan_version_id, anchor_kind, anchor_id),
    UNIQUE (shot_plan_version_id, ordinal)
  );

  CREATE TABLE production_shot_plan_subject_refs (
    shot_plan_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    story_entity_id TEXT NOT NULL,
    visual_look_version_id TEXT NOT NULL,
    look_binding_version_id TEXT,
    role TEXT NOT NULL CHECK (role IN ('background', 'primary', 'secondary')),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (shot_plan_version_id, story_entity_id),
    UNIQUE (shot_plan_version_id, ordinal)
  );

  CREATE TABLE production_shot_plan_concept_refs (
    shot_plan_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    concept_kind TEXT NOT NULL CHECK (concept_kind IN ('angle', 'composition', 'movement', 'scale')),
    concept_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (shot_plan_version_id, concept_kind, concept_id),
    UNIQUE (shot_plan_version_id, ordinal)
  );

  CREATE TABLE production_shot_lineage (
    shot_id TEXT NOT NULL REFERENCES production_shots(shot_id),
    lineage_kind TEXT NOT NULL CHECK (lineage_kind IN ('merge', 'original', 'split')),
    source_shot_id TEXT,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (shot_id, ordinal),
    CHECK ((lineage_kind = 'original' AND source_shot_id IS NULL)
      OR (lineage_kind != 'original' AND source_shot_id IS NOT NULL))
  );

  CREATE TABLE production_shot_sequences (
    shot_sequence_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    current_sequence_version_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, script_scene_id),
    FOREIGN KEY (shot_sequence_id, current_sequence_version_id)
      REFERENCES production_shot_sequence_versions(shot_sequence_id, shot_sequence_version_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE production_shot_sequence_versions (
    shot_sequence_version_id TEXT PRIMARY KEY NOT NULL,
    shot_sequence_id TEXT NOT NULL REFERENCES production_shot_sequences(shot_sequence_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_scene_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    parent_version_id TEXT REFERENCES production_shot_sequence_versions(shot_sequence_version_id),
    total_duration_frames INTEGER NOT NULL CHECK (total_duration_frames >= 1),
    frame_rate_numerator INTEGER NOT NULL CHECK (frame_rate_numerator >= 1),
    frame_rate_denominator INTEGER NOT NULL CHECK (frame_rate_denominator >= 1),
    readiness TEXT NOT NULL CHECK (readiness IN ('blocked', 'ready', 'stale', 'unknown')),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (shot_sequence_id, version),
    UNIQUE (shot_sequence_id, shot_sequence_version_id),
    UNIQUE (project_id, shot_sequence_version_id)
  );

  CREATE TABLE production_shot_sequence_items (
    sequence_item_id TEXT NOT NULL,
    shot_sequence_version_id TEXT NOT NULL
      REFERENCES production_shot_sequence_versions(shot_sequence_version_id),
    shot_plan_version_id TEXT NOT NULL
      REFERENCES production_shot_plan_versions(shot_plan_version_id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    production_code TEXT NOT NULL,
    target_duration_frames INTEGER NOT NULL CHECK (target_duration_frames >= 1),
    transition_in TEXT NOT NULL,
    transition_out TEXT NOT NULL,
    PRIMARY KEY (shot_sequence_version_id, sequence_item_id),
    UNIQUE (shot_sequence_version_id, ordinal),
    UNIQUE (shot_sequence_version_id, production_code)
  );

  CREATE TABLE production_shot_change_sets (
    shot_change_set_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target_kind TEXT NOT NULL CHECK (target_kind IN ('shot_plan', 'shot_sequence')),
    target_id TEXT NOT NULL,
    from_version_id TEXT,
    to_version_id TEXT NOT NULL UNIQUE,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_shot_change_fields (
    shot_change_set_id TEXT NOT NULL REFERENCES production_shot_change_sets(shot_change_set_id),
    field_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (shot_change_set_id, field_id),
    UNIQUE (shot_change_set_id, ordinal)
  );

  CREATE TABLE production_shot_impact_assessments (
    impact_assessment_id TEXT PRIMARY KEY NOT NULL,
    shot_change_set_id TEXT NOT NULL UNIQUE REFERENCES production_shot_change_sets(shot_change_set_id),
    rule_version TEXT NOT NULL CHECK (rule_version = 'nos.shot-contract.impact:v1'),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_shot_impact_items (
    impact_item_id TEXT PRIMARY KEY NOT NULL,
    impact_assessment_id TEXT NOT NULL REFERENCES production_shot_impact_assessments(impact_assessment_id),
    area TEXT NOT NULL CHECK (area IN (
      'animatic', 'audio', 'candidates', 'continuity', 'panels', 'prompts', 'sequence', 'timeline'
    )),
    severity TEXT NOT NULL CHECK (severity IN ('advisory', 'review')),
    requires_review INTEGER NOT NULL CHECK (requires_review IN (0, 1)),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    UNIQUE (impact_assessment_id, ordinal)
  );

  CREATE TABLE production_shot_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation TEXT NOT NULL CHECK (operation IN (
      'createShotPlan', 'createShotSequence', 'mergeShots', 'reorderShotSequence', 'splitShot'
    )),
    intent_fingerprint TEXT NOT NULL CHECK (length(intent_fingerprint) = 64),
    result_kind TEXT NOT NULL CHECK (result_kind IN ('plan', 'sequence', 'structure')),
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_shot_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target_kind TEXT NOT NULL CHECK (target_kind IN ('shot_plan', 'shot_sequence')),
    target_version_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
      'ShotMerged', 'ShotPlanCreated', 'ShotSequenceCreated', 'ShotSequenceReordered', 'ShotSplit'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE production_shot_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target_kind TEXT NOT NULL CHECK (target_kind IN ('shot_plan', 'shot_sequence')),
    target_version_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
      'ShotMerged', 'ShotPlanCreated', 'ShotSequenceCreated', 'ShotSequenceReordered', 'ShotSplit'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX production_shot_plan_versions_project_scene_idx
    ON production_shot_plan_versions(project_id, script_scene_id, created_at DESC);
  CREATE INDEX production_shot_sequence_versions_project_scene_idx
    ON production_shot_sequence_versions(project_id, script_scene_id, created_at DESC);
  CREATE INDEX production_shot_plan_anchor_refs_anchor_idx
    ON production_shot_plan_anchor_refs(anchor_kind, anchor_id);
  CREATE INDEX production_shot_outbox_unpublished_idx
    ON production_shot_outbox(published_at, occurred_at);
`;
