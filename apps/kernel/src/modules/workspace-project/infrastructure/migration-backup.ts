import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type Database from 'better-sqlite3';

import type { ProjectRecord } from '../domain/project';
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
  PROJECT_VISUAL_BIBLE_MIGRATION_ID,
  PROJECT_DIRECTING_KNOWLEDGE_MIGRATION_ID,
  PROJECT_DIRECTING_PLANS_MIGRATION_ID,
  PROJECT_SHOT_CONTRACTS_MIGRATION_ID,
  PROJECT_STORYBOARD_PANELS_MIGRATION_ID,
  PROJECT_STORYBOARD_RELEASE_MIGRATION_ID,
  PROJECT_CONTINUOUS_DIALOGUE_MIGRATION_ID,
  PROJECT_WORKFLOW_CATALOG_MIGRATION_ID,
  PROJECT_STORYBOARD_ANIMATIC_OCCURRENCE_TRANSITIONS_MIGRATION_ID,
  PROJECT_STORY_ARCHITECT_AGENT_MIGRATION_ID,
  PROJECT_DEEPSEEK_PROVIDER_MIGRATION_ID,
  PROJECT_STORY_DEVELOPMENT_WORKFLOW_MIGRATION_ID,
  PROJECT_WORLD_STORYLINE_STAGE_AGENT_MIGRATION_ID,
  PROJECT_PLOT_SCENE_STAGE_AGENT_MIGRATION_ID,
  PROJECT_STORY_FINALIZATION_MIGRATION_ID,
  PROJECT_CREATIVE_BRIEF_AGENT_MIGRATION_ID,
  PROJECT_CREATIVE_BRIEF_CONVERSATION_MIGRATION_ID,
  PROJECT_CREATIVE_BRIEF_RESEARCH_MIGRATION_ID,
  PROJECT_STORY_CORE_WORKBENCH_MIGRATION_ID,
  PROJECT_WORLD_WORKBENCH_MIGRATION_ID,
  PROJECT_CHARACTER_WORLD_DOSSIER_MIGRATION_ID,
  PROJECT_CAUSAL_STORYLINE_MIGRATION_ID,
  PROJECT_SETTINGS_MIGRATION_ID,
  PROJECT_SETTINGS_OWNERSHIP_MIGRATION_ID,
  WORKSPACE_CREATION_INTENTS_MIGRATION_ID,
  WORKSPACE_DELIVERY_CLASSIFICATION_MIGRATION_ID,
  WORKSPACE_DIRECTING_KNOWLEDGE_MIGRATION_ID,
  WORKSPACE_TEXT_MODEL_SETTINGS_MIGRATION_ID,
  hasAppliedMigration,
} from './migrations';
import {
  assertSafeDirectory,
  assertSafeRegularFile,
  ensureSafeDirectory,
  pathEntryExists,
  resolveWithinRoot,
} from './safe-workspace-filesystem';

interface BackupFileDescriptor {
  readonly file: string;
  readonly sha256: string;
  readonly size: number;
}

interface ArtifactInventoryEntry {
  readonly relativePath: string;
  readonly sha256: string;
  readonly size: number;
}

interface MigrationBackupManifest {
  readonly artifacts: readonly ArtifactInventoryEntry[];
  readonly beforeMigrationId: string;
  readonly createdAt: string;
  readonly database: BackupFileDescriptor;
  readonly format: 'narrativeos-migration-backup';
  readonly formatVersion: 1;
  readonly kind: 'project' | 'workspace';
  readonly projectId: string | null;
  readonly projectManifest: BackupFileDescriptor | null;
  readonly sourceDatabaseMigrations: readonly string[];
}

export async function backupWorkspaceDatabaseBeforeMigrations(
  database: Database.Database,
  databasePath: string,
  workspaceRoot: string,
): Promise<void> {
  if (!hasAppliedMigration(database, '0001_workspace_project_registry')) {
    return;
  }

  const beforeMigrationId = !hasAppliedMigration(database, WORKSPACE_CREATION_INTENTS_MIGRATION_ID)
    ? WORKSPACE_CREATION_INTENTS_MIGRATION_ID
    : !hasAppliedMigration(database, WORKSPACE_DELIVERY_CLASSIFICATION_MIGRATION_ID)
      ? WORKSPACE_DELIVERY_CLASSIFICATION_MIGRATION_ID
      : !hasAppliedMigration(database, WORKSPACE_DIRECTING_KNOWLEDGE_MIGRATION_ID)
        ? WORKSPACE_DIRECTING_KNOWLEDGE_MIGRATION_ID
        : !hasAppliedMigration(database, WORKSPACE_TEXT_MODEL_SETTINGS_MIGRATION_ID)
          ? WORKSPACE_TEXT_MODEL_SETTINGS_MIGRATION_ID
          : undefined;

  if (beforeMigrationId === undefined) return;

  await createMigrationBackup({
    artifactRoot: null,
    beforeMigrationId,
    database,
    databaseFileName: 'workspace.sqlite',
    databasePath,
    finalRelativePath: `backups/migrations/workspace/before-${beforeMigrationId}`,
    kind: 'workspace',
    projectId: null,
    projectManifestPath: null,
    workspaceRoot,
  });
}

export async function backupProjectDatabaseBeforeMigrations(
  database: Database.Database,
  databasePath: string,
  project: ProjectRecord,
  workspaceRoot: string,
): Promise<void> {
  if (!hasAppliedMigration(database, '0001_project_metadata')) {
    return;
  }

  const projectIsPresent = database
    .prepare('SELECT 1 AS present FROM project_metadata WHERE project_id = ?')
    .get(project.projectId);

  if (projectIsPresent === undefined) {
    return;
  }

  const beforeMigrationId = !hasAppliedMigration(database, PROJECT_SETTINGS_MIGRATION_ID)
    ? PROJECT_SETTINGS_MIGRATION_ID
    : !hasAppliedMigration(database, PROJECT_SETTINGS_OWNERSHIP_MIGRATION_ID)
      ? PROJECT_SETTINGS_OWNERSHIP_MIGRATION_ID
      : !hasAppliedMigration(database, PROJECT_ARTIFACT_STORE_MIGRATION_ID)
        ? PROJECT_ARTIFACT_STORE_MIGRATION_ID
        : !hasAppliedMigration(database, PROJECT_FORMAT_NEUTRAL_NARRATIVE_MIGRATION_ID)
          ? PROJECT_FORMAT_NEUTRAL_NARRATIVE_MIGRATION_ID
          : !hasAppliedMigration(database, PROJECT_CREATIVE_CLASSIFICATION_MIGRATION_ID)
            ? PROJECT_CREATIVE_CLASSIFICATION_MIGRATION_ID
            : !hasAppliedMigration(database, PROJECT_DELIVERY_CLASSIFICATION_MIGRATION_ID)
              ? PROJECT_DELIVERY_CLASSIFICATION_MIGRATION_ID
              : !hasAppliedMigration(database, PROJECT_NARRATIVE_ONTOLOGY_MIGRATION_ID)
                ? PROJECT_NARRATIVE_ONTOLOGY_MIGRATION_ID
                : !hasAppliedMigration(database, PROJECT_TEMPORAL_NARRATIVE_GRAPH_MIGRATION_ID)
                  ? PROJECT_TEMPORAL_NARRATIVE_GRAPH_MIGRATION_ID
                  : !hasAppliedMigration(database, PROJECT_EPISTEMIC_DISCLOSURE_MIGRATION_ID)
                    ? PROJECT_EPISTEMIC_DISCLOSURE_MIGRATION_ID
                    : !hasAppliedMigration(database, PROJECT_PLOT_CONTRACTS_MIGRATION_ID)
                      ? PROJECT_PLOT_CONTRACTS_MIGRATION_ID
                      : !hasAppliedMigration(database, PROJECT_STRUCTURED_SCRIPT_MIGRATION_ID)
                        ? PROJECT_STRUCTURED_SCRIPT_MIGRATION_ID
                        : !hasAppliedMigration(
                              database,
                              PROJECT_DELIVERY_SCRIPT_RELEASE_MIGRATION_ID,
                            )
                          ? PROJECT_DELIVERY_SCRIPT_RELEASE_MIGRATION_ID
                          : !hasAppliedMigration(
                                database,
                                PROJECT_VISUAL_CLASSIFICATION_MIGRATION_ID,
                              )
                            ? PROJECT_VISUAL_CLASSIFICATION_MIGRATION_ID
                            : !hasAppliedMigration(database, PROJECT_VISUAL_BIBLE_MIGRATION_ID)
                              ? PROJECT_VISUAL_BIBLE_MIGRATION_ID
                              : !hasAppliedMigration(
                                    database,
                                    PROJECT_DIRECTING_KNOWLEDGE_MIGRATION_ID,
                                  )
                                ? PROJECT_DIRECTING_KNOWLEDGE_MIGRATION_ID
                                : !hasAppliedMigration(
                                      database,
                                      PROJECT_DIRECTING_PLANS_MIGRATION_ID,
                                    )
                                  ? PROJECT_DIRECTING_PLANS_MIGRATION_ID
                                  : !hasAppliedMigration(
                                        database,
                                        PROJECT_SHOT_CONTRACTS_MIGRATION_ID,
                                      )
                                    ? PROJECT_SHOT_CONTRACTS_MIGRATION_ID
                                    : !hasAppliedMigration(
                                          database,
                                          PROJECT_STORYBOARD_PANELS_MIGRATION_ID,
                                        )
                                      ? PROJECT_STORYBOARD_PANELS_MIGRATION_ID
                                      : !hasAppliedMigration(
                                            database,
                                            PROJECT_STORYBOARD_RELEASE_MIGRATION_ID,
                                          )
                                        ? PROJECT_STORYBOARD_RELEASE_MIGRATION_ID
                                        : !hasAppliedMigration(
                                              database,
                                              PROJECT_CONTINUOUS_DIALOGUE_MIGRATION_ID,
                                            )
                                          ? PROJECT_CONTINUOUS_DIALOGUE_MIGRATION_ID
                                          : !hasAppliedMigration(
                                                database,
                                                PROJECT_WORKFLOW_CATALOG_MIGRATION_ID,
                                              )
                                            ? PROJECT_WORKFLOW_CATALOG_MIGRATION_ID
                                            : !hasAppliedMigration(
                                                  database,
                                                  PROJECT_STORYBOARD_ANIMATIC_OCCURRENCE_TRANSITIONS_MIGRATION_ID,
                                                )
                                              ? PROJECT_STORYBOARD_ANIMATIC_OCCURRENCE_TRANSITIONS_MIGRATION_ID
                                              : !hasAppliedMigration(
                                                    database,
                                                    PROJECT_STORY_ARCHITECT_AGENT_MIGRATION_ID,
                                                  )
                                                ? PROJECT_STORY_ARCHITECT_AGENT_MIGRATION_ID
                                                : !hasAppliedMigration(
                                                      database,
                                                      PROJECT_DEEPSEEK_PROVIDER_MIGRATION_ID,
                                                    )
                                                  ? PROJECT_DEEPSEEK_PROVIDER_MIGRATION_ID
                                                  : !hasAppliedMigration(
                                                        database,
                                                        PROJECT_STORY_DEVELOPMENT_WORKFLOW_MIGRATION_ID,
                                                      )
                                                    ? PROJECT_STORY_DEVELOPMENT_WORKFLOW_MIGRATION_ID
                                                    : !hasAppliedMigration(
                                                          database,
                                                          PROJECT_WORLD_STORYLINE_STAGE_AGENT_MIGRATION_ID,
                                                        )
                                                      ? PROJECT_WORLD_STORYLINE_STAGE_AGENT_MIGRATION_ID
                                                      : !hasAppliedMigration(
                                                            database,
                                                            PROJECT_PLOT_SCENE_STAGE_AGENT_MIGRATION_ID,
                                                          )
                                                        ? PROJECT_PLOT_SCENE_STAGE_AGENT_MIGRATION_ID
                                                        : !hasAppliedMigration(
                                                              database,
                                                              PROJECT_STORY_FINALIZATION_MIGRATION_ID,
                                                            )
                                                          ? PROJECT_STORY_FINALIZATION_MIGRATION_ID
                                                          : !hasAppliedMigration(
                                                                database,
                                                                PROJECT_CREATIVE_BRIEF_AGENT_MIGRATION_ID,
                                                              )
                                                            ? PROJECT_CREATIVE_BRIEF_AGENT_MIGRATION_ID
                                                            : !hasAppliedMigration(
                                                                  database,
                                                                  PROJECT_CREATIVE_BRIEF_CONVERSATION_MIGRATION_ID,
                                                                )
                                                              ? PROJECT_CREATIVE_BRIEF_CONVERSATION_MIGRATION_ID
                                                              : !hasAppliedMigration(
                                                                    database,
                                                                    PROJECT_CREATIVE_BRIEF_RESEARCH_MIGRATION_ID,
                                                                  )
                                                                ? PROJECT_CREATIVE_BRIEF_RESEARCH_MIGRATION_ID
                                                                : !hasAppliedMigration(
                                                                      database,
                                                                      PROJECT_STORY_CORE_WORKBENCH_MIGRATION_ID,
                                                                    )
                                                                  ? PROJECT_STORY_CORE_WORKBENCH_MIGRATION_ID
                                                                  : !hasAppliedMigration(
                                                                        database,
                                                                        PROJECT_WORLD_WORKBENCH_MIGRATION_ID,
                                                                      )
                                                                    ? PROJECT_WORLD_WORKBENCH_MIGRATION_ID
                                                                    : !hasAppliedMigration(
                                                                          database,
                                                                          PROJECT_CHARACTER_WORLD_DOSSIER_MIGRATION_ID,
                                                                        )
                                                                      ? PROJECT_CHARACTER_WORLD_DOSSIER_MIGRATION_ID
                                                                      : !hasAppliedMigration(
                                                                            database,
                                                                            PROJECT_CAUSAL_STORYLINE_MIGRATION_ID,
                                                                          )
                                                                        ? PROJECT_CAUSAL_STORYLINE_MIGRATION_ID
                                                                        : undefined;

  if (beforeMigrationId === undefined) {
    return;
  }

  const packagePath = path.dirname(databasePath);
  await createMigrationBackup({
    artifactRoot: path.join(packagePath, 'artifacts', 'objects', 'sha256'),
    beforeMigrationId,
    database,
    databaseFileName: 'project.sqlite',
    databasePath,
    finalRelativePath: `backups/migrations/projects/${project.projectId}/before-${beforeMigrationId}`,
    kind: 'project',
    projectId: project.projectId,
    projectManifestPath: path.join(packagePath, 'manifest.json'),
    workspaceRoot,
  });
}

async function createMigrationBackup(options: {
  readonly artifactRoot: string | null;
  readonly beforeMigrationId: string;
  readonly database: Database.Database;
  readonly databaseFileName: 'project.sqlite' | 'workspace.sqlite';
  readonly databasePath: string;
  readonly finalRelativePath: string;
  readonly kind: 'project' | 'workspace';
  readonly projectId: string | null;
  readonly projectManifestPath: string | null;
  readonly workspaceRoot: string;
}): Promise<void> {
  await assertSafeRegularFile(options.workspaceRoot, options.databasePath);
  const finalPath = resolveWithinRoot(options.workspaceRoot, options.finalRelativePath);

  if (await pathEntryExists(finalPath)) {
    await validateExistingBackup(finalPath, options);
    return;
  }

  const stagingRelativePath = `backups/migrations/.staging/${options.kind}-${
    options.projectId ?? 'default'
  }-${randomUUID()}`;
  const stagingPath = await ensureSafeDirectory(options.workspaceRoot, stagingRelativePath);

  try {
    const backupDatabasePath = path.join(stagingPath, options.databaseFileName);
    await assertSafeRegularFile(options.workspaceRoot, backupDatabasePath, {
      allowMissing: true,
    });
    await options.database.backup(backupDatabasePath);
    await assertSafeRegularFile(options.workspaceRoot, backupDatabasePath);

    let projectManifest: BackupFileDescriptor | null = null;

    if (options.projectManifestPath !== null) {
      await assertSafeRegularFile(options.workspaceRoot, options.projectManifestPath);
      const backupManifestPath = path.join(stagingPath, 'manifest.json');
      await assertSafeRegularFile(options.workspaceRoot, backupManifestPath, {
        allowMissing: true,
      });
      await copyFile(options.projectManifestPath, backupManifestPath);
      projectManifest = await describeFile(backupManifestPath, 'manifest.json');
    }

    const artifacts =
      options.artifactRoot === null
        ? []
        : await collectArtifactInventory(
            options.artifactRoot,
            options.artifactRoot,
            options.workspaceRoot,
          );
    const manifest: MigrationBackupManifest = {
      artifacts,
      beforeMigrationId: options.beforeMigrationId,
      createdAt: new Date().toISOString(),
      database: await describeFile(backupDatabasePath, options.databaseFileName),
      format: 'narrativeos-migration-backup',
      formatVersion: 1,
      kind: options.kind,
      projectId: options.projectId,
      projectManifest,
      sourceDatabaseMigrations: readAppliedMigrationIds(options.database),
    };
    const backupManifestPath = path.join(stagingPath, 'backup-manifest.json');
    await assertSafeRegularFile(options.workspaceRoot, backupManifestPath, {
      allowMissing: true,
    });
    await writeFile(backupManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
    });
    await assertSafeRegularFile(options.workspaceRoot, backupManifestPath);
    await ensureSafeDirectory(options.workspaceRoot, path.dirname(options.finalRelativePath));
    await rename(stagingPath, finalPath);
    await validateExistingBackup(finalPath, options);
  } finally {
    if (await pathEntryExists(stagingPath)) {
      await assertSafeDirectory(options.workspaceRoot, stagingPath);
      await rm(stagingPath, { recursive: true });
    }
  }
}

async function validateExistingBackup(
  backupPath: string,
  options: {
    readonly beforeMigrationId: string;
    readonly databaseFileName: 'project.sqlite' | 'workspace.sqlite';
    readonly kind: 'project' | 'workspace';
    readonly projectId: string | null;
    readonly projectManifestPath: string | null;
    readonly workspaceRoot: string;
  },
): Promise<void> {
  await assertSafeDirectory(options.workspaceRoot, backupPath);
  const backupManifestPath = path.join(backupPath, 'backup-manifest.json');
  const backupDatabasePath = path.join(backupPath, options.databaseFileName);
  await assertSafeRegularFile(options.workspaceRoot, backupManifestPath);
  await assertSafeRegularFile(options.workspaceRoot, backupDatabasePath);
  const manifest = parseBackupManifest(await readFile(backupManifestPath, 'utf8'));

  if (
    manifest.beforeMigrationId !== options.beforeMigrationId ||
    manifest.database.file !== options.databaseFileName ||
    manifest.kind !== options.kind ||
    manifest.projectId !== options.projectId
  ) {
    throw new Error('Migration backup manifest does not match the pending migration.');
  }

  await verifyFileDescriptor(backupDatabasePath, manifest.database);

  if (options.projectManifestPath === null) {
    if (manifest.projectManifest !== null || manifest.artifacts.length !== 0) {
      throw new Error('Workspace migration backup manifest is invalid.');
    }
    return;
  }

  if (manifest.projectManifest === null || manifest.projectManifest.file !== 'manifest.json') {
    throw new Error('Project migration backup manifest is incomplete.');
  }

  await verifyFileDescriptor(path.join(backupPath, 'manifest.json'), manifest.projectManifest);
}

function parseBackupManifest(text: string): MigrationBackupManifest {
  const value: unknown = JSON.parse(text);

  if (
    typeof value !== 'object' ||
    value === null ||
    !('format' in value) ||
    value.format !== 'narrativeos-migration-backup' ||
    !('formatVersion' in value) ||
    value.formatVersion !== 1 ||
    !('kind' in value) ||
    (value.kind !== 'project' && value.kind !== 'workspace') ||
    !('beforeMigrationId' in value) ||
    typeof value.beforeMigrationId !== 'string' ||
    !('createdAt' in value) ||
    typeof value.createdAt !== 'string' ||
    !('projectId' in value) ||
    (value.projectId !== null && typeof value.projectId !== 'string') ||
    !('database' in value) ||
    !isFileDescriptor(value.database) ||
    !('projectManifest' in value) ||
    (value.projectManifest !== null && !isFileDescriptor(value.projectManifest)) ||
    !('artifacts' in value) ||
    !Array.isArray(value.artifacts) ||
    !value.artifacts.every(isArtifactInventoryEntry) ||
    !('sourceDatabaseMigrations' in value) ||
    !Array.isArray(value.sourceDatabaseMigrations) ||
    !value.sourceDatabaseMigrations.every((entry) => typeof entry === 'string')
  ) {
    throw new Error('Migration backup manifest is invalid.');
  }

  return value as MigrationBackupManifest;
}

function isFileDescriptor(value: unknown): value is BackupFileDescriptor {
  return (
    typeof value === 'object' &&
    value !== null &&
    'file' in value &&
    typeof value.file === 'string' &&
    'sha256' in value &&
    typeof value.sha256 === 'string' &&
    /^[a-f0-9]{64}$/u.test(value.sha256) &&
    'size' in value &&
    typeof value.size === 'number' &&
    Number.isSafeInteger(value.size) &&
    value.size >= 0
  );
}

function isArtifactInventoryEntry(value: unknown): value is ArtifactInventoryEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    'relativePath' in value &&
    typeof value.relativePath === 'string' &&
    !path.isAbsolute(value.relativePath) &&
    !value.relativePath.includes('..') &&
    'sha256' in value &&
    typeof value.sha256 === 'string' &&
    /^[a-f0-9]{64}$/u.test(value.sha256) &&
    'size' in value &&
    typeof value.size === 'number' &&
    Number.isSafeInteger(value.size) &&
    value.size >= 0
  );
}

async function collectArtifactInventory(
  artifactRoot: string,
  directory: string,
  workspaceRoot: string,
): Promise<readonly ArtifactInventoryEntry[]> {
  await assertSafeDirectory(workspaceRoot, directory);
  const entries = await readdir(directory, { withFileTypes: true });
  const inventory: ArtifactInventoryEntry[] = [];

  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const entryPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      inventory.push(...(await collectArtifactInventory(artifactRoot, entryPath, workspaceRoot)));
      continue;
    }

    if (!entry.isFile()) {
      throw new Error('Artifact Store contains an invalid path type.');
    }

    await assertSafeRegularFile(workspaceRoot, entryPath);
    const descriptor = await describeFile(
      entryPath,
      path.relative(artifactRoot, entryPath).split(path.sep).join('/'),
    );
    inventory.push({
      relativePath: descriptor.file,
      sha256: descriptor.sha256,
      size: descriptor.size,
    });
  }

  return inventory;
}

async function describeFile(filePath: string, file: string): Promise<BackupFileDescriptor> {
  const fileStat = await stat(filePath);
  return {
    file,
    sha256: await hashFile(filePath),
    size: fileStat.size,
  };
}

async function verifyFileDescriptor(
  filePath: string,
  descriptor: BackupFileDescriptor,
): Promise<void> {
  const actual = await describeFile(filePath, descriptor.file);

  if (actual.sha256 !== descriptor.sha256 || actual.size !== descriptor.size) {
    throw new Error('Migration backup integrity check failed.');
  }
}

async function hashFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');

  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }

  return hash.digest('hex');
}

function readAppliedMigrationIds(database: Database.Database): readonly string[] {
  const rows = database
    .prepare('SELECT migration_id AS migrationId FROM schema_migrations ORDER BY migration_id')
    .all() as readonly { readonly migrationId: string }[];
  return rows.map((row) => row.migrationId);
}
