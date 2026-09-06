// Run with foreign keys disabled by the migration runner; it checks integrity
// before committing. The original 0064 migration and its checksum stay unchanged.
export const PRODUCTION_DESIGN_MIGRATION_SQL = `
  CREATE TABLE creative_documents_v2 (
    document_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL,
    document_type TEXT NOT NULL CHECK (document_type IN (
      'project_brief', 'story_design', 'character_design', 'character_relationships',
      'episode_storyline', 'episode_screenplay', 'character_visual', 'directing_plan',
      'storyboard_plan', 'production_prompt', 'production_design'
    )),
    document_key TEXT NOT NULL CHECK (
      document_key = 'main' OR document_key GLOB 'episode:[0-9][0-9][0-9][0-9]'
    ),
    current_version_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, document_type, document_key),
    UNIQUE(document_id, project_id)
  );
  INSERT INTO creative_documents_v2 SELECT * FROM creative_documents;
  DROP TABLE creative_documents;
  ALTER TABLE creative_documents_v2 RENAME TO creative_documents;
`;
