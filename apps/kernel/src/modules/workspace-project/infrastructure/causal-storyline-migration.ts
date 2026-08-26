export const CAUSAL_STORYLINE_MIGRATION_SQL = `
  ALTER TABLE story_event_versions ADD COLUMN objective TEXT;
  ALTER TABLE story_event_versions ADD COLUMN trigger TEXT;
  ALTER TABLE story_event_versions ADD COLUMN action TEXT;
  ALTER TABLE story_event_versions ADD COLUMN turn TEXT;
  ALTER TABLE story_event_versions ADD COLUMN outcome TEXT;

  CREATE TABLE story_event_version_evidence (
    evidence_id TEXT PRIMARY KEY NOT NULL,
    story_event_version_id TEXT NOT NULL
      REFERENCES story_event_versions(story_event_version_id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    kind TEXT NOT NULL CHECK (kind = 'author_decision'),
    note TEXT NOT NULL,
    UNIQUE (story_event_version_id, ordinal)
  );

  CREATE TABLE story_event_state_deltas (
    delta_id TEXT PRIMARY KEY NOT NULL,
    story_event_version_id TEXT NOT NULL
      REFERENCES story_event_versions(story_event_version_id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    kind TEXT NOT NULL CHECK (kind IN ('assert_fact', 'end_fact')),
    assertion_id TEXT NOT NULL REFERENCES story_assertions(assertion_id),
    end_world_ordinal INTEGER,
    CHECK (
      (kind = 'assert_fact' AND end_world_ordinal IS NULL)
      OR (kind = 'end_fact' AND end_world_ordinal IS NOT NULL AND end_world_ordinal >= 0)
    ),
    UNIQUE (story_event_version_id, ordinal)
  );

  CREATE INDEX story_event_state_deltas_event_idx
    ON story_event_state_deltas(story_event_version_id, ordinal);

  CREATE TABLE narrative_storyline_changeset_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    intent_fingerprint TEXT NOT NULL,
    result_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    changed_record_ids_json TEXT NOT NULL CHECK (json_valid(changed_record_ids_json)),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_storyline_changeset_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    fact_change_set_id TEXT NOT NULL REFERENCES narrative_fact_change_sets(fact_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type = 'StorylineChangeSetApplied'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );

  CREATE TABLE narrative_storyline_changeset_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    fact_change_set_id TEXT NOT NULL REFERENCES narrative_fact_change_sets(fact_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type = 'StorylineChangeSetApplied'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );

  CREATE INDEX narrative_storyline_changeset_outbox_unpublished_idx
    ON narrative_storyline_changeset_outbox(published_at, occurred_at);
`;
