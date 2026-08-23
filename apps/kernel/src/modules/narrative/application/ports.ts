import type { NarrativeOverview } from '@narrativeos/contracts';

import type {
  InitializeNarrativeIntent,
  NarrativeArtifactRef,
  NarrativeCommandReceipt,
  RegisterSourceDocumentIntent,
  RegisterTargetRealizationIntent,
} from '../domain/narrative';

export interface ProjectScope {
  readonly projectId: string;
  readonly projectRoot: string;
}

export interface ProjectScopeResolver {
  resolveProjectScope(projectId: string): Promise<ProjectScope>;
}

export interface ArtifactReferenceResolver {
  resolveActiveArtifactRef(
    projectId: string,
    artifactId: string,
  ): Promise<{
    readonly artifactId: string;
    readonly byteSize: number;
    readonly displayName: string;
    readonly mediaType: string;
    readonly sha256: string;
    readonly storeId: string;
  }>;
}

export interface NarrativeRepository {
  close(): Promise<void>;
  findCommand(idempotencyKey: string): Promise<NarrativeCommandReceipt | undefined>;
  getOverview(): Promise<NarrativeOverview | null>;
  initialize(input: InitializeNarrativeWrite): Promise<NarrativeOverview>;
  registerSourceDocument(input: RegisterSourceDocumentWrite): Promise<NarrativeOverview>;
  registerTargetRealization(input: RegisterTargetRealizationWrite): Promise<NarrativeOverview>;
}

export interface NarrativeRepositoryFactory {
  open(scope: ProjectScope): Promise<NarrativeRepository>;
}

interface WriteMetadata {
  readonly auditId: string;
  readonly createdAt: string;
  readonly eventId: string;
  readonly idempotencyKey: string;
  readonly intentFingerprint: string;
}

export interface InitializeNarrativeWrite extends InitializeNarrativeIntent, WriteMetadata {
  readonly mainBranchId: string;
  readonly narrativeProjectId: string;
  readonly storyBaselineId: string;
  readonly storyDesignVersionId: string;
  readonly targetCanonScopeId: string;
}

export interface RegisterSourceDocumentWrite extends RegisterSourceDocumentIntent, WriteMetadata {
  readonly artifact: NarrativeArtifactRef;
  readonly canonScopeId: string;
  readonly sourceDocumentVersionId: string;
  readonly sourceWorkId: string;
}

export interface RegisterTargetRealizationWrite
  extends RegisterTargetRealizationIntent, WriteMetadata {
  readonly artifact: NarrativeArtifactRef;
  readonly narrativeRealizationId: string;
  readonly narrativeRealizationVersionId: string;
}

export interface Clock {
  now(): string;
}

export interface IdGenerator {
  generate(): string;
}

export interface NarrativeLogger {
  info(event: string, context?: Readonly<Record<string, unknown>>): void;
}
