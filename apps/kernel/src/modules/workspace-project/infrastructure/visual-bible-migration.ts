export const VISUAL_BIBLE_MIGRATION_SQL = `
  CREATE TABLE production_visual_bibles (
    visual_bible_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL UNIQUE REFERENCES project_metadata(project_id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_visual_style_bibles (
    visual_style_bible_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL UNIQUE REFERENCES project_metadata(project_id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_visual_style_bible_versions (
    visual_style_bible_version_id TEXT PRIMARY KEY NOT NULL,
    visual_style_bible_id TEXT NOT NULL REFERENCES production_visual_style_bibles(visual_style_bible_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (visual_style_bible_id, version)
  );

  CREATE TABLE production_visual_looks (
    visual_look_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    story_entity_id TEXT NOT NULL,
    subject_kind TEXT NOT NULL CHECK (subject_kind IN ('character', 'location', 'prop')),
    created_at TEXT NOT NULL,
    UNIQUE (project_id, visual_look_id)
  );

  CREATE TABLE production_visual_look_versions (
    visual_look_version_id TEXT PRIMARY KEY NOT NULL,
    visual_look_id TEXT NOT NULL REFERENCES production_visual_looks(visual_look_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (visual_look_id, version)
  );

  CREATE TABLE production_visual_continuity_groups (
    continuity_group_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    story_entity_id TEXT NOT NULL,
    subject_kind TEXT NOT NULL CHECK (subject_kind IN ('character', 'location', 'prop')),
    created_at TEXT NOT NULL,
    UNIQUE (project_id, continuity_group_id)
  );

  CREATE TABLE production_visual_continuity_group_versions (
    continuity_group_version_id TEXT PRIMARY KEY NOT NULL,
    continuity_group_id TEXT NOT NULL REFERENCES production_visual_continuity_groups(continuity_group_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (continuity_group_id, version)
  );

  CREATE TABLE production_visual_look_bindings (
    look_binding_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    story_entity_id TEXT NOT NULL,
    subject_kind TEXT NOT NULL CHECK (subject_kind IN ('character', 'location', 'prop')),
    created_at TEXT NOT NULL,
    UNIQUE (project_id, look_binding_id)
  );

  CREATE TABLE production_visual_look_binding_versions (
    look_binding_version_id TEXT PRIMARY KEY NOT NULL,
    look_binding_id TEXT NOT NULL REFERENCES production_visual_look_bindings(look_binding_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (look_binding_id, version)
  );

  CREATE TABLE production_visual_bible_versions (
    visual_bible_version_id TEXT PRIMARY KEY NOT NULL,
    visual_bible_id TEXT NOT NULL REFERENCES production_visual_bibles(visual_bible_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    delivery_brief_release_id TEXT NOT NULL,
    script_release_id TEXT NOT NULL,
    visual_classification_version_id TEXT NOT NULL,
    style_bible_version_id TEXT NOT NULL REFERENCES production_visual_style_bible_versions(visual_style_bible_version_id),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (visual_bible_id, version),
    UNIQUE (visual_bible_id, visual_bible_version_id),
    UNIQUE (project_id, visual_bible_version_id)
  );

  CREATE TABLE production_visual_bible_members (
    visual_bible_version_id TEXT NOT NULL REFERENCES production_visual_bible_versions(visual_bible_version_id),
    member_kind TEXT NOT NULL CHECK (member_kind IN ('continuity_group', 'look', 'look_binding', 'style_bible')),
    member_id TEXT NOT NULL,
    member_version_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (visual_bible_version_id, member_kind, member_id),
    UNIQUE (visual_bible_version_id, member_kind, ordinal)
  );

  CREATE TABLE production_visual_bible_bindings (
    visual_bible_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL UNIQUE,
    current_visual_bible_version_id TEXT NOT NULL UNIQUE,
    FOREIGN KEY (visual_bible_id, current_visual_bible_version_id)
      REFERENCES production_visual_bible_versions(visual_bible_id, visual_bible_version_id),
    FOREIGN KEY (project_id, current_visual_bible_version_id)
      REFERENCES production_visual_bible_versions(project_id, visual_bible_version_id)
  );

  CREATE TABLE production_visual_bible_change_sets (
    visual_bible_change_set_id TEXT PRIMARY KEY NOT NULL,
    from_visual_bible_version_id TEXT REFERENCES production_visual_bible_versions(visual_bible_version_id),
    to_visual_bible_version_id TEXT NOT NULL UNIQUE REFERENCES production_visual_bible_versions(visual_bible_version_id),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_visual_bible_change_items (
    visual_bible_change_set_id TEXT NOT NULL REFERENCES production_visual_bible_change_sets(visual_bible_change_set_id),
    member_kind TEXT NOT NULL CHECK (member_kind IN ('continuity_group', 'look', 'look_binding', 'style_bible')),
    member_id TEXT NOT NULL,
    change_type TEXT NOT NULL CHECK (change_type IN ('added', 'modified', 'removed')),
    from_version_id TEXT,
    to_version_id TEXT,
    PRIMARY KEY (visual_bible_change_set_id, member_kind, member_id)
  );

  CREATE TABLE production_visual_bible_impact_assessments (
    impact_assessment_id TEXT PRIMARY KEY NOT NULL,
    visual_bible_change_set_id TEXT NOT NULL UNIQUE REFERENCES production_visual_bible_change_sets(visual_bible_change_set_id),
    rule_version TEXT NOT NULL CHECK (rule_version = 'nos.visual-bible.impact:v1'),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_visual_bible_impact_items (
    impact_assessment_id TEXT NOT NULL REFERENCES production_visual_bible_impact_assessments(impact_assessment_id),
    area TEXT NOT NULL CHECK (area IN ('assets', 'continuity', 'prompts', 'quality-control', 'storyboard', 'workflows')),
    severity TEXT NOT NULL CHECK (severity IN ('advisory', 'review')),
    requires_review INTEGER NOT NULL CHECK (requires_review IN (0, 1)),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    member_ids_json TEXT NOT NULL,
    PRIMARY KEY (impact_assessment_id, area)
  );

  CREATE TABLE production_visual_bible_releases (
    visual_bible_release_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    release_sequence INTEGER NOT NULL CHECK (release_sequence >= 1),
    visual_bible_version_id TEXT NOT NULL REFERENCES production_visual_bible_versions(visual_bible_version_id),
    manifest_hash TEXT NOT NULL CHECK (length(manifest_hash) = 64),
    manifest_json TEXT NOT NULL,
    lifecycle TEXT NOT NULL CHECK (lifecycle IN ('released', 'revoked', 'superseded')),
    released_at TEXT NOT NULL,
    superseded_at TEXT,
    superseded_by_release_id TEXT REFERENCES production_visual_bible_releases(visual_bible_release_id),
    revoked_at TEXT,
    revoked_by TEXT CHECK (revoked_by IS NULL OR revoked_by = 'user'),
    revocation_reason TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, release_sequence)
  );

  CREATE TABLE production_visual_bible_release_bindings (
    project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
    current_visual_bible_release_id TEXT NOT NULL UNIQUE REFERENCES production_visual_bible_releases(visual_bible_release_id)
  );

  CREATE TABLE production_visual_bible_release_dependencies (
    dependency_id TEXT PRIMARY KEY NOT NULL,
    visual_bible_release_id TEXT NOT NULL REFERENCES production_visual_bible_releases(visual_bible_release_id),
    dependency_kind TEXT NOT NULL CHECK (dependency_kind IN (
      'delivery_brief', 'script_release', 'visual_classification', 'visual_bible',
      'style_bible', 'visual_look', 'continuity_group', 'look_binding'
    )),
    reference_id TEXT NOT NULL,
    reference_version INTEGER,
    created_at TEXT NOT NULL,
    UNIQUE (visual_bible_release_id, dependency_kind, reference_id)
  );

  CREATE TABLE production_visual_bible_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation TEXT NOT NULL CHECK (operation IN ('save', 'publish', 'revoke')),
    intent_fingerprint TEXT NOT NULL,
    result_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_visual_bible_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN ('VisualBibleVersionSaved', 'VisualBibleReleased', 'VisualBibleReleaseRevoked')),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE production_visual_bible_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN ('VisualBibleVersionSaved', 'VisualBibleReleased', 'VisualBibleReleaseRevoked')),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX production_visual_bible_versions_created_idx
    ON production_visual_bible_versions(project_id, created_at DESC);
  CREATE INDEX production_visual_bible_releases_created_idx
    ON production_visual_bible_releases(project_id, release_sequence DESC);
  CREATE INDEX production_visual_bible_outbox_unpublished_idx
    ON production_visual_bible_outbox(published_at, occurred_at);
`;
