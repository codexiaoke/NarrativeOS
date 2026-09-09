import type Database from 'better-sqlite3';

function dropSceneTreatmentSchema(database: Database.Database): void {
  dropStoryKnowledgeSchema(database);
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0049_project_agent_provider_profile_ids'",
    )
    .run();
  const mediaHandoffPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_scene_media_generation_handoff_heads'",
    )
    .get();
  if (mediaHandoffPresent !== undefined) {
    database.exec(`
      DROP TABLE production_scene_media_generation_handoff_outbox;
      DROP TABLE production_scene_media_generation_handoff_audit_log;
      DROP TABLE production_scene_media_generation_handoff_commands;
      DROP TABLE production_scene_media_generation_handoff_versions;
      DROP TABLE production_scene_media_generation_handoff_heads;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0048_project_scene_media_generation_handoff'",
    )
    .run();
  const storyboardPanelAgentPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_storyboard_panel_agent_runs'",
    )
    .get();
  if (storyboardPanelAgentPresent !== undefined) {
    database.exec(`
      DROP TABLE production_storyboard_panel_agent_outbox;
      DROP TABLE production_storyboard_panel_agent_audit_log;
      DROP TABLE production_storyboard_panel_agent_review_commands;
      DROP TABLE production_storyboard_panel_agent_adoption_panels;
      DROP TABLE production_storyboard_panel_agent_adoptions;
      DROP TABLE production_storyboard_panel_agent_candidates;
      DROP TABLE production_storyboard_panel_agent_attempts;
      DROP TABLE production_storyboard_panel_agent_runs;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0047_project_storyboard_panel_agent'",
    )
    .run();
  const sceneShotAgentPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_scene_shot_agent_runs'",
    )
    .get();
  if (sceneShotAgentPresent !== undefined) {
    database.exec(`
      DROP TABLE IF EXISTS production_scene_staging_source_review_uses;
      DROP TABLE IF EXISTS production_scene_staging_source_reviews;
      DELETE FROM schema_migrations WHERE migration_id = '0078_project_staging_source_reviews';
      DROP TABLE production_scene_shot_agent_outbox;
      DROP TABLE production_scene_shot_agent_audit_log;
      DROP TABLE production_scene_shot_agent_review_commands;
      DROP TABLE production_scene_shot_agent_adoption_plans;
      DROP TABLE production_scene_shot_agent_adoptions;
      DROP TABLE production_scene_shot_agent_candidates;
      DROP TABLE production_scene_shot_agent_attempts;
      DROP TABLE production_scene_shot_agent_runs;
    `);
  }
  database
    .prepare("DELETE FROM schema_migrations WHERE migration_id = '0046_project_scene_shot_agent'")
    .run();
  const sceneDirectingAgentPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_scene_directing_agent_runs'",
    )
    .get();
  if (sceneDirectingAgentPresent !== undefined) {
    database.exec(`
      DROP TABLE production_scene_directing_agent_outbox;
      DROP TABLE production_scene_directing_agent_audit_log;
      DROP TABLE production_scene_directing_agent_review_commands;
      DROP TABLE production_scene_directing_agent_adoptions;
      DROP TABLE production_scene_directing_agent_candidates;
      DROP TABLE production_scene_directing_agent_attempts;
      DROP TABLE production_scene_directing_agent_runs;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0045_project_scene_directing_agent'",
    )
    .run();
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0044_project_legacy_scene_planning_candidate_cleanup'",
    )
    .run();
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0043_project_legacy_plot_stage_candidate_cleanup'",
    )
    .run();
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0042_project_episodic_screenplay_binding_repair'",
    )
    .run();
  const episodicScreenplayPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_screenplay_agent_run_episodes'",
    )
    .get();
  if (episodicScreenplayPresent !== undefined) {
    database.exec(`
      DROP TABLE narrative_screenplay_generation_retry_commands;
      DROP TABLE narrative_screenplay_generation_attempts;
      DROP TABLE narrative_screenplay_generation_entries;
      DROP TABLE narrative_screenplay_generation_batches;
      DROP TABLE narrative_screenplay_agent_run_episodes;
      DROP TABLE narrative_screenplay_episode_bindings;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0041_project_episodic_screenplay'",
    )
    .run();
  const episodeContractsPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_episode_contracts'",
    )
    .get();
  if (episodeContractsPresent !== undefined) {
    database.exec('DROP TABLE narrative_episode_contracts;');
  }
  database
    .prepare("DELETE FROM schema_migrations WHERE migration_id = '0040_project_episode_contracts'")
    .run();
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_scene_treatments'",
    )
    .get();
  if (present !== undefined) database.exec('DROP TABLE narrative_scene_treatments;');
  database
    .prepare("DELETE FROM schema_migrations WHERE migration_id = '0039_project_scene_treatments'")
    .run();
}

export function dropStoryKnowledgeSchema(database: Database.Database): void {
  for (const table of [
    'agent_runs',
    'narrative_stage_agent_runs',
    'narrative_plot_stage_agent_runs',
    'narrative_screenplay_agent_runs',
    'narrative_screenplay_generation_batches',
    'production_scene_directing_agent_runs',
    'production_scene_shot_agent_runs',
    'production_storyboard_panel_agent_runs',
  ]) {
    const columns = database.pragma(`table_info(${table})`) as { name: string }[];
    if (columns.some((column) => column.name === 'reasoning_effort'))
      database.exec(`ALTER TABLE ${table} DROP COLUMN reasoning_effort`);
  }
  database.exec(
    "DELETE FROM schema_migrations WHERE migration_id = '0079_project_agent_reasoning_effort'",
  );
  database.exec(`
    DROP TABLE IF EXISTS production_scene_staging_source_review_uses;
    DROP TABLE IF EXISTS production_scene_staging_source_reviews;
    DELETE FROM schema_migrations WHERE migration_id = '0078_project_staging_source_reviews';
  `);
  database.exec(`DROP TABLE IF EXISTS director_video_prompt_versions;
    DROP TABLE IF EXISTS director_video_prompts;
    DROP TABLE IF EXISTS director_shot_confirmations;
    DELETE FROM schema_migrations WHERE migration_id IN ('0076_project_director_confirmations','0077_project_director_prompt_history');`);
  const scopeColumn = database
    .prepare(
      "SELECT 1 FROM pragma_table_info('production_autonomous_scene_creation_runs') WHERE name = 'directing_scope'",
    )
    .get();
  if (scopeColumn !== undefined)
    database.exec(
      'ALTER TABLE production_autonomous_scene_creation_runs DROP COLUMN directing_scope',
    );
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0075_project_directing_revision_scope'",
    )
    .run();
  database.exec(`
    DROP TABLE IF EXISTS production_scene_shot_quality_reviews;
    DELETE FROM schema_migrations WHERE migration_id = '0074_project_shot_quality_reviews';
  `);
  for (const table of [
    'production_scene_directing_agent_runs',
    'production_scene_shot_agent_runs',
    'production_storyboard_panel_agent_runs',
  ]) {
    const column = database
      .prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = 'error_message'`)
      .get();
    if (column !== undefined) database.exec(`ALTER TABLE ${table} DROP COLUMN error_message`);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0073_project_production_agent_failures'",
    )
    .run();
  database.exec(`
    DELETE FROM schema_migrations WHERE migration_id = '0072_project_production_design';
    DROP TABLE IF EXISTS project_settings_versions;
    DELETE FROM schema_migrations WHERE migration_id = '0071_project_settings';
    DROP TABLE IF EXISTS project_creative_brief_commands;
    DROP TABLE IF EXISTS project_creative_brief_versions;
    DELETE FROM schema_migrations WHERE migration_id = '0070_project_creative_brief';
  `);
  database.exec(`
    DROP TABLE IF EXISTS creative_document_command_receipts;
    DELETE FROM schema_migrations WHERE migration_id = '0069_project_creative_document_commands';
  `);
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0068_project_media_asset_slot_repair'",
    )
    .run();
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0067_project_media_artifact_capacity'",
    )
    .run();
  const mediaGenerationPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'media_generation_jobs'",
    )
    .get();
  if (mediaGenerationPresent !== undefined) {
    database.exec(`
      DROP TABLE media_generation_events;
      DROP TABLE media_asset_bindings;
      DROP TABLE media_asset_versions;
      DROP TABLE media_assets;
      DROP TABLE media_generation_candidates;
      DROP TABLE media_generation_attempts;
      DROP TABLE media_generation_jobs;
      DROP TABLE media_generation_preset_versions;
      DROP TABLE media_generation_presets;
      DROP TABLE media_prompt_template_versions;
      DROP TABLE media_prompt_templates;
    `);
  }
  database
    .prepare("DELETE FROM schema_migrations WHERE migration_id = '0066_project_media_generation'")
    .run();
  const promptAssetsPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'prompt_compilations'",
    )
    .get();
  if (promptAssetsPresent !== undefined) {
    database.exec(`
      DROP TABLE prompt_compilations;
      DROP TABLE prompt_template_bindings;
      DROP TABLE prompt_template_versions;
      DROP TABLE prompt_templates;
      DROP TABLE creative_asset_versions;
      DROP TABLE creative_assets;
    `);
  }
  database
    .prepare("DELETE FROM schema_migrations WHERE migration_id = '0065_project_prompt_assets'")
    .run();
  const creativeDocumentsPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'creative_documents'",
    )
    .get();
  if (creativeDocumentsPresent !== undefined) {
    database.exec(`
      DROP TABLE creative_document_outbox;
      DROP TABLE creative_document_commits;
      DROP TABLE creative_document_dependencies;
      DROP TABLE creative_document_versions;
      DROP TABLE creative_documents;
    `);
  }
  database
    .prepare("DELETE FROM schema_migrations WHERE migration_id = '0064_project_creative_documents'")
    .run();
  const mainAgentStorylinePresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_storyline_design_versions'",
    )
    .get();
  if (mainAgentStorylinePresent !== undefined) {
    database.exec(`
      DROP TABLE narrative_main_agent_storyline_commits;
      DROP TABLE narrative_storyline_event_members;
      DROP TABLE narrative_storyline_design_bindings;
      DROP TABLE narrative_storyline_design_versions;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0063_project_main_agent_storyline'",
    )
    .run();
  const mainAgentCharacterPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_character_design_versions'",
    )
    .get();
  if (mainAgentCharacterPresent !== undefined) {
    database.exec(`
      DROP TABLE narrative_main_agent_character_commits;
      DROP TABLE narrative_character_relationship_members;
      DROP TABLE narrative_character_design_members;
      DROP TABLE narrative_character_design_bindings;
      DROP TABLE narrative_character_design_versions;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0062_project_main_agent_character'",
    )
    .run();
  const completeStoryColumn = database
    .prepare("SELECT 1 AS present FROM pragma_table_info('story_design_versions') WHERE name = ?")
    .get('complete_story_json');
  if (completeStoryColumn !== undefined) {
    database.exec('ALTER TABLE story_design_versions DROP COLUMN complete_story_json;');
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0061_project_complete_story_design'",
    )
    .run();
  const mainAgentStoryCommitsPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_main_agent_story_commits'",
    )
    .get();
  if (mainAgentStoryCommitsPresent !== undefined) {
    database.exec('DROP TABLE narrative_main_agent_story_commits;');
  }
  database
    .prepare("DELETE FROM schema_migrations WHERE migration_id = '0060_project_main_agent_story'")
    .run();
  const autonomousStoryTargetsPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_autonomous_story_creation_targets'",
    )
    .get();
  if (autonomousStoryTargetsPresent !== undefined) {
    database.exec('DROP TABLE narrative_autonomous_story_creation_targets;');
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0059_project_autonomous_story_target'",
    )
    .run();
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0058_project_autonomous_screenplay_target'",
    )
    .run();
  const autonomousProjectCreationPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'project_autonomous_creation_runs'",
    )
    .get();
  if (autonomousProjectCreationPresent !== undefined) {
    database.exec(`
      DROP TABLE project_autonomous_creation_events;
      DROP TABLE project_autonomous_creation_items;
      DROP TABLE project_autonomous_creation_runs;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0057_project_autonomous_creation'",
    )
    .run();
  const scenePanelImagesPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_scene_panel_image_runs'",
    )
    .get();
  if (scenePanelImagesPresent !== undefined) {
    database.exec(`
      DROP TABLE production_scene_panel_image_events;
      DROP TABLE production_scene_panel_image_commands;
      DROP TABLE production_generated_panel_adoptions;
      DROP TABLE production_scene_panel_image_units;
      DROP TABLE production_scene_panel_image_runs;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0056_project_scene_panel_image_generation'",
    )
    .run();
  const generatedArtifactsPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'artifact_generated_operations'",
    )
    .get();
  if (generatedArtifactsPresent !== undefined) {
    database.exec('DROP TABLE artifact_generated_operations;');
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0055_project_generated_artifacts'",
    )
    .run();
  const autonomousProductionCreationPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_autonomous_scene_creation_runs'",
    )
    .get();
  if (autonomousProductionCreationPresent !== undefined) {
    database.exec(`
      DROP TABLE production_autonomous_scene_creation_events;
      DROP TABLE production_autonomous_scene_creation_runs;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0054_project_autonomous_scene_creation'",
    )
    .run();
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0053_project_autonomous_story_repair'",
    )
    .run();
  const autonomousCreationPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_autonomous_story_creation_runs'",
    )
    .get();
  if (autonomousCreationPresent !== undefined) {
    database.exec(`
      DROP TABLE narrative_autonomous_story_creation_events;
      DROP TABLE narrative_autonomous_story_creation_runs;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0052_project_autonomous_story_creation'",
    )
    .run();
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'story_knowledge_ontology_packages'",
    )
    .get();
  if (present !== undefined) {
    database.exec(`
      DROP TABLE IF EXISTS story_knowledge_event_effects;
      DROP TABLE IF EXISTS story_knowledge_event_revision_evidence;
      DROP TABLE IF EXISTS story_knowledge_fact_evidence;
      DROP TABLE IF EXISTS story_knowledge_evidence_links;
      DROP TABLE IF EXISTS story_knowledge_fact_terminations;
      DROP TABLE IF EXISTS story_knowledge_facts;
      DROP TABLE IF EXISTS story_knowledge_event_causes;
      DROP TABLE IF EXISTS story_knowledge_event_participants;
      DROP TABLE IF EXISTS story_knowledge_event_revisions;
      DROP TABLE IF EXISTS story_knowledge_events;
      DROP TABLE IF EXISTS story_knowledge_evidence;
      DROP TABLE IF EXISTS story_knowledge_relationship_participants;
      DROP TABLE IF EXISTS story_knowledge_relationships;
      DROP TABLE IF EXISTS story_knowledge_node_revisions;
      DROP TABLE IF EXISTS story_knowledge_nodes;
      DROP TABLE IF EXISTS story_knowledge_change_sets;
      DROP TABLE IF EXISTS story_knowledge_project_heads;
      DROP TABLE IF EXISTS story_knowledge_canon_revisions;
      DROP TABLE IF EXISTS story_knowledge_branches;
      DROP TABLE IF EXISTS story_knowledge_ontology_predicate_object_types;
      DROP TABLE IF EXISTS story_knowledge_ontology_predicates;
      DROP TABLE IF EXISTS story_knowledge_ontology_relationship_role_node_types;
      DROP TABLE IF EXISTS story_knowledge_ontology_relationship_roles;
      DROP TABLE IF EXISTS story_knowledge_ontology_relationship_types;
      DROP TABLE IF EXISTS story_knowledge_ontology_event_types;
      DROP TABLE IF EXISTS story_knowledge_ontology_node_types;
      DROP TABLE IF EXISTS story_knowledge_ontology_packages;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0051_project_story_knowledge_versioned_links'",
    )
    .run();
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0050_project_story_knowledge_kernel'",
    )
    .run();
}

export function dropScreenplayAgentSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_screenplay_agent_runs'",
    )
    .get();
  if (present !== undefined) {
    database.exec(`
      DROP TABLE narrative_screenplay_agent_outbox;
      DROP TABLE narrative_screenplay_agent_audit_log;
      DROP TABLE narrative_screenplay_agent_review_commands;
      DROP TABLE narrative_screenplay_agent_adoptions;
      DROP TABLE narrative_screenplay_agent_messages;
      DROP TABLE narrative_screenplay_agent_candidates;
      DROP TABLE narrative_screenplay_agent_runs;
    `);
  }
  database
    .prepare("DELETE FROM schema_migrations WHERE migration_id = '0038_project_screenplay_agent'")
    .run();
}

export function dropVisualClassificationSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropVisualBibleSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_visual_vocabulary_releases'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE production_visual_classification_outbox;
    DROP TABLE production_visual_classification_audit_log;
    DROP TABLE production_visual_classification_commands;
    DROP TABLE production_visual_classification_impact_items;
    DROP TABLE production_visual_classification_impact_assessments;
    DROP TABLE production_visual_classification_change_items;
    DROP TABLE production_visual_classification_change_sets;
    DROP TABLE production_visual_classification_dependencies;
    DROP TABLE production_visual_classification_bindings;
    DROP TABLE production_visual_classification_palette_moods;
    DROP TABLE production_visual_classification_motion_styles;
    DROP TABLE production_visual_classification_render_techniques;
    DROP TABLE production_visual_classification_style_families;
    DROP TABLE production_visual_classification_versions;
    DROP TABLE production_visual_classifications;
    DROP TABLE production_visual_term_versions;
    DROP TABLE production_visual_term_identities;
    DROP TABLE production_visual_vocabulary_releases;
    DELETE FROM schema_migrations WHERE migration_id = '0014_project_visual_classification';
  `);
}

export function dropStoryAgentSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropStoryCoreWorkbenchSchema(database);
  dropStoryDevelopmentWorkflowSchema(database);
  const present = database
    .prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'agent_runs'")
    .get();
  if (present === undefined) {
    database
      .prepare(
        "DELETE FROM schema_migrations WHERE migration_id IN ('0024_project_story_architect_agent', '0025_project_deepseek_cloud_provider')",
      )
      .run();
    return;
  }
  database.exec(`
    DROP TABLE narrative_story_agent_outbox;
    DROP TABLE narrative_story_agent_audit_log;
    DROP TABLE narrative_story_agent_review_commands;
    DROP TABLE narrative_story_core_adoptions;
    DROP TABLE narrative_story_core_candidates;
    DROP TABLE agent_attempts;
    DROP TABLE agent_runs;
    DROP TABLE agent_compiled_prompts;
    DROP TABLE agent_context_snapshots;
    ALTER TABLE story_design_versions DROP COLUMN theme_direction;
    DELETE FROM schema_migrations
    WHERE migration_id IN (
      '0024_project_story_architect_agent', '0025_project_deepseek_cloud_provider'
    );
  `);
}

function dropStoryCoreWorkbenchSchema(database: Database.Database): void {
  const messagesPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_story_core_messages'",
    )
    .get();
  if (messagesPresent !== undefined) {
    database.exec('DROP TABLE narrative_story_core_messages;');
  }
  const storyCoreColumn = database
    .prepare("SELECT 1 AS present FROM pragma_table_info('story_design_versions') WHERE name = ?")
    .get('story_core_json');
  if (storyCoreColumn !== undefined) {
    database.exec('ALTER TABLE story_design_versions DROP COLUMN story_core_json;');
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0033_project_story_core_workbench'",
    )
    .run();
}

export function dropStoryDevelopmentWorkflowSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropWorldStorylineStageAgentSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_story_workflow_runs'",
    )
    .get();
  if (present === undefined) {
    database
      .prepare(
        "DELETE FROM schema_migrations WHERE migration_id = '0026_project_story_development_workflow'",
      )
      .run();
    return;
  }
  database.exec(`
    DROP TABLE narrative_story_workflow_outbox;
    DROP TABLE narrative_story_workflow_audit_log;
    DROP TABLE narrative_story_workflow_commands;
    DROP TABLE narrative_story_workflow_stage_completions;
    DROP TABLE narrative_story_workflow_runs;
    DELETE FROM schema_migrations
      WHERE migration_id = '0026_project_story_development_workflow';
  `);
}

export function dropWorldStorylineStageAgentSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropPlotSceneStageAgentSchema(database);
  dropCharacterWorldDossierSchema(database);
  const worldMessagesPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_stage_agent_messages'",
    )
    .get();
  if (worldMessagesPresent !== undefined) {
    database.exec('DROP TABLE narrative_stage_agent_messages;');
    const instructionColumn = database
      .prepare(
        "SELECT 1 AS present FROM pragma_table_info('narrative_stage_agent_runs') WHERE name = ?",
      )
      .get('instruction');
    if (instructionColumn !== undefined) {
      database.exec('ALTER TABLE narrative_stage_agent_runs DROP COLUMN instruction;');
    }
  }
  database
    .prepare("DELETE FROM schema_migrations WHERE migration_id = '0034_project_world_workbench'")
    .run();
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_stage_agent_runs'",
    )
    .get();
  if (present === undefined) {
    database
      .prepare(
        "DELETE FROM schema_migrations WHERE migration_id = '0027_project_world_storyline_stage_agents'",
      )
      .run();
    return;
  }
  database.exec(`
    DROP TABLE narrative_stage_agent_outbox;
    DROP TABLE narrative_stage_agent_audit_log;
    DROP TABLE narrative_stage_agent_review_commands;
    DROP TABLE narrative_stage_agent_adoption_steps;
    DROP TABLE narrative_stage_agent_adoptions;
    DROP TABLE narrative_stage_agent_candidates;
    DROP TABLE narrative_stage_agent_attempts;
    DROP TABLE narrative_stage_agent_runs;
    DROP TABLE narrative_stage_agent_compiled_prompts;
    DROP TABLE narrative_stage_agent_context_snapshots;
    DELETE FROM schema_migrations
      WHERE migration_id = '0027_project_world_storyline_stage_agents';
  `);
}

function dropCharacterWorldDossierSchema(database: Database.Database): void {
  dropCausalStorylineSchema(database);
  const commandsPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_world_changeset_commands'",
    )
    .get();
  if (commandsPresent !== undefined) {
    database.exec(`
      DROP TABLE narrative_world_changeset_outbox;
      DROP TABLE narrative_world_changeset_audit_log;
      DROP TABLE narrative_world_changeset_commands;
    `);
  }
  const profileColumn = database
    .prepare("SELECT 1 AS present FROM pragma_table_info('story_entity_versions') WHERE name = ?")
    .get('narrative_profile_json');
  if (profileColumn !== undefined) {
    database.exec('ALTER TABLE story_entity_versions DROP COLUMN narrative_profile_json;');
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0035_project_character_world_dossiers'",
    )
    .run();
}

function dropCausalStorylineSchema(database: Database.Database): void {
  const commandsPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_storyline_changeset_commands'",
    )
    .get();
  if (commandsPresent !== undefined) {
    database.exec(`
      DROP TABLE narrative_storyline_changeset_outbox;
      DROP TABLE narrative_storyline_changeset_audit_log;
      DROP TABLE narrative_storyline_changeset_commands;
      DROP TABLE story_event_state_deltas;
      DROP TABLE story_event_version_evidence;
    `);
  }
  for (const column of ['outcome', 'turn', 'action', 'trigger', 'objective']) {
    const present = database
      .prepare("SELECT 1 AS present FROM pragma_table_info('story_event_versions') WHERE name = ?")
      .get(column);
    if (present !== undefined) {
      database.exec(`ALTER TABLE story_event_versions DROP COLUMN ${column};`);
    }
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0036_project_causal_storyline_changesets'",
    )
    .run();
}

export function dropPlotSceneStageAgentSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropPlotStageConversationSchema(database);
  dropStoryFinalizationSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_plot_stage_agent_runs'",
    )
    .get();
  if (present === undefined) {
    database
      .prepare(
        "DELETE FROM schema_migrations WHERE migration_id = '0028_project_plot_scene_stage_agents'",
      )
      .run();
    return;
  }
  database.exec(`
    DROP TABLE narrative_plot_stage_agent_outbox;
    DROP TABLE narrative_plot_stage_agent_audit_log;
    DROP TABLE narrative_plot_stage_agent_review_commands;
    DROP TABLE narrative_plot_stage_agent_adoptions;
    DROP TABLE narrative_plot_stage_agent_candidates;
    DROP TABLE narrative_plot_stage_agent_runs;
    ALTER TABLE narrative_plot_plan_versions DROP COLUMN scene_content_hash;
    ALTER TABLE narrative_plot_plan_versions DROP COLUMN structure_content_hash;
    DELETE FROM schema_migrations
      WHERE migration_id = '0028_project_plot_scene_stage_agents';
  `);
}

function dropPlotStageConversationSchema(database: Database.Database): void {
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_plot_stage_agent_messages'",
    )
    .get();
  if (present !== undefined) {
    database.exec('DROP TABLE narrative_plot_stage_agent_messages;');
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0037_project_plot_stage_conversation'",
    )
    .run();
}

export function dropStoryFinalizationSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropCreativeBriefAgentSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_story_finalizations'",
    )
    .get();
  if (present === undefined) {
    database
      .prepare(
        "DELETE FROM schema_migrations WHERE migration_id = '0029_project_story_finalization'",
      )
      .run();
    return;
  }
  database.exec(`
    DROP TABLE narrative_story_finalization_outbox;
    DROP TABLE narrative_story_finalization_audit_log;
    DROP TABLE narrative_story_finalization_commands;
    DROP TABLE narrative_script_handoff_versions;
    DROP TABLE narrative_story_validation_report_versions;
    DROP TABLE narrative_story_finalizations;
    DELETE FROM schema_migrations
      WHERE migration_id = '0029_project_story_finalization';
  `);
}

export function dropCreativeBriefAgentSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropCreativeBriefResearchSchema(database);
  const conversationPresent = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_creative_brief_messages'",
    )
    .get();
  if (conversationPresent !== undefined) {
    database.exec('DROP TABLE narrative_creative_brief_messages;');
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0031_project_creative_brief_conversation'",
    )
    .run();
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_creative_brief_agent_runs'",
    )
    .get();
  if (present === undefined) {
    database
      .prepare(
        "DELETE FROM schema_migrations WHERE migration_id = '0030_project_creative_brief_agent'",
      )
      .run();
    return;
  }
  database.exec(`
    DROP TABLE narrative_creative_brief_agent_outbox;
    DROP TABLE narrative_creative_brief_agent_audit_log;
    DROP TABLE narrative_creative_brief_review_commands;
    DROP TABLE narrative_creative_brief_adoptions;
    DROP TABLE narrative_creative_brief_candidates;
    DROP TABLE narrative_creative_brief_agent_runs;
    DELETE FROM schema_migrations
      WHERE migration_id = '0030_project_creative_brief_agent';
  `);
}

function dropCreativeBriefResearchSchema(database: Database.Database): void {
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_creative_research_dossiers'",
    )
    .get();
  if (present !== undefined) {
    database.exec(`
      DROP TABLE narrative_creative_research_outbox;
      DROP TABLE narrative_creative_research_audit_log;
      DROP TABLE narrative_creative_research_sources;
      DROP TABLE narrative_creative_research_tasks;
      DROP TABLE narrative_creative_research_dossiers;
      DROP TABLE durable_operation_attempts;
      DROP TABLE durable_operations;
    `);
  }
  database
    .prepare(
      "DELETE FROM schema_migrations WHERE migration_id = '0032_project_creative_brief_research'",
    )
    .run();
}

export function dropVisualBibleSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropDirectingKnowledgeBindingSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_visual_bibles'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE production_visual_bible_outbox;
    DROP TABLE production_visual_bible_audit_log;
    DROP TABLE production_visual_bible_commands;
    DROP TABLE production_visual_bible_release_dependencies;
    DROP TABLE production_visual_bible_release_bindings;
    DROP TABLE production_visual_bible_releases;
    DROP TABLE production_visual_bible_impact_items;
    DROP TABLE production_visual_bible_impact_assessments;
    DROP TABLE production_visual_bible_change_items;
    DROP TABLE production_visual_bible_change_sets;
    DROP TABLE production_visual_bible_bindings;
    DROP TABLE production_visual_bible_members;
    DROP TABLE production_visual_bible_versions;
    DROP TABLE production_visual_look_binding_versions;
    DROP TABLE production_visual_look_bindings;
    DROP TABLE production_visual_continuity_group_versions;
    DROP TABLE production_visual_continuity_groups;
    DROP TABLE production_visual_look_versions;
    DROP TABLE production_visual_looks;
    DROP TABLE production_visual_style_bible_versions;
    DROP TABLE production_visual_style_bibles;
    DROP TABLE production_visual_bibles;
    DELETE FROM schema_migrations WHERE migration_id = '0015_project_visual_bible';
  `);
}

export function dropDirectingKnowledgeBindingSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropDirectingPlansSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'project_directing_knowledge_bindings'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE project_directing_knowledge_outbox;
    DROP TABLE project_directing_knowledge_audit_log;
    DROP TABLE project_directing_knowledge_commands;
    DROP TABLE project_directing_knowledge_current_bindings;
    DROP TABLE project_directing_knowledge_binding_versions;
    DROP TABLE project_directing_knowledge_bindings;
    DELETE FROM schema_migrations WHERE migration_id = '0016_project_directing_knowledge';
  `);
}

export function dropDirectingPlansSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropShotContractsSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_directing_plan_identities'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE production_directing_plan_outbox;
    DROP TABLE production_directing_plan_audit_log;
    DROP TABLE production_directing_plan_commands;
    DROP TABLE production_directing_plan_impact_items;
    DROP TABLE production_directing_plan_impact_assessments;
    DROP TABLE production_directing_plan_change_fields;
    DROP TABLE production_directing_plan_change_sets;
    DROP TABLE production_directing_plan_anchor_refs;
    DROP TABLE production_directing_plan_dependencies;
    DROP TABLE production_directing_plan_versions;
    DROP TABLE production_directing_plan_identities;
    DELETE FROM schema_migrations WHERE migration_id = '0017_project_directing_plans';
  `);
}

export function dropShotContractsSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropStoryboardPanelsSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_shots'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE production_shot_outbox;
    DROP TABLE production_shot_audit_log;
    DROP TABLE production_shot_commands;
    DROP TABLE production_shot_impact_items;
    DROP TABLE production_shot_impact_assessments;
    DROP TABLE production_shot_change_fields;
    DROP TABLE production_shot_change_sets;
    DROP TABLE production_shot_sequence_items;
    DROP TABLE production_shot_sequence_versions;
    DROP TABLE production_shot_sequences;
    DROP TABLE production_shot_lineage;
    DROP TABLE production_shot_plan_concept_refs;
    DROP TABLE production_shot_plan_subject_refs;
    DROP TABLE production_shot_plan_anchor_refs;
    DROP TABLE production_shot_plan_dependencies;
    DROP TABLE production_shot_plan_versions;
    DROP TABLE production_shots;
    DELETE FROM schema_migrations WHERE migration_id = '0018_project_shot_contracts';
  `);
}

export function dropStoryboardPanelsSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropStoryboardReleaseSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_storyboard_draft_sessions'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE production_storyboard_outbox;
    DROP TABLE production_storyboard_audit_log;
    DROP TABLE production_storyboard_commands;
    DROP TABLE production_storyboard_impact_items;
    DROP TABLE production_storyboard_impact_assessments;
    DROP TABLE production_storyboard_change_fields;
    DROP TABLE production_storyboard_change_sets;
    DROP TABLE production_storyboard_timing_panel_refs;
    DROP TABLE production_storyboard_timing_items;
    DROP TABLE production_storyboard_timing_plan_versions;
    DROP TABLE production_storyboard_timing_plans;
    DROP TABLE production_storyboard_panel_anchor_refs;
    DROP TABLE production_storyboard_panel_versions;
    DROP TABLE production_storyboard_panels;
    DROP TABLE production_storyboard_draft_checkpoints;
    DROP TABLE production_storyboard_draft_sessions;
    DELETE FROM schema_migrations WHERE migration_id = '0019_project_storyboard_panels_timing';
  `);
}

export function dropStoryboardReleaseSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropContinuousDialogueSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_storyboard_continuity_reports'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE production_storyboard_release_outbox;
    DROP TABLE production_storyboard_release_audit_log;
    DROP TABLE production_storyboard_release_commands;
    DROP TABLE production_storyboard_release_impact_items;
    DROP TABLE production_storyboard_release_impact_assessments;
    DROP TABLE production_storyboard_release_change_fields;
    DROP TABLE production_storyboard_release_change_sets;
    DROP TABLE production_storyboard_release_refs;
    DROP TABLE production_storyboard_release_bindings;
    DROP TABLE production_storyboard_releases;
    DROP TABLE production_storyboard_animatic_cues;
    DROP TABLE production_storyboard_animatic_clips;
    DROP TABLE production_storyboard_animatic_timeline_versions;
    DROP TABLE production_storyboard_animatic_timelines;
    DROP TABLE production_storyboard_intentional_deviation_versions;
    DROP TABLE production_storyboard_intentional_deviations;
    DROP TABLE production_storyboard_continuity_report_items;
    DROP TABLE production_storyboard_continuity_obligation_versions;
    DROP TABLE production_storyboard_continuity_edges;
    DROP TABLE production_storyboard_continuity_states;
    DROP TABLE production_storyboard_continuity_report_versions;
    DROP TABLE production_storyboard_continuity_reports;
    DELETE FROM schema_migrations WHERE migration_id = '0020_project_storyboard_continuity_release';
  `);
}

export function dropDeliveryScriptReleaseSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropVisualClassificationSchema(database);
  dropContinuousDialogueSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'project_delivery_brief_releases'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE narrative_script_release_outbox;
    DROP TABLE narrative_script_release_audit_log;
    DROP TABLE narrative_script_release_commands;
    DROP TABLE narrative_script_release_impact_evidence;
    DROP TABLE narrative_script_release_impact_items;
    DROP TABLE narrative_script_release_impact_assessments;
    DROP TABLE narrative_script_release_change_item_kinds;
    DROP TABLE narrative_script_release_change_item_fields;
    DROP TABLE narrative_script_release_change_items;
    DROP TABLE narrative_script_release_change_sets;
    DROP TABLE narrative_script_release_dependency_members;
    DROP TABLE narrative_script_release_dependency_fields;
    DROP TABLE narrative_script_release_dependencies;
    DROP TABLE narrative_script_release_policy_refs;
    DROP TABLE narrative_script_release_members;
    DROP TABLE narrative_script_release_bindings;
    DROP TABLE narrative_script_releases;
    DROP TABLE project_delivery_brief_outbox;
    DROP TABLE project_delivery_brief_audit_log;
    DROP TABLE project_delivery_brief_commands;
    DROP TABLE project_delivery_brief_policy_refs;
    DROP TABLE project_delivery_brief_bindings;
    DROP TABLE project_delivery_brief_releases;
    DELETE FROM schema_migrations WHERE migration_id = '0013_project_delivery_script_release';
  `);
}

export function dropContinuousDialogueSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropWorkflowCatalogSchema(database);
  dropStoryboardAnimaticOccurrenceTransitionsSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_dialogue_line_performance'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE narrative_script_release_flow_change_item_kinds;
    DROP TABLE narrative_script_release_flow_change_item_fields;
    DROP TABLE narrative_script_release_flow_change_items;
    DROP TABLE narrative_script_release_flow_members;
    DROP TABLE narrative_script_release_dialogue_flow_locks;
    DROP TABLE narrative_dialogue_interactions;
    DROP TABLE narrative_script_performance_beat_characters;
    DROP TABLE narrative_script_performance_beats;
    DROP TABLE narrative_dialogue_line_performance;
    DELETE FROM schema_migrations WHERE migration_id = '0021_project_continuous_dialogue';
  `);
}

export function dropWorkflowCatalogSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropStoryAgentSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'execution_workflow_import_candidates'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE execution_workflow_outbox;
    DROP TABLE execution_workflow_audit_log;
    DROP TABLE execution_workflow_commands;
    DROP TABLE execution_workflow_profile_versions;
    DROP TABLE execution_workflow_profiles;
    DROP TABLE execution_workflow_dependency_reviews;
    DROP TABLE execution_workflow_validation_reports;
    DROP TABLE execution_workflow_import_candidates;
    DELETE FROM schema_migrations WHERE migration_id = '0022_project_workflow_catalog';
  `);
}

export function dropStoryboardAnimaticOccurrenceTransitionsSchema(
  database: Database.Database,
): void {
  dropSceneTreatmentSchema(database);
  dropStoryAgentSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'production_storyboard_animatic_occurrence_transitions'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE production_storyboard_animatic_occurrence_transitions;
    DELETE FROM schema_migrations
    WHERE migration_id = '0023_project_storyboard_animatic_occurrence_transitions';
  `);
}

export function dropStructuredScriptSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropDeliveryScriptReleaseSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_structured_scripts'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE narrative_script_outbox;
    DROP TABLE narrative_script_audit_log;
    DROP TABLE narrative_script_commands;
    DROP TABLE narrative_script_change_sets;
    DROP TABLE narrative_dialogue_lines;
    DROP TABLE narrative_script_action_blocks;
    DROP TABLE narrative_script_beats;
    DROP TABLE narrative_script_scenes;
    DROP TABLE narrative_structured_script_versions;
    DROP TABLE narrative_structured_scripts;
    DELETE FROM schema_migrations WHERE migration_id = '0012_project_structured_script';
  `);
}

export function dropPlotContractSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropStructuredScriptSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_plot_plans'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE narrative_plot_outbox;
    DROP TABLE narrative_plot_audit_log;
    DROP TABLE narrative_plot_commands;
    DROP TABLE narrative_plot_change_sets;
    DROP TABLE narrative_climax_contracts;
    DROP TABLE narrative_beat_contracts;
    DROP TABLE narrative_scene_contracts;
    DROP TABLE narrative_arc_contracts;
    DROP TABLE narrative_dramatic_obligations;
    DROP TABLE narrative_plot_threads;
    DROP TABLE narrative_plot_plan_versions;
    DROP TABLE narrative_plot_plans;
    DELETE FROM schema_migrations WHERE migration_id = '0011_project_plot_contracts';
  `);
}

export function dropEpistemicDisclosureSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropPlotContractSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'narrative_propositions'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE narrative_cognition_outbox;
    DROP TABLE narrative_cognition_audit_log;
    DROP TABLE narrative_cognition_commands;
    DROP TABLE story_baseline_disclosure_terminations;
    DROP TABLE story_baseline_disclosure_states;
    DROP TABLE story_baseline_epistemic_terminations;
    DROP TABLE story_baseline_epistemic_states;
    DROP TABLE story_baseline_proposition_versions;
    DROP TABLE narrative_cognition_evidence;
    DROP TABLE narrative_disclosure_state_terminations;
    DROP TABLE narrative_audience_disclosure_states;
    DROP TABLE narrative_epistemic_state_terminations;
    DROP TABLE narrative_character_epistemic_states;
    DROP TABLE narrative_proposition_versions;
    DROP TABLE narrative_propositions;
    DELETE FROM schema_migrations WHERE migration_id = '0010_project_epistemic_disclosure';
  `);
}

export function dropTemporalNarrativeGraphSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropEpistemicDisclosureSchema(database);
  const present = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'story_graph_baselines'",
    )
    .get();
  if (present === undefined) return;
  database.exec(`
    DROP TABLE narrative_graph_outbox;
    DROP TABLE narrative_graph_audit_log;
    DROP TABLE narrative_graph_commands;
    DROP TABLE story_baseline_assertion_terminations;
    DROP TABLE story_baseline_assertions;
    DROP TABLE story_baseline_event_versions;
    DROP TABLE story_baseline_entity_versions;
    DROP TABLE story_evidence;
    DROP TABLE story_assertion_terminations;
    DROP TABLE story_assertions;
    DROP TABLE story_event_participants;
    DROP TABLE story_event_versions;
    DROP TABLE story_events;
    DROP TABLE story_entity_versions;
    DROP TABLE story_entities;
    DROP TABLE story_graph_baselines;
    DROP TABLE narrative_fact_change_sets;
    DROP TABLE narrative_reality_frames;
    DROP TABLE narrative_story_branches;
    ALTER TABLE story_baselines DROP COLUMN main_reality_frame_id;
    DELETE FROM schema_migrations WHERE migration_id = '0009_project_temporal_narrative_graph';
  `);
}

export function dropNarrativeOntologySchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropTemporalNarrativeGraphSchema(database);
  database.exec(`
    DROP TABLE narrative_ontology_outbox;
    DROP TABLE narrative_ontology_audit_log;
    DROP TABLE narrative_ontology_bindings;
    DROP TABLE narrative_ontology_binding_versions;
    DROP TABLE narrative_ontology_relation_ranges;
    DROP TABLE narrative_ontology_relation_domains;
    DROP TABLE narrative_ontology_relation_definitions;
    DROP TABLE narrative_ontology_field_definitions;
    DROP TABLE narrative_ontology_type_definitions;
    DROP TABLE narrative_ontology_releases;
    DELETE FROM schema_migrations
      WHERE migration_id = '0008_project_narrative_ontology_release';
  `);
}

export function restoreLegacyProjectSettingsSchema(
  database: Database.Database,
  projectId: string,
  legacyContentType = 'dynamic-comic',
): void {
  dropStoryAgentSchema(database);
  database.exec(`
    CREATE TABLE project_setting_snapshots (
      setting_snapshot_id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
      version INTEGER NOT NULL CHECK (version >= 1),
      creation_source TEXT NOT NULL CHECK (creation_source = 'blank'),
      content_type TEXT NOT NULL,
      primary_platform TEXT NOT NULL,
      language TEXT NOT NULL,
      aspect_ratio TEXT NOT NULL,
      structure_kind TEXT NOT NULL,
      target_duration_seconds INTEGER,
      target_episode_count INTEGER,
      target_episode_duration_seconds INTEGER,
      quality TEXT NOT NULL,
      privacy TEXT NOT NULL,
      rights TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (project_id, version)
    );

    CREATE UNIQUE INDEX project_setting_snapshots_project_snapshot_idx
      ON project_setting_snapshots(project_id, setting_snapshot_id);

    CREATE TABLE project_settings (
      project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
      current_setting_snapshot_id TEXT NOT NULL UNIQUE,
      FOREIGN KEY (project_id, current_setting_snapshot_id)
        REFERENCES project_setting_snapshots(project_id, setting_snapshot_id)
    );
  `);
  database
    .prepare(
      `INSERT INTO project_setting_snapshots (
        setting_snapshot_id, project_id, version, creation_source, content_type,
        primary_platform, language, aspect_ratio, structure_kind, target_duration_seconds,
        target_episode_count, target_episode_duration_seconds, quality, privacy, rights, created_at
      )
      SELECT
        ?, version.project_id, version.version, origin.creation_source, ?,
        version.primary_platform, version.language, version.aspect_ratio,
        version.structure_kind, version.target_duration_seconds,
        version.target_episode_count, version.target_episode_duration_seconds,
        version.quality, version.privacy, version.rights, version.created_at
      FROM delivery_classification_bindings binding
      JOIN delivery_classification_versions version
        ON version.delivery_classification_version_id =
          binding.current_delivery_classification_version_id
      JOIN project_origins origin ON origin.project_id = binding.project_id
      WHERE binding.project_id = ?`,
    )
    .run(`${projectId}:settings:1`, legacyContentType, projectId);
  database
    .prepare(`INSERT INTO project_settings (project_id, current_setting_snapshot_id) VALUES (?, ?)`)
    .run(projectId, `${projectId}:settings:1`);
  database.exec(`
    DROP TABLE delivery_classification_outbox;
    DROP TABLE delivery_classification_audit_log;
    DROP TABLE delivery_classification_bindings;
    DROP TABLE delivery_classification_versions;
    DROP TABLE project_origins;
    DELETE FROM schema_migrations WHERE migration_id = '0007_project_delivery_classification';
  `);
}

export function dropCreativeClassificationSchema(database: Database.Database): void {
  dropSceneTreatmentSchema(database);
  dropStoryAgentSchema(database);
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
