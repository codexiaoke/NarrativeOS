export const STORY_KNOWLEDGE_MIGRATION_SQL = `
  CREATE TABLE story_knowledge_ontology_packages (
    ontology_package_id TEXT PRIMARY KEY NOT NULL,
    namespace TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    created_at TEXT NOT NULL,
    UNIQUE (namespace, version)
  );

  CREATE TABLE story_knowledge_ontology_node_types (
    ontology_package_id TEXT NOT NULL
      REFERENCES story_knowledge_ontology_packages(ontology_package_id),
    node_type_key TEXT NOT NULL,
    display_name TEXT NOT NULL,
    PRIMARY KEY (ontology_package_id, node_type_key)
  );

  CREATE TABLE story_knowledge_ontology_event_types (
    ontology_package_id TEXT NOT NULL
      REFERENCES story_knowledge_ontology_packages(ontology_package_id),
    event_type_key TEXT NOT NULL,
    PRIMARY KEY (ontology_package_id, event_type_key)
  );

  CREATE TABLE story_knowledge_ontology_relationship_types (
    ontology_package_id TEXT NOT NULL
      REFERENCES story_knowledge_ontology_packages(ontology_package_id),
    relationship_type_key TEXT NOT NULL,
    display_name TEXT NOT NULL,
    PRIMARY KEY (ontology_package_id, relationship_type_key)
  );

  CREATE TABLE story_knowledge_ontology_relationship_roles (
    ontology_package_id TEXT NOT NULL,
    relationship_type_key TEXT NOT NULL,
    role_key TEXT NOT NULL,
    minimum_count INTEGER NOT NULL CHECK (minimum_count >= 0),
    maximum_count INTEGER NOT NULL CHECK (maximum_count >= minimum_count),
    PRIMARY KEY (ontology_package_id, relationship_type_key, role_key),
    FOREIGN KEY (ontology_package_id, relationship_type_key)
      REFERENCES story_knowledge_ontology_relationship_types(
        ontology_package_id, relationship_type_key
      )
  );

  CREATE TABLE story_knowledge_ontology_relationship_role_node_types (
    ontology_package_id TEXT NOT NULL,
    relationship_type_key TEXT NOT NULL,
    role_key TEXT NOT NULL,
    node_type_key TEXT NOT NULL,
    PRIMARY KEY (ontology_package_id, relationship_type_key, role_key, node_type_key),
    FOREIGN KEY (ontology_package_id, relationship_type_key, role_key)
      REFERENCES story_knowledge_ontology_relationship_roles(
        ontology_package_id, relationship_type_key, role_key
      ),
    FOREIGN KEY (ontology_package_id, node_type_key)
      REFERENCES story_knowledge_ontology_node_types(ontology_package_id, node_type_key)
  );

  CREATE TABLE story_knowledge_ontology_predicates (
    ontology_package_id TEXT NOT NULL
      REFERENCES story_knowledge_ontology_packages(ontology_package_id),
    predicate_key TEXT NOT NULL,
    subject_node_type_key TEXT NOT NULL,
    value_kind TEXT NOT NULL CHECK (value_kind IN (
      'boolean', 'decimal', 'integer', 'node_ref', 'string'
    )),
    conflict_strategy TEXT NOT NULL CHECK (conflict_strategy IN (
      'allow_overlap', 'reject_overlap'
    )),
    PRIMARY KEY (ontology_package_id, predicate_key),
    FOREIGN KEY (ontology_package_id, subject_node_type_key)
      REFERENCES story_knowledge_ontology_node_types(ontology_package_id, node_type_key)
  );

  CREATE TABLE story_knowledge_ontology_predicate_object_types (
    ontology_package_id TEXT NOT NULL,
    predicate_key TEXT NOT NULL,
    node_type_key TEXT NOT NULL,
    PRIMARY KEY (ontology_package_id, predicate_key, node_type_key),
    FOREIGN KEY (ontology_package_id, predicate_key)
      REFERENCES story_knowledge_ontology_predicates(ontology_package_id, predicate_key),
    FOREIGN KEY (ontology_package_id, node_type_key)
      REFERENCES story_knowledge_ontology_node_types(ontology_package_id, node_type_key)
  );

  CREATE TABLE story_knowledge_branches (
    branch_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    parent_branch_id TEXT REFERENCES story_knowledge_branches(branch_id),
    label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
    created_at TEXT NOT NULL,
    UNIQUE (project_id, branch_id)
  );

  CREATE TABLE story_knowledge_canon_revisions (
    revision_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    branch_id TEXT NOT NULL REFERENCES story_knowledge_branches(branch_id),
    parent_revision_id TEXT REFERENCES story_knowledge_canon_revisions(revision_id),
    sequence INTEGER NOT NULL CHECK (sequence >= 1),
    status TEXT NOT NULL CHECK (status IN ('draft', 'published')),
    ontology_package_id TEXT NOT NULL
      REFERENCES story_knowledge_ontology_packages(ontology_package_id),
    created_at TEXT NOT NULL,
    UNIQUE (project_id, branch_id, sequence),
    UNIQUE (project_id, revision_id)
  );

  CREATE TABLE story_knowledge_project_heads (
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    branch_id TEXT NOT NULL REFERENCES story_knowledge_branches(branch_id),
    current_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_canon_revisions(revision_id),
    is_default INTEGER NOT NULL CHECK (is_default IN (0, 1)),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (project_id, branch_id),
    UNIQUE (project_id, is_default)
  );

  CREATE TABLE story_knowledge_change_sets (
    change_set_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    branch_id TEXT NOT NULL REFERENCES story_knowledge_branches(branch_id),
    base_revision_id TEXT NOT NULL REFERENCES story_knowledge_canon_revisions(revision_id),
    result_revision_id TEXT NOT NULL UNIQUE
      REFERENCES story_knowledge_canon_revisions(revision_id),
    edit_intent_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    intent_fingerprint TEXT NOT NULL,
    intent_text TEXT NOT NULL CHECK (length(intent_text) BETWEEN 1 AND 4000),
    origin TEXT NOT NULL CHECK (origin IN ('ai', 'import', 'user')),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
    change_summary_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, idempotency_key),
    UNIQUE (project_id, change_set_id)
  );

  CREATE TABLE story_knowledge_nodes (
    node_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    node_type_key TEXT NOT NULL,
    ontology_package_id TEXT NOT NULL,
    created_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_canon_revisions(revision_id),
    UNIQUE (project_id, node_id),
    FOREIGN KEY (ontology_package_id, node_type_key)
      REFERENCES story_knowledge_ontology_node_types(ontology_package_id, node_type_key)
  );

  CREATE TABLE story_knowledge_node_revisions (
    node_revision_id TEXT PRIMARY KEY NOT NULL,
    node_id TEXT NOT NULL REFERENCES story_knowledge_nodes(node_id),
    revision_id TEXT NOT NULL REFERENCES story_knowledge_canon_revisions(revision_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
    description TEXT NOT NULL CHECK (length(description) <= 2000),
    UNIQUE (node_id, version),
    UNIQUE (node_id, revision_id)
  );

  CREATE TABLE story_knowledge_relationships (
    relationship_id TEXT PRIMARY KEY NOT NULL
      REFERENCES story_knowledge_nodes(node_id),
    relationship_type_key TEXT NOT NULL,
    ontology_package_id TEXT NOT NULL,
    created_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_canon_revisions(revision_id),
    FOREIGN KEY (ontology_package_id, relationship_type_key)
      REFERENCES story_knowledge_ontology_relationship_types(
        ontology_package_id, relationship_type_key
      )
  );

  CREATE TABLE story_knowledge_relationship_participants (
    relationship_id TEXT NOT NULL
      REFERENCES story_knowledge_relationships(relationship_id),
    node_id TEXT NOT NULL REFERENCES story_knowledge_nodes(node_id),
    role_key TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    created_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_canon_revisions(revision_id),
    PRIMARY KEY (relationship_id, node_id, role_key),
    UNIQUE (relationship_id, ordinal)
  );

  CREATE TABLE story_knowledge_evidence (
    evidence_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    kind TEXT NOT NULL CHECK (kind IN ('author_decision', 'source_artifact')),
    note TEXT,
    artifact_revision_id TEXT,
    content_hash TEXT,
    locator_label TEXT,
    created_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_canon_revisions(revision_id),
    CHECK (
      (kind = 'author_decision' AND note IS NOT NULL AND artifact_revision_id IS NULL
        AND content_hash IS NULL AND locator_label IS NULL)
      OR
      (kind = 'source_artifact' AND note IS NULL AND artifact_revision_id IS NOT NULL
        AND length(content_hash) = 64 AND locator_label IS NOT NULL)
    )
  );

  CREATE TABLE story_knowledge_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    created_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_canon_revisions(revision_id),
    UNIQUE (project_id, event_id)
  );

  CREATE TABLE story_knowledge_event_revisions (
    event_revision_id TEXT PRIMARY KEY NOT NULL,
    event_id TEXT NOT NULL REFERENCES story_knowledge_events(event_id),
    revision_id TEXT NOT NULL REFERENCES story_knowledge_canon_revisions(revision_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    event_type_key TEXT NOT NULL,
    ontology_package_id TEXT NOT NULL,
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
    summary TEXT NOT NULL CHECK (length(summary) <= 2000),
    location_node_id TEXT REFERENCES story_knowledge_nodes(node_id),
    world_start_ordinal INTEGER NOT NULL CHECK (world_start_ordinal >= 0),
    world_end_ordinal INTEGER,
    discourse_start_ordinal INTEGER,
    discourse_end_ordinal INTEGER,
    UNIQUE (event_id, version),
    UNIQUE (event_id, revision_id),
    FOREIGN KEY (ontology_package_id, event_type_key)
      REFERENCES story_knowledge_ontology_event_types(ontology_package_id, event_type_key),
    CHECK (world_end_ordinal IS NULL OR world_end_ordinal > world_start_ordinal),
    CHECK (
      (discourse_start_ordinal IS NULL AND discourse_end_ordinal IS NULL)
      OR
      (discourse_start_ordinal IS NOT NULL AND
        (discourse_end_ordinal IS NULL OR discourse_end_ordinal > discourse_start_ordinal))
    )
  );

  CREATE TABLE story_knowledge_event_participants (
    event_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_event_revisions(event_revision_id),
    node_id TEXT NOT NULL REFERENCES story_knowledge_nodes(node_id),
    role_key TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (event_revision_id, node_id, role_key),
    UNIQUE (event_revision_id, ordinal)
  );

  CREATE TABLE story_knowledge_event_causes (
    event_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_event_revisions(event_revision_id),
    predecessor_event_id TEXT NOT NULL REFERENCES story_knowledge_events(event_id),
    PRIMARY KEY (event_revision_id, predecessor_event_id)
  );

  CREATE TABLE story_knowledge_facts (
    fact_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    subject_node_id TEXT NOT NULL REFERENCES story_knowledge_nodes(node_id),
    predicate_key TEXT NOT NULL,
    ontology_package_id TEXT NOT NULL,
    value_kind TEXT NOT NULL CHECK (value_kind IN (
      'boolean', 'decimal', 'integer', 'node_ref', 'string'
    )),
    boolean_value INTEGER CHECK (boolean_value IN (0, 1)),
    decimal_value REAL,
    integer_value INTEGER,
    string_value TEXT,
    object_node_id TEXT REFERENCES story_knowledge_nodes(node_id),
    world_start_ordinal INTEGER NOT NULL CHECK (world_start_ordinal >= 0),
    world_end_ordinal INTEGER,
    discourse_start_ordinal INTEGER,
    discourse_end_ordinal INTEGER,
    assertion_kind TEXT NOT NULL CHECK (assertion_kind IN (
      'adaptation_decision', 'author_decision', 'event_effect', 'rule_derived',
      'source_explicit', 'source_inferred'
    )),
    review_status TEXT NOT NULL CHECK (review_status IN ('accepted', 'proposed', 'rejected')),
    confidence REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
    asserted_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_canon_revisions(revision_id),
    FOREIGN KEY (ontology_package_id, predicate_key)
      REFERENCES story_knowledge_ontology_predicates(ontology_package_id, predicate_key),
    CHECK (world_end_ordinal IS NULL OR world_end_ordinal > world_start_ordinal),
    CHECK (
      (discourse_start_ordinal IS NULL AND discourse_end_ordinal IS NULL)
      OR
      (discourse_start_ordinal IS NOT NULL AND
        (discourse_end_ordinal IS NULL OR discourse_end_ordinal > discourse_start_ordinal))
    ),
    CHECK (
      (value_kind = 'boolean' AND boolean_value IS NOT NULL AND decimal_value IS NULL
        AND integer_value IS NULL AND string_value IS NULL AND object_node_id IS NULL)
      OR
      (value_kind = 'decimal' AND boolean_value IS NULL AND decimal_value IS NOT NULL
        AND integer_value IS NULL AND string_value IS NULL AND object_node_id IS NULL)
      OR
      (value_kind = 'integer' AND boolean_value IS NULL AND decimal_value IS NULL
        AND integer_value IS NOT NULL AND string_value IS NULL AND object_node_id IS NULL)
      OR
      (value_kind = 'string' AND boolean_value IS NULL AND decimal_value IS NULL
        AND integer_value IS NULL AND string_value IS NOT NULL AND object_node_id IS NULL)
      OR
      (value_kind = 'node_ref' AND boolean_value IS NULL AND decimal_value IS NULL
        AND integer_value IS NULL AND string_value IS NULL AND object_node_id IS NOT NULL)
    )
  );

  CREATE TABLE story_knowledge_fact_terminations (
    termination_id TEXT PRIMARY KEY NOT NULL,
    fact_id TEXT NOT NULL UNIQUE REFERENCES story_knowledge_facts(fact_id),
    end_world_ordinal INTEGER NOT NULL CHECK (end_world_ordinal >= 0),
    created_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_canon_revisions(revision_id)
  );

  CREATE TABLE story_knowledge_evidence_links (
    evidence_id TEXT NOT NULL REFERENCES story_knowledge_evidence(evidence_id),
    owner_kind TEXT NOT NULL CHECK (owner_kind IN ('event', 'fact')),
    owner_id TEXT NOT NULL,
    PRIMARY KEY (evidence_id, owner_kind, owner_id)
  );

  CREATE TABLE story_knowledge_event_effects (
    effect_id TEXT PRIMARY KEY NOT NULL,
    event_id TEXT NOT NULL REFERENCES story_knowledge_events(event_id),
    effect_kind TEXT NOT NULL CHECK (effect_kind IN ('assert_fact', 'end_fact')),
    fact_id TEXT NOT NULL REFERENCES story_knowledge_facts(fact_id),
    termination_id TEXT REFERENCES story_knowledge_fact_terminations(termination_id),
    created_revision_id TEXT NOT NULL
      REFERENCES story_knowledge_canon_revisions(revision_id),
    CHECK (
      (effect_kind = 'assert_fact' AND termination_id IS NULL)
      OR (effect_kind = 'end_fact' AND termination_id IS NOT NULL)
    )
  );

  CREATE INDEX story_knowledge_revisions_branch_sequence_idx
    ON story_knowledge_canon_revisions(project_id, branch_id, sequence DESC);
  CREATE INDEX story_knowledge_node_revisions_lookup_idx
    ON story_knowledge_node_revisions(node_id, version DESC);
  CREATE INDEX story_knowledge_event_revisions_lookup_idx
    ON story_knowledge_event_revisions(event_id, version DESC);
  CREATE INDEX story_knowledge_events_world_idx
    ON story_knowledge_event_revisions(world_start_ordinal, world_end_ordinal);
  CREATE INDEX story_knowledge_facts_world_idx
    ON story_knowledge_facts(
      project_id, subject_node_id, predicate_key, world_start_ordinal, world_end_ordinal
    );
  CREATE INDEX story_knowledge_evidence_owner_idx
    ON story_knowledge_evidence_links(owner_kind, owner_id);
  CREATE INDEX story_knowledge_effects_event_idx
    ON story_knowledge_event_effects(event_id);
`;
