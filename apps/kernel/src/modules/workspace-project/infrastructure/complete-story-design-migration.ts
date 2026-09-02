export const COMPLETE_STORY_DESIGN_MIGRATION_SQL = `
  ALTER TABLE story_design_versions ADD COLUMN complete_story_json TEXT;
`;
