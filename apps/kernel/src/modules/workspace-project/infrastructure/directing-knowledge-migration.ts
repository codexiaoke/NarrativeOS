import { createCoreDirectingKnowledgeSeedSql } from '../../../platform/directing-knowledge/core-directing-knowledge';

export const WORKSPACE_DIRECTING_KNOWLEDGE_MIGRATION_SQL = `
  CREATE TABLE library_cinematic_vocabulary_releases (
    vocabulary_release_id TEXT PRIMARY KEY NOT NULL,
    package_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    schema_version INTEGER NOT NULL CHECK (schema_version = 1),
    shape_version TEXT NOT NULL CHECK (shape_version = 'nos.cinematic-vocabulary-shape:v1'),
    status TEXT NOT NULL CHECK (status = 'published'),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    published_at TEXT NOT NULL,
    UNIQUE (package_id, version)
  );

  CREATE TABLE library_cinematic_concepts (
    concept_id TEXT PRIMARY KEY NOT NULL,
    scheme_id TEXT NOT NULL,
    created_in_vocabulary_release_id TEXT NOT NULL
      REFERENCES library_cinematic_vocabulary_releases(vocabulary_release_id)
  );

  CREATE TABLE library_cinematic_concept_versions (
    vocabulary_release_id TEXT NOT NULL
      REFERENCES library_cinematic_vocabulary_releases(vocabulary_release_id),
    concept_id TEXT NOT NULL REFERENCES library_cinematic_concepts(concept_id),
    snapshot_json TEXT NOT NULL,
    PRIMARY KEY (vocabulary_release_id, concept_id)
  );

  CREATE TABLE library_directing_field_registry (
    field_id TEXT PRIMARY KEY NOT NULL,
    field_type TEXT NOT NULL CHECK (field_type IN ('boolean', 'number', 'string')),
    owner_context TEXT NOT NULL CHECK (owner_context IN (
      'narrative', 'production', 'workspace-project'
    )),
    definition_json TEXT NOT NULL
  );

  CREATE TABLE library_directing_rule_pack_releases (
    release_id TEXT PRIMARY KEY NOT NULL,
    package_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    parent_release_id TEXT REFERENCES library_directing_rule_pack_releases(release_id),
    schema_version INTEGER NOT NULL CHECK (schema_version = 1),
    status TEXT NOT NULL CHECK (status = 'published'),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    change_summary TEXT NOT NULL CHECK (length(change_summary) BETWEEN 1 AND 1000),
    compatibility_declaration TEXT NOT NULL
      CHECK (length(compatibility_declaration) BETWEEN 1 AND 1000),
    published_at TEXT NOT NULL,
    UNIQUE (package_id, version)
  );

  CREATE TABLE library_directing_rule_versions (
    rule_version_id TEXT PRIMARY KEY NOT NULL,
    rule_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    rule_type TEXT NOT NULL CHECK (rule_type IN (
      'hard_constraint', 'domain_invariant', 'diagnostic',
      'recommendation', 'ranking_feature'
    )),
    snapshot_json TEXT NOT NULL,
    UNIQUE (rule_id, version)
  );

  CREATE TABLE library_directing_rule_pack_members (
    release_id TEXT NOT NULL REFERENCES library_directing_rule_pack_releases(release_id),
    rule_version_id TEXT NOT NULL REFERENCES library_directing_rule_versions(rule_version_id),
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (release_id, rule_version_id),
    UNIQUE (release_id, ordinal)
  );

  CREATE INDEX library_cinematic_concepts_scheme_idx
    ON library_cinematic_concepts(scheme_id, concept_id);
  CREATE INDEX library_directing_rule_versions_rule_idx
    ON library_directing_rule_versions(rule_id, version DESC);

  ${createCoreDirectingKnowledgeSeedSql()}
`;

export const PROJECT_DIRECTING_KNOWLEDGE_MIGRATION_SQL = `
  CREATE TABLE project_directing_knowledge_bindings (
    binding_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL UNIQUE REFERENCES project_metadata(project_id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE project_directing_knowledge_binding_versions (
    binding_version_id TEXT PRIMARY KEY NOT NULL,
    binding_id TEXT NOT NULL REFERENCES project_directing_knowledge_bindings(binding_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    cinematic_vocabulary_release_id TEXT NOT NULL,
    directing_rule_pack_release_id TEXT NOT NULL,
    parent_binding_version_id TEXT
      REFERENCES project_directing_knowledge_binding_versions(binding_version_id),
    change_kind TEXT NOT NULL CHECK (change_kind IN ('initial', 'rebind', 'rollback')),
    rolled_back_to_binding_version_id TEXT
      REFERENCES project_directing_knowledge_binding_versions(binding_version_id),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (binding_id, version),
    UNIQUE (binding_id, binding_version_id),
    UNIQUE (project_id, binding_version_id),
    CHECK (
      (change_kind = 'rollback' AND rolled_back_to_binding_version_id IS NOT NULL)
      OR (change_kind != 'rollback' AND rolled_back_to_binding_version_id IS NULL)
    )
  );

  CREATE TABLE project_directing_knowledge_current_bindings (
    binding_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL UNIQUE REFERENCES project_metadata(project_id),
    current_binding_version_id TEXT NOT NULL UNIQUE,
    FOREIGN KEY (binding_id, current_binding_version_id)
      REFERENCES project_directing_knowledge_binding_versions(binding_id, binding_version_id),
    FOREIGN KEY (project_id, current_binding_version_id)
      REFERENCES project_directing_knowledge_binding_versions(project_id, binding_version_id)
  );

  CREATE TABLE project_directing_knowledge_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation TEXT NOT NULL CHECK (operation IN ('bind', 'rollback')),
    intent_fingerprint TEXT NOT NULL CHECK (length(intent_fingerprint) = 64),
    result_binding_version_id TEXT NOT NULL UNIQUE
      REFERENCES project_directing_knowledge_binding_versions(binding_version_id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE project_directing_knowledge_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'DirectingKnowledgeBound', 'DirectingKnowledgeBindingRolledBack'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE project_directing_knowledge_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'DirectingKnowledgeBound', 'DirectingKnowledgeBindingRolledBack'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX project_directing_knowledge_binding_versions_created_idx
    ON project_directing_knowledge_binding_versions(project_id, created_at DESC);
  CREATE INDEX project_directing_knowledge_outbox_unpublished_idx
    ON project_directing_knowledge_outbox(published_at, occurred_at);
`;
