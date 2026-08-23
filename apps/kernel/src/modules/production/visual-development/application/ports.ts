import type {
  ArtifactRecord,
  DeliveryBriefRelease,
  ScriptRelease,
  StructuredScriptCollection,
  VisualClassificationCollection,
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

export interface VisualClassificationReader {
  get(input: {
    readonly projectId: string;
    readonly visualClassificationVersionId: string | null;
  }): Promise<VisualClassificationCollection>;
}

export interface StructuredScriptReader {
  get(input: {
    readonly narrativeRealizationId: string | null;
    readonly projectId: string;
    readonly structuredScriptVersionId: string | null;
  }): Promise<StructuredScriptCollection>;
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

export interface ArtifactReader {
  listArtifacts(
    projectId: string,
    state: 'active' | 'all' | 'trashed',
    limit: number,
  ): Promise<readonly ArtifactRecord[]>;
  resolveActiveArtifactRef(projectId: string, artifactId: string): Promise<ArtifactRecord>;
}

export interface Clock {
  now(): string;
}

export interface IdGenerator {
  generate(): string;
}
