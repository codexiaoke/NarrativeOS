export const STRUCTURED_SCRIPT_MIGRATION_SQL = `
  CREATE TABLE narrative_structured_scripts (
    narrative_realization_id TEXT PRIMARY KEY NOT NULL
      REFERENCES narrative_realizations(narrative_realization_id),
    current_structured_script_version_id TEXT UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_structured_script_versions (
    structured_script_version_id TEXT PRIMARY KEY NOT NULL,
    narrative_realization_id TEXT NOT NULL
      REFERENCES narrative_structured_scripts(narrative_realization_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    plot_plan_version_id TEXT NOT NULL
      REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    branch_id TEXT NOT NULL REFERENCES narrative_story_branches(branch_id),
    reality_frame_id TEXT NOT NULL REFERENCES narrative_reality_frames(reality_frame_id),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
    language TEXT NOT NULL CHECK (length(language) BETWEEN 2 AND 16),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    review_status TEXT NOT NULL CHECK (review_status = 'draft'),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (narrative_realization_id, version)
  );

  CREATE TABLE narrative_script_scenes (
    structured_script_version_id TEXT NOT NULL
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    script_scene_id TEXT NOT NULL,
    scene_contract_id TEXT NOT NULL,
    scene_order INTEGER NOT NULL CHECK (scene_order >= 0),
    heading TEXT NOT NULL CHECK (length(heading) BETWEEN 1 AND 200),
    summary TEXT NOT NULL CHECK (length(summary) BETWEEN 1 AND 2000),
    entry_text TEXT NOT NULL CHECK (length(entry_text) <= 4000),
    exit_text TEXT NOT NULL CHECK (length(exit_text) <= 4000),
    production_notes TEXT NOT NULL CHECK (length(production_notes) <= 4000),
    PRIMARY KEY (structured_script_version_id, script_scene_id),
    UNIQUE (structured_script_version_id, scene_contract_id),
    UNIQUE (structured_script_version_id, scene_order)
  );

  CREATE TABLE narrative_script_beats (
    structured_script_version_id TEXT NOT NULL
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    script_beat_id TEXT NOT NULL,
    script_scene_id TEXT NOT NULL,
    beat_contract_id TEXT NOT NULL,
    beat_order INTEGER NOT NULL CHECK (beat_order >= 0),
    realization_summary TEXT NOT NULL CHECK (length(realization_summary) BETWEEN 1 AND 2000),
    PRIMARY KEY (structured_script_version_id, script_beat_id),
    UNIQUE (structured_script_version_id, beat_contract_id),
    UNIQUE (structured_script_version_id, script_scene_id, beat_order),
    FOREIGN KEY (structured_script_version_id, script_scene_id)
      REFERENCES narrative_script_scenes(structured_script_version_id, script_scene_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE narrative_script_action_blocks (
    structured_script_version_id TEXT NOT NULL
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    script_action_block_id TEXT NOT NULL,
    script_beat_id TEXT NOT NULL,
    element_order INTEGER NOT NULL CHECK (element_order >= 0),
    text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 8000),
    referenced_story_event_ids_json TEXT NOT NULL
      CHECK (json_valid(referenced_story_event_ids_json)),
    PRIMARY KEY (structured_script_version_id, script_action_block_id),
    UNIQUE (structured_script_version_id, script_beat_id, element_order),
    FOREIGN KEY (structured_script_version_id, script_beat_id)
      REFERENCES narrative_script_beats(structured_script_version_id, script_beat_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE narrative_dialogue_lines (
    structured_script_version_id TEXT NOT NULL
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    dialogue_line_id TEXT NOT NULL,
    script_beat_id TEXT NOT NULL,
    element_order INTEGER NOT NULL CHECK (element_order >= 0),
    speaker_character_id TEXT NOT NULL,
    text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
    language TEXT NOT NULL CHECK (length(language) BETWEEN 2 AND 16),
    emotional_intent TEXT NOT NULL CHECK (length(emotional_intent) BETWEEN 1 AND 500),
    delivery_intent TEXT NOT NULL CHECK (length(delivery_intent) BETWEEN 1 AND 500),
    is_voice_over INTEGER NOT NULL CHECK (is_voice_over IN (0, 1)),
    target_duration_milliseconds INTEGER
      CHECK (target_duration_milliseconds BETWEEN 100 AND 120000),
    communicated_proposition_ids_json TEXT NOT NULL
      CHECK (json_valid(communicated_proposition_ids_json)),
    referenced_story_event_ids_json TEXT NOT NULL
      CHECK (json_valid(referenced_story_event_ids_json)),
    PRIMARY KEY (structured_script_version_id, dialogue_line_id),
    UNIQUE (structured_script_version_id, script_beat_id, element_order),
    FOREIGN KEY (structured_script_version_id, script_beat_id)
      REFERENCES narrative_script_beats(structured_script_version_id, script_beat_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE narrative_script_change_sets (
    script_change_set_id TEXT PRIMARY KEY NOT NULL,
    narrative_realization_id TEXT NOT NULL
      REFERENCES narrative_structured_scripts(narrative_realization_id),
    from_structured_script_version_id TEXT
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    to_structured_script_version_id TEXT NOT NULL UNIQUE
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    actor TEXT NOT NULL CHECK (actor = 'user'),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_script_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    operation TEXT NOT NULL CHECK (operation = 'saveStructuredScriptVersion'),
    intent_fingerprint TEXT NOT NULL,
    result_structured_script_version_id TEXT NOT NULL
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE narrative_script_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    structured_script_version_id TEXT NOT NULL
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    script_change_set_id TEXT NOT NULL REFERENCES narrative_script_change_sets(script_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type = 'StructuredScriptVersionSaved'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );
  CREATE TABLE narrative_script_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    structured_script_version_id TEXT NOT NULL
      REFERENCES narrative_structured_script_versions(structured_script_version_id),
    script_change_set_id TEXT NOT NULL REFERENCES narrative_script_change_sets(script_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type = 'StructuredScriptVersionSaved'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );

  CREATE INDEX narrative_structured_script_plot_idx
    ON narrative_structured_script_versions(plot_plan_version_id, created_at);
  CREATE INDEX narrative_script_outbox_unpublished_idx
    ON narrative_script_outbox(published_at, occurred_at);
`;
