export const EPISTEMIC_DISCLOSURE_MIGRATION_SQL = `
  CREATE TABLE narrative_propositions (
    proposition_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    created_at TEXT NOT NULL,
    UNIQUE (narrative_project_id, canon_scope_id, proposition_id)
  );

  CREATE TABLE narrative_proposition_versions (
    proposition_version_id TEXT PRIMARY KEY NOT NULL,
    proposition_id TEXT NOT NULL REFERENCES narrative_propositions(proposition_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    canonical_expression TEXT NOT NULL CHECK (length(canonical_expression) BETWEEN 1 AND 500),
    subject_kind TEXT NOT NULL CHECK (subject_kind IN ('entity', 'event')),
    subject_id TEXT NOT NULL,
    predicate_kind TEXT NOT NULL CHECK (predicate_kind IN ('relation', 'field')),
    predicate_definition_id TEXT NOT NULL,
    object_kind TEXT CHECK (object_kind IN ('entity', 'event')),
    object_id TEXT,
    scalar_kind TEXT CHECK (scalar_kind IN ('boolean', 'decimal', 'integer', 'string')),
    scalar_value_json TEXT,
    ontology_release_id TEXT NOT NULL REFERENCES narrative_ontology_releases(ontology_release_id),
    review_status TEXT NOT NULL CHECK (review_status = 'accepted'),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (proposition_id, version),
    CHECK ((predicate_kind = 'relation' AND object_kind IS NOT NULL AND object_id IS NOT NULL
      AND scalar_kind IS NULL AND scalar_value_json IS NULL) OR
      (predicate_kind = 'field' AND object_kind IS NULL AND object_id IS NULL
      AND scalar_kind IS NOT NULL AND scalar_value_json IS NOT NULL))
  );

  CREATE TABLE narrative_character_epistemic_states (
    epistemic_state_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    holder_character_id TEXT NOT NULL REFERENCES story_entities(story_entity_id),
    proposition_id TEXT NOT NULL REFERENCES narrative_propositions(proposition_id),
    stance TEXT NOT NULL CHECK (stance IN (
      'unknown', 'suspects', 'believes', 'knows', 'denies', 'misinformed', 'forgotten'
    )),
    branch_id TEXT NOT NULL REFERENCES narrative_story_branches(branch_id),
    reality_frame_id TEXT NOT NULL REFERENCES narrative_reality_frames(reality_frame_id),
    world_start_ordinal INTEGER NOT NULL CHECK (world_start_ordinal >= 0),
    world_end_ordinal INTEGER CHECK (world_end_ordinal > world_start_ordinal),
    cause_kind TEXT NOT NULL CHECK (cause_kind IN ('author_decision', 'story_event')),
    cognitive_cause TEXT CHECK (cognitive_cause IN (
      'perceives', 'told', 'infers', 'deceived', 'discovers', 'revises', 'forgets'
    )),
    cause_story_event_id TEXT REFERENCES story_events(story_event_id),
    cause_note TEXT,
    confidence REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
    review_status TEXT NOT NULL CHECK (review_status = 'accepted'),
    supersedes_epistemic_state_id TEXT REFERENCES narrative_character_epistemic_states(epistemic_state_id),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    CHECK ((cause_kind = 'author_decision' AND cause_note IS NOT NULL
      AND cognitive_cause IS NULL AND cause_story_event_id IS NULL) OR
      (cause_kind = 'story_event' AND cause_note IS NULL
      AND cognitive_cause IS NOT NULL AND cause_story_event_id IS NOT NULL))
  );

  CREATE TABLE narrative_epistemic_state_terminations (
    termination_id TEXT PRIMARY KEY NOT NULL,
    epistemic_state_id TEXT NOT NULL REFERENCES narrative_character_epistemic_states(epistemic_state_id),
    end_world_ordinal INTEGER NOT NULL CHECK (end_world_ordinal >= 0),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (epistemic_state_id)
  );

  CREATE TABLE narrative_audience_disclosure_states (
    disclosure_state_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    audience_scope TEXT NOT NULL CHECK (audience_scope = 'general'),
    proposition_id TEXT NOT NULL REFERENCES narrative_propositions(proposition_id),
    disclosure_state TEXT NOT NULL CHECK (disclosure_state IN (
      'hidden', 'hinted', 'partial', 'revealed', 'disconfirmed'
    )),
    branch_id TEXT NOT NULL REFERENCES narrative_story_branches(branch_id),
    reality_frame_id TEXT NOT NULL REFERENCES narrative_reality_frames(reality_frame_id),
    discourse_start_ordinal INTEGER NOT NULL CHECK (discourse_start_ordinal >= 0),
    discourse_end_ordinal INTEGER CHECK (discourse_end_ordinal > discourse_start_ordinal),
    source_kind TEXT NOT NULL CHECK (source_kind IN ('author_decision', 'story_event')),
    source_story_event_id TEXT REFERENCES story_events(story_event_id),
    source_note TEXT,
    review_status TEXT NOT NULL CHECK (review_status = 'accepted'),
    supersedes_disclosure_state_id TEXT REFERENCES narrative_audience_disclosure_states(disclosure_state_id),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    CHECK ((source_kind = 'author_decision' AND source_note IS NOT NULL
      AND source_story_event_id IS NULL) OR
      (source_kind = 'story_event' AND source_note IS NULL
      AND source_story_event_id IS NOT NULL))
  );

  CREATE TABLE narrative_disclosure_state_terminations (
    termination_id TEXT PRIMARY KEY NOT NULL,
    disclosure_state_id TEXT NOT NULL REFERENCES narrative_audience_disclosure_states(disclosure_state_id),
    end_discourse_ordinal INTEGER NOT NULL CHECK (end_discourse_ordinal >= 0),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (disclosure_state_id)
  );

  CREATE TABLE narrative_cognition_evidence (
    evidence_id TEXT PRIMARY KEY NOT NULL,
    owner_kind TEXT NOT NULL CHECK (owner_kind IN ('proposition', 'epistemic_state', 'disclosure_state')),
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

  CREATE TABLE story_baseline_proposition_versions (
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    proposition_id TEXT NOT NULL REFERENCES narrative_propositions(proposition_id),
    proposition_version_id TEXT NOT NULL REFERENCES narrative_proposition_versions(proposition_version_id),
    PRIMARY KEY (story_baseline_id, proposition_id)
  );
  CREATE TABLE story_baseline_epistemic_states (
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    epistemic_state_id TEXT NOT NULL REFERENCES narrative_character_epistemic_states(epistemic_state_id),
    PRIMARY KEY (story_baseline_id, epistemic_state_id)
  );
  CREATE TABLE story_baseline_epistemic_terminations (
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    termination_id TEXT NOT NULL REFERENCES narrative_epistemic_state_terminations(termination_id),
    PRIMARY KEY (story_baseline_id, termination_id)
  );
  CREATE TABLE story_baseline_disclosure_states (
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    disclosure_state_id TEXT NOT NULL REFERENCES narrative_audience_disclosure_states(disclosure_state_id),
    PRIMARY KEY (story_baseline_id, disclosure_state_id)
  );
  CREATE TABLE story_baseline_disclosure_terminations (
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    termination_id TEXT NOT NULL REFERENCES narrative_disclosure_state_terminations(termination_id),
    PRIMARY KEY (story_baseline_id, termination_id)
  );

  CREATE TABLE narrative_cognition_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    operation TEXT NOT NULL CHECK (operation IN (
      'createProposition', 'setCharacterEpistemicState', 'setAudienceDisclosureState'
    )),
    intent_fingerprint TEXT NOT NULL,
    result_story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
    result_record_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE narrative_cognition_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    fact_change_set_id TEXT NOT NULL REFERENCES narrative_fact_change_sets(fact_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'PropositionCreated', 'CharacterEpistemicStateSet', 'AudienceDisclosureStateSet'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );
  CREATE TABLE narrative_cognition_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    fact_change_set_id TEXT NOT NULL REFERENCES narrative_fact_change_sets(fact_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'PropositionCreated', 'CharacterEpistemicStateSet', 'AudienceDisclosureStateSet'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX narrative_epistemic_state_query_idx ON narrative_character_epistemic_states(
    canon_scope_id, branch_id, reality_frame_id, holder_character_id,
    proposition_id, world_start_ordinal, world_end_ordinal
  );
  CREATE INDEX narrative_disclosure_state_query_idx ON narrative_audience_disclosure_states(
    canon_scope_id, branch_id, reality_frame_id, audience_scope,
    proposition_id, discourse_start_ordinal, discourse_end_ordinal
  );
  CREATE INDEX narrative_cognition_outbox_unpublished_idx
    ON narrative_cognition_outbox(published_at, occurred_at);
`;
