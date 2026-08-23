import { randomUUID } from 'node:crypto';

import type { Logger } from '@narrativeos/diagnostics';

import type { ArtifactService } from '../artifact';
import type { ProjectScopeResolver } from './application/ports';
import { NarrativeCognitionService } from './application/narrative-cognition-service';
import { NarrativeService } from './application/narrative-service';
import { TemporalNarrativeGraphService } from './application/temporal-graph-service';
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

export function createTemporalNarrativeGraphService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): TemporalNarrativeGraphService {
  return new TemporalNarrativeGraphService(options);
}

export function createNarrativeCognitionService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): NarrativeCognitionService {
  return new NarrativeCognitionService(options);
}

export type {
  NarrativeClassificationSnapshotData,
  NarrativeService,
} from './application/narrative-service';
export type { TemporalNarrativeGraphService } from './application/temporal-graph-service';
export type { NarrativeCognitionService } from './application/narrative-cognition-service';
