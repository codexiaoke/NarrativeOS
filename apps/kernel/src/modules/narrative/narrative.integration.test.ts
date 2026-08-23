import { randomUUID } from 'node:crypto';
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  createArtifactTrashRequest,
  createCreativeClassificationGetSnapshotRequest,
  createNarrativeGetOntologyRequest,
  createNarrativeGetOverviewRequest,
  createNarrativeInitializeRequest,
  createNarrativeRegisterSourceDocumentRequest,
  createNarrativeRegisterTargetRealizationRequest,
  createNarrativeSetClassificationRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import {
  dropCreativeClassificationSchema,
  dropNarrativeOntologySchema,
  restoreLegacyProjectSettingsSchema,
} from '../../test-support/legacy-project-schema';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.story_video',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 120 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('format-neutral Narrative persistence', () => {
  it('initializes an original Narrative and registers an immutable target realization', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('原创故事');
    await expect(
      service.handle(createNarrativeGetOntologyRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({
      ok: true,
      result: { projectId, state: 'not_initialized' },
    });
    const uninitializedDatabase = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        uninitializedDatabase
          .prepare(
            `SELECT
              (SELECT count(*) FROM narrative_ontology_releases) AS releases,
              (SELECT count(*) FROM narrative_ontology_bindings) AS bindings`,
          )
          .get(),
      ).toEqual({ bindings: 0, releases: 1 });
    } finally {
      uninitializedDatabase.close();
    }
    const idempotencyKey = randomUUID();
    const initializePayload = {
      idempotencyKey,
      logline: '失忆的航海家必须在风暴前找回真实身份。',
      mode: 'original' as const,
      projectId,
      title: '逆风之海',
    };
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), initializePayload),
    );
    const replayed = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), initializePayload),
    );
    expect(initialized).toMatchObject({
      ok: true,
      operation: 'narrative.initialize',
      result: {
        currentStoryBaseline: { ontologyVersionKey: 'core:narrative:v1', version: 1 },
        currentStoryDesign: { title: '逆风之海', version: 1 },
        mode: 'original',
        sourceCanons: [],
        sources: [],
        targetCanon: { kind: 'target' },
      },
    });
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    expect(replayed).toMatchObject({ ok: true, result: initialized.result });
    const ontology = await service.handle(
      createNarrativeGetOntologyRequest(randomUUID(), projectId),
    );
    expect(ontology).toMatchObject({
      ok: true,
      operation: 'narrative.getOntology',
      result: {
        binding: {
          narrativeProjectId: initialized.result.narrativeProjectId,
          ontologyReleaseId: 'core:narrative:v1',
          projectId,
          version: 1,
        },
        projectId,
        release: {
          ontologyReleaseId: 'core:narrative:v1',
          packageId: 'core:narrative',
          status: 'published',
        },
        state: 'ready',
      },
    });
    if (ontology?.ok !== true || ontology.operation !== 'narrative.getOntology') {
      throw new Error('Narrative Ontology query did not succeed.');
    }
    if (ontology.result.state !== 'ready') {
      throw new Error('Narrative Ontology was not bound.');
    }
    expect(ontology.result.release.types.length).toBeGreaterThanOrEqual(10);
    expect(ontology.result.release.fields.length).toBeGreaterThanOrEqual(10);
    expect(ontology.result.release.relations.length).toBeGreaterThanOrEqual(10);
    expect(JSON.stringify(ontology)).not.toContain(workspaceRoot);

    const sourcePath = path.join(workspaceRoot, 'draft.md');
    await writeFile(sourcePath, '# 第一幕\n风暴逼近。\n', 'utf8');
    const artifactId = await importDocument(service, projectId, sourcePath);
    const registrationKey = randomUUID();
    const registrationPayload = {
      artifactId,
      idempotencyKey: registrationKey,
      projectId,
      realizationType: 'screenplay' as const,
      title: '逆风之海 第一稿',
    };
    const registered = await service.handle(
      createNarrativeRegisterTargetRealizationRequest(randomUUID(), registrationPayload),
    );
    expect(registered).toMatchObject({
      ok: true,
      operation: 'narrative.registerTargetRealization',
      result: {
        realizations: [
          {
            artifact: { artifactId, displayName: 'draft.md', mediaType: 'text/markdown' },
            canonScopeId: initialized.result.targetCanon.canonScopeId,
            parentVersionId: null,
            realizationType: 'screenplay',
            storyBaselineId: initialized.result.currentStoryBaseline.storyBaselineId,
            version: 1,
          },
        ],
      },
    });
    expect(JSON.stringify(registered)).not.toContain(sourcePath);
    expect(JSON.stringify(registered)).not.toContain('风暴逼近');

    await service.handle(
      createArtifactTrashRequest(randomUUID(), {
        artifactId,
        idempotencyKey: randomUUID(),
        projectId,
      }),
    );
    const replayAfterTrash = await service.handle(
      createNarrativeRegisterTargetRealizationRequest(randomUUID(), registrationPayload),
    );
    expect(replayAfterTrash).toMatchObject({
      ok: true,
      result: registered?.ok ? registered.result : {},
    });
    const rejected = await service.handle(
      createNarrativeRegisterTargetRealizationRequest(randomUUID(), {
        ...registrationPayload,
        idempotencyKey: randomUUID(),
      }),
    );
    expect(rejected).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });
    await service.close();

    const restarted = await createKernelService({ logger, workspaceRoot });
    const persisted = await restarted.handle(
      createNarrativeGetOverviewRequest(randomUUID(), projectId),
    );
    expect(persisted).toMatchObject({
      ok: true,
      result: { realizations: [{ artifact: { artifactId } }], sources: [] },
    });
    await expect(
      restarted.handle(createNarrativeGetOntologyRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({
      ok: true,
      result: { binding: { version: 1 }, state: 'ready' },
    });
    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM narrative_commands) AS commands,
              (SELECT count(*) FROM narrative_audit_log) AS audits,
              (SELECT count(*) FROM narrative_outbox) AS outboxEvents,
              (SELECT count(*) FROM narrative_ontology_binding_versions) AS ontologyBindings,
              (SELECT count(*) FROM narrative_ontology_audit_log) AS ontologyAudits,
              (SELECT count(*) FROM narrative_ontology_outbox) AS ontologyOutboxEvents`,
          )
          .get(),
      ).toEqual({
        audits: 2,
        commands: 2,
        ontologyAudits: 1,
        ontologyBindings: 1,
        ontologyOutboxEvents: 1,
        outboxEvents: 2,
      });
    } finally {
      database.close();
    }
    await restarted.close();
  });

  it('isolates adaptation sources from the Target Canon and rejects target realization', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('改编故事');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '把长篇小说改编为短剧。',
        mode: 'adaptation',
        projectId,
        title: '雾城来信',
      }),
    );
    const sourcePath = path.join(workspaceRoot, 'novel.txt');
    await writeFile(sourcePath, '第一章：来信抵达。', 'utf8');
    const artifactId = await importDocument(service, projectId, sourcePath);
    const registered = await service.handle(
      createNarrativeRegisterSourceDocumentRequest(randomUUID(), {
        artifactId,
        idempotencyKey: randomUUID(),
        projectId,
        sourceDocumentType: 'novel',
        title: '雾城来信 原著',
      }),
    );
    expect(registered).toMatchObject({
      ok: true,
      result: {
        mode: 'adaptation',
        realizations: [],
        sourceCanons: [{ kind: 'source' }],
        sources: [{ artifact: { artifactId }, sourceDocumentType: 'novel' }],
      },
    });
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    if (registered?.ok !== true || registered.operation !== 'narrative.registerSourceDocument') {
      throw new Error('Source registration did not succeed.');
    }
    expect(registered.result.sourceCanons[0]?.canonScopeId).not.toBe(
      initialized.result.targetCanon.canonScopeId,
    );
    expect(registered.result.currentStoryBaseline.canonScopeId).toBe(
      initialized.result.targetCanon.canonScopeId,
    );

    const targetRejected = await service.handle(
      createNarrativeRegisterTargetRealizationRequest(randomUUID(), {
        artifactId,
        idempotencyKey: randomUUID(),
        projectId,
        realizationType: 'screenplay',
        title: '改编稿',
      }),
    );
    expect(targetRejected).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const foreignProjectId = await createProjectInService(service, '其他项目');
    const foreignPath = path.join(workspaceRoot, 'foreign.txt');
    await writeFile(foreignPath, 'foreign project document', 'utf8');
    const foreignArtifactId = await importDocument(service, foreignProjectId, foreignPath);
    const crossProjectRejected = await service.handle(
      createNarrativeRegisterSourceDocumentRequest(randomUUID(), {
        artifactId: foreignArtifactId,
        idempotencyKey: randomUUID(),
        projectId,
        sourceDocumentType: 'reference',
        title: '跨项目来源',
      }),
    );
    expect(crossProjectRejected).toMatchObject({ error: { code: 'NOT_FOUND' }, ok: false });

    const conflict = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '不同意图。',
        mode: 'original',
        projectId,
        title: '另一故事',
      }),
    );
    expect(conflict).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });
    await service.close();
  });

  it('migrates a version 4 project with an external backup and Artifact inventory', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('四版项目');
    const sourcePath = path.join(workspaceRoot, 'existing.txt');
    await writeFile(sourcePath, 'existing narrative document', 'utf8');
    await importDocument(service, projectId, sourcePath);
    await service.close();

    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropNarrativeOntologySchema(database);
      restoreLegacyProjectSettingsSchema(database, projectId, 'story-video');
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
        DELETE FROM schema_migrations WHERE migration_id IN (
          '0005_project_format_neutral_narrative',
          '0006_project_creative_classification',
          '0007_project_delivery_classification'
        );
      `);
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    await expect(
      restarted.handle(createNarrativeGetOverviewRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({ ok: true, result: null });
    await restarted.close();

    const backupManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0005_project_format_neutral_narrative',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly artifacts: readonly unknown[];
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      artifacts: [expect.objectContaining({ size: 27 })],
      beforeMigrationId: '0005_project_format_neutral_narrative',
      sourceDatabaseMigrations: [
        '0001_project_metadata',
        '0002_project_setting_snapshots',
        '0003_project_setting_snapshot_ownership',
        '0004_project_artifact_store',
      ],
    });
  });

  it('keeps Source and Target classifications independent with versioned impacts', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('分类隔离');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '把古代原作改编为现代都市商战。',
        mode: 'adaptation',
        projectId,
        title: '城阙之间',
      }),
    );
    const sourcePath = path.join(workspaceRoot, 'source.txt');
    await writeFile(sourcePath, '古代架空世界中的宫廷权谋。', 'utf8');
    const artifactId = await importDocument(service, projectId, sourcePath);
    const sourceRegistered = await service.handle(
      createNarrativeRegisterSourceDocumentRequest(randomUUID(), {
        artifactId,
        idempotencyKey: randomUUID(),
        projectId,
        sourceDocumentType: 'novel',
        title: '城阙之间 原作',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    if (
      sourceRegistered?.ok !== true ||
      sourceRegistered.operation !== 'narrative.registerSourceDocument'
    ) {
      throw new Error('Source registration did not succeed.');
    }
    const sourceCanonScopeId = sourceRegistered.result.sourceCanons[0]?.canonScopeId;
    if (sourceCanonScopeId === undefined) throw new Error('Source Canon was not created.');

    const initialSnapshot = await service.handle(
      createCreativeClassificationGetSnapshotRequest(randomUUID(), projectId),
    );
    expect(initialSnapshot).toMatchObject({
      ok: true,
      operation: 'creativeClassification.getSnapshot',
      result: {
        delivery: {
          contentFormTermId: 'nos.delivery.form.story_video',
          version: 1,
        },
        narrative: {
          scopes: [
            { canonScope: { kind: 'target' }, currentClassification: null },
            { canonScope: { kind: 'source' }, currentClassification: null },
          ],
          state: 'ready',
        },
        visual: { state: 'not_configured' },
      },
    });

    const sourceKey = randomUUID();
    const sourcePayload = {
      canonScopeId: sourceCanonScopeId,
      expectedCurrentVersionId: null,
      idempotencyKey: sourceKey,
      projectId,
      reason: '记录原作分类，不覆盖目标改编。',
      selection: ancientFantasySelection(),
      vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
    };
    const sourceClassification = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), sourcePayload),
    );
    const sourceReplay = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), sourcePayload),
    );
    expect(sourceClassification).toMatchObject({
      ok: true,
      result: {
        canonKind: 'source',
        selection: {
          storyEraTermId: 'nos.narrative.era.ancient',
          worldModeTermId: 'nos.narrative.world.fantasy_world',
        },
        version: 1,
      },
    });
    expect(sourceReplay).toEqual(
      sourceClassification?.ok === true
        ? { ...sourceClassification, requestId: sourceReplay?.requestId }
        : sourceClassification,
    );
    if (
      sourceClassification?.ok !== true ||
      sourceClassification.operation !== 'narrative.setClassification'
    ) {
      throw new Error('Source classification did not succeed.');
    }
    const updatedSourceClassification = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), {
        ...sourcePayload,
        expectedCurrentVersionId: sourceClassification.result.narrativeClassificationVersionId,
        idempotencyKey: randomUUID(),
        reason: '把原作基调调整为暗黑。',
        selection: { ...sourcePayload.selection, toneTermIds: ['nos.narrative.tone.dark'] },
      }),
    );
    expect(updatedSourceClassification).toMatchObject({
      ok: true,
      result: {
        changeSet: {
          changeItems: [{ dimensionId: 'narrative.tone' }],
          oldClassificationVersionId: sourceClassification.result.narrativeClassificationVersionId,
        },
        impactAssessment: {
          items: [
            expect.objectContaining({ area: 'music-and-tone', severity: 'advisory' }),
            expect.objectContaining({ area: 'prompts', severity: 'advisory' }),
          ],
        },
        version: 2,
      },
    });

    const targetClassification = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), {
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        expectedCurrentVersionId: null,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '目标改编迁移到当代都市商战。',
        selection: contemporaryBusinessSelection(),
        vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
      }),
    );
    expect(targetClassification).toMatchObject({
      ok: true,
      result: {
        canonKind: 'target',
        selection: {
          settingTermIds: ['nos.narrative.setting.urban', 'nos.narrative.setting.workplace'],
          storyEraTermId: 'nos.narrative.era.contemporary',
          worldModeTermId: 'nos.narrative.world.real_world',
        },
      },
    });

    const wrongDimension = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), {
        ...sourcePayload,
        idempotencyKey: randomUUID(),
        selection: {
          ...sourcePayload.selection,
          storyEraTermId: 'nos.visual.medium.two_d_animation',
        },
      }),
    );
    expect(wrongDimension).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    const stale = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), {
        ...sourcePayload,
        idempotencyKey: randomUUID(),
        reason: '尝试以过期版本更新。',
        selection: { ...sourcePayload.selection, toneTermIds: ['nos.narrative.tone.dark'] },
      }),
    );
    expect(stale).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const finalSnapshot = await service.handle(
      createCreativeClassificationGetSnapshotRequest(randomUUID(), projectId),
    );
    expect(finalSnapshot).toMatchObject({
      ok: true,
      result: {
        narrative: {
          scopes: [
            {
              canonScope: { kind: 'target' },
              currentClassification: {
                selection: { storyEraTermId: 'nos.narrative.era.contemporary' },
              },
            },
            {
              canonScope: { kind: 'source' },
              currentClassification: {
                selection: { storyEraTermId: 'nos.narrative.era.ancient' },
              },
            },
          ],
        },
      },
    });
    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM narrative_classification_versions) AS versions,
              (SELECT count(*) FROM narrative_classification_change_sets) AS changeSets,
              (SELECT count(*) FROM narrative_classification_impact_assessments) AS impacts,
              (SELECT count(*) FROM narrative_classification_audit_log) AS audits,
              (SELECT count(*) FROM narrative_classification_outbox) AS outboxEvents`,
          )
          .get(),
      ).toEqual({ audits: 3, changeSets: 3, impacts: 3, outboxEvents: 3, versions: 3 });
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await service.close();
  });

  it('migrates a version 7 Narrative to a project-bound Ontology release with a backup', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('七版本体项目');
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '旧故事基线获得显式的版本化本体绑定。',
        mode: 'original',
        projectId,
        title: '本体迁移',
      }),
    );
    await service.close();

    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropNarrativeOntologySchema(database);
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    await expect(
      restarted.handle(createNarrativeGetOntologyRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({
      ok: true,
      result: {
        binding: {
          ontologyReleaseId: 'core:narrative:v1',
          reason: 'Existing Story Baseline ontology binding.',
          version: 1,
        },
        release: { ontologyReleaseId: 'core:narrative:v1' },
        state: 'ready',
      },
    });
    await restarted.close();

    const backupManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0008_project_narrative_ontology_release',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toEqual(
      expect.objectContaining({
        beforeMigrationId: '0008_project_narrative_ontology_release',
        sourceDatabaseMigrations: [
          '0001_project_metadata',
          '0002_project_setting_snapshots',
          '0003_project_setting_snapshot_ownership',
          '0004_project_artifact_store',
          '0005_project_format_neutral_narrative',
          '0006_project_creative_classification',
          '0007_project_delivery_classification',
        ],
      }),
    );
  });

  it('rejects a tampered immutable Ontology release', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('本体完整性项目');
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '本体内容变更必须发布新版本，不能静默覆写。',
        mode: 'original',
        projectId,
        title: '完整性检查',
      }),
    );
    await service.close();

    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      database
        .prepare(
          `UPDATE narrative_ontology_type_definitions SET label = ?
          WHERE ontology_release_id = 'core:narrative:v1' AND type_id = 'nos.core.character'`,
        )
        .run('被静默修改的角色');
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    await expect(
      restarted.handle(createNarrativeGetOntologyRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({
      error: { code: 'DEPENDENCY_ERROR', message: expect.stringMatching(/integrity/u) },
      ok: false,
    });
    await restarted.close();
  });

  it('migrates a version 5 project without reinterpreting its legacy Content Form', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('五版分类项目');
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '旧项目保持原有故事与交付语义。',
        mode: 'original',
        projectId,
        title: '旧项目',
      }),
    );
    await service.close();

    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropNarrativeOntologySchema(database);
      restoreLegacyProjectSettingsSchema(database, projectId, 'story-video');
      dropCreativeClassificationSchema(database);
      database
        .prepare(
          "DELETE FROM schema_migrations WHERE migration_id = '0006_project_creative_classification'",
        )
        .run();
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    const overview = await restarted.handle(
      createNarrativeGetOverviewRequest(randomUUID(), projectId),
    );
    const classification = await restarted.handle(
      createCreativeClassificationGetSnapshotRequest(randomUUID(), projectId),
    );
    expect(overview).toMatchObject({
      ok: true,
      result: { currentStoryDesign: { title: '旧项目' }, mode: 'original' },
    });
    expect(classification).toMatchObject({
      ok: true,
      result: {
        delivery: {
          contentFormTermId: 'nos.delivery.form.unspecified',
          version: 1,
        },
        narrative: {
          scopes: [{ canonScope: { kind: 'target' }, currentClassification: null }],
        },
        visual: { state: 'not_configured' },
      },
    });
    await restarted.close();

    const backupManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0006_project_creative_classification',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      beforeMigrationId: '0006_project_creative_classification',
      sourceDatabaseMigrations: [
        '0001_project_metadata',
        '0002_project_setting_snapshots',
        '0003_project_setting_snapshot_ownership',
        '0004_project_artifact_store',
        '0005_project_format_neutral_narrative',
      ],
    });
  });
});

function ancientFantasySelection() {
  return {
    primaryGenreTermId: 'nos.narrative.genre.political_intrigue',
    secondaryGenreTermIds: ['nos.narrative.genre.romance', 'nos.narrative.genre.suspense'],
    settingTermIds: ['nos.narrative.setting.jianghu', 'nos.narrative.setting.palace'],
    storyEraTermId: 'nos.narrative.era.ancient',
    toneTermIds: ['nos.narrative.tone.restrained'],
    worldModeTermId: 'nos.narrative.world.fantasy_world',
  };
}

function contemporaryBusinessSelection() {
  return {
    primaryGenreTermId: 'nos.narrative.genre.political_intrigue',
    secondaryGenreTermIds: ['nos.narrative.genre.crime'],
    settingTermIds: ['nos.narrative.setting.urban', 'nos.narrative.setting.workplace'],
    storyEraTermId: 'nos.narrative.era.contemporary',
    toneTermIds: ['nos.narrative.tone.fast_paced', 'nos.narrative.tone.realistic'],
    worldModeTermId: 'nos.narrative.world.real_world',
  };
}

async function createProjectService(name: string): Promise<{
  readonly projectId: string;
  readonly service: KernelService;
  readonly workspaceRoot: string;
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-narrative-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createKernelService({ logger, workspaceRoot });
  const projectId = await createProjectInService(service, name);
  return { projectId, service, workspaceRoot };
}

async function createProjectInService(service: KernelService, name: string): Promise<string> {
  const response = await service.handle(
    createProjectCreateRequest(randomUUID(), {
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name,
    }),
  );
  if (response?.ok !== true || response.operation !== 'project.create') {
    throw new Error('Project creation did not succeed.');
  }
  return response.result.projectId;
}

async function importDocument(
  service: KernelService,
  projectId: string,
  sourcePath: string,
): Promise<string> {
  const sourceStat = await lstat(sourcePath);
  const grantId = randomUUID();
  const response = await service.handle(
    createInternalArtifactImportRequest(randomUUID(), {
      fileGrantId: grantId,
      grant: {
        byteSize: sourceStat.size,
        displayName: path.basename(sourcePath),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        grantId,
        modifiedAtMilliseconds: Math.trunc(sourceStat.mtimeMs),
        sourcePath,
      },
      idempotencyKey: randomUUID(),
      projectId,
    }),
  );
  if (response?.ok !== true || response.operation !== 'artifact.import') {
    throw new Error('Artifact import did not succeed.');
  }
  return response.result.artifactId;
}

function projectDatabasePath(workspaceRoot: string, projectId: string): string {
  return path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite');
}
