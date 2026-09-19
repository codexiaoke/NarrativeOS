import type {
  DirectingKnowledgeBindingVersion,
  DirectingKnowledgeCatalog,
  DirectingRuleEvaluationResult,
  LibraryEvaluateDirectingRulesRequest,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import { evaluateDirectingRules, DirectingKnowledgeError } from '../domain/directing-knowledge';
import type { SqliteDirectingKnowledgeLibraryRepository } from '../infrastructure/sqlite-directing-knowledge-library-repository';

export interface DirectingKnowledgeBindingReader {
  get(input: { readonly bindingVersionId: string | null; readonly projectId: string }): Promise<{
    readonly currentBindingVersionId: string | null;
    readonly items: readonly DirectingKnowledgeBindingVersion[];
  }>;
}

export class DirectingKnowledgeLibraryService {
  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly repository: SqliteDirectingKnowledgeLibraryRepository;
    },
  ) {}

  public getCatalog(releaseId?: string): DirectingKnowledgeCatalog {
    return this.options.repository.getCatalog(releaseId);
  }

  public getRulePack(releaseId: string) {
    const release = this.getCatalog().rulePackReleases.find((item) => item.releaseId === releaseId);
    if (release === undefined) {
      throw new DirectingKnowledgeError('NOT_FOUND', 'Directing RulePack Release was not found.');
    }
    return release;
  }

  public requireVocabularyRelease(releaseId: string): void {
    if (this.getCatalog(releaseId).vocabularyRelease.vocabularyReleaseId !== releaseId) {
      throw new DirectingKnowledgeError('NOT_FOUND', 'Cinematic Vocabulary Release was not found.');
    }
  }

  public close(): Promise<void> {
    return this.options.repository.close();
  }
}

export class DirectingRuleEvaluationService {
  public constructor(
    private readonly options: {
      readonly bindings: DirectingKnowledgeBindingReader;
      readonly clock: { now(): string };
      readonly library: DirectingKnowledgeLibraryService;
      readonly logger: Logger;
    },
  ) {}

  public async evaluate(
    input: LibraryEvaluateDirectingRulesRequest['payload'],
  ): Promise<DirectingRuleEvaluationResult> {
    const bindingCollection = await this.options.bindings.get({
      bindingVersionId: input.bindingVersionId,
      projectId: input.projectId,
    });
    const binding = bindingCollection.items[0];
    if (binding === undefined || binding.bindingVersionId !== input.bindingVersionId) {
      throw new DirectingKnowledgeError('NOT_FOUND', 'Directing Knowledge Binding was not found.');
    }
    const catalog = this.options.library.getCatalog(binding.cinematicVocabularyReleaseId);
    if (binding.cinematicVocabularyReleaseId !== catalog.vocabularyRelease.vocabularyReleaseId) {
      throw new DirectingKnowledgeError(
        'DEPENDENCY_ERROR',
        'Bound Cinematic Vocabulary Release is unavailable.',
      );
    }
    const release = this.options.library.getRulePack(binding.directingRulePackReleaseId);
    const result = evaluateDirectingRules({
      bindingVersionId: binding.bindingVersionId,
      evaluatedAt: this.options.clock.now(),
      facts: input.facts,
      fieldRegistry: catalog.fieldRegistry,
      projectId: input.projectId,
      release,
    });
    this.options.logger.info('library.directing-rules-evaluated', {
      bindingVersionId: binding.bindingVersionId,
      projectId: input.projectId,
      rulePackReleaseId: release.releaseId,
    });
    return result;
  }
}
