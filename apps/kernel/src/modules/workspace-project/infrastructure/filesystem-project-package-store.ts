import { constants as fileConstants } from 'node:fs';
import { access, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import Database from 'better-sqlite3';

import {
  PROJECT_FORMAT_VERSION,
  normalizeProjectCreationIntent,
  projectCreationIntentFingerprint,
  type ProjectPackageSnapshot,
  type ProjectRecord,
} from '../domain/project';
import type { ProjectPackageStore } from '../application/ports';
import {
  PROJECT_SETTINGS_MIGRATION_ID,
  hasAppliedMigration,
  migrateProjectDatabase,
} from './migrations';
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
    await ensureSafeDirectory(
      this.#workspaceRoot,
      `projects/.staging/${project.projectId}.nosproj/backups/migrations`,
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
      requireCreationBaselineMatch: true,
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
    await ensureSafeDirectory(this.#workspaceRoot, `${project.relativePath}/backups/migrations`);
    const databasePath = path.join(packagePath, 'project.sqlite');
    await assertSafeRegularFile(this.#workspaceRoot, databasePath);
    await initializeProjectDatabase(databasePath, project, {
      requireCreationBaselineMatch: false,
      workspaceRoot: this.#workspaceRoot,
    });
    await validatePackageAtPath(packagePath, project, this.#workspaceRoot);
  }

  public async readPackage(project: ProjectRecord): Promise<ProjectPackageSnapshot> {
    const packagePath = this.#resolveProjectPath(project);
    await assertSafeDirectory(this.#workspaceRoot, packagePath);
    return validatePackageAtPath(packagePath, project, this.#workspaceRoot);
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
    readonly requireCreationBaselineMatch: boolean;
    readonly workspaceRoot: string;
  },
): Promise<void> {
  const database = new Database(databasePath);

  try {
    configureDatabase(database);
    await backupBeforeProjectSettingsMigration(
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

    ensureInitialProjectSettings(database, project);
    const snapshot = readProjectSnapshot(database, project.projectId);

    if (
      options.requireCreationBaselineMatch &&
      projectCreationIntentFingerprint({
        baseline: snapshot.baseline,
        creationSource: snapshot.creationSource,
        name: project.name,
      }) !== project.intentFingerprint
    ) {
      throw new Error('Project settings do not match the project creation intent.');
    }
  } finally {
    database.close();
  }
}

async function backupBeforeProjectSettingsMigration(
  database: Database.Database,
  databasePath: string,
  project: ProjectRecord,
  workspaceRoot: string,
): Promise<void> {
  if (
    !hasAppliedMigration(database, '0001_project_metadata') ||
    hasAppliedMigration(database, PROJECT_SETTINGS_MIGRATION_ID)
  ) {
    return;
  }

  const metadata = database
    .prepare('SELECT 1 AS present FROM project_metadata WHERE project_id = ?')
    .get(project.projectId);

  if (metadata === undefined) {
    return;
  }

  const packagePath = path.dirname(databasePath);
  const backupDirectory = path.join(packagePath, 'backups', 'migrations');
  await ensureSafeDirectory(workspaceRoot, path.relative(workspaceRoot, backupDirectory));
  const backupPath = path.join(backupDirectory, 'project-before-0002.sqlite');

  if (await assertSafeRegularFile(workspaceRoot, backupPath, { allowMissing: true })) {
    return;
  }

  await database.backup(backupPath);
  await assertSafeRegularFile(workspaceRoot, backupPath);
}

function ensureInitialProjectSettings(database: Database.Database, project: ProjectRecord): void {
  const structure = mapStructureColumns(project.baseline.structure);
  const settingSnapshotId = `${project.projectId}:settings:1`;
  database
    .prepare(
      `INSERT INTO project_setting_snapshots (
        setting_snapshot_id, project_id, version, creation_source, content_type,
        primary_platform, language, aspect_ratio, structure_kind, target_duration_seconds,
        target_episode_count, target_episode_duration_seconds, quality, privacy, rights, created_at
      ) VALUES (
        @settingSnapshotId, @projectId, 1, @creationSource, @contentType,
        @primaryPlatform, @language, @aspectRatio, @structureKind, @targetDurationSeconds,
        @targetEpisodeCount, @targetEpisodeDurationSeconds, @quality, @privacy, @rights, @createdAt
      ) ON CONFLICT(project_id, version) DO NOTHING`,
    )
    .run({
      aspectRatio: project.baseline.aspectRatio,
      contentType: project.baseline.contentType,
      createdAt: project.createdAt,
      creationSource: project.creationSource,
      language: project.baseline.language,
      primaryPlatform: project.baseline.primaryPlatform,
      privacy: project.baseline.privacy,
      projectId: project.projectId,
      quality: project.baseline.quality,
      rights: project.baseline.rights,
      settingSnapshotId,
      structureKind: project.baseline.structure.kind,
      ...structure,
    });
  database
    .prepare(
      `INSERT INTO project_settings (project_id, current_setting_snapshot_id)
      VALUES (?, ?) ON CONFLICT(project_id) DO NOTHING`,
    )
    .run(project.projectId, settingSnapshotId);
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
  const migrationBackupsPath = path.join(directory, 'backups', 'migrations');
  await Promise.all([
    assertSafeRegularFile(workspaceRoot, manifestPath),
    assertSafeRegularFile(workspaceRoot, databasePath),
    assertSafeDirectory(workspaceRoot, objectPath),
    assertSafeDirectory(workspaceRoot, artifactStagingPath),
    assertSafeDirectory(workspaceRoot, indexesPath),
    assertSafeDirectory(workspaceRoot, migrationBackupsPath),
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

    if (!hasAppliedMigration(database, PROJECT_SETTINGS_MIGRATION_ID)) {
      throw new Error('Project database requires a settings migration.');
    }

    return readProjectSnapshot(database, project.projectId);
  } finally {
    database.close();
  }
}

interface ProjectSettingRow {
  readonly aspectRatio: string;
  readonly contentType: string;
  readonly creationSource: string;
  readonly language: string;
  readonly primaryPlatform: string;
  readonly privacy: string;
  readonly quality: string;
  readonly rights: string;
  readonly settingsVersion: number;
  readonly structureKind: string;
  readonly targetDurationSeconds: number | null;
  readonly targetEpisodeCount: number | null;
  readonly targetEpisodeDurationSeconds: number | null;
}

function readProjectSnapshot(
  database: Database.Database,
  projectId: string,
): ProjectPackageSnapshot {
  const row = database
    .prepare(
      `SELECT
        snapshot.version AS settingsVersion,
        snapshot.creation_source AS creationSource,
        snapshot.content_type AS contentType,
        snapshot.primary_platform AS primaryPlatform,
        snapshot.language,
        snapshot.aspect_ratio AS aspectRatio,
        snapshot.structure_kind AS structureKind,
        snapshot.target_duration_seconds AS targetDurationSeconds,
        snapshot.target_episode_count AS targetEpisodeCount,
        snapshot.target_episode_duration_seconds AS targetEpisodeDurationSeconds,
        snapshot.quality,
        snapshot.privacy,
        snapshot.rights
      FROM project_settings AS current
      JOIN project_setting_snapshots AS snapshot
        ON snapshot.setting_snapshot_id = current.current_setting_snapshot_id
      WHERE current.project_id = ?`,
    )
    .get(projectId) as ProjectSettingRow | undefined;

  if (row === undefined) {
    throw new Error('Project settings are missing.');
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
    baseline: {
      aspectRatio: row.aspectRatio as ProjectPackageSnapshot['baseline']['aspectRatio'],
      contentType: row.contentType as ProjectPackageSnapshot['baseline']['contentType'],
      language: row.language as ProjectPackageSnapshot['baseline']['language'],
      primaryPlatform: row.primaryPlatform as ProjectPackageSnapshot['baseline']['primaryPlatform'],
      privacy: row.privacy as ProjectPackageSnapshot['baseline']['privacy'],
      quality: row.quality as ProjectPackageSnapshot['baseline']['quality'],
      rights: row.rights as ProjectPackageSnapshot['baseline']['rights'],
      structure,
    },
    creationSource: row.creationSource as ProjectPackageSnapshot['creationSource'],
    name: 'validated-project',
  });

  if (!Number.isInteger(row.settingsVersion) || row.settingsVersion < 1) {
    throw new Error('Project settings version is invalid.');
  }

  return {
    baseline: intent.baseline,
    creationSource: intent.creationSource,
    settingsVersion: row.settingsVersion,
  };
}

function mapStructureColumns(structure: ProjectRecord['baseline']['structure']): {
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
