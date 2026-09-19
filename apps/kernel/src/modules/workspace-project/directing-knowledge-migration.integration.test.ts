import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { DeliveryClassificationSelection } from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from './index';
import {
  dropScreenplayAgentSchema,
  dropShotContractsSchema,
} from '../../test-support/legacy-project-schema';

const cleanupPaths: string[] = [];
const logger = {
  error: () => undefined,
  info: () => undefined,
  warn: () => undefined,
};
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.film_previsualization',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 60 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('Directing Knowledge migrations', () => {
  it('adds v2 to an existing v1 library without changing its published snapshots', async () => {
    const workspaceRoot = await createWorkspace();
    const databasePath = path.join(workspaceRoot, 'workspace.sqlite');
    const db = new Database(databasePath);
    db.pragma('foreign_keys = ON');
    const oldRows = db
      .prepare(
        "SELECT * FROM library_cinematic_concept_versions WHERE vocabulary_release_id='nos.library.cinematic-vocabulary:v1' ORDER BY concept_id",
      )
      .all();
    db.exec(
      "DELETE FROM library_cinematic_concept_versions WHERE vocabulary_release_id='nos.library.cinematic-vocabulary:v2'; DELETE FROM library_cinematic_concepts WHERE created_in_vocabulary_release_id='nos.library.cinematic-vocabulary:v2'; DELETE FROM library_cinematic_vocabulary_releases WHERE vocabulary_release_id='nos.library.cinematic-vocabulary:v2'; DELETE FROM schema_migrations WHERE migration_id='0011_workspace_cinematic_vocabulary_v2';",
    );
    db.close();
    for (let i = 0; i < 2; i++) {
      const service = await createWorkspaceProjectService({ logger, workspaceRoot });
      await service.close();
    }
    const after = new Database(databasePath, { readonly: true });
    try {
      expect(
        after
          .prepare(
            "SELECT * FROM library_cinematic_concept_versions WHERE vocabulary_release_id='nos.library.cinematic-vocabulary:v1' ORDER BY concept_id",
          )
          .all(),
      ).toEqual(oldRows);
      expect(count(after, 'library_cinematic_vocabulary_releases')).toBe(2);
      expect(count(after, 'library_cinematic_concept_versions')).toBe(33);
      expect(after.pragma('foreign_key_check')).toEqual([]);
    } finally {
      after.close();
    }
  });

  it('migrates a workspace v3 Library with an external integrity backup', async () => {
    const workspaceRoot = await createWorkspace();
    const databasePath = path.join(workspaceRoot, 'workspace.sqlite');
    const database = new Database(databasePath);
    try {
      database.pragma('foreign_keys = OFF');
      database.exec(`
        ALTER TABLE project_creation_intents DROP COLUMN creative_brief_json;
        DROP TABLE media_generation_connections;
        DROP TABLE creative_asset_versions;
        DROP TABLE creative_assets;
        DROP TABLE prompt_template_versions;
        DROP TABLE prompt_templates;
        DROP TABLE workspace_ai_model_setting_commands;
        DROP TABLE workspace_ai_model_settings;
        DROP TABLE workspace_text_model_setting_commands;
        DROP TABLE workspace_text_model_settings;
        DROP TABLE library_directing_rule_pack_members;
        DROP TABLE library_directing_rule_versions;
        DROP TABLE library_directing_rule_pack_releases;
        DROP TABLE library_directing_field_registry;
        DROP TABLE library_cinematic_concept_versions;
        DROP TABLE library_cinematic_concepts;
        DROP TABLE library_cinematic_vocabulary_releases;
        DELETE FROM schema_migrations
          WHERE migration_id IN (
            '0004_workspace_directing_knowledge_library',
            '0005_workspace_text_model_settings',
            '0006_workspace_ai_model_profiles',
            '0007_workspace_prompt_assets',
            '0008_workspace_media_generation',
            '0009_workspace_media_generation_connection_proxy',
            '0010_workspace_project_creative_brief',
            '0011_workspace_cinematic_vocabulary_v2'
          );
      `);
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await restarted.close();
    const migrated = new Database(databasePath, { readonly: true });
    try {
      expect(count(migrated, 'library_cinematic_vocabulary_releases')).toBe(2);
      expect(count(migrated, 'library_cinematic_concepts')).toBe(17);
      expect(count(migrated, 'library_directing_rule_pack_releases')).toBe(2);
      expect(count(migrated, 'library_directing_rule_pack_members')).toBe(13);
      expect(migrated.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migrated.close();
    }

    const backupRoot = path.join(
      workspaceRoot,
      'backups',
      'migrations',
      'workspace',
      'before-0004_workspace_directing_knowledge_library',
    );
    const manifest = JSON.parse(
      await readFile(path.join(backupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(manifest).toMatchObject({
      beforeMigrationId: '0004_workspace_directing_knowledge_library',
    });
    expect(manifest.sourceDatabaseMigrations.at(-1)).toBe(
      '0003_workspace_delivery_classification_intents',
    );
    const backup = new Database(path.join(backupRoot, 'workspace.sqlite'), { readonly: true });
    try {
      expect(tableExists(backup, 'library_cinematic_vocabulary_releases')).toBe(false);
    } finally {
      backup.close();
    }
  });

  it('migrates a project v15 Binding store with an external integrity backup', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-binding-migration-'));
    cleanupPaths.push(workspaceRoot);
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const project = await service.createProject({
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name: '导演绑定迁移',
    });
    await service.close();
    const databasePath = path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    );
    const database = new Database(databasePath);
    try {
      database.pragma('foreign_keys = OFF');
      dropScreenplayAgentSchema(database);
      dropShotContractsSchema(database);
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
        DROP TABLE project_directing_knowledge_outbox;
        DROP TABLE project_directing_knowledge_audit_log;
        DROP TABLE project_directing_knowledge_commands;
        DROP TABLE project_directing_knowledge_current_bindings;
        DROP TABLE project_directing_knowledge_binding_versions;
        DROP TABLE project_directing_knowledge_bindings;
        DELETE FROM schema_migrations
          WHERE migration_id IN (
            '0016_project_directing_knowledge',
            '0017_project_directing_plans'
          );
      `);
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(project.projectId)).resolves.toMatchObject({
      projectId: project.projectId,
    });
    await restarted.close();
    const migrated = new Database(databasePath, { readonly: true });
    try {
      expect(count(migrated, 'project_directing_knowledge_binding_versions')).toBe(0);
      expect(migrated.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migrated.close();
    }

    const backupRoot = path.join(
      workspaceRoot,
      'backups',
      'migrations',
      'projects',
      project.projectId,
      'before-0016_project_directing_knowledge',
    );
    const manifest = JSON.parse(
      await readFile(path.join(backupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(manifest.beforeMigrationId).toBe('0016_project_directing_knowledge');
    expect(manifest.sourceDatabaseMigrations.at(-1)).toBe('0015_project_visual_bible');
    const backup = new Database(path.join(backupRoot, 'project.sqlite'), { readonly: true });
    try {
      expect(tableExists(backup, 'project_directing_knowledge_bindings')).toBe(false);
    } finally {
      backup.close();
    }
  });

  it('migrates a project v16 Directing Plan store with an external integrity backup', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-plan-migration-'));
    cleanupPaths.push(workspaceRoot);
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const project = await service.createProject({
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name: '导演计划迁移',
    });
    await service.close();
    const databasePath = path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    );
    const database = new Database(databasePath);
    try {
      database.pragma('foreign_keys = OFF');
      dropScreenplayAgentSchema(database);
      dropShotContractsSchema(database);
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
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(project.projectId)).resolves.toMatchObject({
      projectId: project.projectId,
    });
    await restarted.close();
    const migrated = new Database(databasePath, { readonly: true });
    try {
      expect(count(migrated, 'production_directing_plan_versions')).toBe(0);
      expect(migrated.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migrated.close();
    }

    const backupRoot = path.join(
      workspaceRoot,
      'backups',
      'migrations',
      'projects',
      project.projectId,
      'before-0017_project_directing_plans',
    );
    const manifest = JSON.parse(
      await readFile(path.join(backupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(manifest.beforeMigrationId).toBe('0017_project_directing_plans');
    expect(manifest.sourceDatabaseMigrations.at(-1)).toBe('0016_project_directing_knowledge');
    const backup = new Database(path.join(backupRoot, 'project.sqlite'), { readonly: true });
    try {
      expect(tableExists(backup, 'production_directing_plan_identities')).toBe(false);
    } finally {
      backup.close();
    }
  });
});

async function createWorkspace(): Promise<string> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-library-migration-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createWorkspaceProjectService({ logger, workspaceRoot });
  await service.close();
  return workspaceRoot;
}

function count(database: Database.Database, table: string): number {
  return (database.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number })
    .count;
}

function tableExists(database: Database.Database, table: string): boolean {
  return (
    database.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table) !==
    undefined
  );
}
