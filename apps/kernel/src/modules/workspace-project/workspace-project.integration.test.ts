import { createCreativeDocumentService, createStoryDocumentService } from '../creative-document';
import { projectCreativeBriefSchema } from '@narrativeos/contracts';
import { createHash, randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '.';
import {
  LEGACY_DELIVERY_CLASSIFICATION,
  projectCreationIntentFingerprint,
  type DeliveryClassificationSelection,
  type ProjectRecord,
  type ProjectStructure,
  type WorkspaceProjectError,
} from './domain/project';
import { FilesystemProjectPackageStore } from './infrastructure/filesystem-project-package-store';
import { migrateProjectDatabase } from './infrastructure/migrations';
import {
  dropCreativeClassificationSchema,
  dropContinuousDialogueSchema,
  dropNarrativeOntologySchema,
  dropScreenplayAgentSchema,
  dropVisualBibleSchema,
  dropVisualClassificationSchema,
  restoreLegacyProjectSettingsSchema,
} from '../../test-support/legacy-project-schema';

const cleanupPaths: string[] = [];
const logger = {
  error: () => undefined,
  info: () => undefined,
};
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.dynamic_comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 24,
    targetEpisodeDurationSeconds: 90,
  },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('Workspace/Project persistence', () => {
  it('persists creative direction, protects revisions, and replays saves after restart', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    let service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const creativeBrief = projectCreativeBriefSchema.parse({
      synopsis: '  雾城的最后一封信  ',
      genre: '悬疑',
      exclusions: '不使用失忆反转',
      sourceKind: 'outline',
      presentation: '2d',
    });
    const input = { ...projectInput('创作简报'), creativeBrief };
    const created = await service.createProject(input);
    expect(created.creativeBrief).toMatchObject({ content: creativeBrief, revision: 1 });
    await expect(service.createProject(input)).resolves.toEqual(created);
    await expect(
      service.createProject({ ...input, creativeBrief: { ...creativeBrief, genre: '喜剧' } }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const save = {
      projectId: created.projectId,
      content: { ...creativeBrief, targetAudience: '成年悬疑读者' },
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
    };
    const contextReader = createStoryDocumentService({
      projects: service,
      documents: createCreativeDocumentService({ projectScopes: service }),
    });
    expect((await contextReader.readContext(created.projectId)).project.creativeBrief).toEqual(
      created.creativeBrief,
    );
    const edited = await service.setCreativeBrief(save);
    expect((await contextReader.readContext(created.projectId)).project.creativeBrief).toEqual(
      edited,
    );
    expect(edited.revision).toBe(2);
    await expect(
      service.setCreativeBrief({ ...save, idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      service.setCreativeBrief({ ...save, content: creativeBrief }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await service.close();
    service = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(service.openProject(created.projectId)).resolves.toMatchObject({
      creativeBrief: edited,
    });
    await expect(service.setCreativeBrief(save)).resolves.toEqual(edited);
    await expect(service.createProject(input)).resolves.toMatchObject({ creativeBrief: edited });
    // A receipt failure must roll back the new version as well.
    const database = new Database(
      path.join(workspaceRoot, 'projects', `${created.projectId}.nosproj`, 'project.sqlite'),
    );
    database.exec(
      "CREATE TRIGGER reject_brief_receipt BEFORE INSERT ON project_creative_brief_commands BEGIN SELECT RAISE(ABORT, 'test failure'); END;",
    );
    await expect(
      service.setCreativeBrief({ ...save, expectedRevision: 2, idempotencyKey: randomUUID() }),
    ).rejects.toThrow('test failure');
    expect(
      database.prepare('SELECT count(*) AS count FROM project_creative_brief_versions').get(),
    ).toEqual({ count: 2 });
    database.close();
    await service.close();
  });

  it('upgrades existing projects without inventing a brief and allows adding or clearing it', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    let service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const input = projectInput('简报升级');
    const created = await service.createProject(input);
    await service.close();
    const projectDb = new Database(
      path.join(workspaceRoot, 'projects', `${created.projectId}.nosproj`, 'project.sqlite'),
    );
    projectDb.exec(
      "DROP TABLE project_creative_brief_commands; DROP TABLE project_creative_brief_versions; DELETE FROM schema_migrations WHERE migration_id = '0070_project_creative_brief';",
    );
    projectDb.close();
    const workspaceDb = new Database(path.join(workspaceRoot, 'workspace.sqlite'));
    workspaceDb.exec(
      "ALTER TABLE project_creation_intents DROP COLUMN creative_brief_json; DELETE FROM schema_migrations WHERE migration_id = '0010_workspace_project_creative_brief';",
    );
    workspaceDb.close();
    service = await createWorkspaceProjectService({ logger, workspaceRoot });
    expect((await service.openProject(created.projectId)).creativeBrief).toBeUndefined();
    await expect(
      service.createProject({ ...input, creativeBrief: projectCreativeBriefSchema.parse({}) }),
    ).resolves.toEqual(created);
    const added = await service.setCreativeBrief({
      projectId: created.projectId,
      content: projectCreativeBriefSchema.parse({ creativeGoal: '温暖的家庭故事' }),
      expectedRevision: 0,
      idempotencyKey: randomUUID(),
    });
    expect(added.revision).toBe(1);
    const cleared = await service.setCreativeBrief({
      projectId: created.projectId,
      content: projectCreativeBriefSchema.parse({}),
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
    });
    expect(cleared.revision).toBe(2);
    await service.close();
    service = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(service.openProject(created.projectId)).resolves.toMatchObject({
      creativeBrief: cleared,
    });
    await service.close();
  });

  it('keeps released artifact migration checksums immutable', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const created = await service.createProject(projectInput('迁移兼容性'));
    await service.close();

    const database = new Database(
      path.join(workspaceRoot, 'projects', `${created.projectId}.nosproj`, 'project.sqlite'),
      { readonly: true },
    );
    try {
      const rows = database
        .prepare(
          `SELECT migration_id AS migrationId, checksum
          FROM schema_migrations
          WHERE migration_id IN ('0004_project_artifact_store', '0055_project_generated_artifacts')
          ORDER BY migration_id`,
        )
        .all();

      expect(rows).toEqual([
        {
          checksum: 'a9be23b3fe7265268325dc230ec04b0ac3c09c27700b2dc3eb425647e2939c00',
          migrationId: '0004_project_artifact_store',
        },
        {
          checksum: '3a3487e443d5061a0b617f78d73a8aa9836389292e132bed0f018e72807c0be1',
          migrationId: '0055_project_generated_artifacts',
        },
      ]);
      expect(
        database
          .prepare(
            "SELECT 1 AS present FROM schema_migrations WHERE migration_id = '0067_project_media_artifact_capacity'",
          )
          .get(),
      ).toEqual({ present: 1 });
    } finally {
      database.close();
    }
  });

  it('creates a complete package and preserves it across service restarts', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const idempotencyKey = randomUUID();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(stat(path.join(workspaceRoot, 'projects', '.staging'))).resolves.toBeDefined();

    const created = await service.createProject(projectInput('  星海计划  ', idempotencyKey));
    const duplicate = await service.createProject(projectInput('星海计划', idempotencyKey));

    expect(duplicate).toEqual(created);
    expect(created.name).toBe('星海计划');
    expect(created).toMatchObject({
      creationSource: 'blank',
      deliveryClassification: { ...deliveryClassification, version: 1 },
    });
    const packagePath = path.join(workspaceRoot, 'projects', `${created.projectId}.nosproj`);
    await expect(stat(path.join(packagePath, 'project.sqlite'))).resolves.toBeDefined();
    await expect(
      stat(path.join(packagePath, 'artifacts', 'objects', 'sha256')),
    ).resolves.toBeDefined();
    await expect(stat(path.join(packagePath, 'artifacts', 'staging'))).resolves.toBeDefined();
    await expect(stat(path.join(packagePath, 'indexes'))).resolves.toBeDefined();
    const manifest = JSON.parse(
      await readFile(path.join(packagePath, 'manifest.json'), 'utf8'),
    ) as {
      readonly projectId: string;
    };
    expect(manifest.projectId).toBe(created.projectId);

    await service.close();
    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.listProjects(50)).resolves.toEqual([projectSummary(created)]);
    await expect(restarted.openProject(created.projectId)).resolves.toEqual(created);
    await restarted.close();

    const projectDatabase = new Database(path.join(packagePath, 'project.sqlite'), {
      readonly: true,
    });
    try {
      const snapshot = projectDatabase
        .prepare(
          `SELECT content_form_term_id AS contentFormTermId, structure_kind AS structureKind,
            target_episode_count AS targetEpisodeCount
          FROM delivery_classification_versions WHERE project_id = ?`,
        )
        .get(created.projectId);
      expect(snapshot).toEqual({
        contentFormTermId: 'nos.delivery.form.dynamic_comic',
        structureKind: 'series',
        targetEpisodeCount: 24,
      });
    } finally {
      projectDatabase.close();
    }

    const database = new Database(path.join(workspaceRoot, 'workspace.sqlite'), { readonly: true });
    try {
      const workspaceCount = database.prepare('SELECT count(*) AS count FROM workspaces').get() as {
        readonly count: number;
      };
      const project = database
        .prepare('SELECT state, relative_path AS relativePath FROM projects WHERE project_id = ?')
        .get(created.projectId) as { readonly relativePath: string; readonly state: string };
      expect(workspaceCount.count).toBe(1);
      expect(project).toEqual({
        relativePath: `projects/${created.projectId}.nosproj`,
        state: 'active',
      });
    } finally {
      database.close();
    }
  });

  it('uses generic Provider Profile ID constraints on every structured Agent run table', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const created = await service.createProject(projectInput('Provider Profile 迁移'));
    await service.close();
    const database = new Database(
      path.join(workspaceRoot, 'projects', `${created.projectId}.nosproj`, 'project.sqlite'),
      { readonly: true },
    );
    try {
      const tableNames = [
        'agent_runs',
        'narrative_stage_agent_runs',
        'narrative_plot_stage_agent_runs',
        'narrative_screenplay_agent_runs',
        'narrative_screenplay_generation_batches',
        'production_scene_directing_agent_runs',
        'production_scene_shot_agent_runs',
        'production_storyboard_panel_agent_runs',
      ];
      const schemas = database
        .prepare(
          `SELECT name, sql FROM sqlite_master
          WHERE type = 'table' AND name IN (${tableNames.map(() => '?').join(', ')})`,
        )
        .all(...tableNames) as readonly { readonly name: string; readonly sql: string }[];

      expect(schemas).toHaveLength(tableNames.length);
      for (const schema of schemas) {
        expect(schema.sql, schema.name).toContain('length(provider_kind) BETWEEN 1 AND 80');
        expect(schema.sql, schema.name).not.toMatch(/provider_kind\s+IN/iu);
      }
      expect(
        database
          .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
          .get('0049_project_agent_provider_profile_ids'),
      ).toBeDefined();
      expect(database.pragma('foreign_key_check')).toEqual([]);
      expect(database.pragma('integrity_check', { simple: true })).toBe('ok');
    } finally {
      database.close();
    }
  });

  it('rejects a reused idempotency key when the normalized intent differs', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const idempotencyKey = randomUUID();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    await service.createProject(projectInput('项目甲', idempotencyKey));

    await expect(
      service.createProject({
        ...projectInput('项目甲', idempotencyKey),
        deliveryClassification: { ...deliveryClassification, aspectRatio: '16:9' },
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' } satisfies Partial<WorkspaceProjectError>);
    await service.close();
  });

  it('hides a failed package and recovers it with the same request', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const projectsPath = path.join(workspaceRoot, 'projects');
    await rm(projectsPath, { recursive: true });
    await writeFile(projectsPath, 'blocks the projects directory', 'utf8');
    const idempotencyKey = randomUUID();

    await expect(
      service.createProject(projectInput('恢复测试', idempotencyKey)),
    ).rejects.toMatchObject({
      code: 'DEPENDENCY_ERROR',
    } satisfies Partial<WorkspaceProjectError>);
    await expect(service.listProjects(50)).resolves.toEqual([]);

    const failedDatabase = new Database(path.join(workspaceRoot, 'workspace.sqlite'), {
      readonly: true,
    });
    try {
      const failedOutboxEvents = failedDatabase
        .prepare("SELECT count(*) AS count FROM outbox WHERE event_type = 'ProjectCreationFailed'")
        .get() as { readonly count: number };
      expect(failedOutboxEvents.count).toBe(1);
    } finally {
      failedDatabase.close();
    }

    await unlink(projectsPath);
    const recovered = await service.createProject(projectInput('恢复测试', idempotencyKey));
    await expect(service.listProjects(50)).resolves.toEqual([projectSummary(recovered)]);
    await service.close();
  });

  it('reconciles a creating registry record when the completed package already exists', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const created = await service.createProject(projectInput('启动恢复'));
    await service.close();

    const database = new Database(path.join(workspaceRoot, 'workspace.sqlite'));
    try {
      database
        .prepare("UPDATE projects SET state = 'creating' WHERE project_id = ?")
        .run(created.projectId);
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.listProjects(50)).resolves.toEqual([projectSummary(created)]);
    await restarted.close();
  });

  it('migrates legacy workspace and project databases with a pre-migration backup', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const created = await service.createProject(
      projectInput('旧版项目', randomUUID(), LEGACY_DELIVERY_CLASSIFICATION),
    );
    await service.close();

    const packagePath = path.join(workspaceRoot, 'projects', `${created.projectId}.nosproj`);
    const projectDatabasePath = path.join(packagePath, 'project.sqlite');
    const projectDatabase = new Database(projectDatabasePath);
    try {
      dropScreenplayAgentSchema(projectDatabase);
      dropNarrativeOntologySchema(projectDatabase);
      restoreLegacyProjectSettingsSchema(projectDatabase, created.projectId, 'dynamic-comic');
      dropCreativeClassificationSchema(projectDatabase);
      projectDatabase.exec(`
        DROP TABLE narrative_outbox;
        DROP TABLE narrative_audit_log;
        DROP TABLE narrative_commands;
        DROP TABLE narrative_realization_versions;
        DROP TABLE narrative_realizations;
        DROP TABLE source_document_versions;
        DROP TABLE source_works;
        DROP TABLE story_baselines;
        DROP TABLE story_design_versions;
        DROP TABLE canon_scopes;
        DROP TABLE narrative_projects;
        DROP TABLE artifact_outbox;
        DROP TABLE artifact_audit_log;
        DROP TABLE artifact_mutations;
        DROP TABLE artifact_import_operations;
        DROP TABLE artifacts;
        DROP TABLE project_settings;
        DROP TABLE project_setting_snapshots;
        DELETE FROM schema_migrations WHERE migration_id IN (
          '0002_project_setting_snapshots',
          '0003_project_setting_snapshot_ownership',
          '0004_project_artifact_store',
          '0005_project_format_neutral_narrative',
          '0006_project_creative_classification',
          '0007_project_delivery_classification'
        );
      `);
    } finally {
      projectDatabase.close();
    }

    const workspaceDatabase = new Database(path.join(workspaceRoot, 'workspace.sqlite'));
    try {
      workspaceDatabase.exec(`
        DROP TABLE project_creation_intents;
        DELETE FROM schema_migrations WHERE migration_id IN (
          '0002_workspace_project_creation_intents',
          '0003_workspace_delivery_classification_intents',
          '0010_workspace_project_creative_brief'
        );
      `);
    } finally {
      workspaceDatabase.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(created.projectId)).resolves.toMatchObject({
      creationSource: 'blank',
      deliveryClassification: {
        ...LEGACY_DELIVERY_CLASSIFICATION,
        contentFormTermId: 'nos.delivery.form.unspecified',
        version: 1,
      },
    });
    await restarted.close();

    const projectBackupRoot = path.join(
      workspaceRoot,
      'backups',
      'migrations',
      'projects',
      created.projectId,
      'before-0002_project_setting_snapshots',
    );
    const projectBackupPath = path.join(projectBackupRoot, 'project.sqlite');
    await expect(stat(projectBackupPath)).resolves.toBeDefined();
    await expect(stat(path.join(packagePath, 'backups'))).rejects.toMatchObject({ code: 'ENOENT' });
    const projectBackupManifest = JSON.parse(
      await readFile(path.join(projectBackupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly artifacts: readonly unknown[];
      readonly beforeMigrationId: string;
      readonly database: { readonly sha256: string };
      readonly projectId: string;
      readonly projectManifest: { readonly sha256: string };
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(projectBackupManifest).toMatchObject({
      artifacts: [],
      beforeMigrationId: '0002_project_setting_snapshots',
      projectId: created.projectId,
      sourceDatabaseMigrations: ['0001_project_metadata'],
    });
    expect(projectBackupManifest.database.sha256).toBe(await sha256File(projectBackupPath));
    expect(projectBackupManifest.projectManifest.sha256).toBe(
      await sha256File(path.join(projectBackupRoot, 'manifest.json')),
    );

    const workspaceBackupRoot = path.join(
      workspaceRoot,
      'backups',
      'migrations',
      'workspace',
      'before-0002_workspace_project_creation_intents',
    );
    const workspaceBackupManifest = JSON.parse(
      await readFile(path.join(workspaceBackupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly database: { readonly sha256: string };
      readonly projectManifest: null;
    };
    const workspaceBackupPath = path.join(workspaceBackupRoot, 'workspace.sqlite');
    expect(workspaceBackupManifest.projectManifest).toBeNull();
    expect(workspaceBackupManifest.database.sha256).toBe(await sha256File(workspaceBackupPath));

    const backupDatabase = new Database(projectBackupPath, { readonly: true });
    try {
      const snapshotTable = backupDatabase
        .prepare(
          `SELECT name FROM sqlite_master
          WHERE type = 'table' AND name = 'project_setting_snapshots'`,
        )
        .get();
      expect(snapshotTable).toBeUndefined();
    } finally {
      backupDatabase.close();
    }
  });

  it('prevents a current Delivery binding from crossing project ownership', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const created = await service.createProject(projectInput('所有权约束'));
    await service.close();

    const projectDatabasePath = path.join(
      workspaceRoot,
      'projects',
      `${created.projectId}.nosproj`,
      'project.sqlite',
    );
    const database = new Database(projectDatabasePath);
    const foreignProjectId = randomUUID();
    const foreignVersionId = randomUUID();
    try {
      database.pragma('foreign_keys = ON');
      database
        .prepare(
          `INSERT INTO project_metadata
            (project_id, name, status, format_version, created_at)
          VALUES (?, '外部项目', 'active', 1, ?)`,
        )
        .run(foreignProjectId, new Date().toISOString());
      database
        .prepare(`INSERT INTO project_origins (project_id, creation_source) VALUES (?, 'blank')`)
        .run(foreignProjectId);
      database
        .prepare(
          `INSERT INTO delivery_classification_versions (
            delivery_classification_version_id, project_id, version,
            vocabulary_release_id, content_form_term_id, primary_platform,
            language, aspect_ratio, structure_kind,
            target_duration_seconds, target_episode_count, target_episode_duration_seconds,
            quality, privacy, rights, provenance, review_status, reason, created_by, created_at
          ) VALUES (?, ?, 1, 'nos.core.creative:v1', 'nos.delivery.form.short_drama',
            'xiaohongshu', 'zh-CN', '16:9', 'single', 180, NULL, NULL,
            'premium', 'hybrid', 'authorized', 'user-confirmed', 'accepted',
            'Foreign project classification.', 'user', ?)`,
        )
        .run(foreignVersionId, foreignProjectId, new Date().toISOString());

      expect(() =>
        database
          .prepare(
            `UPDATE delivery_classification_bindings
            SET current_delivery_classification_version_id = ? WHERE project_id = ?`,
          )
          .run(foreignVersionId, created.projectId),
      ).toThrow();

      database.pragma('foreign_keys = OFF');
      database
        .prepare(
          `UPDATE delivery_classification_bindings
          SET current_delivery_classification_version_id = ? WHERE project_id = ?`,
        )
        .run(foreignVersionId, created.projectId);
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(created.projectId)).rejects.toMatchObject({
      code: 'DEPENDENCY_ERROR',
    } satisfies Partial<WorkspaceProjectError>);
    await restarted.close();
  });

  it('migrates a version 2 project database with an external integrity backup', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const created = await service.createProject(projectInput('二版迁移'));
    await service.close();

    const projectDatabasePath = path.join(
      workspaceRoot,
      'projects',
      `${created.projectId}.nosproj`,
      'project.sqlite',
    );
    const database = new Database(projectDatabasePath);
    try {
      dropScreenplayAgentSchema(database);
      dropNarrativeOntologySchema(database);
      restoreLegacyProjectSettingsSchema(database, created.projectId, 'dynamic-comic');
      dropCreativeClassificationSchema(database);
      database.exec(`
        DROP TABLE narrative_outbox;
        DROP TABLE narrative_audit_log;
        DROP TABLE narrative_commands;
        DROP TABLE narrative_realization_versions;
        DROP TABLE narrative_realizations;
        DROP TABLE source_document_versions;
        DROP TABLE source_works;
        DROP TABLE story_baselines;
        DROP TABLE story_design_versions;
        DROP TABLE canon_scopes;
        DROP TABLE narrative_projects;
        DROP TABLE artifact_outbox;
        DROP TABLE artifact_audit_log;
        DROP TABLE artifact_mutations;
        DROP TABLE artifact_import_operations;
        DROP TABLE artifacts;
        DROP TABLE project_settings;
        DROP INDEX project_setting_snapshots_project_snapshot_idx;
        CREATE TABLE project_settings (
          project_id TEXT PRIMARY KEY NOT NULL REFERENCES project_metadata(project_id),
          current_setting_snapshot_id TEXT NOT NULL UNIQUE
            REFERENCES project_setting_snapshots(setting_snapshot_id)
        );
        DELETE FROM schema_migrations
        WHERE migration_id IN (
          '0003_project_setting_snapshot_ownership',
          '0004_project_artifact_store',
          '0005_project_format_neutral_narrative',
          '0006_project_creative_classification',
          '0007_project_delivery_classification'
        );
      `);
      database
        .prepare(
          `INSERT INTO project_settings (project_id, current_setting_snapshot_id)
          VALUES (?, ?)`,
        )
        .run(created.projectId, `${created.projectId}:settings:1`);
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(created.projectId)).resolves.toMatchObject({
      deliveryClassification: {
        ...deliveryClassification,
        contentFormTermId: 'nos.delivery.form.unspecified',
        deliveryClassificationVersionId: created.projectId,
        reason: 'Research schema reset; legacy content form was not migrated.',
        version: 1,
      },
    });
    await restarted.close();

    const backupRoot = path.join(
      workspaceRoot,
      'backups',
      'migrations',
      'projects',
      created.projectId,
      'before-0003_project_setting_snapshot_ownership',
    );
    const backupManifest = JSON.parse(
      await readFile(path.join(backupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      beforeMigrationId: '0003_project_setting_snapshot_ownership',
      sourceDatabaseMigrations: ['0001_project_metadata', '0002_project_setting_snapshots'],
    });
  });

  it('resets legacy content form when migrating version 6 with an external backup', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const created = await service.createProject(projectInput('六版分类迁移'));
    await service.close();

    const projectDatabasePath = path.join(
      workspaceRoot,
      'projects',
      `${created.projectId}.nosproj`,
      'project.sqlite',
    );
    const database = new Database(projectDatabasePath);
    try {
      dropScreenplayAgentSchema(database);
      dropNarrativeOntologySchema(database);
      restoreLegacyProjectSettingsSchema(database, created.projectId, 'dynamic-comic');
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(created.projectId)).resolves.toMatchObject({
      creationSource: 'blank',
      deliveryClassification: {
        ...deliveryClassification,
        contentFormTermId: 'nos.delivery.form.unspecified',
        deliveryClassificationVersionId: created.projectId,
        reason: 'Research schema reset; legacy content form was not migrated.',
        version: 1,
      },
    });
    await restarted.close();

    const migratedDatabase = new Database(projectDatabasePath, { readonly: true });
    try {
      const removedLegacyTables = migratedDatabase
        .prepare(
          `SELECT name FROM sqlite_master
          WHERE type = 'table' AND name IN ('project_settings', 'project_setting_snapshots')`,
        )
        .all();
      const audit = migratedDatabase
        .prepare(
          `SELECT event_type AS eventType FROM delivery_classification_audit_log
          WHERE project_id = ?`,
        )
        .get(created.projectId);
      const outbox = migratedDatabase
        .prepare(
          `SELECT event_type AS eventType, published_at AS publishedAt
          FROM delivery_classification_outbox WHERE project_id = ?`,
        )
        .get(created.projectId);

      expect(removedLegacyTables).toEqual([]);
      expect(audit).toEqual({ eventType: 'DeliveryClassificationReset' });
      expect(outbox).toEqual({ eventType: 'DeliveryClassificationReset', publishedAt: null });
    } finally {
      migratedDatabase.close();
    }

    const backupRoot = path.join(
      workspaceRoot,
      'backups',
      'migrations',
      'projects',
      created.projectId,
      'before-0007_project_delivery_classification',
    );
    const backupManifest = JSON.parse(
      await readFile(path.join(backupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      beforeMigrationId: '0007_project_delivery_classification',
      sourceDatabaseMigrations: [
        '0001_project_metadata',
        '0002_project_setting_snapshots',
        '0003_project_setting_snapshot_ownership',
        '0004_project_artifact_store',
        '0005_project_format_neutral_narrative',
        '0006_project_creative_classification',
      ],
    });

    const backupDatabase = new Database(path.join(backupRoot, 'project.sqlite'), {
      readonly: true,
    });
    try {
      const legacy = backupDatabase
        .prepare(
          `SELECT content_type AS contentType FROM project_setting_snapshots
          WHERE project_id = ?`,
        )
        .get(created.projectId);
      expect(legacy).toEqual({ contentType: 'dynamic-comic' });
    } finally {
      backupDatabase.close();
    }
  });

  it('migrates a version 13 project to Visual Classification with an external backup', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const created = await service.createProject(projectInput('视觉分类迁移'));
    await service.close();

    const projectDatabasePath = path.join(
      workspaceRoot,
      'projects',
      `${created.projectId}.nosproj`,
      'project.sqlite',
    );
    const database = new Database(projectDatabasePath);
    try {
      dropScreenplayAgentSchema(database);
      dropVisualClassificationSchema(database);
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(created.projectId)).resolves.toMatchObject({
      creationSource: 'blank',
      deliveryClassification: created.deliveryClassification,
      projectId: created.projectId,
    });
    await restarted.close();

    const migratedDatabase = new Database(projectDatabasePath, { readonly: true });
    try {
      expect(
        migratedDatabase
          .prepare(
            `SELECT vocabulary_release_id AS vocabularyReleaseId
            FROM production_visual_vocabulary_releases`,
          )
          .all(),
      ).toEqual([{ vocabularyReleaseId: 'nos.core.visual:v1' }]);
      expect(
        migratedDatabase
          .prepare('SELECT count(*) AS count FROM production_visual_classification_versions')
          .get(),
      ).toEqual({ count: 0 });
      expect(
        migratedDatabase
          .prepare(
            `SELECT delivery_classification_version_id AS deliveryClassificationVersionId
            FROM delivery_classification_versions WHERE project_id = ?`,
          )
          .get(created.projectId),
      ).toEqual({
        deliveryClassificationVersionId:
          created.deliveryClassification.deliveryClassificationVersionId,
      });
      expect(migratedDatabase.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migratedDatabase.close();
    }

    const backupRoot = path.join(
      workspaceRoot,
      'backups',
      'migrations',
      'projects',
      created.projectId,
      'before-0014_project_visual_classification',
    );
    const backupManifest = JSON.parse(
      await readFile(path.join(backupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      beforeMigrationId: '0014_project_visual_classification',
      sourceDatabaseMigrations: [
        '0001_project_metadata',
        '0002_project_setting_snapshots',
        '0003_project_setting_snapshot_ownership',
        '0004_project_artifact_store',
        '0005_project_format_neutral_narrative',
        '0006_project_creative_classification',
        '0007_project_delivery_classification',
        '0008_project_narrative_ontology_release',
        '0009_project_temporal_narrative_graph',
        '0010_project_epistemic_disclosure',
        '0011_project_plot_contracts',
        '0012_project_structured_script',
        '0013_project_delivery_script_release',
      ],
    });

    const backupDatabase = new Database(path.join(backupRoot, 'project.sqlite'), {
      readonly: true,
    });
    try {
      expect(
        backupDatabase
          .prepare(
            `SELECT name FROM sqlite_master
            WHERE type = 'table' AND name = 'production_visual_vocabulary_releases'`,
          )
          .get(),
      ).toBeUndefined();
    } finally {
      backupDatabase.close();
    }
  });

  it('migrates a version 14 project to Visual Bible with an external backup', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const created = await service.createProject(projectInput('视觉圣经迁移'));
    await service.close();

    const projectDatabasePath = path.join(
      workspaceRoot,
      'projects',
      `${created.projectId}.nosproj`,
      'project.sqlite',
    );
    const database = new Database(projectDatabasePath);
    try {
      dropScreenplayAgentSchema(database);
      dropVisualBibleSchema(database);
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(created.projectId)).resolves.toMatchObject({
      projectId: created.projectId,
    });
    await restarted.close();

    const migratedDatabase = new Database(projectDatabasePath, { readonly: true });
    try {
      expect(
        migratedDatabase
          .prepare('SELECT count(*) AS count FROM production_visual_bible_versions')
          .get(),
      ).toEqual({ count: 0 });
      expect(
        migratedDatabase
          .prepare('SELECT count(*) AS count FROM production_visual_bible_releases')
          .get(),
      ).toEqual({ count: 0 });
      expect(
        migratedDatabase
          .prepare('SELECT count(*) AS count FROM production_visual_vocabulary_releases')
          .get(),
      ).toEqual({ count: 1 });
      expect(migratedDatabase.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migratedDatabase.close();
    }

    const backupRoot = path.join(
      workspaceRoot,
      'backups',
      'migrations',
      'projects',
      created.projectId,
      'before-0015_project_visual_bible',
    );
    const backupManifest = JSON.parse(
      await readFile(path.join(backupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest.beforeMigrationId).toBe('0015_project_visual_bible');
    expect(backupManifest.sourceDatabaseMigrations.at(-1)).toBe(
      '0014_project_visual_classification',
    );
    const backupDatabase = new Database(path.join(backupRoot, 'project.sqlite'), {
      readonly: true,
    });
    try {
      expect(
        backupDatabase
          .prepare(
            `SELECT name FROM sqlite_master
            WHERE type = 'table' AND name = 'production_visual_bibles'`,
          )
          .get(),
      ).toBeUndefined();
    } finally {
      backupDatabase.close();
    }
  });

  it('preserves the released v20 checksum while migrating later project storage', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const project = await service.createProject(projectInput('历史分镜项目'));
    await service.close();
    const projectDatabasePath = path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    );
    const historicalDatabase = new Database(projectDatabasePath);
    try {
      historicalDatabase.pragma('foreign_keys = OFF');
      dropContinuousDialogueSchema(historicalDatabase);
      historicalDatabase
        .prepare('UPDATE schema_migrations SET checksum = ? WHERE migration_id = ?')
        .run(
          '734175afdcec6a2dd856a7589d5a0853334c1e2ba60aa4e2ce36902ff89cec6d',
          '0020_project_storyboard_continuity_release',
        );
      expect(
        historicalDatabase
          .prepare('SELECT checksum FROM schema_migrations WHERE migration_id = ?')
          .get('0020_project_storyboard_continuity_release'),
      ).toEqual({
        checksum: '734175afdcec6a2dd856a7589d5a0853334c1e2ba60aa4e2ce36902ff89cec6d',
      });
    } finally {
      historicalDatabase.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(project.projectId)).resolves.toMatchObject({
      projectId: project.projectId,
    });
    await restarted.close();

    const restartedAfterConvergence = await createWorkspaceProjectService({
      logger,
      workspaceRoot,
    });
    await expect(restartedAfterConvergence.openProject(project.projectId)).resolves.toMatchObject({
      projectId: project.projectId,
    });
    await restartedAfterConvergence.close();

    const migratedDatabase = new Database(projectDatabasePath, { readonly: true });
    try {
      expect(
        migratedDatabase
          .prepare(
            `SELECT migration_id AS migrationId FROM schema_migrations
            WHERE migration_id IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ORDER BY migration_id`,
          )
          .all(
            '0021_project_continuous_dialogue',
            '0022_project_workflow_catalog',
            '0023_project_storyboard_animatic_occurrence_transitions',
            '0024_project_story_architect_agent',
            '0025_project_deepseek_cloud_provider',
            '0026_project_story_development_workflow',
            '0027_project_world_storyline_stage_agents',
            '0028_project_plot_scene_stage_agents',
            '0029_project_story_finalization',
            '0030_project_creative_brief_agent',
            '0031_project_creative_brief_conversation',
            '0032_project_creative_brief_research',
            '0033_project_story_core_workbench',
            '0034_project_world_workbench',
            '0035_project_character_world_dossiers',
          ),
      ).toEqual([
        { migrationId: '0021_project_continuous_dialogue' },
        { migrationId: '0022_project_workflow_catalog' },
        { migrationId: '0023_project_storyboard_animatic_occurrence_transitions' },
        { migrationId: '0024_project_story_architect_agent' },
        { migrationId: '0025_project_deepseek_cloud_provider' },
        { migrationId: '0026_project_story_development_workflow' },
        { migrationId: '0027_project_world_storyline_stage_agents' },
        { migrationId: '0028_project_plot_scene_stage_agents' },
        { migrationId: '0029_project_story_finalization' },
        { migrationId: '0030_project_creative_brief_agent' },
        { migrationId: '0031_project_creative_brief_conversation' },
        { migrationId: '0032_project_creative_brief_research' },
        { migrationId: '0033_project_story_core_workbench' },
        { migrationId: '0034_project_world_workbench' },
        { migrationId: '0035_project_character_world_dossiers' },
      ]);
      expect(
        migratedDatabase
          .prepare(
            `SELECT name FROM sqlite_master
            WHERE type = 'table'
              AND name = 'production_storyboard_animatic_occurrence_transitions'`,
          )
          .get(),
      ).toEqual({ name: 'production_storyboard_animatic_occurrence_transitions' });
      expect(
        migratedDatabase
          .prepare(
            `SELECT name FROM sqlite_master
            WHERE type = 'table' AND name = 'narrative_creative_brief_messages'`,
          )
          .get(),
      ).toEqual({ name: 'narrative_creative_brief_messages' });
      expect(
        migratedDatabase
          .prepare(
            `SELECT name FROM sqlite_master
            WHERE type = 'table' AND name = 'narrative_stage_agent_messages'`,
          )
          .get(),
      ).toEqual({ name: 'narrative_stage_agent_messages' });
      expect(
        migratedDatabase
          .prepare(
            `SELECT name FROM sqlite_master
            WHERE type = 'table' AND name = 'narrative_creative_research_dossiers'`,
          )
          .get(),
      ).toEqual({ name: 'narrative_creative_research_dossiers' });
      expect(
        migratedDatabase
          .prepare(
            `SELECT name FROM sqlite_master
            WHERE type = 'table' AND name = 'narrative_story_core_messages'`,
          )
          .get(),
      ).toEqual({ name: 'narrative_story_core_messages' });
      expect(
        migratedDatabase
          .prepare("SELECT name FROM pragma_table_info('story_design_versions') WHERE name = ?")
          .get('story_core_json'),
      ).toEqual({ name: 'story_core_json' });
      expect(migratedDatabase.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
      expect(migratedDatabase.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migratedDatabase.close();
    }

    const backupManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          project.projectId,
          'before-0021_project_continuous_dialogue',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      beforeMigrationId: '0021_project_continuous_dialogue',
      sourceDatabaseMigrations: expect.arrayContaining([
        '0020_project_storyboard_continuity_release',
      ]),
    });
  });

  it('adopts the known extended v20 lineage without recreating its transition table', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const project = await service.createProject(projectInput('扩展分镜迁移项目'));
    await service.close();
    const projectDatabasePath = path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    );
    const extendedDatabase = new Database(projectDatabasePath);
    try {
      dropScreenplayAgentSchema(extendedDatabase);
      extendedDatabase
        .prepare('DELETE FROM schema_migrations WHERE migration_id = ?')
        .run('0023_project_storyboard_animatic_occurrence_transitions');
      extendedDatabase
        .prepare('UPDATE schema_migrations SET checksum = ? WHERE migration_id = ?')
        .run(
          'e3fe38675ac9e3f3546f8da4e16d7c6c0b58f9aff454f8391c6711698dc66a43',
          '0020_project_storyboard_continuity_release',
        );
    } finally {
      extendedDatabase.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(project.projectId)).resolves.toMatchObject({
      projectId: project.projectId,
    });
    await restarted.close();

    const restartedAfterConvergence = await createWorkspaceProjectService({
      logger,
      workspaceRoot,
    });
    await expect(restartedAfterConvergence.openProject(project.projectId)).resolves.toMatchObject({
      projectId: project.projectId,
    });
    await restartedAfterConvergence.close();

    const migratedDatabase = new Database(projectDatabasePath, { readonly: true });
    try {
      expect(
        migratedDatabase
          .prepare(
            `SELECT count(*) AS count FROM schema_migrations
            WHERE migration_id = '0023_project_storyboard_animatic_occurrence_transitions'`,
          )
          .get(),
      ).toEqual({ count: 1 });
      expect(migratedDatabase.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
      expect(migratedDatabase.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migratedDatabase.close();
    }
  });

  it.each([
    {
      checksum: 'unknown-storyboard-release-lineage',
      migrationId: '0020_project_storyboard_continuity_release',
    },
    {
      checksum: 'unknown-occurrence-transition-lineage',
      migrationId: '0023_project_storyboard_animatic_occurrence_transitions',
    },
  ])('rejects a converged project with an unknown $migrationId checksum', async (corruption) => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const project = await service.createProject(projectInput('未知迁移血缘'));
    await service.close();
    const projectDatabasePath = path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    );
    const database = new Database(projectDatabasePath);
    try {
      database
        .prepare('UPDATE schema_migrations SET checksum = ? WHERE migration_id = ?')
        .run(
          '734175afdcec6a2dd856a7589d5a0853334c1e2ba60aa4e2ce36902ff89cec6d',
          '0020_project_storyboard_continuity_release',
        );
      database
        .prepare('UPDATE schema_migrations SET checksum = ? WHERE migration_id = ?')
        .run(corruption.checksum, corruption.migrationId);

      expect(() => migrateProjectDatabase(database)).toThrow(
        'Migration checksum mismatch for 0020_project_storyboard_continuity_release.',
      );
    } finally {
      database.close();
    }
  });

  it('rejects a project registry path that escapes the trusted workspace root', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const projectId = randomUUID();
    const store = new FilesystemProjectPackageStore(workspaceRoot);
    const forged: ProjectRecord = {
      createdAt: new Date().toISOString(),
      creationSource: 'blank',
      deliveryClassification,
      deliveryClassificationVersionId: randomUUID(),
      failureCode: null,
      formatVersion: 1,
      idempotencyKey: randomUUID(),
      intentFingerprint: projectCreationIntentFingerprint({
        creationSource: 'blank',
        deliveryClassification,
        name: '伪造项目',
      }),
      name: '伪造项目',
      projectId,
      relativePath: '../../outside.nosproj',
      state: 'creating',
      updatedAt: new Date().toISOString(),
      workspaceId: randomUUID(),
    };

    await expect(store.ensurePackage(forged)).rejects.toThrow('invalid relative path');
  });

  it('rejects a projects directory symbolic link before writing outside the workspace', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const outsideRoot = await createTemporaryWorkspace();
    await createDirectoryLink(outsideRoot, path.join(workspaceRoot, 'projects'));

    await expect(createWorkspaceProjectService({ logger, workspaceRoot })).rejects.toThrow(
      'symbolic links',
    );
    await expect(stat(path.join(outsideRoot, '.staging'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(stat(path.join(workspaceRoot, 'workspace.sqlite'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('rejects a workspace root symbolic link before writing outside the requested root', async () => {
    const requestedParent = await createTemporaryWorkspace();
    const outsideRoot = await createTemporaryWorkspace();
    const requestedRoot = path.join(requestedParent, 'workspace');
    await createDirectoryLink(outsideRoot, requestedRoot);

    await expect(
      createWorkspaceProjectService({ logger, workspaceRoot: requestedRoot }),
    ).rejects.toThrow('Workspace root must not be a symbolic link');
    await expect(readdir(outsideRoot)).resolves.toEqual([]);
  });

  it('rejects a staging directory symbolic link before creating a package', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const outsideRoot = await createTemporaryWorkspace();
    await mkdir(path.join(workspaceRoot, 'projects'));
    await createDirectoryLink(outsideRoot, path.join(workspaceRoot, 'projects', '.staging'));

    await expect(createWorkspaceProjectService({ logger, workspaceRoot })).rejects.toThrow(
      'symbolic links',
    );
    await expect(readdir(outsideRoot)).resolves.toEqual([]);
  });

  it('rejects a symbolic link used for the workspace database', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const outsideRoot = await createTemporaryWorkspace();
    const outsideWorkspaceDatabase = path.join(outsideRoot, 'outside-workspace.sqlite');
    await writeFile(outsideWorkspaceDatabase, 'must remain untouched', 'utf8');
    await symlink(outsideWorkspaceDatabase, path.join(workspaceRoot, 'workspace.sqlite'), 'file');

    await expect(createWorkspaceProjectService({ logger, workspaceRoot })).rejects.toThrow(
      'symbolic links',
    );
    await expect(readFile(outsideWorkspaceDatabase, 'utf8')).resolves.toBe('must remain untouched');
  });

  it('rejects a symbolic link used for a project database', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const outsideRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const project = await service.createProject(projectInput('链接防护'));
    await service.close();
    const projectDatabase = path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    );
    const outsideProjectDatabase = path.join(outsideRoot, 'outside-project.sqlite');
    await rename(projectDatabase, outsideProjectDatabase);
    await symlink(outsideProjectDatabase, projectDatabase, 'file');

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(project.projectId)).rejects.toMatchObject({
      code: 'DEPENDENCY_ERROR',
    } satisfies Partial<WorkspaceProjectError>);
    await restarted.close();
  });
});

function projectInput(
  name: string,
  idempotencyKey = randomUUID(),
  classification: DeliveryClassificationSelection = deliveryClassification,
) {
  return {
    creationSource: 'blank' as const,
    deliveryClassification: classification,
    idempotencyKey,
    name,
  };
}

function projectSummary(project: {
  readonly structure?: ProjectStructure;
  readonly createdAt: string;
  readonly formatVersion: 1;
  readonly name: string;
  readonly projectId: string;
}) {
  return {
    createdAt: project.createdAt,
    formatVersion: project.formatVersion,
    name: project.name,
    projectId: project.projectId,
    status: 'active',
    structure: project.structure,
  };
}

async function createTemporaryWorkspace(): Promise<string> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-workspace-'));
  cleanupPaths.push(workspaceRoot);
  return workspaceRoot;
}

function createDirectoryLink(targetPath: string, linkPath: string): Promise<void> {
  return symlink(targetPath, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

async function sha256File(filePath: string): Promise<string> {
  return createHash('sha256')
    .update(await readFile(filePath))
    .digest('hex');
}
