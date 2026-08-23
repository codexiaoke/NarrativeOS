import { randomUUID } from 'node:crypto';

import type { Logger } from '@narrativeos/diagnostics';

import type { ScriptReleaseService } from '../narrative';
import type { StructuredScriptService, TemporalNarrativeGraphService } from '../narrative';
import type { ArtifactService } from '../artifact';
import type { DeliveryBriefService } from '../workspace-project';
import type { ProjectScopeResolver } from './visual-development/application/ports';
import { VisualClassificationService } from './visual-development/application/visual-classification-service';
import { VisualBibleService } from './visual-development/application/visual-bible-service';

export { ProductionVisualError } from './visual-development/domain/visual-classification';

export function createVisualClassificationService(options: {
  readonly deliveryBriefs: DeliveryBriefService;
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
  readonly scriptReleases: ScriptReleaseService;
}): VisualClassificationService {
  return new VisualClassificationService({
    clock: { now: () => new Date().toISOString() },
    deliveryBriefs: options.deliveryBriefs,
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    projectScopes: options.projectScopes,
    scriptReleases: options.scriptReleases,
  });
}

export type { VisualClassificationService } from './visual-development/application/visual-classification-service';

export function createVisualBibleService(options: {
  readonly artifacts: ArtifactService;
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
  readonly scriptReleases: ScriptReleaseService;
  readonly structuredScripts: StructuredScriptService;
  readonly visualClassifications: VisualClassificationService;
  readonly worldState: TemporalNarrativeGraphService;
}): VisualBibleService {
  return new VisualBibleService({
    artifacts: options.artifacts,
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    projectScopes: options.projectScopes,
    scriptReleases: options.scriptReleases,
    structuredScripts: options.structuredScripts,
    visualClassifications: options.visualClassifications,
    worldState: options.worldState,
  });
}

export type { VisualBibleService } from './visual-development/application/visual-bible-service';
