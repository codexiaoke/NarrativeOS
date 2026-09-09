// NULL preserves the legacy task's unspecified policy; never infer past settings.
export const AGENT_REASONING_EFFORT_MIGRATION_SQL = `
  ALTER TABLE agent_runs ADD COLUMN reasoning_effort TEXT
    CHECK (reasoning_effort IS NULL OR reasoning_effort IN
      ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));
  ALTER TABLE narrative_stage_agent_runs ADD COLUMN reasoning_effort TEXT
    CHECK (reasoning_effort IS NULL OR reasoning_effort IN
      ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));
  ALTER TABLE narrative_plot_stage_agent_runs ADD COLUMN reasoning_effort TEXT
    CHECK (reasoning_effort IS NULL OR reasoning_effort IN
      ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));
  ALTER TABLE narrative_screenplay_agent_runs ADD COLUMN reasoning_effort TEXT
    CHECK (reasoning_effort IS NULL OR reasoning_effort IN
      ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));
  ALTER TABLE narrative_screenplay_generation_batches ADD COLUMN reasoning_effort TEXT
    CHECK (reasoning_effort IS NULL OR reasoning_effort IN
      ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));
  ALTER TABLE production_scene_directing_agent_runs ADD COLUMN reasoning_effort TEXT
    CHECK (reasoning_effort IS NULL OR reasoning_effort IN
      ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));
  ALTER TABLE production_scene_shot_agent_runs ADD COLUMN reasoning_effort TEXT
    CHECK (reasoning_effort IS NULL OR reasoning_effort IN
      ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));
  ALTER TABLE production_storyboard_panel_agent_runs ADD COLUMN reasoning_effort TEXT
    CHECK (reasoning_effort IS NULL OR reasoning_effort IN
      ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'));
`;
