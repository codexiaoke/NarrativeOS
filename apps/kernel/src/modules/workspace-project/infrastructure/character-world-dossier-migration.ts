export const CHARACTER_WORLD_DOSSIER_MIGRATION_SQL = `
  ALTER TABLE story_entity_versions
    ADD COLUMN narrative_profile_json TEXT
    CHECK (narrative_profile_json IS NULL OR json_valid(narrative_profile_json));

  CREATE TABLE narrative_world_changeset_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    intent_fingerprint TEXT NOT NULL,
    result_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    changed_record_ids_json TEXT NOT NULL CHECK (json_valid(changed_record_ids_json)),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_world_changeset_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    fact_change_set_id TEXT NOT NULL REFERENCES narrative_fact_change_sets(fact_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type = 'WorldChangeSetApplied'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );

  CREATE TABLE narrative_world_changeset_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    fact_change_set_id TEXT NOT NULL REFERENCES narrative_fact_change_sets(fact_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type = 'WorldChangeSetApplied'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );

  CREATE INDEX narrative_world_changeset_outbox_unpublished_idx
    ON narrative_world_changeset_outbox(published_at, occurred_at);
`;
