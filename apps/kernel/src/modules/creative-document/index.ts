import { randomUUID } from 'node:crypto';

import { CreativeDocumentService } from './application/creative-document-service';
import type { ProjectScopeResolver } from './application/ports';
import { SqliteCreativeDocumentRepositoryFactory } from './infrastructure/sqlite-creative-document-repository';

export {
  CreativeDocumentService,
  type WriteCreativeDocumentInput,
} from './application/creative-document-service';
export {
  CREATIVE_DOCUMENT_TYPES,
  CreativeDocumentError,
  canonicalJson,
  episodeDocumentKey,
  normalizeJsonObject,
  type CreativeDocument,
  type CreativeDocumentDependency,
  type CreativeDocumentType,
  type CreativeDocumentVersion,
  type JsonObject,
  type JsonPrimitive,
  type JsonValue,
} from './domain/creative-document';

export function createCreativeDocumentService(options: {
  readonly projectScopes: ProjectScopeResolver;
}): CreativeDocumentService {
  return new CreativeDocumentService({
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    projectScopes: options.projectScopes,
    repositories: new SqliteCreativeDocumentRepositoryFactory(),
  });
}
