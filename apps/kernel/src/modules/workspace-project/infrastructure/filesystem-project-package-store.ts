import { constants as fileConstants } from 'node:fs';
import { access, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import Database from 'better-sqlite3';

import { PROJECT_FORMAT_VERSION, type ProjectRecord } from '../domain/project';
import type { ProjectPackageStore } from '../application/ports';
import { migrateProjectDatabase } from './migrations';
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
      await this.validatePackage(project);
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
    initializeProjectDatabase(projectDatabasePath, project);
    await assertSafeRegularFile(this.#workspaceRoot, projectDatabasePath);
    await validatePackageAtPath(stagingPath, project, this.#workspaceRoot);
    await ensureSafeDirectory(this.#workspaceRoot, 'projects');

    try {
      await rename(stagingPath, finalPath);
    } catch (error) {
      if (await pathEntryExists(finalPath)) {
        await this.validatePackage(project);
        return;
      }

      throw error;
    }

    await this.validatePackage(project);
  }

  public async validatePackage(project: ProjectRecord): Promise<void> {
    const packagePath = this.#resolveProjectPath(project);
    await assertSafeDirectory(this.#workspaceRoot, packagePath);
    await validatePackageAtPath(packagePath, project, this.#workspaceRoot);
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

function initializeProjectDatabase(databasePath: string, project: ProjectRecord): void {
  const database = new Database(databasePath);

  try {
    configureDatabase(database);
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
  } finally {
    database.close();
  }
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
): Promise<void> {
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
  } finally {
    database.close();
  }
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
