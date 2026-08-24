export const DEEPSEEK_PROVIDER_MIGRATION_SQL = `
  ALTER TABLE agent_runs ADD COLUMN provider_kind TEXT NOT NULL DEFAULT 'loopback_openai'
    CHECK (provider_kind IN ('loopback_openai', 'deepseek'));
  ALTER TABLE agent_runs ADD COLUMN credential_ref TEXT
    CHECK (credential_ref IS NULL OR length(credential_ref) BETWEEN 1 AND 160);
  ALTER TABLE agent_runs ADD COLUMN data_outbound_approved INTEGER NOT NULL DEFAULT 0
    CHECK (data_outbound_approved IN (0, 1));

  CREATE INDEX agent_runs_project_provider_created_idx
    ON agent_runs(project_id, provider_kind, created_at DESC);
`;
