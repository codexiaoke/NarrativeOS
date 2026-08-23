import { randomUUID } from 'node:crypto';

import type { Logger } from '@narrativeos/diagnostics';

import { ArtifactService } from './application/artifact-service';
import type { ProjectScopeResolver } from './application/ports';
import { FilesystemArtifactObjectStore } from './infrastructure/artifact-object-store';
import { SqliteArtifactRepositoryFactory } from './infrastructure/sqlite-artifact-repository';

export {
  ArtifactError,
  type ArtifactMediaType,
  type PublicArtifactRecord,
} from './domain/artifact';
export type { ArtifactService } from './application/artifact-service';

export async function createArtifactService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): Promise<ArtifactService> {
  const service = new ArtifactService({
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    objectStore: new FilesystemArtifactObjectStore(),
    projectScopes: options.projectScopes,
    repositories: new SqliteArtifactRepositoryFactory(),
  });
  await service.reconcileProjects();
  return service;
}
