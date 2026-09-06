import { randomUUID } from 'node:crypto';

import type { ProjectDetails } from '@narrativeos/contracts';

import { CreativeDocumentService } from './application/creative-document-service';
import type { CreativeDocumentCommittedEvent } from './domain/creative-document';
import type { ProjectScopeResolver } from './application/ports';
import { CharacterDocumentService } from './application/character-document-service';
import { CharacterVisualDocumentService } from './application/character-visual-document-service';
import { ProductionDesignDocumentService } from './application/production-design-document-service';
import type { PromptAssetService } from '../prompt-asset';
import type { StoryKnowledgeService } from '../story-knowledge';
import { StoryDocumentService } from './application/story-document-service';
import { StorylineDocumentService } from './application/storyline-document-service';
import { ScreenplayDocumentService } from './application/screenplay-document-service';
import { SqliteCreativeDocumentRepositoryFactory } from './infrastructure/sqlite-creative-document-repository';

export {
  CreativeDocumentService,
  type WriteCreativeDocumentInput,
} from './application/creative-document-service';
export { StoryDocumentService } from './application/story-document-service';
export { CharacterDocumentService } from './application/character-document-service';
export { CharacterVisualDocumentService } from './application/character-visual-document-service';
export { ProductionDesignDocumentService } from './application/production-design-document-service';
export { StorylineDocumentService } from './application/storyline-document-service';
export { ScreenplayDocumentService } from './application/screenplay-document-service';
export {
  CREATIVE_DOCUMENT_TYPES,
  CreativeDocumentError,
  canonicalJson,
  episodeDocumentKey,
  normalizeJsonObject,
  type CreativeDocument,
  type CreativeDocumentCommit,
  type CreativeDocumentCommittedEvent,
  type CreativeDocumentDependency,
  type CreativeDocumentType,
  type CreativeDocumentVersion,
  type JsonObject,
  type JsonPrimitive,
  type JsonValue,
} from './domain/creative-document';

export function createCreativeDocumentService(options: {
  readonly projectScopes: ProjectScopeResolver;
  readonly onCommitted?: ((events: readonly CreativeDocumentCommittedEvent[]) => void) | undefined;
}): CreativeDocumentService {
  return new CreativeDocumentService({
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    projectScopes: options.projectScopes,
    repositories: new SqliteCreativeDocumentRepositoryFactory(),
    onCommitted: options.onCommitted,
  });
}

export function createStoryDocumentService(options: {
  readonly documents: CreativeDocumentService;
  readonly projects: ProjectScopeResolver & {
    openProject(projectId: string): Promise<ProjectDetails>;
  };
}): StoryDocumentService {
  return new StoryDocumentService(options.documents, options.projects);
}

export function createCharacterDocumentService(options: {
  readonly documents: CreativeDocumentService;
  readonly projects: ProjectScopeResolver & {
    openProject(projectId: string): Promise<ProjectDetails>;
  };
}): CharacterDocumentService {
  return new CharacterDocumentService(options.documents, options.projects);
}

export function createCharacterVisualDocumentService(options: {
  readonly documents: CreativeDocumentService;
  readonly prompts: PromptAssetService;
}): CharacterVisualDocumentService {
  return new CharacterVisualDocumentService(options.documents, options.prompts);
}

export function createProductionDesignDocumentService(options: {
  readonly documents: CreativeDocumentService;
}): ProductionDesignDocumentService {
  return new ProductionDesignDocumentService(options.documents);
}

export function createStorylineDocumentService(options: {
  readonly documents: CreativeDocumentService;
  readonly projects: ProjectScopeResolver & {
    openProject(projectId: string): Promise<ProjectDetails>;
  };
}): StorylineDocumentService {
  return new StorylineDocumentService(options.documents, options.projects);
}

export function createScreenplayDocumentService(options: {
  readonly documents: CreativeDocumentService;
  readonly knowledge?: StoryKnowledgeService;
  readonly projects: ProjectScopeResolver & {
    openProject(projectId: string): Promise<ProjectDetails>;
  };
}): ScreenplayDocumentService {
  return new ScreenplayDocumentService(options.documents, options.projects, options.knowledge);
}
