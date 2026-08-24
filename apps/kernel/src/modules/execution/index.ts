import { randomUUID } from 'node:crypto';

import type { Logger } from '@narrativeos/diagnostics';

import type { ArtifactService } from '../artifact';
import { WorkflowCatalogService } from './application/workflow-catalog-service';
import type { ProjectScopeResolver, WorkflowRuntimeInspector } from './application/ports';
import { WorkflowCatalogError } from './domain/workflow-catalog';
import { UnavailableWorkflowRuntimeInspector } from './infrastructure/unavailable-workflow-runtime-inspector';

export { WorkflowCatalogError };
export type { WorkflowRuntimeInspector } from './application/ports';
export type { WorkflowCatalogService } from './application/workflow-catalog-service';

export function createWorkflowCatalogService(options: {
  readonly artifacts: ArtifactService;
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
  readonly runtimeInspector?: WorkflowRuntimeInspector;
}): WorkflowCatalogService {
  const clock = { now: () => new Date().toISOString() };
  const idGenerator = { generate: randomUUID };
  return new WorkflowCatalogService({
    artifacts: options.artifacts,
    clock,
    idGenerator,
    logger: options.logger,
    projectScopes: options.projectScopes,
    runtimeInspector:
      options.runtimeInspector ?? new UnavailableWorkflowRuntimeInspector({ clock, idGenerator }),
  });
}
