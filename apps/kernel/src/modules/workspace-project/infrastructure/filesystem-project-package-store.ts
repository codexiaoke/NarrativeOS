import { readProjectSettingsHead, saveProjectSettings } from './project-settings-store';
import {
  projectDetailsSchema,
  type ProjectSettings,
  type ProjectUpdateSettingsRequest,
  type ProjectUpdateSettingsResult,
} from '@narrativeos/contracts';
import type {
  ProjectSetCreativeBriefRequest,
  ProjectCreativeBriefVersion,
} from '@narrativeos/contracts';
import {
  initializeProjectCreativeBrief,
  readProjectCreativeBrief,
  saveProjectCreativeBrief,
} from './project-creative-brief-store';
import { constants as fileConstants } from 'node:fs';
import { access, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import Database from 'better-sqlite3';

import {
  CORE_DELIVERY_VOCABULARY_RELEASE_ID,
  PROJECT_FORMAT_VERSION,
  normalizeProjectCreationIntent,
  projectCreationIntentFingerprint,
  type ProjectPackageSnapshot,
  type ProjectRecord,
} from '../domain/project';
import type { ProjectPackageStore } from '../application/ports';
import {
  PROJECT_ARTIFACT_STORE_MIGRATION_ID,
  PROJECT_CREATIVE_CLASSIFICATION_MIGRATION_ID,
  PROJECT_DELIVERY_CLASSIFICATION_MIGRATION_ID,
  PROJECT_FORMAT_NEUTRAL_NARRATIVE_MIGRATION_ID,
  PROJECT_NARRATIVE_ONTOLOGY_MIGRATION_ID,
  PROJECT_TEMPORAL_NARRATIVE_GRAPH_MIGRATION_ID,
  PROJECT_EPISTEMIC_DISCLOSURE_MIGRATION_ID,
  PROJECT_PLOT_CONTRACTS_MIGRATION_ID,
  PROJECT_STRUCTURED_SCRIPT_MIGRATION_ID,
  PROJECT_DELIVERY_SCRIPT_RELEASE_MIGRATION_ID,
  PROJECT_VISUAL_CLASSIFICATION_MIGRATION_ID,
  PROJECT_SETTINGS_OWNERSHIP_MIGRATION_ID,
  hasAppliedMigration,
  migrateProjectDatabase,
} from './migrations';
import { backupProjectDatabaseBeforeMigrations } from './migration-backup';
import {
  assertSafeDirectory,
  assertSafeRegularFile,
  ensureSafeDirectory,
  pathEntryExists,
  resolveWithinRoot,
} from './safe-workspace-filesystem';

interface ProjectManifest {
  readonly createdAt: string;
  readonly format: 'narrativeos-project';
  readonly formatVersion: typeof PROJECT_FORMAT_VERSION;
  readonly projectId: string;
}

export class FilesystemProjectPackageStore implements ProjectPackageStore {
  readonly #workspaceRoot: string;

  public constructor(workspaceRoot: string) {
    this.#workspaceRoot = path.resolve(workspaceRoot);
  }

  public async ensurePackage(project: ProjectRecord): Promise<void> {
    const finalPath = this.#resolveProjectPath(project);
    await ensureSafeDirectory(this.#workspaceRoot, 'projects/.staging');

    if (await pathEntryExists(finalPath)) {
      await this.preparePackage(project);
      return;
    }

    const stagingPath = this.#resolveStagingPath(project.projectId);
    await ensureSafeDirectory(
      this.#workspaceRoot,
      `projects/.staging/${project.projectId}.nosproj`,
    );
    await ensureSafeDirectory(
      this.#workspaceRoot,
      `projects/.staging/${project.projectId}.nosproj/artifacts/objects/sha256`,
    );
    await ensureSafeDirectory(
      this.#workspaceRoot,
      `projects/.staging/${project.projectId}.nosproj/artifacts/staging`,
    );
    await ensureSafeDirectory(
      this.#workspaceRoot,
      `projects/.staging/${project.projectId}.nosproj/indexes`,
    );
    await assertSafeRegularFile(this.#workspaceRoot, path.join(stagingPath, 'manifest.json'), {
      allowMissing: true,
    });
    await writeManifest(stagingPath, project);
    const projectDatabasePath = path.join(stagingPath, 'project.sqlite');
    await assertSafeRegularFile(this.#workspaceRoot, projectDatabasePath, {
      allowMissing: true,
    });
    await initializeProjectDatabase(projectDatabasePath, project, {
      requireCreationDeliveryMatch: true,
      workspaceRoot: this.#workspaceRoot,
    });
    await assertSafeRegularFile(this.#workspaceRoot, projectDatabasePath);
    await validatePackageAtPath(stagingPath, project, this.#workspaceRoot);
    await ensureSafeDirectory(this.#workspaceRoot, 'projects');

    try {
      await rename(stagingPath, finalPath);
    } catch (error) {
      if (await pathEntryExists(finalPath)) {
        await this.preparePackage(project);
        return;
      }

      throw error;
    }

    await this.preparePackage(project);
  }

  public async preparePackage(project: ProjectRecord): Promise<void> {
    const packagePath = this.#resolveProjectPath(project);
    await assertSafeDirectory(this.#workspaceRoot, packagePath);
    const databasePath = path.join(packagePath, 'project.sqlite');
    await assertSafeRegularFile(this.#workspaceRoot, databasePath);
    await initializeProjectDatabase(databasePath, project, {
      requireCreationDeliveryMatch: false,
      workspaceRoot: this.#workspaceRoot,
    });
    await validatePackageAtPath(packagePath, project, this.#workspaceRoot);
  }

  public async readPackage(project: ProjectRecord): Promise<ProjectPackageSnapshot> {
    const packagePath = this.#resolveProjectPath(project);
    await assertSafeDirectory(this.#workspaceRoot, packagePath);
    return validatePackageAtPath(packagePath, project, this.#workspaceRoot);
  }

  public async getSettings(project: ProjectRecord): Promise<ProjectSettings> {
    await this.readPackage(project);
    const db = new Database(path.join(this.#resolveProjectPath(project), 'project.sqlite'), {
      readonly: true,
      fileMustExist: true,
    });
    try {
      return db.transaction(() => ({
        project: projectDetailsSchema.parse({
          ...projectSummary(project),
          ...readProjectSnapshot(db, project.projectId),
        }),
        revision: readProjectSettingsHead(db, project.projectId)?.revision ?? 0,
      }))();
    } finally {
      db.close();
    }
  }
  public async updateSettings(
    project: ProjectRecord,
    input: ProjectUpdateSettingsRequest['payload'],
    now: string,
  ): Promise<ProjectUpdateSettingsResult> {
    await this.readPackage(project);
    const db = new Database(path.join(this.#resolveProjectPath(project), 'project.sqlite'), {
      fileMustExist: true,
    });
    try {
      db.pragma('foreign_keys = ON');
      db.pragma('busy_timeout = 5000');
      return saveProjectSettings(db, input, now, () =>
        projectDetailsSchema.parse({
          ...projectSummary(project),
          ...readProjectSnapshot(db, project.projectId),
        }),
      );
    } finally {
      db.close();
    }
  }

  public async setCreativeBrief(
    project: ProjectRecord,
    input: ProjectSetCreativeBriefRequest['payload'],
    updatedAt: string,
  ): Promise<ProjectCreativeBriefVersion> {
    await this.readPackage(project);
    const databasePath = path.join(this.#resolveProjectPath(project), 'project.sqlite');
    await assertSafeRegularFile(this.#workspaceRoot, databasePath);
    const database = new Database(databasePath, { fileMustExist: true });
    try {
      database.pragma('foreign_keys = ON');
      database.pragma('busy_timeout = 5000');
      return saveProjectCreativeBrief(database, input, updatedAt);
    } finally {
      database.close();
    }
  }

  public async resolvePackageRoot(project: ProjectRecord): Promise<string> {
    const packagePath = this.#resolveProjectPath(project);
    await assertSafeDirectory(this.#workspaceRoot, packagePath);
    return packagePath;
  }

  #resolveProjectPath(project: ProjectRecord): string {
    const expectedRelativePath = `projects/${project.projectId}.nosproj`;

    if (project.relativePath !== expectedRelativePath) {
      throw new Error('Project registry contains an invalid relative path.');
    }

    return resolveWithinRoot(this.#workspaceRoot, project.relativePath);
  }

  #resolveStagingPath(projectId: string): string {
    return resolveWithinRoot(this.#workspaceRoot, `projects/.staging/${projectId}.nosproj`);
  }
}

async function initializeProjectDatabase(
  databasePath: string,
  project: ProjectRecord,
  options: {
    readonly requireCreationDeliveryMatch: boolean;
    readonly workspaceRoot: string;
  },
): Promise<void> {
  const database = new Database(databasePath);

  try {
    configureDatabase(database);
    await backupProjectDatabaseBeforeMigrations(
      database,
      databasePath,
      project,
      options.workspaceRoot,
    );
    migrateProjectDatabase(database);
    database
      .prepare(
        `INSERT INTO project_metadata
          (project_id, name, status, format_version, created_at)
        VALUES
          (@projectId, @name, 'active', @formatVersion, @createdAt)
        ON CONFLICT(project_id) DO NOTHING`,
      )
      .run({
        createdAt: project.createdAt,
        formatVersion: project.formatVersion,
        name: project.name,
        projectId: project.projectId,
      });
    const metadata = database
      .prepare(
        `SELECT project_id AS projectId, name, format_version AS formatVersion,
          created_at AS createdAt
        FROM project_metadata WHERE project_id = ?`,
      )
      .get(project.projectId) as
      | {
          readonly createdAt: string;
          readonly formatVersion: number;
          readonly name: string;
          readonly projectId: string;
        }
      | undefined;

    if (
      metadata?.createdAt !== project.createdAt ||
      metadata.formatVersion !== project.formatVersion ||
      metadata.name !== project.name ||
      metadata.projectId !== project.projectId
    ) {
      throw new Error('Project database metadata does not match the project registry.');
    }

    ensureInitialDeliveryClassification(database, project);
    initializeProjectCreativeBrief(
      database,
      project.projectId,
      project.creativeBrief,
      project.createdAt,
    );
    const snapshot = readProjectSnapshot(database, project.projectId);

    if (
      options.requireCreationDeliveryMatch &&
      projectCreationIntentFingerprint({
        creativeBrief: snapshot.creativeBrief?.content,
        creationSource: snapshot.creationSource,
        deliveryClassification: snapshot.deliveryClassification,
        name: project.name,
      }) !== project.intentFingerprint
    ) {
      throw new Error('Project settings do not match the project creation intent.');
    }
  } finally {
    database.close();
  }
}

function ensureInitialDeliveryClassification(
  database: Database.Database,
  project: ProjectRecord,
): void {
  const classification = project.deliveryClassification;
  const structure = mapStructureColumns(classification.structure);
  database.transaction(() => {
    database
      .prepare(
        `INSERT INTO project_origins (project_id, creation_source)
        VALUES (?, ?) ON CONFLICT(project_id) DO NOTHING`,
      )
      .run(project.projectId, project.creationSource);
    database
      .prepare(
        `INSERT INTO delivery_classification_versions (
          delivery_classification_version_id, project_id, version, vocabulary_release_id,
          content_form_term_id, primary_platform, language, aspect_ratio, structure_kind,
          target_duration_seconds, target_episode_count, target_episode_duration_seconds,
          quality, privacy, rights, provenance, review_status, reason, created_by, created_at
        ) VALUES (
          @deliveryClassificationVersionId, @projectId, 1, @vocabularyReleaseId,
          @contentFormTermId, @primaryPlatform, @language, @aspectRatio, @structureKind,
          @targetDurationSeconds, @targetEpisodeCount, @targetEpisodeDurationSeconds,
          @quality, @privacy, @rights, 'user-confirmed', 'accepted', @reason, 'user', @createdAt
      ) ON CONFLICT(project_id, version) DO NOTHING`,
      )
      .run({
        aspectRatio: classification.aspectRatio,
        contentFormTermId: classification.contentFormTermId,
        createdAt: project.createdAt,
        deliveryClassificationVersionId: project.deliveryClassificationVersionId,
        language: classification.language,
        primaryPlatform: classification.primaryPlatform,
        privacy: classification.privacy,
        projectId: project.projectId,
        quality: classification.quality,
        reason: 'Initial project delivery classification.',
        rights: classification.rights,
        structureKind: classification.structure.kind,
        vocabularyReleaseId: CORE_DELIVERY_VOCABULARY_RELEASE_ID,
        ...structure,
      });
    database
      .prepare(
        `INSERT INTO delivery_classification_bindings (
          project_id, current_delivery_classification_version_id
        ) VALUES (?, ?) ON CONFLICT(project_id) DO NOTHING`,
      )
      .run(project.projectId, project.deliveryClassificationVersionId);
    const payloadJson = JSON.stringify({
      contentFormTermId: classification.contentFormTermId,
      deliveryClassificationVersionId: project.deliveryClassificationVersionId,
      vocabularyReleaseId: CORE_DELIVERY_VOCABULARY_RELEASE_ID,
    });
    database
      .prepare(
        `INSERT INTO delivery_classification_audit_log (
          audit_id, project_id, delivery_classification_version_id,
          event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, 'DeliveryClassificationCreated', ?, ?)
        ON CONFLICT(audit_id) DO NOTHING`,
      )
      .run(
        `${project.deliveryClassificationVersionId}:audit`,
        project.projectId,
        project.deliveryClassificationVersionId,
        project.createdAt,
        payloadJson,
      );
    database
      .prepare(
        `INSERT INTO delivery_classification_outbox (
          event_id, project_id, delivery_classification_version_id,
          event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, 'DeliveryClassificationCreated', ?, ?, NULL)
        ON CONFLICT(event_id) DO NOTHING`,
      )
      .run(
        `${project.deliveryClassificationVersionId}:event`,
        project.projectId,
        project.deliveryClassificationVersionId,
        project.createdAt,
        payloadJson,
      );
  })();
}

async function writeManifest(directory: string, project: ProjectRecord): Promise<void> {
  const manifestPath = path.join(directory, 'manifest.json');
  const manifest: ProjectManifest = {
    createdAt: project.createdAt,
    format: 'narrativeos-project',
    formatVersion: project.formatVersion,
    projectId: project.projectId,
  };

  try {
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
    });
  } catch (error) {
    if (!isAlreadyExistsError(error)) {
      throw error;
    }
  }
}

async function validatePackageAtPath(
  directory: string,
  project: ProjectRecord,
  workspaceRoot: string,
): Promise<ProjectPackageSnapshot> {
  await assertSafeDirectory(workspaceRoot, directory);
  const manifestPath = path.join(directory, 'manifest.json');
  const databasePath = path.join(directory, 'project.sqlite');
  const objectPath = path.join(directory, 'artifacts', 'objects', 'sha256');
  const artifactStagingPath = path.join(directory, 'artifacts', 'staging');
  const indexesPath = path.join(directory, 'indexes');
  await Promise.all([
    assertSafeRegularFile(workspaceRoot, manifestPath),
    assertSafeRegularFile(workspaceRoot, databasePath),
    assertSafeDirectory(workspaceRoot, objectPath),
    assertSafeDirectory(workspaceRoot, artifactStagingPath),
    assertSafeDirectory(workspaceRoot, indexesPath),
  ]);
  const manifestText = await readFile(manifestPath, 'utf8');
  const manifest = parseManifest(manifestText);

  if (
    manifest.createdAt !== project.createdAt ||
    manifest.formatVersion !== project.formatVersion ||
    manifest.projectId !== project.projectId
  ) {
    throw new Error('Project manifest does not match the project registry.');
  }

  await Promise.all([
    access(databasePath, fileConstants.R_OK | fileConstants.W_OK),
    access(objectPath, fileConstants.R_OK),
    access(artifactStagingPath, fileConstants.R_OK),
    access(indexesPath, fileConstants.R_OK),
  ]);

  const database = new Database(databasePath, { readonly: true });

  try {
    database.pragma('query_only = ON');
    const metadata = database
      .prepare(
        `SELECT project_id AS projectId, name, status, format_version AS formatVersion,
          created_at AS createdAt
        FROM project_metadata WHERE project_id = ?`,
      )
      .get(project.projectId) as
      | {
          readonly createdAt: string;
          readonly formatVersion: number;
          readonly name: string;
          readonly projectId: string;
          readonly status: string;
        }
      | undefined;

    if (
      metadata?.createdAt !== project.createdAt ||
      metadata.formatVersion !== project.formatVersion ||
      metadata.name !== project.name ||
      metadata.projectId !== project.projectId ||
      metadata.status !== 'active'
    ) {
      throw new Error('Project database metadata does not match the project registry.');
    }

    if (!hasAppliedMigration(database, PROJECT_SETTINGS_OWNERSHIP_MIGRATION_ID)) {
      throw new Error('Project database requires a settings migration.');
    }

    if (!hasAppliedMigration(database, PROJECT_ARTIFACT_STORE_MIGRATION_ID)) {
      throw new Error('Project database requires an Artifact Store migration.');
    }

    if (!hasAppliedMigration(database, PROJECT_FORMAT_NEUTRAL_NARRATIVE_MIGRATION_ID)) {
      throw new Error('Project database requires a Narrative migration.');
    }

    if (!hasAppliedMigration(database, PROJECT_CREATIVE_CLASSIFICATION_MIGRATION_ID)) {
      throw new Error('Project database requires a Creative Classification migration.');
    }

    if (!hasAppliedMigration(database, PROJECT_DELIVERY_CLASSIFICATION_MIGRATION_ID)) {
      throw new Error('Project database requires a Delivery Classification migration.');
    }

    if (!hasAppliedMigration(database, PROJECT_NARRATIVE_ONTOLOGY_MIGRATION_ID)) {
      throw new Error('Project database requires a Narrative Ontology migration.');
    }

    if (!hasAppliedMigration(database, PROJECT_TEMPORAL_NARRATIVE_GRAPH_MIGRATION_ID)) {
      throw new Error('Project database requires a Temporal Narrative Graph migration.');
    }

    if (!hasAppliedMigration(database, PROJECT_EPISTEMIC_DISCLOSURE_MIGRATION_ID)) {
      throw new Error('Project database requires an Epistemic Disclosure migration.');
    }

    if (!hasAppliedMigration(database, PROJECT_PLOT_CONTRACTS_MIGRATION_ID)) {
      throw new Error('Project database requires a Plot Contracts migration.');
    }

    if (!hasAppliedMigration(database, PROJECT_STRUCTURED_SCRIPT_MIGRATION_ID)) {
      throw new Error('Project database requires a Structured Script migration.');
    }

    if (!hasAppliedMigration(database, PROJECT_DELIVERY_SCRIPT_RELEASE_MIGRATION_ID)) {
      throw new Error('Project database requires Delivery and Script Release migrations.');
    }

    if (!hasAppliedMigration(database, PROJECT_VISUAL_CLASSIFICATION_MIGRATION_ID)) {
      throw new Error('Project database requires a Visual Classification migration.');
    }

    return database.transaction(() => readProjectSnapshot(database, project.projectId))();
  } finally {
    database.close();
  }
}

interface DeliveryClassificationRow {
  readonly aspectRatio: string;
  readonly contentFormTermId: string;
  readonly createdAt: string;
  readonly creationSource: string;
  readonly deliveryClassificationVersionId: string;
  readonly language: string;
  readonly primaryPlatform: string;
  readonly privacy: string;
  readonly quality: string;
  readonly rights: string;
  readonly reason: string;
  readonly structureKind: string;
  readonly targetDurationSeconds: number | null;
  readonly targetEpisodeCount: number | null;
  readonly targetEpisodeDurationSeconds: number | null;
  readonly version: number;
  readonly vocabularyReleaseId: string;
}

function readProjectSnapshot(
  database: Database.Database,
  projectId: string,
): ProjectPackageSnapshot {
  const row = database
    .prepare(
      `SELECT
        version.delivery_classification_version_id AS deliveryClassificationVersionId,
        version.version, version.vocabulary_release_id AS vocabularyReleaseId,
        version.content_form_term_id AS contentFormTermId,
        version.primary_platform AS primaryPlatform, version.language,
        version.aspect_ratio AS aspectRatio, version.structure_kind AS structureKind,
        version.target_duration_seconds AS targetDurationSeconds,
        version.target_episode_count AS targetEpisodeCount,
        version.target_episode_duration_seconds AS targetEpisodeDurationSeconds,
        version.quality, version.privacy, version.rights, version.reason,
        version.created_at AS createdAt, origin.creation_source AS creationSource
      FROM delivery_classification_bindings AS current
      JOIN delivery_classification_versions AS version
        ON version.delivery_classification_version_id =
          current.current_delivery_classification_version_id
        AND version.project_id = current.project_id
      JOIN project_origins AS origin ON origin.project_id = current.project_id
      WHERE current.project_id = ?`,
    )
    .get(projectId) as DeliveryClassificationRow | undefined;

  if (row === undefined) {
    throw new Error('Project Delivery Classification is missing.');
  }

  const structure =
    row.structureKind === 'single'
      ? { kind: 'single' as const, targetDurationSeconds: row.targetDurationSeconds ?? 0 }
      : {
          kind: 'series' as const,
          targetEpisodeCount: row.targetEpisodeCount ?? 0,
          targetEpisodeDurationSeconds: row.targetEpisodeDurationSeconds ?? 0,
        };
  const intent = normalizeProjectCreationIntent({
    deliveryClassification: {
      aspectRatio:
        row.aspectRatio as ProjectPackageSnapshot['deliveryClassification']['aspectRatio'],
      contentFormTermId:
        row.contentFormTermId as ProjectPackageSnapshot['deliveryClassification']['contentFormTermId'],
      language: row.language as ProjectPackageSnapshot['deliveryClassification']['language'],
      primaryPlatform:
        row.primaryPlatform as ProjectPackageSnapshot['deliveryClassification']['primaryPlatform'],
      privacy: row.privacy as ProjectPackageSnapshot['deliveryClassification']['privacy'],
      quality: row.quality as ProjectPackageSnapshot['deliveryClassification']['quality'],
      rights: row.rights as ProjectPackageSnapshot['deliveryClassification']['rights'],
      structure,
    },
    creationSource: row.creationSource as ProjectPackageSnapshot['creationSource'],
    name: 'validated-project',
  });

  if (!Number.isInteger(row.version) || row.version < 1) {
    throw new Error('Delivery Classification version is invalid.');
  }
  if (row.vocabularyReleaseId !== CORE_DELIVERY_VOCABULARY_RELEASE_ID) {
    throw new Error('Delivery Classification Vocabulary Release is invalid.');
  }

  const settingsHead = readProjectSettingsHead(database, projectId);
  return {
    // Registry and project_metadata retain immutable creation metadata; edits live in versioned settings.
    ...(settingsHead === undefined ? {} : { name: settingsHead.project.name }),
    creativeBrief: readProjectCreativeBrief(database, projectId),
    creationSource: intent.creationSource,
    deliveryClassification: {
      ...intent.deliveryClassification,
      createdAt: row.createdAt,
      createdBy: 'user',
      deliveryClassificationVersionId: row.deliveryClassificationVersionId,
      projectId,
      provenance: 'user-confirmed',
      reason: row.reason,
      reviewStatus: 'accepted',
      version: row.version,
      vocabularyReleaseId: CORE_DELIVERY_VOCABULARY_RELEASE_ID,
    },
  };
}

function mapStructureColumns(structure: ProjectRecord['deliveryClassification']['structure']): {
  readonly targetDurationSeconds: number | null;
  readonly targetEpisodeCount: number | null;
  readonly targetEpisodeDurationSeconds: number | null;
} {
  if (structure.kind === 'single') {
    return {
      targetDurationSeconds: structure.targetDurationSeconds,
      targetEpisodeCount: null,
      targetEpisodeDurationSeconds: null,
    };
  }

  return {
    targetDurationSeconds: null,
    targetEpisodeCount: structure.targetEpisodeCount,
    targetEpisodeDurationSeconds: structure.targetEpisodeDurationSeconds,
  };
}

function parseManifest(text: string): ProjectManifest {
  const value: unknown = JSON.parse(text);

  if (
    typeof value !== 'object' ||
    value === null ||
    !('createdAt' in value) ||
    typeof value.createdAt !== 'string' ||
    !('format' in value) ||
    value.format !== 'narrativeos-project' ||
    !('formatVersion' in value) ||
    value.formatVersion !== PROJECT_FORMAT_VERSION ||
    !('projectId' in value) ||
    typeof value.projectId !== 'string'
  ) {
    throw new Error('Project manifest is invalid.');
  }

  return {
    createdAt: value.createdAt,
    format: value.format,
    formatVersion: value.formatVersion,
    projectId: value.projectId,
  };
}

function configureDatabase(database: Database.Database): void {
  database.pragma('journal_mode = WAL');
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 5000');
  database.pragma('synchronous = NORMAL');
}

function isAlreadyExistsError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST';
}

function projectSummary(project: ProjectRecord) {
  const { projectId, name, createdAt, formatVersion } = project;
  return { projectId, name, createdAt, formatVersion, status: 'active' as const };
}
