export const STORY_DEVELOPMENT_WORKFLOW_MIGRATION_SQL = `
  CREATE TABLE narrative_story_workflow_runs (
    workflow_run_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL UNIQUE REFERENCES project_metadata(project_id),
    definition_release_id TEXT NOT NULL
      CHECK (definition_release_id = 'nos.workflow.story-development:v1'),
    active_stage_id TEXT NOT NULL CHECK (active_stage_id IN (
      'creative_brief', 'story_core', 'world_building', 'storyline',
      'plot_structure', 'scene_planning', 'validation', 'script_handoff'
    )),
    version INTEGER NOT NULL CHECK (version >= 1),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE narrative_story_workflow_stage_completions (
    completion_id TEXT PRIMARY KEY NOT NULL,
    workflow_run_id TEXT NOT NULL REFERENCES narrative_story_workflow_runs(workflow_run_id),
    stage_id TEXT NOT NULL CHECK (stage_id IN (
      'creative_brief', 'story_core', 'world_building', 'storyline',
      'plot_structure', 'scene_planning', 'validation', 'script_handoff'
    )),
    workflow_version INTEGER NOT NULL CHECK (workflow_version >= 1),
    completed_by TEXT NOT NULL CHECK (completed_by = 'user'),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    output_fingerprint TEXT NOT NULL CHECK (length(output_fingerprint) = 64),
    output_refs_json TEXT NOT NULL CHECK (json_valid(output_refs_json)),
    output_metrics_json TEXT NOT NULL CHECK (json_valid(output_metrics_json)),
    completed_at TEXT NOT NULL,
    UNIQUE (workflow_run_id, workflow_version)
  );

  CREATE INDEX narrative_story_workflow_completions_stage_idx
    ON narrative_story_workflow_stage_completions(
      workflow_run_id, stage_id, workflow_version DESC
    );

  CREATE TABLE narrative_story_workflow_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    operation TEXT NOT NULL CHECK (operation IN ('activate', 'complete')),
    intent_hash TEXT NOT NULL CHECK (length(intent_hash) = 64),
    workflow_version INTEGER NOT NULL CHECK (workflow_version >= 1),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_story_workflow_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    workflow_run_id TEXT NOT NULL REFERENCES narrative_story_workflow_runs(workflow_run_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryWorkflowStageActivated', 'StoryWorkflowStageCompleted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );

  CREATE TABLE narrative_story_workflow_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    workflow_run_id TEXT NOT NULL REFERENCES narrative_story_workflow_runs(workflow_run_id),
    event_type TEXT NOT NULL CHECK (event_type IN (
      'StoryWorkflowStageActivated', 'StoryWorkflowStageCompleted'
    )),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );

  CREATE INDEX narrative_story_workflow_outbox_unpublished_idx
    ON narrative_story_workflow_outbox(published_at, occurred_at);
`;
