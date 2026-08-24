export const STORY_FINALIZATION_MIGRATION_SQL = `
  CREATE TABLE narrative_story_finalizations (
    project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
    current_validation_report_version_id TEXT,
    current_script_handoff_version_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE narrative_story_validation_report_versions (
    validation_report_version_id TEXT PRIMARY KEY NOT NULL,
    validation_report_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    target_canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    ontology_release_id TEXT NOT NULL,
    story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    status TEXT NOT NULL CHECK (status IN ('blocked', 'passing')),
    findings_json TEXT NOT NULL CHECK (json_valid(findings_json)),
    reason TEXT NOT NULL,
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    created_at TEXT NOT NULL,
    UNIQUE (validation_report_id, version)
  );
  CREATE INDEX narrative_story_validation_reports_project_idx
    ON narrative_story_validation_report_versions(project_id, created_at DESC);

  CREATE TABLE narrative_script_handoff_versions (
    script_handoff_version_id TEXT PRIMARY KEY NOT NULL,
    script_handoff_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    validation_report_version_id TEXT NOT NULL
      REFERENCES narrative_story_validation_report_versions(validation_report_version_id),
    target_canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    ontology_release_id TEXT NOT NULL,
    story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    status TEXT NOT NULL CHECK (status = 'ready'),
    reason TEXT NOT NULL,
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    created_at TEXT NOT NULL,
    UNIQUE (script_handoff_id, version)
  );
  CREATE INDEX narrative_script_handoffs_project_idx
    ON narrative_script_handoff_versions(project_id, created_at DESC);

  CREATE TABLE narrative_story_finalization_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation TEXT NOT NULL CHECK (operation IN ('run_validation', 'create_handoff')),
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    result_version_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_story_finalization_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryValidationReportPublished', 'ScriptHandoffCreated'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );

  CREATE TABLE narrative_story_finalization_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryValidationReportPublished', 'ScriptHandoffCreated'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );
  CREATE INDEX narrative_story_finalization_outbox_idx
    ON narrative_story_finalization_outbox(published_at, occurred_at);
`;
