import { createVisualCreativeVocabularySeedSql } from '../../../platform/creative-classification/visual-vocabulary';

export const VISUAL_CLASSIFICATION_MIGRATION_SQL = `
  CREATE TABLE production_visual_vocabulary_releases (
    vocabulary_release_id TEXT PRIMARY KEY NOT NULL,
    package_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    schema_version INTEGER NOT NULL CHECK (schema_version = 1),
    status TEXT NOT NULL CHECK (status = 'published'),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    published_at TEXT NOT NULL,
    UNIQUE (package_id, version)
  );

  CREATE TABLE production_visual_term_identities (
    term_id TEXT PRIMARY KEY NOT NULL,
    dimension_id TEXT NOT NULL CHECK (dimension_id IN (
      'visual.medium', 'visual.style_family', 'visual.render_technique',
      'visual.motion_style', 'visual.realism_level', 'visual.palette_mood'
    )),
    canonical_key TEXT NOT NULL,
    owner_context TEXT NOT NULL CHECK (owner_context = 'production'),
    created_in_release_id TEXT NOT NULL
      REFERENCES production_visual_vocabulary_releases(vocabulary_release_id),
    UNIQUE (dimension_id, canonical_key)
  );

  CREATE TABLE production_visual_term_versions (
    vocabulary_release_id TEXT NOT NULL
      REFERENCES production_visual_vocabulary_releases(vocabulary_release_id),
    term_id TEXT NOT NULL REFERENCES production_visual_term_identities(term_id),
    label_zh_cn TEXT NOT NULL CHECK (length(label_zh_cn) BETWEEN 1 AND 80),
    description_zh_cn TEXT NOT NULL CHECK (length(description_zh_cn) BETWEEN 1 AND 500),
    aliases_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status = 'published'),
    PRIMARY KEY (vocabulary_release_id, term_id)
  );

  CREATE TABLE production_visual_classifications (
    visual_classification_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL UNIQUE REFERENCES project_metadata(project_id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_visual_classification_versions (
    visual_classification_version_id TEXT PRIMARY KEY NOT NULL,
    visual_classification_id TEXT NOT NULL
      REFERENCES production_visual_classifications(visual_classification_id),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    vocabulary_release_id TEXT NOT NULL
      REFERENCES production_visual_vocabulary_releases(vocabulary_release_id),
    visual_medium_term_id TEXT NOT NULL,
    realism_level_term_id TEXT NOT NULL,
    delivery_brief_release_id TEXT NOT NULL,
    delivery_brief_release_sequence INTEGER NOT NULL CHECK (delivery_brief_release_sequence >= 1),
    script_release_id TEXT NOT NULL,
    script_release_sequence INTEGER NOT NULL CHECK (script_release_sequence >= 1),
    provenance TEXT NOT NULL CHECK (provenance = 'user-confirmed'),
    review_status TEXT NOT NULL CHECK (review_status = 'accepted'),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (visual_classification_id, version),
    UNIQUE (visual_classification_id, visual_classification_version_id),
    UNIQUE (project_id, visual_classification_version_id),
    UNIQUE (visual_classification_version_id, vocabulary_release_id),
    FOREIGN KEY (vocabulary_release_id, visual_medium_term_id)
      REFERENCES production_visual_term_versions(vocabulary_release_id, term_id),
    FOREIGN KEY (vocabulary_release_id, realism_level_term_id)
      REFERENCES production_visual_term_versions(vocabulary_release_id, term_id)
  );

  CREATE TABLE production_visual_classification_style_families (
    visual_classification_version_id TEXT NOT NULL,
    vocabulary_release_id TEXT NOT NULL,
    term_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (visual_classification_version_id, term_id),
    UNIQUE (visual_classification_version_id, ordinal),
    FOREIGN KEY (visual_classification_version_id, vocabulary_release_id)
      REFERENCES production_visual_classification_versions(
        visual_classification_version_id, vocabulary_release_id
      ),
    FOREIGN KEY (vocabulary_release_id, term_id)
      REFERENCES production_visual_term_versions(vocabulary_release_id, term_id)
  );

  CREATE TABLE production_visual_classification_render_techniques (
    visual_classification_version_id TEXT NOT NULL,
    vocabulary_release_id TEXT NOT NULL,
    term_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (visual_classification_version_id, term_id),
    UNIQUE (visual_classification_version_id, ordinal),
    FOREIGN KEY (visual_classification_version_id, vocabulary_release_id)
      REFERENCES production_visual_classification_versions(
        visual_classification_version_id, vocabulary_release_id
      ),
    FOREIGN KEY (vocabulary_release_id, term_id)
      REFERENCES production_visual_term_versions(vocabulary_release_id, term_id)
  );

  CREATE TABLE production_visual_classification_motion_styles (
    visual_classification_version_id TEXT NOT NULL,
    vocabulary_release_id TEXT NOT NULL,
    term_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (visual_classification_version_id, term_id),
    UNIQUE (visual_classification_version_id, ordinal),
    FOREIGN KEY (visual_classification_version_id, vocabulary_release_id)
      REFERENCES production_visual_classification_versions(
        visual_classification_version_id, vocabulary_release_id
      ),
    FOREIGN KEY (vocabulary_release_id, term_id)
      REFERENCES production_visual_term_versions(vocabulary_release_id, term_id)
  );

  CREATE TABLE production_visual_classification_palette_moods (
    visual_classification_version_id TEXT NOT NULL,
    vocabulary_release_id TEXT NOT NULL,
    term_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    PRIMARY KEY (visual_classification_version_id, term_id),
    UNIQUE (visual_classification_version_id, ordinal),
    FOREIGN KEY (visual_classification_version_id, vocabulary_release_id)
      REFERENCES production_visual_classification_versions(
        visual_classification_version_id, vocabulary_release_id
      ),
    FOREIGN KEY (vocabulary_release_id, term_id)
      REFERENCES production_visual_term_versions(vocabulary_release_id, term_id)
  );

  CREATE TABLE production_visual_classification_bindings (
    visual_classification_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL UNIQUE,
    current_visual_classification_version_id TEXT NOT NULL UNIQUE,
    FOREIGN KEY (visual_classification_id, current_visual_classification_version_id)
      REFERENCES production_visual_classification_versions(
        visual_classification_id, visual_classification_version_id
      ),
    FOREIGN KEY (project_id, current_visual_classification_version_id)
      REFERENCES production_visual_classification_versions(
        project_id, visual_classification_version_id
      )
  );

  CREATE TABLE production_visual_classification_dependencies (
    version_dependency_id TEXT PRIMARY KEY NOT NULL,
    visual_classification_version_id TEXT NOT NULL
      REFERENCES production_visual_classification_versions(visual_classification_version_id),
    dependency_kind TEXT NOT NULL CHECK (dependency_kind IN (
      'delivery_brief', 'script_release'
    )),
    release_id TEXT NOT NULL,
    release_sequence INTEGER NOT NULL CHECK (release_sequence >= 1),
    created_at TEXT NOT NULL,
    UNIQUE (visual_classification_version_id, dependency_kind)
  );

  CREATE TABLE production_visual_classification_change_sets (
    change_set_id TEXT PRIMARY KEY NOT NULL,
    visual_classification_id TEXT NOT NULL
      REFERENCES production_visual_classifications(visual_classification_id),
    old_visual_classification_version_id TEXT
      REFERENCES production_visual_classification_versions(visual_classification_version_id),
    new_visual_classification_version_id TEXT NOT NULL UNIQUE
      REFERENCES production_visual_classification_versions(visual_classification_version_id),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_visual_classification_change_items (
    change_set_id TEXT NOT NULL
      REFERENCES production_visual_classification_change_sets(change_set_id),
    dimension_id TEXT NOT NULL CHECK (dimension_id IN (
      'visual.medium', 'visual.style_family', 'visual.render_technique',
      'visual.motion_style', 'visual.realism_level', 'visual.palette_mood'
    )),
    old_term_ids_json TEXT NOT NULL,
    new_term_ids_json TEXT NOT NULL,
    PRIMARY KEY (change_set_id, dimension_id)
  );

  CREATE TABLE production_visual_classification_impact_assessments (
    impact_assessment_id TEXT PRIMARY KEY NOT NULL,
    change_set_id TEXT NOT NULL UNIQUE
      REFERENCES production_visual_classification_change_sets(change_set_id),
    rule_version TEXT NOT NULL CHECK (rule_version = 'nos.visual-classification.impact:v1'),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_visual_classification_impact_items (
    impact_assessment_id TEXT NOT NULL
      REFERENCES production_visual_classification_impact_assessments(impact_assessment_id),
    area TEXT NOT NULL CHECK (area IN (
      'assets', 'prompts', 'quality-control', 'storyboard', 'visual-bible', 'workflows'
    )),
    severity TEXT NOT NULL CHECK (severity IN ('advisory', 'review')),
    requires_review INTEGER NOT NULL CHECK (requires_review IN (0, 1)),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 240),
    PRIMARY KEY (impact_assessment_id, area)
  );

  CREATE TABLE production_visual_classification_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation TEXT NOT NULL CHECK (operation = 'setVisualClassification'),
    intent_fingerprint TEXT NOT NULL,
    result_visual_classification_version_id TEXT NOT NULL UNIQUE
      REFERENCES production_visual_classification_versions(visual_classification_version_id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE production_visual_classification_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type = 'VisualClassificationSet'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE production_visual_classification_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    event_type TEXT NOT NULL CHECK (event_type = 'VisualClassificationSet'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    published_at TEXT
  );

  CREATE INDEX production_visual_classification_versions_created_idx
    ON production_visual_classification_versions(project_id, created_at DESC);
  CREATE INDEX production_visual_classification_outbox_unpublished_idx
    ON production_visual_classification_outbox(published_at, occurred_at);

  ${createVisualCreativeVocabularySeedSql()}
`;
