import { MAX_AUTONOMOUS_VALIDATION_REPAIR_CYCLES } from '../../narrative/autonomous-creation/autonomous-story-creation-policy';

export const AUTONOMOUS_STORY_REPAIR_MIGRATION_SQL = `
  ALTER TABLE narrative_autonomous_story_creation_runs
    ADD COLUMN validation_repair_cycle INTEGER NOT NULL DEFAULT 0
      CHECK (
        validation_repair_cycle BETWEEN 0 AND ${String(MAX_AUTONOMOUS_VALIDATION_REPAIR_CYCLES)}
      );

  ALTER TABLE narrative_autonomous_story_creation_runs
    ADD COLUMN validation_repair_reason TEXT
      CHECK (
        validation_repair_reason IS NULL
        OR length(validation_repair_reason) BETWEEN 1 AND 2000
      );
`;
