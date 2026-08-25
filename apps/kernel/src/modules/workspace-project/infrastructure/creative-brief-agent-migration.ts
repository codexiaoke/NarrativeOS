export const CREATIVE_BRIEF_AGENT_MIGRATION_SQL = `
  CREATE TABLE narrative_creative_brief_agent_runs (
    run_id TEXT PRIMARY KEY NOT NULL REFERENCES agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target_canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    base_classification_version_id TEXT REFERENCES narrative_classification_versions(narrative_classification_version_id),
    vocabulary_release_id TEXT NOT NULL REFERENCES creative_vocabulary_releases(vocabulary_release_id),
    UNIQUE (project_id, run_id)
  );

  CREATE INDEX narrative_creative_brief_agent_runs_project_idx
    ON narrative_creative_brief_agent_runs(project_id, run_id);

  CREATE TABLE narrative_creative_brief_candidates (
    candidate_id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL UNIQUE REFERENCES narrative_creative_brief_agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    target_canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    base_classification_version_id TEXT REFERENCES narrative_classification_versions(narrative_classification_version_id),
    content_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'adopted', 'rejected')),
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );

  CREATE INDEX narrative_creative_brief_candidates_project_created_idx
    ON narrative_creative_brief_candidates(project_id, created_at DESC);

  CREATE TABLE narrative_creative_brief_adoptions (
    adoption_id TEXT PRIMARY KEY NOT NULL,
    candidate_id TEXT NOT NULL UNIQUE REFERENCES narrative_creative_brief_candidates(candidate_id),
    run_id TEXT NOT NULL REFERENCES narrative_creative_brief_agent_runs(run_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_classification_version_id TEXT NOT NULL UNIQUE
      REFERENCES narrative_classification_versions(narrative_classification_version_id),
    idempotency_key TEXT NOT NULL UNIQUE,
    adopted_by TEXT NOT NULL CHECK (adopted_by = 'user'),
    adopted_at TEXT NOT NULL
  );

  CREATE TABLE narrative_creative_brief_review_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    candidate_id TEXT NOT NULL REFERENCES narrative_creative_brief_candidates(candidate_id),
    operation TEXT NOT NULL CHECK (operation IN ('adopt', 'reject')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_creative_brief_agent_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'CreativeBriefCandidateCreated',
      'CreativeBriefCandidateRejected',
      'CreativeBriefCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE narrative_creative_brief_agent_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'CreativeBriefCandidateCreated',
      'CreativeBriefCandidateRejected',
      'CreativeBriefCandidateAdopted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );
`;
