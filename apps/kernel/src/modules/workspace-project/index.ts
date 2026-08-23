import { randomUUID } from 'node:crypto';
import path from 'node:path';

import type { WorkspaceProjectLogger } from './application/ports';
import { WorkspaceProjectService } from './application/project-service';
import { DeliveryBriefService } from './application/delivery-brief-service';
import { DirectingKnowledgeBindingService } from './application/directing-knowledge-binding-service';
import type { DirectingKnowledgeLibraryService } from '../library';
import { FilesystemProjectPackageStore } from './infrastructure/filesystem-project-package-store';
import {
  assertSafeRegularFile,
  ensureSafeDirectory,
  prepareWorkspaceRoot,
} from './infrastructure/safe-workspace-filesystem';
import { SqliteWorkspaceRepository } from './infrastructure/sqlite-workspace-repository';

export { WorkspaceProjectError, type ProjectDetails, type ProjectSummary } from './domain/project';

export async function createWorkspaceProjectService(options: {
  readonly logger: WorkspaceProjectLogger;
  readonly workspaceRoot: string;
}): Promise<WorkspaceProjectService> {
  const workspaceRoot = await prepareWorkspaceRoot(options.workspaceRoot);
  await ensureSafeDirectory(workspaceRoot, 'projects/.staging');
  const now = new Date().toISOString();
  const workspaceDatabasePath = path.join(workspaceRoot, 'workspace.sqlite');
  await assertSafeRegularFile(workspaceRoot, workspaceDatabasePath, { allowMissing: true });
  const repository = await SqliteWorkspaceRepository.open(workspaceDatabasePath, {
    createdAt: now,
    workspaceId: randomUUID(),
  });

  try {
    await assertSafeRegularFile(workspaceRoot, workspaceDatabasePath);
  } catch (error) {
    await repository.close();
    throw error;
  }

  const service = new WorkspaceProjectService({
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    packageStore: new FilesystemProjectPackageStore(workspaceRoot),
    repository,
  });
  await service.reconcileCreatingProjects();
  await service.prepareActiveProjects();
  return service;
}

export function createDeliveryBriefService(options: {
  readonly logger: WorkspaceProjectLogger;
  readonly projectScopes: WorkspaceProjectService;
}): DeliveryBriefService {
  return new DeliveryBriefService(options);
}

export function createDirectingKnowledgeBindingService(options: {
  readonly library: DirectingKnowledgeLibraryService;
  readonly logger: WorkspaceProjectLogger;
  readonly projectScopes: WorkspaceProjectService;
}): DirectingKnowledgeBindingService {
  return new DirectingKnowledgeBindingService({
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    library: options.library,
    logger: options.logger,
    projectScopes: options.projectScopes,
  });
}

export { DeliveryBriefService } from './application/delivery-brief-service';
export type { DirectingKnowledgeBindingService } from './application/directing-knowledge-binding-service';
