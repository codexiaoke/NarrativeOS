export const TEMPORAL_NARRATIVE_GRAPH_MIGRATION_SQL = `
  ALTER TABLE story_baselines ADD COLUMN main_reality_frame_id TEXT;
  UPDATE story_baselines SET main_reality_frame_id = story_baseline_id
  WHERE main_reality_frame_id IS NULL;

  CREATE TABLE narrative_story_branches (
    branch_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    parent_branch_id TEXT REFERENCES narrative_story_branches(branch_id),
    label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
    created_at TEXT NOT NULL,
    UNIQUE (narrative_project_id, canon_scope_id, branch_id)
  );

  CREATE TABLE narrative_reality_frames (
    reality_frame_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    parent_reality_frame_id TEXT REFERENCES narrative_reality_frames(reality_frame_id),
    kind TEXT NOT NULL CHECK (kind IN ('main', 'dream', 'hallucination', 'hypothetical')),
    label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
    created_at TEXT NOT NULL,
    UNIQUE (narrative_project_id, canon_scope_id, reality_frame_id)
  );

  CREATE TABLE narrative_fact_change_sets (
    fact_change_set_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    from_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    to_story_baseline_id TEXT NOT NULL UNIQUE REFERENCES story_baselines(story_baseline_id),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    actor TEXT NOT NULL CHECK (actor = 'user'),
    created_at TEXT NOT NULL
  );

  CREATE TABLE story_graph_baselines (
    story_baseline_id TEXT PRIMARY KEY NOT NULL REFERENCES story_baselines(story_baseline_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    parent_story_baseline_id TEXT REFERENCES story_baselines(story_baseline_id),
    fact_change_set_id TEXT UNIQUE REFERENCES narrative_fact_change_sets(fact_change_set_id),
    main_branch_id TEXT NOT NULL REFERENCES narrative_story_branches(branch_id),
    main_reality_frame_id TEXT NOT NULL REFERENCES narrative_reality_frames(reality_frame_id),
    ontology_release_id TEXT NOT NULL REFERENCES narrative_ontology_releases(ontology_release_id),
    UNIQUE (narrative_project_id, story_baseline_id)
  );

  CREATE TABLE story_entities (
    story_entity_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    entity_type_id TEXT NOT NULL,
    ontology_release_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (narrative_project_id, canon_scope_id, story_entity_id),
    FOREIGN KEY (ontology_release_id, entity_type_id)
      REFERENCES narrative_ontology_type_definitions(ontology_release_id, type_id)
  );

  CREATE TABLE story_entity_versions (
    story_entity_version_id TEXT PRIMARY KEY NOT NULL,
    story_entity_id TEXT NOT NULL REFERENCES story_entities(story_entity_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
    aliases_json TEXT NOT NULL,
    description TEXT NOT NULL CHECK (length(description) <= 2000),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (story_entity_id, version)
  );

  CREATE TABLE story_events (
    story_event_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    created_at TEXT NOT NULL,
    UNIQUE (narrative_project_id, canon_scope_id, story_event_id)
  );

  CREATE TABLE story_event_versions (
    story_event_version_id TEXT PRIMARY KEY NOT NULL,
    story_event_id TEXT NOT NULL REFERENCES story_events(story_event_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'action', 'decision', 'movement', 'transfer', 'revelation', 'deception',
      'discovery', 'injury', 'death', 'relationship_change', 'rule_effect'
    )),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
    branch_id TEXT NOT NULL REFERENCES narrative_story_branches(branch_id),
    reality_frame_id TEXT NOT NULL REFERENCES narrative_reality_frames(reality_frame_id),
    world_start_ordinal INTEGER NOT NULL CHECK (world_start_ordinal >= 0),
    world_end_ordinal INTEGER CHECK (world_end_ordinal > world_start_ordinal),
    discourse_start_ordinal INTEGER CHECK (discourse_start_ordinal >= 0),
    discourse_end_ordinal INTEGER,
    location_entity_id TEXT REFERENCES story_entities(story_entity_id),
    review_status TEXT NOT NULL CHECK (review_status = 'accepted'),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (story_event_id, version),
    CHECK ((discourse_start_ordinal IS NULL AND discourse_end_ordinal IS NULL) OR
      (discourse_start_ordinal IS NOT NULL AND
        (discourse_end_ordinal IS NULL OR discourse_end_ordinal > discourse_start_ordinal)))
  );

  CREATE TABLE story_event_participants (
    story_event_version_id TEXT NOT NULL REFERENCES story_event_versions(story_event_version_id),
    story_entity_id TEXT NOT NULL REFERENCES story_entities(story_entity_id),
    role TEXT NOT NULL CHECK (role IN (
      'actor', 'affected', 'beneficiary', 'instigator', 'observer', 'recipient', 'target'
    )),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (story_event_version_id, story_entity_id, role),
    UNIQUE (story_event_version_id, ordinal)
  );

  CREATE TABLE story_assertions (
    assertion_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    subject_kind TEXT NOT NULL CHECK (subject_kind IN ('entity', 'event')),
    subject_id TEXT NOT NULL,
    predicate_kind TEXT NOT NULL CHECK (predicate_kind IN ('relation', 'field')),
    predicate_definition_id TEXT NOT NULL,
    object_kind TEXT CHECK (object_kind IN ('entity', 'event')),
    object_id TEXT,
    scalar_kind TEXT CHECK (scalar_kind IN ('boolean', 'decimal', 'integer', 'string')),
    scalar_value_json TEXT,
    branch_id TEXT NOT NULL REFERENCES narrative_story_branches(branch_id),
    reality_frame_id TEXT NOT NULL REFERENCES narrative_reality_frames(reality_frame_id),
    world_start_ordinal INTEGER NOT NULL CHECK (world_start_ordinal >= 0),
    world_end_ordinal INTEGER CHECK (world_end_ordinal > world_start_ordinal),
    discourse_start_ordinal INTEGER CHECK (discourse_start_ordinal >= 0),
    discourse_end_ordinal INTEGER,
    assertion_kind TEXT NOT NULL CHECK (assertion_kind IN (
      'source_explicit', 'source_inferred', 'author_decision', 'adaptation_decision',
      'event_effect', 'rule_derived'
    )),
    review_status TEXT NOT NULL CHECK (review_status = 'accepted'),
    confidence REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
    ontology_release_id TEXT NOT NULL REFERENCES narrative_ontology_releases(ontology_release_id),
    supersedes_assertion_id TEXT REFERENCES story_assertions(assertion_id),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    CHECK ((predicate_kind = 'relation' AND object_kind IS NOT NULL AND object_id IS NOT NULL
      AND scalar_kind IS NULL AND scalar_value_json IS NULL) OR
      (predicate_kind = 'field' AND object_kind IS NULL AND object_id IS NULL
      AND scalar_kind IS NOT NULL AND scalar_value_json IS NOT NULL)),
    CHECK ((discourse_start_ordinal IS NULL AND discourse_end_ordinal IS NULL) OR
      (discourse_start_ordinal IS NOT NULL AND
        (discourse_end_ordinal IS NULL OR discourse_end_ordinal > discourse_start_ordinal)))
  );

  CREATE TABLE story_assertion_terminations (
    assertion_termination_id TEXT PRIMARY KEY NOT NULL,
    assertion_id TEXT NOT NULL REFERENCES story_assertions(assertion_id),
    end_world_ordinal INTEGER NOT NULL CHECK (end_world_ordinal >= 0),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (assertion_id)
  );

  CREATE TABLE story_evidence (
    evidence_id TEXT PRIMARY KEY NOT NULL,
    owner_kind TEXT NOT NULL CHECK (owner_kind IN ('assertion', 'event')),
    owner_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('author_decision', 'source_document')),
    note TEXT,
    source_document_version_id TEXT REFERENCES source_document_versions(source_document_version_id),
    locator_label TEXT,
    CHECK ((kind = 'author_decision' AND note IS NOT NULL
      AND source_document_version_id IS NULL AND locator_label IS NULL) OR
      (kind = 'source_document' AND note IS NULL
      AND source_document_version_id IS NOT NULL AND locator_label IS NOT NULL))
  );

  CREATE TABLE story_baseline_entity_versions (
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    story_entity_id TEXT NOT NULL REFERENCES story_entities(story_entity_id),
    story_entity_version_id TEXT NOT NULL REFERENCES story_entity_versions(story_entity_version_id),
    PRIMARY KEY (story_baseline_id, story_entity_id)
  );
  CREATE TABLE story_baseline_event_versions (
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    story_event_id TEXT NOT NULL REFERENCES story_events(story_event_id),
    story_event_version_id TEXT NOT NULL REFERENCES story_event_versions(story_event_version_id),
    PRIMARY KEY (story_baseline_id, story_event_id)
  );
  CREATE TABLE story_baseline_assertions (
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    assertion_id TEXT NOT NULL REFERENCES story_assertions(assertion_id),
    PRIMARY KEY (story_baseline_id, assertion_id)
  );
  CREATE TABLE story_baseline_assertion_terminations (
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    assertion_termination_id TEXT NOT NULL REFERENCES story_assertion_terminations(assertion_termination_id),
    PRIMARY KEY (story_baseline_id, assertion_termination_id)
  );

  CREATE TABLE narrative_graph_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    operation TEXT NOT NULL CHECK (operation IN (
      'createStoryEntity', 'recordStoryEvent', 'assertStoryFact', 'endStoryAssertion'
    )),
    intent_fingerprint TEXT NOT NULL,
    result_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    result_record_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE narrative_graph_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    fact_change_set_id TEXT NOT NULL REFERENCES narrative_fact_change_sets(fact_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryEntityCreated', 'StoryEventRecorded', 'StoryFactAsserted', 'StoryAssertionEnded'
    )), occurred_at TEXT NOT NULL, payload_json TEXT NOT NULL
  );
  CREATE TABLE narrative_graph_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    fact_change_set_id TEXT NOT NULL REFERENCES narrative_fact_change_sets(fact_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryEntityCreated', 'StoryEventRecorded', 'StoryFactAsserted', 'StoryAssertionEnded'
    )), occurred_at TEXT NOT NULL, payload_json TEXT NOT NULL, published_at TEXT
  );
  CREATE INDEX story_assertions_world_state_idx ON story_assertions(
    canon_scope_id, branch_id, reality_frame_id, world_start_ordinal, world_end_ordinal
  );
  CREATE INDEX narrative_graph_outbox_unpublished_idx
    ON narrative_graph_outbox(published_at, occurred_at);

  INSERT INTO narrative_story_branches
    (branch_id, narrative_project_id, canon_scope_id, parent_branch_id, label, created_at)
  SELECT main_branch_id, narrative_project_id, target_canon_scope_id, NULL, '主分支', created_at
  FROM narrative_projects;
  INSERT INTO narrative_reality_frames
    (reality_frame_id, narrative_project_id, canon_scope_id,
      parent_reality_frame_id, kind, label, created_at)
  SELECT b.story_baseline_id, n.narrative_project_id, n.target_canon_scope_id,
    NULL, 'main', '主现实', n.created_at
  FROM narrative_projects n
  JOIN story_baselines b ON b.story_baseline_id = n.current_story_baseline_id;
  INSERT INTO story_graph_baselines
    (story_baseline_id, narrative_project_id, canon_scope_id, parent_story_baseline_id,
      fact_change_set_id, main_branch_id, main_reality_frame_id, ontology_release_id)
  SELECT story_baseline_id, narrative_project_id, canon_scope_id, NULL, NULL,
    main_branch_id, main_reality_frame_id, ontology_version_key FROM story_baselines;
`;
