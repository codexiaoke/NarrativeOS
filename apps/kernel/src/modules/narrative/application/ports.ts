import type {
  CreativeVocabularyRelease,
  NarrativeClassificationSelection,
  NarrativeClassificationScopeSnapshot,
  NarrativeClassificationVersion,
  NarrativeOverview,
  NarrativeOntologySnapshot,
} from '@narrativeos/contracts';

import type {
  InitializeNarrativeIntent,
  NarrativeArtifactRef,
  NarrativeCommandReceipt,
  RegisterSourceDocumentIntent,
  RegisterTargetRealizationIntent,
} from '../domain/narrative';
import type {
  ClassificationChangeValue,
  ClassificationImpactValue,
} from '../domain/classification';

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
  findClassificationCommand(
    idempotencyKey: string,
  ): Promise<NarrativeClassificationCommandReceipt | undefined>;
  findCommand(idempotencyKey: string): Promise<NarrativeCommandReceipt | undefined>;
  getClassificationScopes(): Promise<readonly NarrativeClassificationScopeSnapshot[]>;
  getClassificationVersion(
    narrativeClassificationVersionId: string,
  ): Promise<NarrativeClassificationVersion | undefined>;
  getOverview(): Promise<NarrativeOverview | null>;
  getOntologySnapshot(): Promise<NarrativeOntologySnapshot>;
  getVocabularyRelease(): Promise<CreativeVocabularyRelease>;
  initialize(input: InitializeNarrativeWrite): Promise<NarrativeOverview>;
  registerSourceDocument(input: RegisterSourceDocumentWrite): Promise<NarrativeOverview>;
  registerTargetRealization(input: RegisterTargetRealizationWrite): Promise<NarrativeOverview>;
  setClassification(
    input: SetNarrativeClassificationWrite,
  ): Promise<NarrativeClassificationVersion>;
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
  readonly mainRealityFrameId: string;
  readonly narrativeProjectId: string;
  readonly ontologyAuditId: string;
  readonly ontologyBindingVersionId: string;
  readonly ontologyEventId: string;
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

export interface NarrativeClassificationCommandReceipt {
  readonly intentFingerprint: string;
  readonly resultClassificationVersionId: string;
}

export interface SetNarrativeClassificationWrite extends WriteMetadata {
  readonly canonScopeId: string;
  readonly changeSetId: string;
  readonly changes: readonly ClassificationChangeValue[];
  readonly expectedCurrentVersionId: string | null;
  readonly impactAssessmentId: string;
  readonly impacts: readonly ClassificationImpactValue[];
  readonly narrativeClassificationVersionId: string;
  readonly projectId: string;
  readonly reason: string;
  readonly selection: NarrativeClassificationSelection;
  readonly vocabularyReleaseId: string;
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
