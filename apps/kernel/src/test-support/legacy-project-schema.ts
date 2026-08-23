import type Database from 'better-sqlite3';

export function dropCreativeClassificationSchema(database: Database.Database): void {
  database.exec(`
    DROP TABLE narrative_classification_outbox;
    DROP TABLE narrative_classification_audit_log;
    DROP TABLE narrative_classification_commands;
    DROP TABLE narrative_classification_impact_items;
    DROP TABLE narrative_classification_impact_assessments;
    DROP TABLE narrative_classification_change_items;
    DROP TABLE narrative_classification_change_sets;
    DROP TABLE narrative_classification_bindings;
    DROP TABLE narrative_classification_tones;
    DROP TABLE narrative_classification_settings;
    DROP TABLE narrative_classification_secondary_genres;
    DROP TABLE narrative_classification_versions;
    DROP TABLE creative_classification_term_replacements;
    DROP TABLE creative_classification_term_broader;
    DROP TABLE creative_classification_term_versions;
    DROP TABLE creative_classification_term_identities;
    DROP TABLE creative_vocabulary_releases;
    DROP INDEX canon_scopes_narrative_scope_idx;
    DROP INDEX narrative_projects_project_owner_idx;
  `);
}
