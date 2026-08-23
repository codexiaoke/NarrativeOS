export const PLOT_CONTRACT_MIGRATION_SQL = `
  CREATE TABLE narrative_plot_plans (
    plot_plan_id TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL UNIQUE REFERENCES narrative_projects(narrative_project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    current_plot_plan_version_id TEXT UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_plot_plan_versions (
    plot_plan_version_id TEXT PRIMARY KEY NOT NULL,
    plot_plan_id TEXT NOT NULL REFERENCES narrative_plot_plans(plot_plan_id),
    version INTEGER NOT NULL CHECK (version >= 1),
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
    story_baseline_id TEXT NOT NULL REFERENCES story_graph_baselines(story_baseline_id),
    branch_id TEXT NOT NULL REFERENCES narrative_story_branches(branch_id),
    reality_frame_id TEXT NOT NULL REFERENCES narrative_reality_frames(reality_frame_id),
    ontology_release_id TEXT NOT NULL REFERENCES narrative_ontology_releases(ontology_release_id),
    theme_statement TEXT NOT NULL CHECK (length(theme_statement) BETWEEN 1 AND 2000),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
    review_status TEXT NOT NULL CHECK (review_status = 'accepted'),
    created_by TEXT NOT NULL CHECK (created_by = 'user'),
    created_at TEXT NOT NULL,
    UNIQUE (plot_plan_id, version)
  );

  CREATE TABLE narrative_plot_threads (
    plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    plot_thread_id TEXT NOT NULL,
    list_order INTEGER NOT NULL CHECK (list_order >= 0),
    kind TEXT NOT NULL CHECK (kind IN ('primary', 'secondary')),
    title TEXT NOT NULL,
    goal TEXT NOT NULL,
    conflict TEXT NOT NULL,
    participant_character_ids_json TEXT NOT NULL CHECK (json_valid(participant_character_ids_json)),
    start_scene_contract_id TEXT,
    end_scene_contract_id TEXT,
    phase TEXT NOT NULL CHECK (phase IN ('setup', 'rising', 'escalation', 'climax', 'resolution')),
    arc_contract_ids_json TEXT NOT NULL CHECK (json_valid(arc_contract_ids_json)),
    ending_requirement TEXT NOT NULL,
    PRIMARY KEY (plot_plan_version_id, plot_thread_id),
    UNIQUE (plot_plan_version_id, list_order),
    FOREIGN KEY (plot_plan_version_id, start_scene_contract_id)
      REFERENCES narrative_scene_contracts(plot_plan_version_id, scene_contract_id)
      DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (plot_plan_version_id, end_scene_contract_id)
      REFERENCES narrative_scene_contracts(plot_plan_version_id, scene_contract_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE narrative_dramatic_obligations (
    plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    dramatic_obligation_id TEXT NOT NULL,
    list_order INTEGER NOT NULL CHECK (list_order >= 0),
    plot_thread_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN (
      'foreshadow', 'promise', 'question', 'goal', 'debt', 'threat', 'setup'
    )),
    title TEXT NOT NULL,
    lifecycle_state TEXT NOT NULL CHECK (lifecycle_state IN (
      'opened', 'advanced', 'fulfilled', 'intentionally_abandoned', 'invalidated'
    )),
    importance INTEGER NOT NULL CHECK (importance BETWEEN 1 AND 5),
    setup_scene_contract_id TEXT NOT NULL,
    payoff_start_ordinal INTEGER NOT NULL CHECK (payoff_start_ordinal >= 0),
    payoff_end_ordinal INTEGER CHECK (payoff_end_ordinal > payoff_start_ordinal),
    expected_payoff TEXT NOT NULL,
    actual_payoff_scene_contract_id TEXT,
    author_reason TEXT,
    PRIMARY KEY (plot_plan_version_id, dramatic_obligation_id),
    CHECK (lifecycle_state != 'fulfilled' OR actual_payoff_scene_contract_id IS NOT NULL),
    CHECK (lifecycle_state != 'intentionally_abandoned' OR author_reason IS NOT NULL),
    UNIQUE (plot_plan_version_id, list_order),
    FOREIGN KEY (plot_plan_version_id, plot_thread_id)
      REFERENCES narrative_plot_threads(plot_plan_version_id, plot_thread_id)
      DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (plot_plan_version_id, setup_scene_contract_id)
      REFERENCES narrative_scene_contracts(plot_plan_version_id, scene_contract_id)
      DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (plot_plan_version_id, actual_payoff_scene_contract_id)
      REFERENCES narrative_scene_contracts(plot_plan_version_id, scene_contract_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE narrative_arc_contracts (
    plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    arc_contract_id TEXT NOT NULL,
    list_order INTEGER NOT NULL CHECK (list_order >= 0),
    subject_kind TEXT NOT NULL CHECK (subject_kind IN ('character', 'plot_thread')),
    subject_id TEXT NOT NULL,
    start_state TEXT NOT NULL,
    desire TEXT NOT NULL,
    need TEXT NOT NULL,
    obstacle TEXT NOT NULL,
    turning_points_json TEXT NOT NULL CHECK (json_valid(turning_points_json)),
    critical_choice TEXT NOT NULL,
    cost TEXT NOT NULL,
    end_state TEXT NOT NULL,
    theme_relation TEXT NOT NULL,
    required_story_event_ids_json TEXT NOT NULL CHECK (json_valid(required_story_event_ids_json)),
    forbidden_story_event_ids_json TEXT NOT NULL CHECK (json_valid(forbidden_story_event_ids_json)),
    obligation_ids_json TEXT NOT NULL CHECK (json_valid(obligation_ids_json)),
    PRIMARY KEY (plot_plan_version_id, arc_contract_id),
    UNIQUE (plot_plan_version_id, list_order)
  );

  CREATE TABLE narrative_scene_contracts (
    plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    scene_contract_id TEXT NOT NULL,
    list_order INTEGER NOT NULL CHECK (list_order >= 0),
    title TEXT NOT NULL,
    plot_thread_ids_json TEXT NOT NULL CHECK (json_valid(plot_thread_ids_json)),
    world_start_ordinal INTEGER NOT NULL CHECK (world_start_ordinal >= 0),
    world_end_ordinal INTEGER CHECK (world_end_ordinal > world_start_ordinal),
    discourse_start_ordinal INTEGER NOT NULL CHECK (discourse_start_ordinal >= 0),
    discourse_end_ordinal INTEGER CHECK (discourse_end_ordinal > discourse_start_ordinal),
    pov_character_id TEXT NOT NULL,
    present_character_ids_json TEXT NOT NULL CHECK (json_valid(present_character_ids_json)),
    location_story_entity_id TEXT,
    goal TEXT NOT NULL,
    obstacle TEXT NOT NULL,
    preconditions_json TEXT NOT NULL CHECK (json_valid(preconditions_json)),
    required_actions_json TEXT NOT NULL CHECK (json_valid(required_actions_json)),
    required_choices_json TEXT NOT NULL CHECK (json_valid(required_choices_json)),
    turn TEXT NOT NULL,
    disclosure_contract_json TEXT NOT NULL CHECK (json_valid(disclosure_contract_json)),
    state_delta_requirements_json TEXT NOT NULL CHECK (json_valid(state_delta_requirements_json)),
    advances_obligation_ids_json TEXT NOT NULL CHECK (json_valid(advances_obligation_ids_json)),
    closes_obligation_ids_json TEXT NOT NULL CHECK (json_valid(closes_obligation_ids_json)),
    required_story_event_ids_json TEXT NOT NULL CHECK (json_valid(required_story_event_ids_json)),
    forbidden_story_event_ids_json TEXT NOT NULL CHECK (json_valid(forbidden_story_event_ids_json)),
    exit_state TEXT NOT NULL,
    next_preconditions_json TEXT NOT NULL CHECK (json_valid(next_preconditions_json)),
    hook TEXT NOT NULL,
    realization_constraints_json TEXT NOT NULL CHECK (json_valid(realization_constraints_json)),
    production_notes TEXT NOT NULL,
    PRIMARY KEY (plot_plan_version_id, scene_contract_id),
    UNIQUE (plot_plan_version_id, list_order)
  );

  CREATE TABLE narrative_beat_contracts (
    plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    beat_contract_id TEXT NOT NULL,
    scene_contract_id TEXT NOT NULL,
    beat_order INTEGER NOT NULL CHECK (beat_order >= 0),
    goal TEXT NOT NULL,
    action TEXT NOT NULL,
    reaction TEXT NOT NULL,
    information_change TEXT NOT NULL,
    state_delta_requirements_json TEXT NOT NULL CHECK (json_valid(state_delta_requirements_json)),
    previous_beat_contract_id TEXT,
    next_beat_contract_id TEXT,
    referenced_story_event_ids_json TEXT NOT NULL CHECK (json_valid(referenced_story_event_ids_json)),
    PRIMARY KEY (plot_plan_version_id, beat_contract_id),
    UNIQUE (plot_plan_version_id, scene_contract_id, beat_order),
    FOREIGN KEY (plot_plan_version_id, scene_contract_id)
      REFERENCES narrative_scene_contracts(plot_plan_version_id, scene_contract_id)
      DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (plot_plan_version_id, previous_beat_contract_id)
      REFERENCES narrative_beat_contracts(plot_plan_version_id, beat_contract_id)
      DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (plot_plan_version_id, next_beat_contract_id)
      REFERENCES narrative_beat_contracts(plot_plan_version_id, beat_contract_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE narrative_climax_contracts (
    plot_plan_version_id TEXT PRIMARY KEY NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    climax_contract_id TEXT NOT NULL,
    primary_plot_thread_id TEXT NOT NULL,
    protagonist_character_id TEXT NOT NULL,
    theme_question TEXT NOT NULL,
    active_choice TEXT NOT NULL,
    cost TEXT NOT NULL,
    required_setup_obligation_ids_json TEXT NOT NULL CHECK (json_valid(required_setup_obligation_ids_json)),
    predecessor_story_event_ids_json TEXT NOT NULL CHECK (json_valid(predecessor_story_event_ids_json)),
    opposing_force TEXT NOT NULL,
    failure_risk TEXT NOT NULL,
    irreversible_state_delta_requirements_json TEXT NOT NULL
      CHECK (json_valid(irreversible_state_delta_requirements_json)),
    must_resolve_obligation_ids_json TEXT NOT NULL CHECK (json_valid(must_resolve_obligation_ids_json)),
    allowed_unresolved_obligation_ids_json TEXT NOT NULL
      CHECK (json_valid(allowed_unresolved_obligation_ids_json)),
    aftermath TEXT NOT NULL,
    final_character_state TEXT NOT NULL,
    FOREIGN KEY (plot_plan_version_id, primary_plot_thread_id)
      REFERENCES narrative_plot_threads(plot_plan_version_id, plot_thread_id)
      DEFERRABLE INITIALLY DEFERRED
  );

  CREATE TABLE narrative_plot_change_sets (
    plot_change_set_id TEXT PRIMARY KEY NOT NULL,
    plot_plan_id TEXT NOT NULL REFERENCES narrative_plot_plans(plot_plan_id),
    from_plot_plan_version_id TEXT REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    to_plot_plan_version_id TEXT NOT NULL UNIQUE REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
    actor TEXT NOT NULL CHECK (actor = 'user'),
    created_at TEXT NOT NULL
  );

  CREATE TABLE narrative_plot_commands (
    idempotency_key TEXT PRIMARY KEY NOT NULL,
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    operation TEXT NOT NULL CHECK (operation = 'publishPlotPlanVersion'),
    intent_fingerprint TEXT NOT NULL,
    result_plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE narrative_plot_audit_log (
    audit_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    plot_change_set_id TEXT NOT NULL REFERENCES narrative_plot_change_sets(plot_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type = 'PlotPlanVersionPublished'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
  );
  CREATE TABLE narrative_plot_outbox (
    event_id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
    plot_plan_version_id TEXT NOT NULL REFERENCES narrative_plot_plan_versions(plot_plan_version_id),
    plot_change_set_id TEXT NOT NULL REFERENCES narrative_plot_change_sets(plot_change_set_id),
    event_type TEXT NOT NULL CHECK (event_type = 'PlotPlanVersionPublished'),
    occurred_at TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    published_at TEXT
  );

  CREATE INDEX narrative_plot_plan_versions_story_baseline_idx
    ON narrative_plot_plan_versions(story_baseline_id, version);
  CREATE INDEX narrative_plot_obligations_window_idx
    ON narrative_dramatic_obligations(plot_plan_version_id, payoff_start_ordinal, payoff_end_ordinal);
  CREATE INDEX narrative_plot_outbox_unpublished_idx
    ON narrative_plot_outbox(published_at, occurred_at);
`;
