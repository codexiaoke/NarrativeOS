export const DIRECTING_PLANS_MIGRATION_SQL = `
  CREATE TABLE production_directing_plan_identities (
    plan_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    plan_kind TEXT NOT NULL CHECK (plan_kind IN (
      'directing_profile', 'scene_dramatic_analysis', 'staging_plan', 'coverage_plan'
    )),
    script_scene_id TEXT,
    current_version_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    CHECK (
      (plan_kind = 'directing_profile' AND script_scene_id IS NULL)
      OR (plan_kind != 'directing_profile' AND script_scene_id IS NOT NULL)
    ),
    UNIQUE (project_id, plan_kind, script_scene_id),
    FOREIGN KEY (plan_id, current_version_id)
      REFERENCES production_directing_plan_versions(plan_id, version_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE UNIQUE INDEX production_directing_profile_project_idx
    ON production_directing_plan_identities(project_id)
    WHERE plan_kind = 'directing_profile';

  CREATE TABLE production_directing_plan_versions (
    version_id TEXT PRIMARY KEY NOT NULL,
    plan_id TEXT NOT NULL REFERENCES production_directing_plan_identities(plan_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    plan_kind TEXT NOT NULL CHECK (plan_kind IN (
      'directing_profile', 'scene_dramatic_analysis', 'staging_plan', 'coverage_plan'
    )),
    version INTEGER NOT NULL CHECK (version >= 1),
    parent_version_id TEXT REFERENCES production_directing_plan_versions(version_id),
    script_scene_id TEXT,
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    snapshot_json TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (plan_id, version),
    UNIQUE (plan_id, version_id),
    UNIQUE (project_id, version_id)
  );

  CREATE TABLE production_directing_plan_dependencies (
    version_id TEXT NOT NULL REFERENCES production_directing_plan_versions(version_id),
    dependency_kind TEXT NOT NULL,
    dependency_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (version_id, dependency_kind, dependency_id),
    UNIQUE (version_id, ordinal)
  );

  CREATE TABLE production_directing_plan_anchor_refs (
    version_id TEXT NOT NULL REFERENCES production_directing_plan_versions(version_id),
    anchor_kind TEXT NOT NULL,
    anchor_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (version_id, anchor_kind, anchor_id),
    UNIQUE (version_id, ordinal)
  );

  CREATE TABLE production_directing_plan_change_sets (
    directing_plan_change_set_id TEXT PRIMARY KEY NOT NULL,
    plan_id TEXT NOT NULL REFERENCES production_directing_plan_identities(plan_id),
    plan_kind TEXT NOT NULL,
    from_version_id TEXT REFERENCES production_directing_plan_versions(version_id),
    to_version_id TEXT NOT NULL UNIQUE REFERENCES production_directing_plan_versions(version_id),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_directing_plan_change_fields (
    directing_plan_change_set_id TEXT NOT NULL
      REFERENCES production_directing_plan_change_sets(directing_plan_change_set_id),
    field_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (directing_plan_change_set_id, field_id),
    UNIQUE (directing_plan_change_set_id, ordinal)
  );

  CREATE TABLE production_directing_plan_impact_assessments (
    impact_assessment_id TEXT PRIMARY KEY NOT NULL,
    directing_plan_change_set_id TEXT NOT NULL UNIQUE
      REFERENCES production_directing_plan_change_sets(directing_plan_change_set_id),
    rule_version TEXT NOT NULL CHECK (rule_version = 'nos.directing-plan.impact:v1'),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_directing_plan_impact_items (
    impact_item_id TEXT PRIMARY KEY NOT NULL,
    impact_assessment_id TEXT NOT NULL
      REFERENCES production_directing_plan_impact_assessments(impact_assessment_id),
    area TEXT NOT NULL CHECK (area IN (
      'coverage', 'dramatic-analysis', 'prompts', 'rule-evaluation', 'shot-plans', 'staging'
    )),
    severity TEXT NOT NULL CHECK (severity IN ('advisory', 'review')),
    requires_review INTEGER NOT NULL CHECK (requires_review IN (0, 1)),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    UNIQUE (impact_assessment_id, ordinal)
  );

  CREATE TABLE production_directing_plan_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation TEXT NOT NULL CHECK (operation IN (
      'createCoveragePlan', 'createDirectingProfile',
      'createSceneDramaticAnalysis', 'createStagingPlan'
    )),
    intent_fingerprint TEXT NOT NULL CHECK (length(intent_fingerprint) = 64),
    result_version_id TEXT NOT NULL UNIQUE
      REFERENCES production_directing_plan_versions(version_id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_directing_plan_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    version_id TEXT NOT NULL REFERENCES production_directing_plan_versions(version_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'CoveragePlanCreated', 'DirectingProfileCreated',
      'SceneDramaticAnalysisCreated', 'StagingPlanCreated'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE production_directing_plan_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    version_id TEXT NOT NULL REFERENCES production_directing_plan_versions(version_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'CoveragePlanCreated', 'DirectingProfileCreated',
      'SceneDramaticAnalysisCreated', 'StagingPlanCreated'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX production_directing_plan_versions_project_kind_idx
    ON production_directing_plan_versions(project_id, plan_kind, created_at DESC);
  CREATE INDEX production_directing_plan_anchor_refs_anchor_idx
    ON production_directing_plan_anchor_refs(anchor_kind, anchor_id);
  CREATE INDEX production_directing_plan_outbox_unpublished_idx
    ON production_directing_plan_outbox(published_at, occurred_at);
`;
