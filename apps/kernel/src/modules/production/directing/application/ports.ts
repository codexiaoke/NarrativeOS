import type {
  DeliveryBriefRelease,
  DirectingKnowledgeBindingCollection,
  DirectingKnowledgeCatalog,
  ScriptRelease,
  StructuredScriptCollection,
  VisualBibleWorkspace,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

export interface ProjectScope {
  readonly projectId: string;
  readonly projectRoot: string;
}

export interface ProjectScopeResolver {
  resolveProjectScope(projectId: string): Promise<ProjectScope>;
}

export interface DeliveryBriefReader {
  get(input: {
    readonly deliveryBriefReleaseId: string | null;
    readonly projectId: string;
  }): Promise<{
    readonly currentReleaseId: string | null;
    readonly items: readonly DeliveryBriefRelease[];
  }>;
}

export interface ScriptReleaseReader {
  get(input: { readonly projectId: string; readonly scriptReleaseId: string | null }): Promise<{
    readonly currentReleaseId: string | null;
    readonly items: readonly ScriptRelease[];
  }>;
}

export interface StructuredScriptReader {
  get(input: {
    readonly narrativeRealizationId: string | null;
    readonly projectId: string;
    readonly structuredScriptVersionId: string | null;
  }): Promise<StructuredScriptCollection>;
}

export interface VisualBibleReader {
  get(input: {
    readonly projectId: string;
    readonly visualBibleReleaseId: string | null;
    readonly visualBibleVersionId: string | null;
  }): Promise<VisualBibleWorkspace>;
}

export interface DirectingKnowledgeBindingReader {
  get(input: {
    readonly bindingVersionId: string | null;
    readonly projectId: string;
  }): Promise<DirectingKnowledgeBindingCollection>;
}

export interface DirectingKnowledgeCatalogReader {
  getCatalog(releaseId?: string): DirectingKnowledgeCatalog;
}

export interface WorldStateReader {
  getWorldState(input: {
    readonly branchId: string;
    readonly canonScopeId: string;
    readonly entityIds: readonly string[];
    readonly projectId: string;
    readonly realityFrameId: string;
    readonly reviewScope: 'accepted' | 'all';
    readonly storyBaselineId: string;
    readonly worldOrdinal: number;
  }): Promise<WorldStateSnapshot>;
}

export interface Clock {
  now(): string;
}

export interface IdGenerator {
  generate(): string;
}
