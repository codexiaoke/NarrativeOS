import { randomUUID } from 'node:crypto';
import { mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';

import type { WorkspaceProjectLogger } from './application/ports';
import { WorkspaceProjectService } from './application/project-service';
import { FilesystemProjectPackageStore } from './infrastructure/filesystem-project-package-store';
import { SqliteWorkspaceRepository } from './infrastructure/sqlite-workspace-repository';

export { WorkspaceProjectError, type ProjectSummary } from './domain/project';

export async function createWorkspaceProjectService(options: {
  readonly logger: WorkspaceProjectLogger;
  readonly workspaceRoot: string;
}): Promise<WorkspaceProjectService> {
  const requestedWorkspaceRoot = path.resolve(options.workspaceRoot);
  await mkdir(requestedWorkspaceRoot, { recursive: true });
  const workspaceRoot = await realpath(requestedWorkspaceRoot);
  await mkdir(path.join(workspaceRoot, 'projects', '.staging'), { recursive: true });
  const now = new Date().toISOString();
  const repository = await SqliteWorkspaceRepository.open(
    path.join(workspaceRoot, 'workspace.sqlite'),
    { createdAt: now, workspaceId: randomUUID() },
  );
  const service = new WorkspaceProjectService({
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    packageStore: new FilesystemProjectPackageStore(workspaceRoot),
    repository,
  });
  await service.reconcileCreatingProjects();
  return service;
}
