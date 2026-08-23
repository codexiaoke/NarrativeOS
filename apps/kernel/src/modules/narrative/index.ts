import { randomUUID } from 'node:crypto';

import type { Logger } from '@narrativeos/diagnostics';

import type { ArtifactService } from '../artifact';
import type { ProjectScopeResolver } from './application/ports';
import { NarrativeService } from './application/narrative-service';
import { SqliteNarrativeRepositoryFactory } from './infrastructure/sqlite-narrative-repository';

export { NarrativeError } from './domain/narrative';

export function createNarrativeService(options: {
  readonly artifacts: ArtifactService;
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): NarrativeService {
  return new NarrativeService({
    artifacts: options.artifacts,
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    projectScopes: options.projectScopes,
    repositories: new SqliteNarrativeRepositoryFactory(),
  });
}

export type {
  NarrativeClassificationSnapshotData,
  NarrativeService,
} from './application/narrative-service';
