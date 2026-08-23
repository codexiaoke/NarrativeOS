import type { Logger } from '@narrativeos/diagnostics';

import {
  DirectingKnowledgeLibraryService,
  DirectingRuleEvaluationService,
  type DirectingKnowledgeBindingReader,
} from './directing-knowledge/application/directing-knowledge-service';
import { SqliteDirectingKnowledgeLibraryRepository } from './directing-knowledge/infrastructure/sqlite-directing-knowledge-library-repository';

export { DirectingKnowledgeError } from './directing-knowledge/domain/directing-knowledge';

export function createDirectingKnowledgeLibraryService(options: {
  readonly logger: Logger;
  readonly workspaceRoot: string;
}): DirectingKnowledgeLibraryService {
  return new DirectingKnowledgeLibraryService({
    logger: options.logger,
    repository: SqliteDirectingKnowledgeLibraryRepository.open(options.workspaceRoot),
  });
}

export function createDirectingRuleEvaluationService(options: {
  readonly bindings: DirectingKnowledgeBindingReader;
  readonly library: DirectingKnowledgeLibraryService;
  readonly logger: Logger;
}): DirectingRuleEvaluationService {
  return new DirectingRuleEvaluationService({
    bindings: options.bindings,
    clock: { now: () => new Date().toISOString() },
    library: options.library,
    logger: options.logger,
  });
}

export type {
  DirectingKnowledgeLibraryService,
  DirectingRuleEvaluationService,
} from './directing-knowledge/application/directing-knowledge-service';
