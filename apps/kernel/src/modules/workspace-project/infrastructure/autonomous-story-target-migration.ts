export const AUTONOMOUS_STORY_TARGET_MIGRATION_SQL = `
  CREATE TABLE narrative_autonomous_story_creation_targets (
    run_id TEXT PRIMARY KEY NOT NULL
      REFERENCES narrative_autonomous_story_creation_runs(run_id) ON DELETE CASCADE,
    target TEXT NOT NULL CHECK (target IN ('story_core', 'story_handoff')),
    created_at TEXT NOT NULL
  );

  INSERT INTO narrative_autonomous_story_creation_targets (run_id, target, created_at)
  SELECT run_id, 'story_handoff', created_at
  FROM narrative_autonomous_story_creation_runs;
`;
