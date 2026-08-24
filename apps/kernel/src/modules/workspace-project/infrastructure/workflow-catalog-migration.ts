export const WORKFLOW_CATALOG_MIGRATION_SQL = `
  CREATE TABLE execution_workflow_import_candidates (
    candidate_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    author_workflow_artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
    api_workflow_artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
    status TEXT NOT NULL CHECK (status IN ('blocked', 'imported', 'validated')),
    created_at TEXT NOT NULL,
    snapshot_json TEXT NOT NULL
  );

  CREATE INDEX execution_workflow_candidates_project_created_idx
    ON execution_workflow_import_candidates(project_id, created_at DESC);

  CREATE TABLE execution_workflow_validation_reports (
    validation_report_id TEXT PRIMARY KEY NOT NULL,
    candidate_id TEXT NOT NULL REFERENCES execution_workflow_import_candidates(candidate_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    status TEXT NOT NULL CHECK (status IN ('blocked', 'passed')),
    runtime_status TEXT NOT NULL CHECK (runtime_status IN ('compatible', 'incompatible', 'unavailable')),
    created_at TEXT NOT NULL,
    snapshot_json TEXT NOT NULL
  );

  CREATE INDEX execution_workflow_validation_candidate_created_idx
    ON execution_workflow_validation_reports(candidate_id, created_at DESC);

  CREATE TABLE execution_workflow_dependency_reviews (
    review_id TEXT PRIMARY KEY NOT NULL,
    candidate_id TEXT NOT NULL REFERENCES execution_workflow_import_candidates(candidate_id),
    dependency_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
    created_at TEXT NOT NULL,
    snapshot_json TEXT NOT NULL
  );

  CREATE INDEX execution_workflow_review_candidate_dependency_idx
    ON execution_workflow_dependency_reviews(candidate_id, dependency_id, created_at DESC);

  CREATE TABLE execution_workflow_profiles (
    profile_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE execution_workflow_profile_versions (
    profile_version_id TEXT PRIMARY KEY NOT NULL,
    profile_id TEXT NOT NULL REFERENCES execution_workflow_profiles(profile_id),
    candidate_id TEXT NOT NULL UNIQUE REFERENCES execution_workflow_import_candidates(candidate_id),
    validation_report_id TEXT NOT NULL REFERENCES execution_workflow_validation_reports(validation_report_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    status TEXT NOT NULL CHECK (status IN ('published', 'revoked')),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    published_at TEXT NOT NULL,
    revoked_at TEXT,
    snapshot_json TEXT NOT NULL,
    UNIQUE (profile_id, version),
    CHECK (
      (status = 'published' AND revoked_at IS NULL)
      OR (status = 'revoked' AND revoked_at IS NOT NULL)
    )
  );

  CREATE INDEX execution_workflow_profile_project_status_idx
    ON execution_workflow_profile_versions(project_id, status, published_at DESC);

  CREATE TABLE execution_workflow_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation TEXT NOT NULL CHECK (operation IN ('import', 'publish', 'review', 'revoke', 'validate')),
    intent_fingerprint TEXT NOT NULL,
    result_kind TEXT NOT NULL CHECK (result_kind IN ('candidate', 'profile', 'review', 'validation')),
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE execution_workflow_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    aggregate_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
      'WorkflowDependencyReviewed', 'WorkflowImportCandidateCreated',
      'WorkflowProfilePublished', 'WorkflowProfileRevoked', 'WorkflowValidationCompleted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE execution_workflow_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    aggregate_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
      'WorkflowDependencyReviewed', 'WorkflowImportCandidateCreated',
      'WorkflowProfilePublished', 'WorkflowProfileRevoked', 'WorkflowValidationCompleted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX execution_workflow_outbox_unpublished_idx
    ON execution_workflow_outbox(published_at, occurred_at);
`;
