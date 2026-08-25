export const CREATIVE_BRIEF_RESEARCH_MIGRATION_SQL = `
  CREATE TABLE durable_operations (
    operation_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation_type TEXT NOT NULL CHECK (length(operation_type) BETWEEN 1 AND 120),
    owner_context TEXT NOT NULL CHECK (length(owner_context) BETWEEN 1 AND 80),
    intent_ref TEXT NOT NULL CHECK (length(intent_ref) BETWEEN 1 AND 200),
    input_snapshot_json TEXT NOT NULL,
    input_hash TEXT NOT NULL CHECK (length(input_hash) = 64),
    status TEXT NOT NULL CHECK (status IN (
      'queued', 'leased', 'succeeded', 'failed', 'needs_attention', 'cancelled'
    )),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
    max_attempts INTEGER NOT NULL CHECK (max_attempts BETWEEN 1 AND 10),
    next_attempt_at TEXT NOT NULL,
    lease_token TEXT,
    lease_expires_at TEXT,
    error_code TEXT CHECK (error_code IS NULL OR length(error_code) BETWEEN 1 AND 80),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (project_id, operation_type, intent_ref),
    CHECK (
      (status = 'leased' AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
      OR (status != 'leased' AND lease_token IS NULL AND lease_expires_at IS NULL)
    )
  );

  CREATE INDEX durable_operations_claim_idx
    ON durable_operations(project_id, status, next_attempt_at, created_at, operation_id);

  CREATE TABLE durable_operation_attempts (
    attempt_id TEXT PRIMARY KEY NOT NULL,
    operation_id TEXT NOT NULL REFERENCES durable_operations(operation_id),
    attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 10),
    fencing_token TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'interrupted')),
    started_at TEXT NOT NULL,
    completed_at TEXT,
    error_code TEXT CHECK (error_code IS NULL OR length(error_code) BETWEEN 1 AND 80),
    UNIQUE (operation_id, attempt_number),
    UNIQUE (operation_id, fencing_token)
  );

  CREATE TABLE narrative_creative_research_dossiers (
    dossier_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    candidate_id TEXT NOT NULL UNIQUE REFERENCES narrative_creative_brief_candidates(candidate_id),
    provider_id TEXT NOT NULL CHECK (provider_id = 'bing_web'),
    created_at TEXT NOT NULL,
    UNIQUE (project_id, dossier_id)
  );

  CREATE TABLE narrative_creative_research_tasks (
    task_id TEXT PRIMARY KEY NOT NULL,
    dossier_id TEXT NOT NULL REFERENCES narrative_creative_research_dossiers(dossier_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    candidate_id TEXT NOT NULL REFERENCES narrative_creative_brief_candidates(candidate_id),
    operation_id TEXT NOT NULL UNIQUE REFERENCES durable_operations(operation_id),
    question TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 500),
    purpose TEXT NOT NULL CHECK (length(purpose) BETWEEN 1 AND 500),
    query_language TEXT NOT NULL CHECK (query_language IN ('en', 'ja', 'ko', 'zh')),
    created_at TEXT NOT NULL,
    UNIQUE (candidate_id, question)
  );

  CREATE INDEX narrative_creative_research_tasks_dossier_idx
    ON narrative_creative_research_tasks(dossier_id, created_at, task_id);

  CREATE TABLE narrative_creative_research_sources (
    source_id TEXT PRIMARY KEY NOT NULL,
    task_id TEXT NOT NULL REFERENCES narrative_creative_research_tasks(task_id),
    provider_id TEXT NOT NULL CHECK (provider_id = 'bing_web'),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
    canonical_url TEXT NOT NULL CHECK (length(canonical_url) BETWEEN 1 AND 1000),
    excerpt TEXT NOT NULL CHECK (length(excerpt) BETWEEN 1 AND 1500),
    language TEXT NOT NULL CHECK (language IN ('en', 'ja', 'ko', 'zh')),
    retrieved_at TEXT NOT NULL,
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    UNIQUE (task_id, canonical_url)
  );

  CREATE INDEX narrative_creative_research_sources_task_idx
    ON narrative_creative_research_sources(task_id, retrieved_at, source_id);

  CREATE TABLE narrative_creative_research_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'CreativeResearchDossierCreated',
      'CreativeResearchTaskSucceeded',
      'CreativeResearchTaskNeedsAttention'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE narrative_creative_research_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'CreativeResearchDossierCreated',
      'CreativeResearchTaskSucceeded',
      'CreativeResearchTaskNeedsAttention'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );
`;
