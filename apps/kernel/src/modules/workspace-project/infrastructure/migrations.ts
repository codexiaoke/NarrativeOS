import { createCinematicVocabularyV2SeedSql } from '../../../platform/directing-knowledge/core-directing-knowledge';
import { AGENT_REASONING_EFFORT_MIGRATION_SQL } from './agent-reasoning-effort-migration';
import { PROJECT_SETTINGS_MIGRATION_SQL } from './project-settings-store';
import { PROJECT_CREATIVE_BRIEF_MIGRATION_SQL } from './project-creative-brief-store';
import { createHash } from 'node:crypto';

import type Database from 'better-sqlite3';

import { createCoreCreativeVocabularySeedSql } from '../../../platform/creative-classification/core-vocabulary';
import { createCoreNarrativeOntologySeedSql } from '../../../platform/narrative-ontology/core-ontology';
import { TEMPORAL_NARRATIVE_GRAPH_MIGRATION_SQL } from './temporal-graph-migration';
import { EPISTEMIC_DISCLOSURE_MIGRATION_SQL } from './epistemic-disclosure-migration';
import { PLOT_CONTRACT_MIGRATION_SQL } from './plot-contract-migration';
import { STRUCTURED_SCRIPT_MIGRATION_SQL } from './structured-script-migration';
import { DELIVERY_SCRIPT_RELEASE_MIGRATION_SQL } from './delivery-script-release-migration';
import { VISUAL_CLASSIFICATION_MIGRATION_SQL } from './visual-classification-migration';
import { VISUAL_BIBLE_MIGRATION_SQL } from './visual-bible-migration';
import {
  PROJECT_DIRECTING_KNOWLEDGE_MIGRATION_SQL,
  WORKSPACE_DIRECTING_KNOWLEDGE_MIGRATION_SQL,
} from './directing-knowledge-migration';
import { DIRECTING_PLANS_MIGRATION_SQL } from './directing-plans-migration';
import { SHOT_CONTRACTS_MIGRATION_SQL } from './shot-contracts-migration';
import { STORYBOARD_PANELS_MIGRATION_SQL } from './storyboard-panels-migration';
import { STORYBOARD_RELEASE_MIGRATION_SQL } from './storyboard-release-migration';
import { CONTINUOUS_DIALOGUE_MIGRATION_SQL } from './continuous-dialogue-migration';
import { WORKFLOW_CATALOG_MIGRATION_SQL } from './workflow-catalog-migration';
import { STORYBOARD_ANIMATIC_OCCURRENCE_TRANSITIONS_MIGRATION_SQL } from './storyboard-animatic-occurrence-transitions-migration';
import { STORY_ARCHITECT_AGENT_MIGRATION_SQL } from './story-agent-migration';
import { DEEPSEEK_PROVIDER_MIGRATION_SQL } from './deepseek-provider-migration';
import { STORY_DEVELOPMENT_WORKFLOW_MIGRATION_SQL } from './story-development-workflow-migration';
import { WORLD_STORYLINE_STAGE_AGENT_MIGRATION_SQL } from './world-storyline-stage-agent-migration';
import { PLOT_SCENE_STAGE_AGENT_MIGRATION_SQL } from './plot-scene-stage-agent-migration';
import { STORY_FINALIZATION_MIGRATION_SQL } from './story-finalization-migration';
import { CREATIVE_BRIEF_AGENT_MIGRATION_SQL } from './creative-brief-agent-migration';
import { CREATIVE_BRIEF_CONVERSATION_MIGRATION_SQL } from './creative-brief-conversation-migration';
import { CREATIVE_BRIEF_RESEARCH_MIGRATION_SQL } from './creative-brief-research-migration';
import { STORY_CORE_WORKBENCH_MIGRATION_SQL } from './story-core-workbench-migration';
import { WORLD_WORKBENCH_MIGRATION_SQL } from './world-workbench-migration';
import { CHARACTER_WORLD_DOSSIER_MIGRATION_SQL } from './character-world-dossier-migration';
import { CAUSAL_STORYLINE_MIGRATION_SQL } from './causal-storyline-migration';
import { PLOT_STAGE_CONVERSATION_MIGRATION_SQL } from './plot-stage-conversation-migration';
import { SCREENPLAY_AGENT_MIGRATION_SQL } from './screenplay-agent-migration';
import { SCENE_TREATMENT_MIGRATION_SQL } from './scene-treatment-migration';
import { EPISODE_CONTRACT_MIGRATION_SQL } from './episode-contract-migration';
import { EPISODIC_SCREENPLAY_MIGRATION_SQL } from './episodic-screenplay-migration';
import { EPISODIC_SCREENPLAY_BINDING_REPAIR_MIGRATION_SQL } from './episodic-screenplay-binding-repair-migration';
import { LEGACY_PLOT_STAGE_CANDIDATE_CLEANUP_MIGRATION_SQL } from './legacy-plot-stage-candidate-cleanup-migration';
import { LEGACY_SCENE_PLANNING_CANDIDATE_CLEANUP_MIGRATION_SQL } from './legacy-scene-planning-candidate-cleanup-migration';
import { SCENE_DIRECTING_AGENT_MIGRATION_SQL } from './scene-directing-agent-migration';
import { SCENE_SHOT_AGENT_MIGRATION_SQL } from './scene-shot-agent-migration';
import { STORYBOARD_PANEL_AGENT_MIGRATION_SQL } from './storyboard-panel-agent-migration';
import { SCENE_MEDIA_GENERATION_HANDOFF_MIGRATION_SQL } from './scene-media-generation-handoff-migration';
import { AGENT_PROVIDER_PROFILE_IDS_MIGRATION_SQL } from './agent-provider-profile-ids-migration';
import { STORY_KNOWLEDGE_MIGRATION_SQL } from './story-knowledge-migration';
import { STORY_KNOWLEDGE_VERSIONED_LINKS_MIGRATION_SQL } from './story-knowledge-versioned-links-migration';
import { AUTONOMOUS_STORY_CREATION_MIGRATION_SQL } from './autonomous-story-creation-migration';
import { AUTONOMOUS_STORY_REPAIR_MIGRATION_SQL } from './autonomous-story-repair-migration';
import { AUTONOMOUS_PRODUCTION_CREATION_MIGRATION_SQL } from './autonomous-production-creation-migration';
import { GENERATED_ARTIFACT_MIGRATION_SQL } from './generated-artifact-migration';
import { SCENE_PANEL_IMAGE_GENERATION_MIGRATION_SQL } from './scene-panel-image-generation-migration';
import { AUTONOMOUS_PROJECT_CREATION_MIGRATION_SQL } from './autonomous-project-creation-migration';
import { AUTONOMOUS_PROJECT_SCREENPLAY_TARGET_MIGRATION_SQL } from './autonomous-project-screenplay-target-migration';
import { AUTONOMOUS_STORY_TARGET_MIGRATION_SQL } from './autonomous-story-target-migration';
import { MAIN_AGENT_STORY_MIGRATION_SQL } from './main-agent-story-migration';
import { COMPLETE_STORY_DESIGN_MIGRATION_SQL } from './complete-story-design-migration';
import { MAIN_AGENT_CHARACTER_MIGRATION_SQL } from './main-agent-character-migration';
import { MAIN_AGENT_STORYLINE_MIGRATION_SQL } from './main-agent-storyline-migration';
import { CREATIVE_DOCUMENT_MIGRATION_SQL } from '../../creative-document/infrastructure/creative-document-migration';
import { PRODUCTION_DESIGN_MIGRATION_SQL } from '../../creative-document/infrastructure/production-design-migration';
import {
  PROJECT_PROMPT_ASSET_MIGRATION_SQL,
  WORKSPACE_PROMPT_ASSET_MIGRATION_SQL,
} from '../../prompt-asset/infrastructure/prompt-asset-migration';
import {
  PROJECT_MEDIA_GENERATION_MIGRATION_SQL,
  WORKSPACE_MEDIA_GENERATION_MIGRATION_SQL,
  WORKSPACE_MEDIA_GENERATION_CONNECTION_PROXY_MIGRATION_SQL,
} from '../../media-generation/infrastructure/media-generation-migration';
import { createCoreStoryKnowledgeOntologySeedSql } from '../../story-knowledge/domain/core-story-ontology';
import { MEDIA_ARTIFACT_CAPACITY_MIGRATION_SQL } from './media-artifact-capacity-migration';
import { MEDIA_ASSET_SLOT_REPAIR_MIGRATION_SQL } from './media-asset-slot-repair-migration';

interface SqlMigration {
  readonly disableForeignKeys?: boolean;
  readonly id: string;
  readonly sql: string;
}

const WORKSPACE_MIGRATIONS: readonly SqlMigration[] = [
  {
    id: '0001_workspace_project_registry',
    sql: `
      CREATE TABLE workspaces (
        workspace_id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        is_default INTEGER NOT NULL UNIQUE CHECK (is_default = 1),
        created_at TEXT NOT NULL
      );

      CREATE TABLE projects (
        project_id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id),
        name TEXT NOT NULL,
        relative_path TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL CHECK (state IN ('creating', 'active', 'failed')),
        format_version INTEGER NOT NULL CHECK (format_version = 1),
        idempotency_key TEXT NOT NULL UNIQUE,
        intent_name TEXT NOT NULL,
        failure_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (relative_path NOT LIKE '/%'),
        CHECK (instr(relative_path, '..') = 0)
      );

      CREATE INDEX projects_workspace_state_created_idx
        ON projects(workspace_id, state, created_at DESC);

      CREATE TABLE audit_log (
        audit_id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id),
        project_id TEXT,
        event_type TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id),
        project_id TEXT,
        event_type TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        published_at TEXT
      );

      CREATE INDEX outbox_unpublished_idx ON outbox(published_at, occurred_at);
    `,
  },
  {
    id: '0002_workspace_project_creation_intents',
    sql: `
      CREATE TABLE project_creation_intents (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
        intent_fingerprint TEXT NOT NULL,
        creation_source TEXT NOT NULL CHECK (creation_source = 'blank'),
        content_type TEXT NOT NULL CHECK (content_type IN (
          'advertisement', 'dynamic-comic', 'film-previsualization', 'interactive-story',
          'short-drama', 'story-video', 'unspecified'
        )),
        primary_platform TEXT NOT NULL CHECK (primary_platform IN (
          'bilibili', 'douyin', 'kuaishou', 'other', 'tiktok', 'undecided',
          'wechat-channels', 'xiaohongshu', 'youtube'
        )),
        language TEXT NOT NULL CHECK (language IN ('en', 'ja', 'ko', 'other', 'zh-CN', 'zh-TW')),
        aspect_ratio TEXT NOT NULL CHECK (aspect_ratio IN ('1:1', '4:3', '9:16', '16:9', 'other')),
        structure_kind TEXT NOT NULL CHECK (structure_kind IN ('single', 'series')),
        target_duration_seconds INTEGER,
        target_episode_count INTEGER,
        target_episode_duration_seconds INTEGER,
        quality TEXT NOT NULL CHECK (quality IN ('draft', 'premium', 'standard')),
        privacy TEXT NOT NULL CHECK (privacy IN ('cloud-allowed', 'hybrid', 'local-only')),
        rights TEXT NOT NULL CHECK (rights IN ('authorized', 'original', 'pending', 'unknown')),
        CHECK (
          (structure_kind = 'single'
            AND target_duration_seconds BETWEEN 15 AND 14400
            AND target_episode_count IS NULL
            AND target_episode_duration_seconds IS NULL)
          OR
          (structure_kind = 'series'
            AND target_duration_seconds IS NULL
            AND target_episode_count BETWEEN 1 AND 1000
            AND target_episode_duration_seconds BETWEEN 15 AND 3600)
        )
      );

      INSERT INTO project_creation_intents (
        project_id, intent_fingerprint, creation_source, content_type, primary_platform,
        language, aspect_ratio, structure_kind, target_duration_seconds,
        target_episode_count, target_episode_duration_seconds, quality, privacy, rights
      )
      SELECT
        project_id, 'legacy:' || project_id, 'blank', 'unspecified', 'undecided',
        'zh-CN', '16:9', 'single', 60, NULL, NULL, 'standard', 'local-only', 'unknown'
      FROM projects;
    `,
  },
  {
    id: '0003_workspace_delivery_classification_intents',
    sql: `
      CREATE TABLE project_creation_intents_v2 (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
        intent_fingerprint TEXT NOT NULL,
        creation_source TEXT NOT NULL CHECK (creation_source = 'blank'),
        delivery_classification_version_id TEXT NOT NULL UNIQUE,
        content_form_term_id TEXT NOT NULL CHECK (content_form_term_id IN (
          'nos.delivery.form.advertisement', 'nos.delivery.form.animation',
          'nos.delivery.form.dynamic_comic', 'nos.delivery.form.film',
          'nos.delivery.form.film_previsualization', 'nos.delivery.form.interactive_story',
          'nos.delivery.form.series', 'nos.delivery.form.short_drama',
          'nos.delivery.form.story_video', 'nos.delivery.form.unspecified'
        )),
        primary_platform TEXT NOT NULL CHECK (primary_platform IN (
          'bilibili', 'douyin', 'kuaishou', 'other', 'tiktok', 'undecided',
          'wechat-channels', 'xiaohongshu', 'youtube'
        )),
        language TEXT NOT NULL CHECK (language IN ('en', 'ja', 'ko', 'other', 'zh-CN', 'zh-TW')),
        aspect_ratio TEXT NOT NULL CHECK (aspect_ratio IN ('1:1', '4:3', '9:16', '16:9', 'other')),
        structure_kind TEXT NOT NULL CHECK (structure_kind IN ('single', 'series')),
        target_duration_seconds INTEGER,
        target_episode_count INTEGER,
        target_episode_duration_seconds INTEGER,
        quality TEXT NOT NULL CHECK (quality IN ('draft', 'premium', 'standard')),
        privacy TEXT NOT NULL CHECK (privacy IN ('cloud-allowed', 'hybrid', 'local-only')),
        rights TEXT NOT NULL CHECK (rights IN ('authorized', 'original', 'pending', 'unknown')),
        CHECK (
          (structure_kind = 'single'
            AND target_duration_seconds BETWEEN 15 AND 14400
            AND target_episode_count IS NULL
            AND target_episode_duration_seconds IS NULL)
          OR
          (structure_kind = 'series'
            AND target_duration_seconds IS NULL
            AND target_episode_count BETWEEN 1 AND 1000
            AND target_episode_duration_seconds BETWEEN 15 AND 3600)
        )
      );

      INSERT INTO project_creation_intents_v2 (
        project_id, intent_fingerprint, creation_source,
        delivery_classification_version_id, content_form_term_id, primary_platform,
        language, aspect_ratio, structure_kind, target_duration_seconds,
        target_episode_count, target_episode_duration_seconds, quality, privacy, rights
      )
      SELECT
        project_id, 'delivery-reset:' || project_id, creation_source, project_id,
        'nos.delivery.form.unspecified', primary_platform, language, aspect_ratio,
        structure_kind, target_duration_seconds, target_episode_count,
        target_episode_duration_seconds, quality, privacy, rights
      FROM project_creation_intents;

      DROP TABLE project_creation_intents;
      ALTER TABLE project_creation_intents_v2 RENAME TO project_creation_intents;
    `,
  },
  {
    id: '0004_workspace_directing_knowledge_library',
    sql: WORKSPACE_DIRECTING_KNOWLEDGE_MIGRATION_SQL,
  },
  {
    id: '0005_workspace_text_model_settings',
    sql: `
      CREATE TABLE workspace_text_model_settings (
        workspace_id TEXT PRIMARY KEY NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
        provider_id TEXT NOT NULL CHECK (provider_id IN ('deepseek', 'loopback_openai')),
        model_id TEXT NOT NULL CHECK (length(trim(model_id)) BETWEEN 1 AND 120),
        base_url TEXT,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        updated_at TEXT NOT NULL,
        CHECK (
          (provider_id = 'deepseek' AND base_url IS NULL)
          OR
          (provider_id = 'loopback_openai' AND base_url IS NOT NULL)
        )
      );

      CREATE TABLE workspace_text_model_setting_commands (
        idempotency_key TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
        selection_fingerprint TEXT NOT NULL,
        result_json TEXT NOT NULL,
        occurred_at TEXT NOT NULL
      );

      INSERT INTO workspace_text_model_settings (
        workspace_id, provider_id, model_id, base_url, revision, updated_at
      )
      SELECT workspace_id, 'loopback_openai', 'qwen2.5:14b',
        'http://127.0.0.1:11434/v1', 1, created_at
      FROM workspaces;
    `,
  },
  {
    id: '0006_workspace_ai_model_profiles',
    sql: `
      CREATE TABLE workspace_ai_model_settings (
        workspace_id TEXT PRIMARY KEY NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
        configuration_json TEXT NOT NULL CHECK (length(configuration_json) BETWEEN 2 AND 8388608),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        updated_at TEXT NOT NULL
      );

      CREATE TABLE workspace_ai_model_setting_commands (
        idempotency_key TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
        configuration_fingerprint TEXT NOT NULL,
        result_json TEXT NOT NULL,
        occurred_at TEXT NOT NULL
      );
    `,
  },
  {
    id: '0007_workspace_prompt_assets',
    sql: WORKSPACE_PROMPT_ASSET_MIGRATION_SQL,
  },
  {
    id: '0008_workspace_media_generation',
    sql: WORKSPACE_MEDIA_GENERATION_MIGRATION_SQL,
  },
  {
    id: '0009_workspace_media_generation_connection_proxy',
    sql: WORKSPACE_MEDIA_GENERATION_CONNECTION_PROXY_MIGRATION_SQL,
  },
  {
    id: '0010_workspace_project_creative_brief',
    sql: 'ALTER TABLE project_creation_intents ADD COLUMN creative_brief_json TEXT CHECK (creative_brief_json IS NULL OR json_valid(creative_brief_json));',
  },
  { id: '0011_workspace_cinematic_vocabulary_v2', sql: createCinematicVocabularyV2SeedSql() },
];

const PROJECT_MIGRATIONS: readonly SqlMigration[] = [
  {
    id: '0001_project_metadata',
    sql: `
      CREATE TABLE project_metadata (
        project_id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status = 'active'),
        format_version INTEGER NOT NULL CHECK (format_version = 1),
        created_at TEXT NOT NULL
      );
    `,
  },
  {
    id: '0002_project_setting_snapshots',
    sql: `
      CREATE TABLE project_setting_snapshots (
        setting_snapshot_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        version INTEGER NOT NULL CHECK (version >= 1),
        creation_source TEXT NOT NULL CHECK (creation_source = 'blank'),
        content_type TEXT NOT NULL CHECK (content_type IN (
          'advertisement', 'dynamic-comic', 'film-previsualization', 'interactive-story',
          'short-drama', 'story-video', 'unspecified'
        )),
        primary_platform TEXT NOT NULL CHECK (primary_platform IN (
          'bilibili', 'douyin', 'kuaishou', 'other', 'tiktok', 'undecided',
          'wechat-channels', 'xiaohongshu', 'youtube'
        )),
        language TEXT NOT NULL CHECK (language IN ('en', 'ja', 'ko', 'other', 'zh-CN', 'zh-TW')),
        aspect_ratio TEXT NOT NULL CHECK (aspect_ratio IN ('1:1', '4:3', '9:16', '16:9', 'other')),
        structure_kind TEXT NOT NULL CHECK (structure_kind IN ('single', 'series')),
        target_duration_seconds INTEGER,
        target_episode_count INTEGER,
        target_episode_duration_seconds INTEGER,
        quality TEXT NOT NULL CHECK (quality IN ('draft', 'premium', 'standard')),
        privacy TEXT NOT NULL CHECK (privacy IN ('cloud-allowed', 'hybrid', 'local-only')),
        rights TEXT NOT NULL CHECK (rights IN ('authorized', 'original', 'pending', 'unknown')),
        created_at TEXT NOT NULL,
        UNIQUE (project_id, version),
        CHECK (
          (structure_kind = 'single'
            AND target_duration_seconds BETWEEN 15 AND 14400
            AND target_episode_count IS NULL
            AND target_episode_duration_seconds IS NULL)
          OR
          (structure_kind = 'series'
            AND target_duration_seconds IS NULL
            AND target_episode_count BETWEEN 1 AND 1000
            AND target_episode_duration_seconds BETWEEN 15 AND 3600)
        )
      );

      CREATE TABLE project_settings (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
        current_setting_snapshot_id TEXT NOT NULL UNIQUE
          REFERENCES project_setting_snapshots(setting_snapshot_id)
      );

      INSERT INTO project_setting_snapshots (
        setting_snapshot_id, project_id, version, creation_source, content_type,
        primary_platform, language, aspect_ratio, structure_kind, target_duration_seconds,
        target_episode_count, target_episode_duration_seconds, quality, privacy, rights, created_at
      )
      SELECT
        project_id || ':settings:1', project_id, 1, 'blank', 'unspecified',
        'undecided', 'zh-CN', '16:9', 'single', 60, NULL, NULL,
        'standard', 'local-only', 'unknown', created_at
      FROM project_metadata;

      INSERT INTO project_settings (project_id, current_setting_snapshot_id)
      SELECT project_id, project_id || ':settings:1' FROM project_metadata;
    `,
  },
  {
    id: '0003_project_setting_snapshot_ownership',
    sql: `
      CREATE UNIQUE INDEX project_setting_snapshots_project_snapshot_idx
        ON project_setting_snapshots(project_id, setting_snapshot_id);

      CREATE TABLE project_settings_v2 (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
        current_setting_snapshot_id TEXT NOT NULL UNIQUE,
        FOREIGN KEY (project_id, current_setting_snapshot_id)
          REFERENCES project_setting_snapshots(project_id, setting_snapshot_id)
      );

      INSERT INTO project_settings_v2 (project_id, current_setting_snapshot_id)
      SELECT project_id, current_setting_snapshot_id FROM project_settings;

      DROP TABLE project_settings;
      ALTER TABLE project_settings_v2 RENAME TO project_settings;
    `,
  },
  {
    id: '0004_project_artifact_store',
    sql: `
      CREATE TABLE artifacts (
        artifact_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        store_id TEXT NOT NULL,
        sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
        byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 67108864),
        media_type TEXT NOT NULL CHECK (media_type IN (
          'application/pdf', 'audio/mpeg', 'audio/wav', 'image/gif', 'image/jpeg',
          'image/png', 'image/webp', 'text/markdown', 'text/plain', 'video/mp4',
          'video/quicktime'
        )),
        display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 255),
        relative_path TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL CHECK (state IN ('active', 'trashed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        trashed_at TEXT,
        UNIQUE (store_id, sha256),
        CHECK (relative_path NOT LIKE '/%'),
        CHECK (instr(relative_path, '..') = 0),
        CHECK (
          (state = 'active' AND trashed_at IS NULL)
          OR (state = 'trashed' AND trashed_at IS NOT NULL)
        )
      );

      CREATE INDEX artifacts_project_state_created_idx
        ON artifacts(project_id, state, created_at DESC, artifact_id);

      CREATE TABLE artifact_import_operations (
        operation_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        idempotency_key TEXT NOT NULL UNIQUE,
        intent_fingerprint TEXT NOT NULL,
        grant_id TEXT NOT NULL,
        display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 255),
        expected_byte_size INTEGER NOT NULL CHECK (expected_byte_size BETWEEN 1 AND 67108864),
        expected_modified_at_ms INTEGER NOT NULL CHECK (expected_modified_at_ms >= 0),
        staging_file_name TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL CHECK (state IN ('pending', 'processing', 'succeeded', 'failed')),
        artifact_id TEXT REFERENCES artifacts(artifact_id),
        failure_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (instr(staging_file_name, '/') = 0),
        CHECK (instr(staging_file_name, '\\') = 0),
        CHECK (
          (state = 'succeeded' AND artifact_id IS NOT NULL AND failure_code IS NULL)
          OR (state = 'failed' AND artifact_id IS NULL AND failure_code IS NOT NULL)
          OR (state IN ('pending', 'processing') AND artifact_id IS NULL AND failure_code IS NULL)
        )
      );

      CREATE INDEX artifact_import_operations_project_state_idx
        ON artifact_import_operations(project_id, state, updated_at);

      CREATE TABLE artifact_mutations (
        idempotency_key TEXT PRIMARY KEY NOT NULL,
        artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
        operation TEXT NOT NULL CHECK (operation IN ('restore', 'trash')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE artifact_audit_log (
        audit_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
        event_type TEXT NOT NULL CHECK (event_type IN (
          'ArtifactImported', 'ArtifactRestored', 'ArtifactTrashed'
        )),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE artifact_outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
        event_type TEXT NOT NULL CHECK (event_type IN (
          'ArtifactImported', 'ArtifactRestored', 'ArtifactTrashed'
        )),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        published_at TEXT
      );

      CREATE INDEX artifact_outbox_unpublished_idx
        ON artifact_outbox(published_at, occurred_at);
    `,
  },
  {
    id: '0005_project_format_neutral_narrative',
    sql: `
      CREATE TABLE narrative_projects (
        narrative_project_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL UNIQUE REFERENCES project_metadata(project_id),
        mode TEXT NOT NULL CHECK (mode IN ('original', 'adaptation')),
        target_canon_scope_id TEXT NOT NULL UNIQUE,
        current_story_design_version_id TEXT NOT NULL UNIQUE,
        current_story_baseline_id TEXT NOT NULL UNIQUE,
        main_branch_id TEXT NOT NULL UNIQUE,
        ontology_version_key TEXT NOT NULL CHECK (ontology_version_key = 'core:narrative:v1'),
        created_at TEXT NOT NULL,
        FOREIGN KEY (target_canon_scope_id) REFERENCES canon_scopes(canon_scope_id)
          DEFERRABLE INITIALLY DEFERRED,
        FOREIGN KEY (current_story_design_version_id)
          REFERENCES story_design_versions(story_design_version_id)
          DEFERRABLE INITIALLY DEFERRED,
        FOREIGN KEY (current_story_baseline_id) REFERENCES story_baselines(story_baseline_id)
          DEFERRABLE INITIALLY DEFERRED
      );

      CREATE TABLE canon_scopes (
        canon_scope_id TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        kind TEXT NOT NULL CHECK (kind IN ('source', 'target')),
        label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
        created_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX canon_scopes_target_idx
        ON canon_scopes(narrative_project_id) WHERE kind = 'target';

      CREATE TABLE story_design_versions (
        story_design_version_id TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        version INTEGER NOT NULL CHECK (version >= 1),
        title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
        logline TEXT NOT NULL CHECK (length(logline) BETWEEN 1 AND 500),
        created_by TEXT NOT NULL CHECK (created_by = 'user'),
        created_at TEXT NOT NULL,
        UNIQUE (narrative_project_id, version)
      );

      CREATE TABLE story_baselines (
        story_baseline_id TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
        story_design_version_id TEXT NOT NULL REFERENCES story_design_versions(story_design_version_id),
        version INTEGER NOT NULL CHECK (version >= 1),
        main_branch_id TEXT NOT NULL,
        ontology_version_key TEXT NOT NULL CHECK (ontology_version_key = 'core:narrative:v1'),
        created_at TEXT NOT NULL,
        UNIQUE (narrative_project_id, version)
      );

      CREATE TABLE source_works (
        source_work_id TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        canon_scope_id TEXT NOT NULL UNIQUE REFERENCES canon_scopes(canon_scope_id),
        title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
        created_at TEXT NOT NULL
      );

      CREATE TABLE source_document_versions (
        source_document_version_id TEXT PRIMARY KEY NOT NULL,
        source_work_id TEXT NOT NULL REFERENCES source_works(source_work_id),
        canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
        version INTEGER NOT NULL CHECK (version >= 1),
        parent_version_id TEXT REFERENCES source_document_versions(source_document_version_id),
        source_document_type TEXT NOT NULL CHECK (source_document_type IN ('novel', 'screenplay', 'reference')),
        title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
        artifact_id TEXT NOT NULL,
        artifact_store_id TEXT NOT NULL,
        artifact_sha256 TEXT NOT NULL CHECK (length(artifact_sha256) = 64),
        artifact_byte_size INTEGER NOT NULL CHECK (artifact_byte_size BETWEEN 1 AND 67108864),
        artifact_media_type TEXT NOT NULL CHECK (artifact_media_type IN ('application/pdf', 'text/markdown', 'text/plain')),
        artifact_display_name TEXT NOT NULL CHECK (length(artifact_display_name) BETWEEN 1 AND 255),
        created_by TEXT NOT NULL CHECK (created_by = 'user'),
        created_at TEXT NOT NULL,
        UNIQUE (source_work_id, version)
      );

      CREATE TABLE narrative_realizations (
        narrative_realization_id TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
        realization_type TEXT NOT NULL CHECK (realization_type IN ('screenplay', 'prose')),
        title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
        created_at TEXT NOT NULL
      );

      CREATE TABLE narrative_realization_versions (
        narrative_realization_version_id TEXT PRIMARY KEY NOT NULL,
        narrative_realization_id TEXT NOT NULL REFERENCES narrative_realizations(narrative_realization_id),
        canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
        story_baseline_id TEXT NOT NULL REFERENCES story_baselines(story_baseline_id),
        version INTEGER NOT NULL CHECK (version >= 1),
        parent_version_id TEXT REFERENCES narrative_realization_versions(narrative_realization_version_id),
        artifact_id TEXT NOT NULL,
        artifact_store_id TEXT NOT NULL,
        artifact_sha256 TEXT NOT NULL CHECK (length(artifact_sha256) = 64),
        artifact_byte_size INTEGER NOT NULL CHECK (artifact_byte_size BETWEEN 1 AND 67108864),
        artifact_media_type TEXT NOT NULL CHECK (artifact_media_type IN ('application/pdf', 'text/markdown', 'text/plain')),
        artifact_display_name TEXT NOT NULL CHECK (length(artifact_display_name) BETWEEN 1 AND 255),
        created_by TEXT NOT NULL CHECK (created_by = 'user'),
        created_at TEXT NOT NULL,
        UNIQUE (narrative_realization_id, version)
      );

      CREATE TABLE narrative_commands (
        idempotency_key TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        operation TEXT NOT NULL CHECK (operation IN ('initialize', 'registerSourceDocument', 'registerTargetRealization')),
        intent_fingerprint TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE narrative_audit_log (
        audit_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        event_type TEXT NOT NULL CHECK (event_type IN ('NarrativeInitialized', 'SourceDocumentRegistered', 'TargetRealizationRegistered')),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE narrative_outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        event_type TEXT NOT NULL CHECK (event_type IN ('NarrativeInitialized', 'SourceDocumentRegistered', 'TargetRealizationRegistered')),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        published_at TEXT
      );

      CREATE INDEX narrative_outbox_unpublished_idx
        ON narrative_outbox(published_at, occurred_at);
      CREATE INDEX source_document_versions_created_idx
        ON source_document_versions(created_at DESC, source_document_version_id);
      CREATE INDEX narrative_realization_versions_created_idx
        ON narrative_realization_versions(created_at DESC, narrative_realization_version_id);
    `,
  },
  {
    id: '0006_project_creative_classification',
    sql: `
      CREATE TABLE creative_vocabulary_releases (
        vocabulary_release_id TEXT PRIMARY KEY NOT NULL,
        package_id TEXT NOT NULL,
        version INTEGER NOT NULL CHECK (version >= 1),
        schema_version INTEGER NOT NULL CHECK (schema_version = 1),
        status TEXT NOT NULL CHECK (status = 'published'),
        content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
        published_at TEXT NOT NULL,
        UNIQUE (package_id, version)
      );

      CREATE TABLE creative_classification_term_identities (
        term_id TEXT PRIMARY KEY NOT NULL,
        dimension_id TEXT NOT NULL CHECK (dimension_id IN (
          'delivery.content_form', 'narrative.genre', 'narrative.setting',
          'narrative.story_era', 'narrative.tone', 'narrative.world_mode', 'visual.medium'
        )),
        canonical_key TEXT NOT NULL,
        owner_context TEXT NOT NULL CHECK (owner_context IN (
          'narrative', 'production', 'workspace-project'
        )),
        created_in_release_id TEXT NOT NULL
          REFERENCES creative_vocabulary_releases(vocabulary_release_id),
        UNIQUE (dimension_id, canonical_key)
      );

      CREATE TABLE creative_classification_term_versions (
        vocabulary_release_id TEXT NOT NULL
          REFERENCES creative_vocabulary_releases(vocabulary_release_id),
        term_id TEXT NOT NULL REFERENCES creative_classification_term_identities(term_id),
        label_zh_cn TEXT NOT NULL CHECK (length(label_zh_cn) BETWEEN 1 AND 80),
        description_zh_cn TEXT NOT NULL CHECK (length(description_zh_cn) BETWEEN 1 AND 500),
        aliases_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'draft', 'review', 'published', 'deprecated', 'revoked'
        )),
        PRIMARY KEY (vocabulary_release_id, term_id)
      );

      CREATE TABLE creative_classification_term_broader (
        vocabulary_release_id TEXT NOT NULL,
        term_id TEXT NOT NULL,
        broader_term_id TEXT NOT NULL,
        PRIMARY KEY (vocabulary_release_id, term_id, broader_term_id),
        FOREIGN KEY (vocabulary_release_id, term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id),
        FOREIGN KEY (vocabulary_release_id, broader_term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id),
        CHECK (term_id <> broader_term_id)
      );

      CREATE TABLE creative_classification_term_replacements (
        vocabulary_release_id TEXT NOT NULL,
        term_id TEXT NOT NULL,
        replacement_term_id TEXT NOT NULL,
        PRIMARY KEY (vocabulary_release_id, term_id, replacement_term_id),
        FOREIGN KEY (vocabulary_release_id, term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id),
        FOREIGN KEY (vocabulary_release_id, replacement_term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id),
        CHECK (term_id <> replacement_term_id)
      );

      CREATE UNIQUE INDEX canon_scopes_narrative_scope_idx
        ON canon_scopes(narrative_project_id, canon_scope_id);
      CREATE UNIQUE INDEX narrative_projects_project_owner_idx
        ON narrative_projects(project_id, narrative_project_id);

      CREATE TABLE narrative_classification_versions (
        narrative_classification_version_id TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
        version INTEGER NOT NULL CHECK (version >= 1),
        vocabulary_release_id TEXT NOT NULL
          REFERENCES creative_vocabulary_releases(vocabulary_release_id),
        story_era_term_id TEXT NOT NULL,
        world_mode_term_id TEXT NOT NULL,
        primary_genre_term_id TEXT,
        provenance TEXT NOT NULL CHECK (provenance = 'user-confirmed'),
        review_status TEXT NOT NULL CHECK (review_status = 'accepted'),
        reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
        created_by TEXT NOT NULL CHECK (created_by = 'user'),
        created_at TEXT NOT NULL,
        UNIQUE (canon_scope_id, version),
        FOREIGN KEY (narrative_project_id, canon_scope_id)
          REFERENCES canon_scopes(narrative_project_id, canon_scope_id),
        FOREIGN KEY (vocabulary_release_id, story_era_term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id),
        FOREIGN KEY (vocabulary_release_id, world_mode_term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id),
        FOREIGN KEY (vocabulary_release_id, primary_genre_term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id)
      );

      CREATE UNIQUE INDEX narrative_classification_versions_ownership_idx
        ON narrative_classification_versions(
          narrative_project_id, canon_scope_id, narrative_classification_version_id
        );
      CREATE UNIQUE INDEX narrative_classification_versions_release_idx
        ON narrative_classification_versions(
          narrative_classification_version_id, vocabulary_release_id
        );
      CREATE UNIQUE INDEX narrative_classification_versions_project_idx
        ON narrative_classification_versions(
          narrative_project_id, narrative_classification_version_id
        );

      CREATE TABLE narrative_classification_secondary_genres (
        narrative_classification_version_id TEXT NOT NULL
          REFERENCES narrative_classification_versions(narrative_classification_version_id),
        vocabulary_release_id TEXT NOT NULL,
        term_id TEXT NOT NULL,
        ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
        PRIMARY KEY (narrative_classification_version_id, term_id),
        UNIQUE (narrative_classification_version_id, ordinal),
        FOREIGN KEY (narrative_classification_version_id, vocabulary_release_id)
          REFERENCES narrative_classification_versions(
            narrative_classification_version_id, vocabulary_release_id
          ),
        FOREIGN KEY (vocabulary_release_id, term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id)
      );

      CREATE TABLE narrative_classification_settings (
        narrative_classification_version_id TEXT NOT NULL
          REFERENCES narrative_classification_versions(narrative_classification_version_id),
        vocabulary_release_id TEXT NOT NULL,
        term_id TEXT NOT NULL,
        ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
        PRIMARY KEY (narrative_classification_version_id, term_id),
        UNIQUE (narrative_classification_version_id, ordinal),
        FOREIGN KEY (narrative_classification_version_id, vocabulary_release_id)
          REFERENCES narrative_classification_versions(
            narrative_classification_version_id, vocabulary_release_id
          ),
        FOREIGN KEY (vocabulary_release_id, term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id)
      );

      CREATE TABLE narrative_classification_tones (
        narrative_classification_version_id TEXT NOT NULL
          REFERENCES narrative_classification_versions(narrative_classification_version_id),
        vocabulary_release_id TEXT NOT NULL,
        term_id TEXT NOT NULL,
        ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
        PRIMARY KEY (narrative_classification_version_id, term_id),
        UNIQUE (narrative_classification_version_id, ordinal),
        FOREIGN KEY (narrative_classification_version_id, vocabulary_release_id)
          REFERENCES narrative_classification_versions(
            narrative_classification_version_id, vocabulary_release_id
          ),
        FOREIGN KEY (vocabulary_release_id, term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id)
      );

      CREATE TABLE narrative_classification_bindings (
        canon_scope_id TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL,
        current_classification_version_id TEXT NOT NULL UNIQUE,
        FOREIGN KEY (narrative_project_id, canon_scope_id)
          REFERENCES canon_scopes(narrative_project_id, canon_scope_id),
        FOREIGN KEY (
          narrative_project_id, canon_scope_id, current_classification_version_id
        ) REFERENCES narrative_classification_versions(
          narrative_project_id, canon_scope_id, narrative_classification_version_id
        )
      );

      CREATE TABLE narrative_classification_change_sets (
        change_set_id TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        canon_scope_id TEXT NOT NULL REFERENCES canon_scopes(canon_scope_id),
        old_classification_version_id TEXT
          REFERENCES narrative_classification_versions(narrative_classification_version_id),
        new_classification_version_id TEXT NOT NULL UNIQUE
          REFERENCES narrative_classification_versions(narrative_classification_version_id),
        reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
        created_at TEXT NOT NULL,
        FOREIGN KEY (narrative_project_id, canon_scope_id)
          REFERENCES canon_scopes(narrative_project_id, canon_scope_id),
        FOREIGN KEY (
          narrative_project_id, canon_scope_id, old_classification_version_id
        ) REFERENCES narrative_classification_versions(
          narrative_project_id, canon_scope_id, narrative_classification_version_id
        ),
        FOREIGN KEY (
          narrative_project_id, canon_scope_id, new_classification_version_id
        ) REFERENCES narrative_classification_versions(
          narrative_project_id, canon_scope_id, narrative_classification_version_id
        )
      );

      CREATE TABLE narrative_classification_change_items (
        change_set_id TEXT NOT NULL
          REFERENCES narrative_classification_change_sets(change_set_id),
        dimension_id TEXT NOT NULL CHECK (dimension_id IN (
          'narrative.genre', 'narrative.setting', 'narrative.story_era',
          'narrative.tone', 'narrative.world_mode'
        )),
        old_term_ids_json TEXT NOT NULL,
        new_term_ids_json TEXT NOT NULL,
        PRIMARY KEY (change_set_id, dimension_id)
      );

      CREATE TABLE narrative_classification_impact_assessments (
        impact_assessment_id TEXT PRIMARY KEY NOT NULL,
        change_set_id TEXT NOT NULL UNIQUE
          REFERENCES narrative_classification_change_sets(change_set_id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE narrative_classification_impact_items (
        impact_assessment_id TEXT NOT NULL
          REFERENCES narrative_classification_impact_assessments(impact_assessment_id),
        area TEXT NOT NULL CHECK (area IN (
          'characters', 'dramatic-obligations', 'locations', 'music-and-tone',
          'plot-and-climax', 'prompts', 'retrieval', 'scenes', 'story-baseline',
          'story-design', 'visual-development'
        )),
        severity TEXT NOT NULL CHECK (severity IN ('advisory', 'review')),
        requires_review INTEGER NOT NULL CHECK (requires_review IN (0, 1)),
        reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 240),
        PRIMARY KEY (impact_assessment_id, area)
      );

      CREATE TABLE narrative_classification_commands (
        idempotency_key TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        operation TEXT NOT NULL CHECK (operation = 'setClassification'),
        intent_fingerprint TEXT NOT NULL,
        result_classification_version_id TEXT NOT NULL UNIQUE
          REFERENCES narrative_classification_versions(narrative_classification_version_id),
        created_at TEXT NOT NULL,
        FOREIGN KEY (narrative_project_id, result_classification_version_id)
          REFERENCES narrative_classification_versions(
            narrative_project_id, narrative_classification_version_id
          )
      );

      CREATE TABLE narrative_classification_audit_log (
        audit_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        event_type TEXT NOT NULL CHECK (event_type = 'NarrativeClassificationSet'),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        FOREIGN KEY (project_id, narrative_project_id)
          REFERENCES narrative_projects(project_id, narrative_project_id)
      );

      CREATE TABLE narrative_classification_outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        event_type TEXT NOT NULL CHECK (event_type = 'NarrativeClassificationSet'),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        published_at TEXT,
        FOREIGN KEY (project_id, narrative_project_id)
          REFERENCES narrative_projects(project_id, narrative_project_id)
      );

      CREATE INDEX narrative_classification_outbox_unpublished_idx
        ON narrative_classification_outbox(published_at, occurred_at);
      CREATE INDEX narrative_classification_versions_scope_created_idx
        ON narrative_classification_versions(canon_scope_id, created_at DESC);

      ${createCoreCreativeVocabularySeedSql()}
    `,
  },
  {
    id: '0007_project_delivery_classification',
    sql: `
      CREATE TABLE project_origins (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
        creation_source TEXT NOT NULL CHECK (creation_source = 'blank')
      );

      CREATE TABLE delivery_classification_versions (
        delivery_classification_version_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        version INTEGER NOT NULL CHECK (version >= 1),
        vocabulary_release_id TEXT NOT NULL
          REFERENCES creative_vocabulary_releases(vocabulary_release_id),
        content_form_term_id TEXT NOT NULL,
        primary_platform TEXT NOT NULL CHECK (primary_platform IN (
          'bilibili', 'douyin', 'kuaishou', 'other', 'tiktok', 'undecided',
          'wechat-channels', 'xiaohongshu', 'youtube'
        )),
        language TEXT NOT NULL CHECK (language IN ('en', 'ja', 'ko', 'other', 'zh-CN', 'zh-TW')),
        aspect_ratio TEXT NOT NULL CHECK (aspect_ratio IN ('1:1', '4:3', '9:16', '16:9', 'other')),
        structure_kind TEXT NOT NULL CHECK (structure_kind IN ('single', 'series')),
        target_duration_seconds INTEGER,
        target_episode_count INTEGER,
        target_episode_duration_seconds INTEGER,
        quality TEXT NOT NULL CHECK (quality IN ('draft', 'premium', 'standard')),
        privacy TEXT NOT NULL CHECK (privacy IN ('cloud-allowed', 'hybrid', 'local-only')),
        rights TEXT NOT NULL CHECK (rights IN ('authorized', 'original', 'pending', 'unknown')),
        provenance TEXT NOT NULL CHECK (provenance = 'user-confirmed'),
        review_status TEXT NOT NULL CHECK (review_status = 'accepted'),
        reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
        created_by TEXT NOT NULL CHECK (created_by = 'user'),
        created_at TEXT NOT NULL,
        UNIQUE (project_id, version),
        UNIQUE (project_id, delivery_classification_version_id),
        UNIQUE (delivery_classification_version_id, vocabulary_release_id),
        FOREIGN KEY (vocabulary_release_id, content_form_term_id)
          REFERENCES creative_classification_term_versions(vocabulary_release_id, term_id),
        CHECK (
          (structure_kind = 'single'
            AND target_duration_seconds BETWEEN 15 AND 14400
            AND target_episode_count IS NULL
            AND target_episode_duration_seconds IS NULL)
          OR
          (structure_kind = 'series'
            AND target_duration_seconds IS NULL
            AND target_episode_count BETWEEN 1 AND 1000
            AND target_episode_duration_seconds BETWEEN 15 AND 3600)
        )
      );

      CREATE TABLE delivery_classification_bindings (
        project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
        current_delivery_classification_version_id TEXT NOT NULL UNIQUE,
        FOREIGN KEY (project_id, current_delivery_classification_version_id)
          REFERENCES delivery_classification_versions(
            project_id, delivery_classification_version_id
          )
      );

      CREATE TABLE delivery_classification_audit_log (
        audit_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        delivery_classification_version_id TEXT NOT NULL
          REFERENCES delivery_classification_versions(delivery_classification_version_id),
        event_type TEXT NOT NULL CHECK (event_type IN (
          'DeliveryClassificationCreated', 'DeliveryClassificationReset'
        )),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE delivery_classification_outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        delivery_classification_version_id TEXT NOT NULL
          REFERENCES delivery_classification_versions(delivery_classification_version_id),
        event_type TEXT NOT NULL CHECK (event_type IN (
          'DeliveryClassificationCreated', 'DeliveryClassificationReset'
        )),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        published_at TEXT
      );

      CREATE INDEX delivery_classification_outbox_unpublished_idx
        ON delivery_classification_outbox(published_at, occurred_at);

      INSERT INTO project_origins (project_id, creation_source)
      SELECT project_id, creation_source FROM project_setting_snapshots WHERE version = 1;

      INSERT INTO delivery_classification_versions (
        delivery_classification_version_id, project_id, version, vocabulary_release_id,
        content_form_term_id, primary_platform, language, aspect_ratio, structure_kind,
        target_duration_seconds, target_episode_count, target_episode_duration_seconds,
        quality, privacy, rights, provenance, review_status, reason, created_by, created_at
      )
      SELECT
        s.project_id, s.project_id, 1, 'nos.core.creative:v1',
        'nos.delivery.form.unspecified', s.primary_platform, s.language, s.aspect_ratio,
        s.structure_kind, s.target_duration_seconds, s.target_episode_count,
        s.target_episode_duration_seconds, s.quality, s.privacy, s.rights,
        'user-confirmed', 'accepted',
        'Research schema reset; legacy content form was not migrated.', 'user', s.created_at
      FROM project_settings b
      JOIN project_setting_snapshots s
        ON s.project_id = b.project_id
        AND s.setting_snapshot_id = b.current_setting_snapshot_id;

      INSERT INTO delivery_classification_bindings (
        project_id, current_delivery_classification_version_id
      )
      SELECT project_id, delivery_classification_version_id
      FROM delivery_classification_versions;

      INSERT INTO delivery_classification_audit_log (
        audit_id, project_id, delivery_classification_version_id,
        event_type, occurred_at, payload_json
      )
      SELECT
        project_id || ':delivery-reset:audit', project_id,
        delivery_classification_version_id, 'DeliveryClassificationReset', created_at,
        json_object(
          'contentFormTermId', content_form_term_id,
          'deliveryClassificationVersionId', delivery_classification_version_id,
          'vocabularyReleaseId', vocabulary_release_id
        )
      FROM delivery_classification_versions;

      INSERT INTO delivery_classification_outbox (
        event_id, project_id, delivery_classification_version_id,
        event_type, occurred_at, payload_json, published_at
      )
      SELECT
        project_id || ':delivery-reset:event', project_id,
        delivery_classification_version_id, 'DeliveryClassificationReset', created_at,
        json_object(
          'contentFormTermId', content_form_term_id,
          'deliveryClassificationVersionId', delivery_classification_version_id,
          'vocabularyReleaseId', vocabulary_release_id
        ), NULL
      FROM delivery_classification_versions;

      DROP TABLE project_settings;
      DROP TABLE project_setting_snapshots;
    `,
  },
  {
    id: '0008_project_narrative_ontology_release',
    sql: `
      CREATE TABLE narrative_ontology_releases (
        ontology_release_id TEXT PRIMARY KEY NOT NULL,
        package_id TEXT NOT NULL,
        version INTEGER NOT NULL CHECK (version >= 1),
        schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
        status TEXT NOT NULL CHECK (status = 'published'),
        content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
        published_at TEXT NOT NULL,
        UNIQUE (package_id, version)
      );

      CREATE TABLE narrative_ontology_type_definitions (
        ontology_release_id TEXT NOT NULL
          REFERENCES narrative_ontology_releases(ontology_release_id),
        type_id TEXT NOT NULL,
        base_type_id TEXT,
        canonical_key TEXT NOT NULL,
        label TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status = 'published'),
        PRIMARY KEY (ontology_release_id, type_id),
        UNIQUE (ontology_release_id, canonical_key),
        FOREIGN KEY (ontology_release_id, base_type_id)
          REFERENCES narrative_ontology_type_definitions(ontology_release_id, type_id)
      );

      CREATE TABLE narrative_ontology_field_definitions (
        ontology_release_id TEXT NOT NULL,
        field_id TEXT NOT NULL,
        owner_type_id TEXT NOT NULL,
        canonical_key TEXT NOT NULL,
        label TEXT NOT NULL,
        description TEXT NOT NULL,
        value_kind TEXT NOT NULL CHECK (value_kind IN (
          'boolean', 'decimal', 'entity_ref', 'integer', 'string'
        )),
        cardinality TEXT NOT NULL CHECK (cardinality IN ('one', 'many')),
        required INTEGER NOT NULL CHECK (required IN (0, 1)),
        status TEXT NOT NULL CHECK (status = 'published'),
        PRIMARY KEY (ontology_release_id, field_id),
        UNIQUE (ontology_release_id, owner_type_id, canonical_key),
        FOREIGN KEY (ontology_release_id, owner_type_id)
          REFERENCES narrative_ontology_type_definitions(ontology_release_id, type_id)
      );

      CREATE TABLE narrative_ontology_relation_definitions (
        ontology_release_id TEXT NOT NULL
          REFERENCES narrative_ontology_releases(ontology_release_id),
        relation_id TEXT NOT NULL,
        canonical_key TEXT NOT NULL,
        label TEXT NOT NULL,
        description TEXT NOT NULL,
        direction TEXT NOT NULL CHECK (direction IN ('directed', 'symmetric')),
        cardinality TEXT NOT NULL CHECK (cardinality IN (
          'one_to_one', 'one_to_many', 'many_to_one', 'many_to_many'
        )),
        temporal INTEGER NOT NULL CHECK (temporal IN (0, 1)),
        inverse_relation_id TEXT,
        conflict_strategy TEXT NOT NULL CHECK (conflict_strategy IN (
          'allow_conflict_set', 'reject_overlap', 'replace_current'
        )),
        status TEXT NOT NULL CHECK (status = 'published'),
        PRIMARY KEY (ontology_release_id, relation_id),
        UNIQUE (ontology_release_id, canonical_key),
        FOREIGN KEY (ontology_release_id, inverse_relation_id)
          REFERENCES narrative_ontology_relation_definitions(ontology_release_id, relation_id)
      );

      CREATE TABLE narrative_ontology_relation_domains (
        ontology_release_id TEXT NOT NULL,
        relation_id TEXT NOT NULL,
        type_id TEXT NOT NULL,
        ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
        PRIMARY KEY (ontology_release_id, relation_id, type_id),
        UNIQUE (ontology_release_id, relation_id, ordinal),
        FOREIGN KEY (ontology_release_id, relation_id)
          REFERENCES narrative_ontology_relation_definitions(ontology_release_id, relation_id),
        FOREIGN KEY (ontology_release_id, type_id)
          REFERENCES narrative_ontology_type_definitions(ontology_release_id, type_id)
      );

      CREATE TABLE narrative_ontology_relation_ranges (
        ontology_release_id TEXT NOT NULL,
        relation_id TEXT NOT NULL,
        type_id TEXT NOT NULL,
        ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
        PRIMARY KEY (ontology_release_id, relation_id, type_id),
        UNIQUE (ontology_release_id, relation_id, ordinal),
        FOREIGN KEY (ontology_release_id, relation_id)
          REFERENCES narrative_ontology_relation_definitions(ontology_release_id, relation_id),
        FOREIGN KEY (ontology_release_id, type_id)
          REFERENCES narrative_ontology_type_definitions(ontology_release_id, type_id)
      );

      CREATE TABLE narrative_ontology_binding_versions (
        ontology_binding_version_id TEXT PRIMARY KEY NOT NULL,
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        version INTEGER NOT NULL CHECK (version >= 1),
        ontology_release_id TEXT NOT NULL
          REFERENCES narrative_ontology_releases(ontology_release_id),
        reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
        bound_by TEXT NOT NULL CHECK (bound_by = 'system'),
        bound_at TEXT NOT NULL,
        UNIQUE (narrative_project_id, version),
        UNIQUE (narrative_project_id, ontology_binding_version_id),
        FOREIGN KEY (project_id, narrative_project_id)
          REFERENCES narrative_projects(project_id, narrative_project_id)
      );

      CREATE TABLE narrative_ontology_bindings (
        narrative_project_id TEXT PRIMARY KEY NOT NULL REFERENCES narrative_projects(narrative_project_id),
        current_ontology_binding_version_id TEXT NOT NULL UNIQUE,
        FOREIGN KEY (narrative_project_id, current_ontology_binding_version_id)
          REFERENCES narrative_ontology_binding_versions(
            narrative_project_id, ontology_binding_version_id
          )
      );

      CREATE TABLE narrative_ontology_audit_log (
        audit_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        ontology_binding_version_id TEXT NOT NULL
          REFERENCES narrative_ontology_binding_versions(ontology_binding_version_id),
        event_type TEXT NOT NULL CHECK (event_type = 'OntologyReleaseBound'),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        FOREIGN KEY (project_id, narrative_project_id)
          REFERENCES narrative_projects(project_id, narrative_project_id)
      );

      CREATE TABLE narrative_ontology_outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
        narrative_project_id TEXT NOT NULL REFERENCES narrative_projects(narrative_project_id),
        ontology_binding_version_id TEXT NOT NULL
          REFERENCES narrative_ontology_binding_versions(ontology_binding_version_id),
        event_type TEXT NOT NULL CHECK (event_type = 'OntologyReleaseBound'),
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        published_at TEXT,
        FOREIGN KEY (project_id, narrative_project_id)
          REFERENCES narrative_projects(project_id, narrative_project_id)
      );

      CREATE INDEX narrative_ontology_outbox_unpublished_idx
        ON narrative_ontology_outbox(published_at, occurred_at);

      ${createCoreNarrativeOntologySeedSql()}

      INSERT INTO narrative_ontology_binding_versions (
        ontology_binding_version_id, narrative_project_id, project_id, version,
        ontology_release_id, reason, bound_by, bound_at
      )
      SELECT
        narrative_project_id, narrative_project_id, project_id, 1,
        ontology_version_key,
        'Existing Story Baseline ontology binding.', 'system', created_at
      FROM narrative_projects;

      INSERT INTO narrative_ontology_bindings (
        narrative_project_id, current_ontology_binding_version_id
      )
      SELECT narrative_project_id, ontology_binding_version_id
      FROM narrative_ontology_binding_versions;

      INSERT INTO narrative_ontology_audit_log (
        audit_id, project_id, narrative_project_id, ontology_binding_version_id,
        event_type, occurred_at, payload_json
      )
      SELECT
        narrative_project_id || ':ontology-binding:audit', project_id,
        narrative_project_id, ontology_binding_version_id, 'OntologyReleaseBound', bound_at,
        json_object(
          'ontologyBindingVersionId', ontology_binding_version_id,
          'ontologyReleaseId', ontology_release_id,
          'version', version
        )
      FROM narrative_ontology_binding_versions;

      INSERT INTO narrative_ontology_outbox (
        event_id, project_id, narrative_project_id, ontology_binding_version_id,
        event_type, occurred_at, payload_json, published_at
      )
      SELECT
        narrative_project_id || ':ontology-binding:event', project_id,
        narrative_project_id, ontology_binding_version_id, 'OntologyReleaseBound', bound_at,
        json_object(
          'ontologyBindingVersionId', ontology_binding_version_id,
          'ontologyReleaseId', ontology_release_id,
          'version', version
        ), NULL
      FROM narrative_ontology_binding_versions;
    `,
  },
  {
    id: '0009_project_temporal_narrative_graph',
    sql: TEMPORAL_NARRATIVE_GRAPH_MIGRATION_SQL,
  },
  {
    id: '0010_project_epistemic_disclosure',
    sql: EPISTEMIC_DISCLOSURE_MIGRATION_SQL,
  },
  {
    id: '0011_project_plot_contracts',
    sql: PLOT_CONTRACT_MIGRATION_SQL,
  },
  {
    id: '0012_project_structured_script',
    sql: STRUCTURED_SCRIPT_MIGRATION_SQL,
  },
  {
    id: '0013_project_delivery_script_release',
    sql: DELIVERY_SCRIPT_RELEASE_MIGRATION_SQL,
  },
  {
    id: '0014_project_visual_classification',
    sql: VISUAL_CLASSIFICATION_MIGRATION_SQL,
  },
  {
    id: '0015_project_visual_bible',
    sql: VISUAL_BIBLE_MIGRATION_SQL,
  },
  {
    id: '0016_project_directing_knowledge',
    sql: PROJECT_DIRECTING_KNOWLEDGE_MIGRATION_SQL,
  },
  {
    id: '0017_project_directing_plans',
    sql: DIRECTING_PLANS_MIGRATION_SQL,
  },
  {
    id: '0018_project_shot_contracts',
    sql: SHOT_CONTRACTS_MIGRATION_SQL,
  },
  {
    id: '0019_project_storyboard_panels_timing',
    sql: STORYBOARD_PANELS_MIGRATION_SQL,
  },
  {
    id: '0020_project_storyboard_continuity_release',
    sql: STORYBOARD_RELEASE_MIGRATION_SQL,
  },
  {
    id: '0021_project_continuous_dialogue',
    sql: CONTINUOUS_DIALOGUE_MIGRATION_SQL,
  },
  {
    id: '0022_project_workflow_catalog',
    sql: WORKFLOW_CATALOG_MIGRATION_SQL,
  },
  {
    id: '0023_project_storyboard_animatic_occurrence_transitions',
    sql: STORYBOARD_ANIMATIC_OCCURRENCE_TRANSITIONS_MIGRATION_SQL,
  },
  {
    id: '0024_project_story_architect_agent',
    sql: STORY_ARCHITECT_AGENT_MIGRATION_SQL,
  },
  {
    id: '0025_project_deepseek_cloud_provider',
    sql: DEEPSEEK_PROVIDER_MIGRATION_SQL,
  },
  {
    id: '0026_project_story_development_workflow',
    sql: STORY_DEVELOPMENT_WORKFLOW_MIGRATION_SQL,
  },
  {
    id: '0027_project_world_storyline_stage_agents',
    sql: WORLD_STORYLINE_STAGE_AGENT_MIGRATION_SQL,
  },
  {
    id: '0028_project_plot_scene_stage_agents',
    sql: PLOT_SCENE_STAGE_AGENT_MIGRATION_SQL,
  },
  {
    id: '0029_project_story_finalization',
    sql: STORY_FINALIZATION_MIGRATION_SQL,
  },
  {
    id: '0030_project_creative_brief_agent',
    sql: CREATIVE_BRIEF_AGENT_MIGRATION_SQL,
  },
  {
    id: '0031_project_creative_brief_conversation',
    sql: CREATIVE_BRIEF_CONVERSATION_MIGRATION_SQL,
  },
  {
    id: '0032_project_creative_brief_research',
    sql: CREATIVE_BRIEF_RESEARCH_MIGRATION_SQL,
  },
  {
    id: '0033_project_story_core_workbench',
    sql: STORY_CORE_WORKBENCH_MIGRATION_SQL,
  },
  {
    id: '0034_project_world_workbench',
    sql: WORLD_WORKBENCH_MIGRATION_SQL,
  },
  {
    id: '0035_project_character_world_dossiers',
    sql: CHARACTER_WORLD_DOSSIER_MIGRATION_SQL,
  },
  {
    id: '0036_project_causal_storyline_changesets',
    sql: CAUSAL_STORYLINE_MIGRATION_SQL,
  },
  {
    id: '0037_project_plot_stage_conversation',
    sql: PLOT_STAGE_CONVERSATION_MIGRATION_SQL,
  },
  {
    id: '0038_project_screenplay_agent',
    sql: SCREENPLAY_AGENT_MIGRATION_SQL,
  },
  {
    id: '0039_project_scene_treatments',
    sql: SCENE_TREATMENT_MIGRATION_SQL,
  },
  {
    id: '0040_project_episode_contracts',
    sql: EPISODE_CONTRACT_MIGRATION_SQL,
  },
  {
    id: '0041_project_episodic_screenplay',
    sql: EPISODIC_SCREENPLAY_MIGRATION_SQL,
  },
  {
    id: '0042_project_episodic_screenplay_binding_repair',
    sql: EPISODIC_SCREENPLAY_BINDING_REPAIR_MIGRATION_SQL,
  },
  {
    id: '0043_project_legacy_plot_stage_candidate_cleanup',
    sql: LEGACY_PLOT_STAGE_CANDIDATE_CLEANUP_MIGRATION_SQL,
  },
  {
    id: '0044_project_legacy_scene_planning_candidate_cleanup',
    sql: LEGACY_SCENE_PLANNING_CANDIDATE_CLEANUP_MIGRATION_SQL,
  },
  {
    id: '0045_project_scene_directing_agent',
    sql: SCENE_DIRECTING_AGENT_MIGRATION_SQL,
  },
  {
    id: '0046_project_scene_shot_agent',
    sql: SCENE_SHOT_AGENT_MIGRATION_SQL,
  },
  {
    id: '0047_project_storyboard_panel_agent',
    sql: STORYBOARD_PANEL_AGENT_MIGRATION_SQL,
  },
  {
    id: '0048_project_scene_media_generation_handoff',
    sql: SCENE_MEDIA_GENERATION_HANDOFF_MIGRATION_SQL,
  },
  {
    disableForeignKeys: true,
    id: '0049_project_agent_provider_profile_ids',
    sql: AGENT_PROVIDER_PROFILE_IDS_MIGRATION_SQL,
  },
  {
    id: '0050_project_story_knowledge_kernel',
    sql: `${STORY_KNOWLEDGE_MIGRATION_SQL}\n${createCoreStoryKnowledgeOntologySeedSql()}`,
  },
  {
    disableForeignKeys: true,
    id: '0051_project_story_knowledge_versioned_links',
    sql: STORY_KNOWLEDGE_VERSIONED_LINKS_MIGRATION_SQL,
  },
  {
    disableForeignKeys: true,
    id: '0052_project_autonomous_story_creation',
    sql: AUTONOMOUS_STORY_CREATION_MIGRATION_SQL,
  },
  {
    id: '0053_project_autonomous_story_repair',
    sql: AUTONOMOUS_STORY_REPAIR_MIGRATION_SQL,
  },
  {
    id: '0054_project_autonomous_scene_creation',
    sql: AUTONOMOUS_PRODUCTION_CREATION_MIGRATION_SQL,
  },
  {
    disableForeignKeys: true,
    id: '0055_project_generated_artifacts',
    sql: GENERATED_ARTIFACT_MIGRATION_SQL,
  },
  {
    disableForeignKeys: true,
    id: '0056_project_scene_panel_image_generation',
    sql: SCENE_PANEL_IMAGE_GENERATION_MIGRATION_SQL,
  },
  {
    id: '0057_project_autonomous_creation',
    sql: AUTONOMOUS_PROJECT_CREATION_MIGRATION_SQL,
  },
  {
    disableForeignKeys: true,
    id: '0058_project_autonomous_screenplay_target',
    sql: AUTONOMOUS_PROJECT_SCREENPLAY_TARGET_MIGRATION_SQL,
  },
  {
    id: '0059_project_autonomous_story_target',
    sql: AUTONOMOUS_STORY_TARGET_MIGRATION_SQL,
  },
  {
    id: '0060_project_main_agent_story',
    sql: MAIN_AGENT_STORY_MIGRATION_SQL,
  },
  {
    id: '0061_project_complete_story_design',
    sql: COMPLETE_STORY_DESIGN_MIGRATION_SQL,
  },
  {
    id: '0062_project_main_agent_character',
    sql: MAIN_AGENT_CHARACTER_MIGRATION_SQL,
  },
  {
    id: '0063_project_main_agent_storyline',
    sql: MAIN_AGENT_STORYLINE_MIGRATION_SQL,
  },
  {
    id: '0064_project_creative_documents',
    sql: CREATIVE_DOCUMENT_MIGRATION_SQL,
  },
  {
    id: '0065_project_prompt_assets',
    sql: PROJECT_PROMPT_ASSET_MIGRATION_SQL,
  },
  {
    id: '0066_project_media_generation',
    sql: PROJECT_MEDIA_GENERATION_MIGRATION_SQL,
  },
  {
    disableForeignKeys: true,
    id: '0067_project_media_artifact_capacity',
    sql: MEDIA_ARTIFACT_CAPACITY_MIGRATION_SQL,
  },
  {
    disableForeignKeys: true,
    id: '0068_project_media_asset_slot_repair',
    sql: MEDIA_ASSET_SLOT_REPAIR_MIGRATION_SQL,
  },
  {
    id: '0069_project_creative_document_commands',
    sql: `CREATE TABLE creative_document_command_receipts (
      project_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      intent_hash TEXT NOT NULL,
      result_json TEXT NOT NULL CHECK (json_valid(result_json)),
      created_at TEXT NOT NULL,
      PRIMARY KEY (project_id, operation, idempotency_key)
    ) STRICT;`,
  },
  { id: '0070_project_creative_brief', sql: PROJECT_CREATIVE_BRIEF_MIGRATION_SQL },
  { id: '0071_project_settings', sql: PROJECT_SETTINGS_MIGRATION_SQL },
  {
    id: '0072_project_production_design',
    disableForeignKeys: true,
    sql: PRODUCTION_DESIGN_MIGRATION_SQL,
  },
  {
    id: '0073_project_production_agent_failures',
    sql: `ALTER TABLE production_scene_directing_agent_runs ADD COLUMN error_message TEXT;
      ALTER TABLE production_scene_shot_agent_runs ADD COLUMN error_message TEXT;
      ALTER TABLE production_storyboard_panel_agent_runs ADD COLUMN error_message TEXT;`,
  },
  {
    id: '0074_project_shot_quality_reviews',
    // Additive: existing candidates and their immutable adoption history are untouched.
    sql: `CREATE TABLE production_scene_shot_quality_reviews (
      review_id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
      run_id TEXT NOT NULL REFERENCES production_scene_shot_agent_runs(run_id),
      occurred_at TEXT NOT NULL,
      payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
    );
    CREATE INDEX production_scene_shot_quality_reviews_run_idx
      ON production_scene_shot_quality_reviews(project_id, run_id);`,
  },
  {
    id: '0075_project_directing_revision_scope',
    sql: `ALTER TABLE production_autonomous_scene_creation_runs
      ADD COLUMN directing_scope TEXT NOT NULL DEFAULT 'auto'
      CHECK (directing_scope IN ('auto', 'full', 'staging_descriptions'));`,
  },
  {
    id: '0076_project_director_confirmations',
    sql: `
    CREATE TABLE director_video_prompts (
      project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
      shot_id TEXT NOT NULL,
      base_scheme_hash TEXT NOT NULL,
      snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
      PRIMARY KEY(project_id, shot_id, base_scheme_hash)
    ) STRICT;
    CREATE TABLE director_shot_confirmations (
      confirmation_id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
      shot_id TEXT NOT NULL,
      scheme_hash TEXT NOT NULL,
      snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json)),
      confirmed_at TEXT NOT NULL,
      UNIQUE(project_id, shot_id, scheme_hash)
    ) STRICT;
  `,
  },

  {
    id: '0077_project_director_prompt_history',
    sql: `
    CREATE TABLE director_video_prompt_versions (
      version_id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
      shot_id TEXT NOT NULL,
      base_scheme_hash TEXT NOT NULL,
      snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
      created_at TEXT NOT NULL
    ) STRICT;
    INSERT INTO director_video_prompt_versions(project_id,shot_id,base_scheme_hash,snapshot_json,created_at)
      SELECT project_id,shot_id,base_scheme_hash,snapshot_json,json_extract(snapshot_json,'$.updatedAt') FROM director_video_prompts;
  `,
  },
  {
    id: '0078_project_staging_source_reviews',
    sql: `CREATE TABLE production_scene_staging_source_reviews (
      review_id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
      cache_key TEXT NOT NULL CHECK(length(cache_key) = 64),
      run_id TEXT NOT NULL REFERENCES production_scene_shot_agent_runs(run_id),
      occurred_at TEXT NOT NULL,
      payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
      UNIQUE(project_id, cache_key)
    );
    CREATE TABLE production_scene_staging_source_review_uses (
      run_id TEXT PRIMARY KEY NOT NULL REFERENCES production_scene_shot_agent_runs(run_id),
      project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
      review_id TEXT NOT NULL REFERENCES production_scene_staging_source_reviews(review_id),
      occurred_at TEXT NOT NULL
    );`,
  },
  { id: '0079_project_agent_reasoning_effort', sql: AGENT_REASONING_EFFORT_MIGRATION_SQL },
];

export const WORKSPACE_CREATION_INTENTS_MIGRATION_ID = '0002_workspace_project_creation_intents';
export const WORKSPACE_DELIVERY_CLASSIFICATION_MIGRATION_ID =
  '0003_workspace_delivery_classification_intents';
export const WORKSPACE_DIRECTING_KNOWLEDGE_MIGRATION_ID =
  '0004_workspace_directing_knowledge_library';
export const WORKSPACE_TEXT_MODEL_SETTINGS_MIGRATION_ID = '0005_workspace_text_model_settings';
export const WORKSPACE_PROMPT_ASSET_MIGRATION_ID = '0007_workspace_prompt_assets';
export const PROJECT_SETTINGS_MIGRATION_ID = '0002_project_setting_snapshots';
export const PROJECT_SETTINGS_OWNERSHIP_MIGRATION_ID = '0003_project_setting_snapshot_ownership';
export const PROJECT_ARTIFACT_STORE_MIGRATION_ID = '0004_project_artifact_store';
export const PROJECT_FORMAT_NEUTRAL_NARRATIVE_MIGRATION_ID =
  '0005_project_format_neutral_narrative';
export const PROJECT_CREATIVE_CLASSIFICATION_MIGRATION_ID = '0006_project_creative_classification';
export const PROJECT_DELIVERY_CLASSIFICATION_MIGRATION_ID = '0007_project_delivery_classification';
export const PROJECT_NARRATIVE_ONTOLOGY_MIGRATION_ID = '0008_project_narrative_ontology_release';
export const PROJECT_TEMPORAL_NARRATIVE_GRAPH_MIGRATION_ID =
  '0009_project_temporal_narrative_graph';
export const PROJECT_EPISTEMIC_DISCLOSURE_MIGRATION_ID = '0010_project_epistemic_disclosure';
export const PROJECT_PLOT_CONTRACTS_MIGRATION_ID = '0011_project_plot_contracts';
export const PROJECT_STRUCTURED_SCRIPT_MIGRATION_ID = '0012_project_structured_script';
export const PROJECT_DELIVERY_SCRIPT_RELEASE_MIGRATION_ID = '0013_project_delivery_script_release';
export const PROJECT_VISUAL_CLASSIFICATION_MIGRATION_ID = '0014_project_visual_classification';
export const PROJECT_VISUAL_BIBLE_MIGRATION_ID = '0015_project_visual_bible';
export const PROJECT_DIRECTING_KNOWLEDGE_MIGRATION_ID = '0016_project_directing_knowledge';
export const PROJECT_DIRECTING_PLANS_MIGRATION_ID = '0017_project_directing_plans';
export const PROJECT_SHOT_CONTRACTS_MIGRATION_ID = '0018_project_shot_contracts';
export const PROJECT_STORYBOARD_PANELS_MIGRATION_ID = '0019_project_storyboard_panels_timing';
export const PROJECT_STORYBOARD_RELEASE_MIGRATION_ID = '0020_project_storyboard_continuity_release';
export const PROJECT_CONTINUOUS_DIALOGUE_MIGRATION_ID = '0021_project_continuous_dialogue';
export const PROJECT_WORKFLOW_CATALOG_MIGRATION_ID = '0022_project_workflow_catalog';
export const PROJECT_STORYBOARD_ANIMATIC_OCCURRENCE_TRANSITIONS_MIGRATION_ID =
  '0023_project_storyboard_animatic_occurrence_transitions';
export const PROJECT_STORY_ARCHITECT_AGENT_MIGRATION_ID = '0024_project_story_architect_agent';
export const PROJECT_DEEPSEEK_PROVIDER_MIGRATION_ID = '0025_project_deepseek_cloud_provider';
export const PROJECT_STORY_DEVELOPMENT_WORKFLOW_MIGRATION_ID =
  '0026_project_story_development_workflow';
export const PROJECT_WORLD_STORYLINE_STAGE_AGENT_MIGRATION_ID =
  '0027_project_world_storyline_stage_agents';
export const PROJECT_PLOT_SCENE_STAGE_AGENT_MIGRATION_ID = '0028_project_plot_scene_stage_agents';
export const PROJECT_STORY_FINALIZATION_MIGRATION_ID = '0029_project_story_finalization';
export const PROJECT_CREATIVE_BRIEF_AGENT_MIGRATION_ID = '0030_project_creative_brief_agent';
export const PROJECT_CREATIVE_BRIEF_CONVERSATION_MIGRATION_ID =
  '0031_project_creative_brief_conversation';
export const PROJECT_CREATIVE_BRIEF_RESEARCH_MIGRATION_ID = '0032_project_creative_brief_research';
export const PROJECT_STORY_CORE_WORKBENCH_MIGRATION_ID = '0033_project_story_core_workbench';
export const PROJECT_WORLD_WORKBENCH_MIGRATION_ID = '0034_project_world_workbench';
export const PROJECT_CHARACTER_WORLD_DOSSIER_MIGRATION_ID = '0035_project_character_world_dossiers';
export const PROJECT_CAUSAL_STORYLINE_MIGRATION_ID = '0036_project_causal_storyline_changesets';
export const PROJECT_PLOT_STAGE_CONVERSATION_MIGRATION_ID = '0037_project_plot_stage_conversation';
export const PROJECT_SCENE_TREATMENTS_MIGRATION_ID = '0039_project_scene_treatments';
export const PROJECT_EPISODE_CONTRACTS_MIGRATION_ID = '0040_project_episode_contracts';
export const PROJECT_EPISODIC_SCREENPLAY_MIGRATION_ID = '0041_project_episodic_screenplay';
export const PROJECT_EPISODIC_SCREENPLAY_BINDING_REPAIR_MIGRATION_ID =
  '0042_project_episodic_screenplay_binding_repair';
export const PROJECT_LEGACY_PLOT_STAGE_CANDIDATE_CLEANUP_MIGRATION_ID =
  '0043_project_legacy_plot_stage_candidate_cleanup';
export const PROJECT_LEGACY_SCENE_PLANNING_CANDIDATE_CLEANUP_MIGRATION_ID =
  '0044_project_legacy_scene_planning_candidate_cleanup';
export const PROJECT_SCENE_DIRECTING_AGENT_MIGRATION_ID = '0045_project_scene_directing_agent';
export const PROJECT_SCENE_SHOT_AGENT_MIGRATION_ID = '0046_project_scene_shot_agent';
export const PROJECT_STORYBOARD_PANEL_AGENT_MIGRATION_ID = '0047_project_storyboard_panel_agent';
export const PROJECT_SCENE_MEDIA_GENERATION_HANDOFF_MIGRATION_ID =
  '0048_project_scene_media_generation_handoff';
export const PROJECT_AGENT_PROVIDER_PROFILE_IDS_MIGRATION_ID =
  '0049_project_agent_provider_profile_ids';
export const PROJECT_STORY_KNOWLEDGE_MIGRATION_ID = '0050_project_story_knowledge_kernel';
export const PROJECT_STORY_KNOWLEDGE_VERSIONED_LINKS_MIGRATION_ID =
  '0051_project_story_knowledge_versioned_links';
export const PROJECT_AUTONOMOUS_STORY_CREATION_MIGRATION_ID =
  '0052_project_autonomous_story_creation';
export const PROJECT_AUTONOMOUS_STORY_REPAIR_MIGRATION_ID = '0053_project_autonomous_story_repair';
export const PROJECT_AUTONOMOUS_SCENE_CREATION_MIGRATION_ID =
  '0054_project_autonomous_scene_creation';
export const PROJECT_GENERATED_ARTIFACT_MIGRATION_ID = '0055_project_generated_artifacts';
export const PROJECT_SCENE_PANEL_IMAGE_GENERATION_MIGRATION_ID =
  '0056_project_scene_panel_image_generation';
export const PROJECT_AUTONOMOUS_CREATION_MIGRATION_ID = '0057_project_autonomous_creation';
export const PROJECT_AUTONOMOUS_SCREENPLAY_TARGET_MIGRATION_ID =
  '0058_project_autonomous_screenplay_target';
export const PROJECT_AUTONOMOUS_STORY_TARGET_MIGRATION_ID = '0059_project_autonomous_story_target';
export const PROJECT_MAIN_AGENT_STORY_MIGRATION_ID = '0060_project_main_agent_story';
export const PROJECT_COMPLETE_STORY_DESIGN_MIGRATION_ID = '0061_project_complete_story_design';
export const PROJECT_MAIN_AGENT_CHARACTER_MIGRATION_ID = '0062_project_main_agent_character';
export const PROJECT_MAIN_AGENT_STORYLINE_MIGRATION_ID = '0063_project_main_agent_storyline';
export const PROJECT_CREATIVE_DOCUMENT_MIGRATION_ID = '0064_project_creative_documents';
export const PROJECT_PROMPT_ASSET_MIGRATION_ID = '0065_project_prompt_assets';
export const WORKSPACE_MEDIA_GENERATION_MIGRATION_ID = '0008_workspace_media_generation';
export const WORKSPACE_MEDIA_GENERATION_CONNECTION_PROXY_MIGRATION_ID =
  '0009_workspace_media_generation_connection_proxy';
export const PROJECT_MEDIA_GENERATION_MIGRATION_ID = '0066_project_media_generation';
export const PROJECT_MEDIA_ARTIFACT_CAPACITY_MIGRATION_ID = '0067_project_media_artifact_capacity';
export const PROJECT_MEDIA_ASSET_SLOT_REPAIR_MIGRATION_ID = '0068_project_media_asset_slot_repair';

export function findFirstPendingProjectMigrationId(
  database: Database.Database,
): string | undefined {
  return PROJECT_MIGRATIONS.find((migration) => !hasAppliedMigration(database, migration.id))?.id;
}

export function migrateWorkspaceDatabase(database: Database.Database): void {
  applyMigrations(database, WORKSPACE_MIGRATIONS);
}

export function migrateProjectDatabase(database: Database.Database): void {
  applyMigrations(database, PROJECT_MIGRATIONS);
}

export function hasAppliedMigration(database: Database.Database, migrationId: string): boolean {
  const migrationsTable = database
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
    )
    .get() as { readonly present: number } | undefined;

  if (migrationsTable === undefined) {
    return false;
  }

  return (
    database
      .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
      .get(migrationId) !== undefined
  );
}

function applyMigrations(database: Database.Database, migrations: readonly SqlMigration[]): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      migration_id TEXT PRIMARY KEY NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const findMigration = database.prepare(
    'SELECT checksum FROM schema_migrations WHERE migration_id = ?',
  );
  const recordMigration = database.prepare(
    'INSERT INTO schema_migrations (migration_id, checksum, applied_at) VALUES (?, ?, ?)',
  );

  for (const migration of migrations) {
    const checksum = checksumSql(migration.sql);
    const existing = findMigration.get(migration.id) as { readonly checksum: string } | undefined;

    if (existing !== undefined) {
      if (
        existing.checksum !== checksum &&
        !isAcceptedProjectMigrationLineage(database, migration.id, existing.checksum)
      ) {
        throw new Error(`Migration checksum mismatch for ${migration.id}.`);
      }

      continue;
    }

    const apply = database.transaction(() => {
      database.exec(migration.sql);

      if (migration.disableForeignKeys === true) {
        const foreignKeyViolations = database.pragma('foreign_key_check') as readonly unknown[];
        if (foreignKeyViolations.length > 0) {
          throw new Error(`Migration ${migration.id} introduced foreign-key violations.`);
        }

        const integrityResult = database.pragma('integrity_check', { simple: true });
        if (integrityResult !== 'ok') {
          throw new Error(`Migration ${migration.id} failed the SQLite integrity check.`);
        }
      }

      recordMigration.run(migration.id, checksum, new Date().toISOString());
    });

    if (migration.disableForeignKeys !== true) {
      apply();
      continue;
    }

    const foreignKeysWereEnabled = database.pragma('foreign_keys', { simple: true }) === 1;
    if (foreignKeysWereEnabled) {
      database.pragma('foreign_keys = OFF');
    }

    try {
      apply();
    } finally {
      if (foreignKeysWereEnabled) {
        database.pragma('foreign_keys = ON');
      }
    }
  }
}

function isAcceptedProjectMigrationLineage(
  database: Database.Database,
  migrationId: string,
  checksum: string,
): boolean {
  if (migrationId === PROJECT_EPISODIC_SCREENPLAY_MIGRATION_ID) {
    const requiredTables = [
      'narrative_screenplay_episode_bindings',
      'narrative_screenplay_agent_run_episodes',
      'narrative_screenplay_generation_batches',
      'narrative_screenplay_generation_entries',
      'narrative_screenplay_generation_attempts',
      'narrative_screenplay_generation_retry_commands',
    ];
    // This exact pre-backfill checksum reached local research databases while 0041 was
    // still under TASK-0090 validation. Keep its record immutable; 0042 performs the
    // missing idempotent binding backfill after the complete 0041 schema is verified.
    return (
      checksum === 'c12a45c3dbb1523d9901cb9131ddd46610a2cc747d0857ed78866eb1e13e661a' &&
      requiredTables.every((tableName) => hasTable(database, tableName))
    );
  }
  return isAcceptedStoryboardReleaseMigrationLineage(database, migrationId, checksum);
}

function isAcceptedStoryboardReleaseMigrationLineage(
  database: Database.Database,
  migrationId: string,
  checksum: string,
): boolean {
  if (migrationId !== PROJECT_STORYBOARD_RELEASE_MIGRATION_ID) {
    return false;
  }

  const requiredTables = [
    'production_storyboard_continuity_reports',
    'production_storyboard_animatic_clips',
    'production_storyboard_animatic_cues',
    'production_storyboard_releases',
  ];
  if (!requiredTables.every((tableName) => hasTable(database, tableName))) {
    return false;
  }

  const hasOccurrenceTransitions = hasTable(
    database,
    'production_storyboard_animatic_occurrence_transitions',
  );
  const occurrenceTransitionMigration = database
    .prepare('SELECT checksum FROM schema_migrations WHERE migration_id = ?')
    .get(PROJECT_STORYBOARD_ANIMATIC_OCCURRENCE_TRANSITIONS_MIGRATION_ID) as
    { readonly checksum: string } | undefined;
  const hasNoOccurrenceTransitionMigration = occurrenceTransitionMigration === undefined;
  const hasCurrentOccurrenceTransitionMigration =
    occurrenceTransitionMigration?.checksum ===
    checksumSql(STORYBOARD_ANIMATIC_OCCURRENCE_TRANSITIONS_MIGRATION_SQL);
  // Both exact checksums reached local research projects before v20 was frozen. Keep the
  // recorded checksum untouched. A later restart may see the exact v23 convergence record,
  // so accept only the pre-convergence or fully converged schema/record pair.
  return (
    (checksum === '734175afdcec6a2dd856a7589d5a0853334c1e2ba60aa4e2ce36902ff89cec6d' &&
      ((!hasOccurrenceTransitions && hasNoOccurrenceTransitionMigration) ||
        (hasOccurrenceTransitions && hasCurrentOccurrenceTransitionMigration))) ||
    (checksum === 'e3fe38675ac9e3f3546f8da4e16d7c6c0b58f9aff454f8391c6711698dc66a43' &&
      hasOccurrenceTransitions &&
      (hasNoOccurrenceTransitionMigration || hasCurrentOccurrenceTransitionMigration))
  );
}

function hasTable(database: Database.Database, tableName: string): boolean {
  return (
    database
      .prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(tableName) !== undefined
  );
}

function checksumSql(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}
