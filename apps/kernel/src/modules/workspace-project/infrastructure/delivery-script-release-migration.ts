export const DELIVERY_SCRIPT_RELEASE_MIGRATION_SQL = `
  CREATE TABLE project_delivery_brief_releases (
    delivery_brief_release_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    release_sequence INTEGER NOT NULL CHECK (release_sequence >= 1),
    schema_version INTEGER NOT NULL CHECK (schema_version = 1),
    delivery_classification_version_id TEXT NOT NULL
      REFERENCES delivery_classification_versions(delivery_classification_version_id),
    lifecycle TEXT NOT NULL CHECK (lifecycle IN ('released', 'superseded', 'revoked')),
    currency TEXT NOT NULL CHECK (length(currency) = 3),
    maximum_cost_minor_units INTEGER CHECK (maximum_cost_minor_units >= 0),
    cloud_execution_requires_approval INTEGER NOT NULL
      CHECK (cloud_execution_requires_approval IN (0, 1)),
    width_pixels INTEGER NOT NULL CHECK (width_pixels BETWEEN 144 AND 8192),
    height_pixels INTEGER NOT NULL CHECK (height_pixels BETWEEN 144 AND 8192),
    frame_rate_numerator INTEGER NOT NULL CHECK (frame_rate_numerator BETWEEN 1 AND 1000000),
    frame_rate_denominator INTEGER NOT NULL CHECK (frame_rate_denominator BETWEEN 1 AND 100000),
    audio_sample_rate_hz INTEGER NOT NULL CHECK (audio_sample_rate_hz IN (44100, 48000, 96000)),
    container TEXT NOT NULL CHECK (container IN ('mov', 'mp4')),
    video_codec TEXT NOT NULL CHECK (video_codec IN ('h264', 'hevc', 'prores')),
    audio_codec TEXT NOT NULL CHECK (audio_codec IN ('aac', 'pcm')),
    color_space TEXT NOT NULL CHECK (color_space IN ('display-p3', 'rec709')),
    channel_layout TEXT NOT NULL CHECK (channel_layout IN ('mono', 'stereo')),
    manifest_hash TEXT NOT NULL CHECK (length(manifest_hash) = 64),
    change_summary TEXT NOT NULL CHECK (length(change_summary) BETWEEN 1 AND 1000),
    compatibility_declaration TEXT NOT NULL
      CHECK (length(compatibility_declaration) BETWEEN 1 AND 1000),
    provenance TEXT NOT NULL CHECK (provenance = 'user-approved'),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    approved_by TEXT NOT NULL CHECK (approved_by = 'user'),
    released_by TEXT NOT NULL CHECK (released_by = 'user'),
    created_at TEXT NOT NULL,
    approved_at TEXT NOT NULL,
    released_at TEXT NOT NULL,
    superseded_at TEXT,
    superseded_by_release_id TEXT REFERENCES project_delivery_brief_releases(delivery_brief_release_id),
    revoked_at TEXT,
    revoked_by TEXT CHECK (revoked_by IS NULL OR revoked_by = 'user'),
    revocation_reason TEXT CHECK (revocation_reason IS NULL OR length(revocation_reason) BETWEEN 1 AND 500),
    UNIQUE (project_id, release_sequence),
    UNIQUE (delivery_brief_release_id, project_id)
  );
  CREATE TABLE project_delivery_brief_bindings (
    project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
    current_delivery_brief_release_id TEXT,
    FOREIGN KEY (current_delivery_brief_release_id, project_id)
      REFERENCES project_delivery_brief_releases(delivery_brief_release_id, project_id)
  );
  INSERT INTO project_delivery_brief_bindings (project_id, current_delivery_brief_release_id)
    SELECT project_id, NULL FROM project_metadata;
  CREATE TABLE project_delivery_brief_policy_refs (
    delivery_brief_release_id TEXT NOT NULL
      REFERENCES project_delivery_brief_releases(delivery_brief_release_id),
    policy_decision_snapshot_id TEXT NOT NULL,
    PRIMARY KEY (delivery_brief_release_id, policy_decision_snapshot_id)
  );
  CREATE TABLE project_delivery_brief_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN ('publish', 'revoke')),
    intent_fingerprint TEXT NOT NULL,
    result_delivery_brief_release_id TEXT NOT NULL
      REFERENCES project_delivery_brief_releases(delivery_brief_release_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE project_delivery_brief_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    delivery_brief_release_id TEXT NOT NULL
      REFERENCES project_delivery_brief_releases(delivery_brief_release_id),
    event_type TEXT NOT NULL CHECK (event_type IN ('DeliveryBriefReleased', 'DeliveryBriefRevoked')),
    payload_json TEXT NOT NULL,
    occurred_at TEXT NOT NULL
  );
  CREATE TABLE project_delivery_brief_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    delivery_brief_release_id TEXT NOT NULL
      REFERENCES project_delivery_brief_releases(delivery_brief_release_id),
    event_type TEXT NOT NULL CHECK (event_type IN ('DeliveryBriefReleased', 'DeliveryBriefRevoked')),
    payload_json TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    published_at TEXT
  );

  CREATE TABLE narrative_script_releases (
    script_release_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    release_sequence INTEGER NOT NULL CHECK (release_sequence >= 1),
    schema_version INTEGER NOT NULL CHECK (schema_version = 1),
    lifecycle TEXT NOT NULL CHECK (lifecycle IN ('released', 'superseded', 'revoked')),
    delivery_brief_release_id TEXT NOT NULL,
    delivery_brief_release_sequence INTEGER NOT NULL CHECK (delivery_brief_release_sequence >= 1),
    narrative_classification_version_id TEXT NOT NULL
      REFERENCES narrative_classification_versions(narrative_classification_version_id),
    ontology_release_id TEXT NOT NULL REFERENCES narrative_ontology_releases(ontology_release_id),
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    branch_id TEXT NOT NULL REFERENCES narrative_story_branches(branch_id),
    reality_frame_id TEXT NOT NULL REFERENCES narrative_reality_frames(reality_frame_id),
    plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    structured_script_version_id TEXT NOT NULL
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    narrative_realization_id TEXT NOT NULL REFERENCES narrative_realizations(narrative_realization_id),
    manifest_hash TEXT NOT NULL CHECK (length(manifest_hash) = 64),
    change_summary TEXT NOT NULL CHECK (length(change_summary) BETWEEN 1 AND 1000),
    compatibility_declaration TEXT NOT NULL
      CHECK (length(compatibility_declaration) BETWEEN 1 AND 1000),
    provenance TEXT NOT NULL CHECK (provenance = 'user-approved'),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    approved_by TEXT NOT NULL CHECK (approved_by = 'user'),
    released_by TEXT NOT NULL CHECK (released_by = 'user'),
    created_at TEXT NOT NULL,
    approved_at TEXT NOT NULL,
    released_at TEXT NOT NULL,
    superseded_at TEXT,
    superseded_by_release_id TEXT REFERENCES narrative_script_releases(script_release_id),
    revoked_at TEXT,
    revoked_by TEXT CHECK (revoked_by IS NULL OR revoked_by = 'user'),
    revocation_reason TEXT CHECK (revocation_reason IS NULL OR length(revocation_reason) BETWEEN 1 AND 500),
    UNIQUE (narrative_project_id, release_sequence),
    UNIQUE (script_release_id, project_id)
  );
  CREATE TABLE narrative_script_release_bindings (
    narrative_project_id TEXT PRIMARY KEY NOT NULL REFERENCES narrative_projects(narrative_project_id),
    current_script_release_id TEXT REFERENCES narrative_script_releases(script_release_id)
  );
  INSERT INTO narrative_script_release_bindings (narrative_project_id, current_script_release_id)
    SELECT narrative_project_id, NULL FROM narrative_projects;
  CREATE TABLE narrative_script_release_members (
    script_release_id TEXT NOT NULL REFERENCES narrative_script_releases(script_release_id),
    member_kind TEXT NOT NULL CHECK (member_kind IN ('scene', 'beat', 'action', 'dialogue')),
    member_id TEXT NOT NULL,
    member_version INTEGER NOT NULL CHECK (member_version >= 1),
    PRIMARY KEY (script_release_id, member_kind, member_id)
  );
  CREATE TABLE narrative_script_release_policy_refs (
    script_release_id TEXT NOT NULL REFERENCES narrative_script_releases(script_release_id),
    policy_decision_snapshot_id TEXT NOT NULL,
    PRIMARY KEY (script_release_id, policy_decision_snapshot_id)
  );
  CREATE TABLE narrative_script_release_dependencies (
    version_dependency_id TEXT PRIMARY KEY NOT NULL,
    script_release_id TEXT NOT NULL REFERENCES narrative_script_releases(script_release_id),
    upstream_kind TEXT NOT NULL CHECK (upstream_kind IN (
      'delivery_brief', 'narrative_classification', 'ontology_release',
      'plot_plan', 'story_baseline', 'structured_script'
    )),
    upstream_id TEXT NOT NULL,
    upstream_version INTEGER NOT NULL CHECK (upstream_version >= 1),
    dependency_kind TEXT NOT NULL CHECK (dependency_kind IN (
      'audio', 'rights', 'semantic', 'structural', 'technical', 'timing'
    )),
    selector_scope TEXT NOT NULL CHECK (selector_scope IN ('fields', 'members', 'release')),
    compatibility_policy_version TEXT NOT NULL CHECK (
      compatibility_policy_version = 'nos.release.compatibility:v1'
    ),
    created_from TEXT NOT NULL CHECK (created_from IN ('release_compilation', 'user_binding')),
    created_at TEXT NOT NULL,
    UNIQUE (script_release_id, upstream_kind, upstream_id, dependency_kind)
  );
  CREATE TABLE narrative_script_release_dependency_fields (
    version_dependency_id TEXT NOT NULL
      REFERENCES narrative_script_release_dependencies(version_dependency_id),
    field_path TEXT NOT NULL,
    PRIMARY KEY (version_dependency_id, field_path)
  );
  CREATE TABLE narrative_script_release_dependency_members (
    version_dependency_id TEXT NOT NULL
      REFERENCES narrative_script_release_dependencies(version_dependency_id),
    member_id TEXT NOT NULL,
    PRIMARY KEY (version_dependency_id, member_id)
  );
  CREATE TABLE narrative_script_release_change_sets (
    script_release_change_set_id TEXT PRIMARY KEY NOT NULL,
    from_script_release_id TEXT REFERENCES narrative_script_releases(script_release_id),
    to_script_release_id TEXT NOT NULL UNIQUE REFERENCES narrative_script_releases(script_release_id),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    actor TEXT NOT NULL CHECK (actor = 'user'),
    created_at TEXT NOT NULL
  );
  CREATE TABLE narrative_script_release_change_items (
    change_item_id TEXT PRIMARY KEY NOT NULL,
    script_release_change_set_id TEXT NOT NULL
      REFERENCES narrative_script_release_change_sets(script_release_change_set_id),
    member_kind TEXT NOT NULL CHECK (member_kind IN ('script', 'scene', 'beat', 'action', 'dialogue')),
    member_id TEXT NOT NULL,
    change_type TEXT NOT NULL CHECK (change_type IN ('added', 'modified', 'removed'))
  );
  CREATE TABLE narrative_script_release_change_item_fields (
    change_item_id TEXT NOT NULL REFERENCES narrative_script_release_change_items(change_item_id),
    field_path TEXT NOT NULL,
    PRIMARY KEY (change_item_id, field_path)
  );
  CREATE TABLE narrative_script_release_change_item_kinds (
    change_item_id TEXT NOT NULL REFERENCES narrative_script_release_change_items(change_item_id),
    dependency_kind TEXT NOT NULL CHECK (dependency_kind IN (
      'audio', 'rights', 'semantic', 'structural', 'technical', 'timing'
    )),
    PRIMARY KEY (change_item_id, dependency_kind)
  );
  CREATE TABLE narrative_script_release_impact_assessments (
    impact_assessment_id TEXT PRIMARY KEY NOT NULL,
    script_release_id TEXT NOT NULL REFERENCES narrative_script_releases(script_release_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    locked_delivery_brief_release_id TEXT NOT NULL,
    candidate_delivery_brief_release_id TEXT NOT NULL,
    overall_result TEXT NOT NULL CHECK (overall_result IN (
      'unaffected', 'compatible', 'review_required', 'regeneration_required', 'blocked'
    )),
    freshness TEXT NOT NULL CHECK (freshness IN ('current', 'stale', 'blocked', 'unknown')),
    rule_version TEXT NOT NULL CHECK (rule_version = 'nos.release.compatibility:v1'),
    assessed_by TEXT NOT NULL CHECK (assessed_by = 'user'),
    assessed_at TEXT NOT NULL
  );
  CREATE TABLE narrative_script_release_impact_items (
    impact_item_id TEXT PRIMARY KEY NOT NULL,
    impact_assessment_id TEXT NOT NULL
      REFERENCES narrative_script_release_impact_assessments(impact_assessment_id),
    dependency_kind TEXT NOT NULL CHECK (dependency_kind IN (
      'audio', 'rights', 'semantic', 'structural', 'technical', 'timing'
    )),
    field_path TEXT NOT NULL,
    result TEXT NOT NULL CHECK (result IN (
      'unaffected', 'compatible', 'review_required', 'regeneration_required', 'blocked'
    )),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500)
  );
  CREATE TABLE narrative_script_release_impact_evidence (
    impact_assessment_id TEXT NOT NULL
      REFERENCES narrative_script_release_impact_assessments(impact_assessment_id),
    version_dependency_id TEXT NOT NULL
      REFERENCES narrative_script_release_dependencies(version_dependency_id),
    PRIMARY KEY (impact_assessment_id, version_dependency_id)
  );
  CREATE TABLE narrative_script_release_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN ('publish', 'revoke', 'assess')),
    intent_fingerprint TEXT NOT NULL,
    result_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE narrative_script_release_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_release_id TEXT NOT NULL REFERENCES narrative_script_releases(script_release_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'ScriptReleased', 'ScriptReleaseRevoked', 'ScriptReleaseImpactAssessed'
    )),
    payload_json TEXT NOT NULL,
    occurred_at TEXT NOT NULL
  );
  CREATE TABLE narrative_script_release_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    script_release_id TEXT NOT NULL REFERENCES narrative_script_releases(script_release_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'ScriptReleased', 'ScriptReleaseRevoked', 'ScriptReleaseImpactAssessed'
    )),
    payload_json TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX project_delivery_brief_release_project_idx
    ON project_delivery_brief_releases(project_id, release_sequence DESC);
  CREATE INDEX project_delivery_brief_outbox_unpublished_idx
    ON project_delivery_brief_outbox(published_at, occurred_at);
  CREATE INDEX narrative_script_release_project_idx
    ON narrative_script_releases(project_id, release_sequence DESC);
  CREATE INDEX narrative_script_release_dependency_upstream_idx
    ON narrative_script_release_dependencies(upstream_kind, upstream_id);
  CREATE INDEX narrative_script_release_impact_script_idx
    ON narrative_script_release_impact_assessments(script_release_id, assessed_at DESC);
  CREATE INDEX narrative_script_release_outbox_unpublished_idx
    ON narrative_script_release_outbox(published_at, occurred_at);
`;
