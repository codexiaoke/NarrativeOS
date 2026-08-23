import { randomUUID } from 'node:crypto';

import type { Logger } from '@narrativeos/diagnostics';

import type { ScriptReleaseService } from '../narrative';
import type { DeliveryBriefService } from '../workspace-project';
import type { ProjectScopeResolver } from './visual-development/application/ports';
import { VisualClassificationService } from './visual-development/application/visual-classification-service';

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
