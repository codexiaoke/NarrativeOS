import type {
  ArtifactGeneratedOperation,
  ArtifactImportOperation,
  ArtifactListState,
  ArtifactMediaType,
  ArtifactRecord,
  GeneratedArtifactMediaType,
  TrustedFileGrant,
} from '../domain/artifact';

export interface ProjectScope {
  readonly projectId: string;
  readonly projectRoot: string;
}

export interface ProjectScopeResolver {
  listProjectScopesForMaintenance(): Promise<readonly ProjectScope[]>;
  resolveProjectScope(projectId: string): Promise<ProjectScope>;
}

export interface IngestedArtifactObject {
  readonly byteSize: number;
  readonly mediaType: ArtifactMediaType;
  readonly relativePath: string;
  readonly sha256: string;
}

export interface ArtifactObjectStore {
  finalize(
    projectRoot: string,
    operation: ArtifactGeneratedOperation | ArtifactImportOperation,
  ): Promise<void>;
  ingestGenerated(
    projectRoot: string,
    operation: ArtifactGeneratedOperation,
    bytes: Uint8Array,
  ): Promise<IngestedArtifactObject>;
  ingest(
    projectRoot: string,
    operation: ArtifactImportOperation,
    grant: TrustedFileGrant,
  ): Promise<IngestedArtifactObject>;
  reconcile(
    projectRoot: string,
    operation: ArtifactImportOperation,
  ): Promise<IngestedArtifactObject | undefined>;
  reconcileGenerated(
    projectRoot: string,
    operation: ArtifactGeneratedOperation,
  ): Promise<IngestedArtifactObject | undefined>;
  readVerifiedText(
    projectRoot: string,
    artifact: ArtifactRecord,
    maximumByteSize: number,
  ): Promise<string>;
  readVerifiedBytes(
    projectRoot: string,
    artifact: ArtifactRecord,
    maximumByteSize: number,
  ): Promise<Uint8Array>;
}

export interface ReserveArtifactImportInput {
  readonly createdAt: string;
  readonly displayName: string;
  readonly expectedByteSize: number;
  readonly expectedModifiedAtMilliseconds: number;
  readonly grantId: string;
  readonly idempotencyKey: string;
  readonly intentFingerprint: string;
  readonly operationId: string;
  readonly projectId: string;
  readonly stagingFileName: string;
}

export interface CompleteArtifactImportInput extends IngestedArtifactObject {
  readonly artifactId: string;
  readonly auditId: string;
  readonly eventId: string;
  readonly occurredAt: string;
  readonly operationId: string;
  readonly projectId: string;
  readonly storeId: string;
}

export interface ReserveGeneratedArtifactInput {
  readonly createdAt: string;
  readonly displayName: string;
  readonly expectedByteSize: number;
  readonly expectedMediaType: GeneratedArtifactMediaType;
  readonly expectedSha256: string;
  readonly idempotencyKey: string;
  readonly intentFingerprint: string;
  readonly modelId: string;
  readonly operationId: string;
  readonly projectId: string;
  readonly promptHash: string;
  readonly providerId: string;
  readonly sourceKind: 'media_generation';
  readonly sourceRef: string;
  readonly stagingFileName: string;
}

export interface MutateArtifactInput {
  readonly artifactId: string;
  readonly auditId: string;
  readonly eventId: string;
  readonly idempotencyKey: string;
  readonly occurredAt: string;
  readonly operation: 'restore' | 'trash';
  readonly projectId: string;
}

export interface ArtifactRepository {
  close(): Promise<void>;
  completeGenerated(input: CompleteArtifactImportInput): Promise<ArtifactRecord>;
  completeImport(input: CompleteArtifactImportInput): Promise<ArtifactRecord>;
  failGenerated(operationId: string, failureCode: string, occurredAt: string): Promise<void>;
  failImport(operationId: string, failureCode: string, occurredAt: string): Promise<void>;
  findArtifact(artifactId: string): Promise<ArtifactRecord | undefined>;
  list(limit: number, state: ArtifactListState): Promise<readonly ArtifactRecord[]>;
  listGeneratedForMaintenance(): Promise<readonly ArtifactGeneratedOperation[]>;
  listImportsForMaintenance(): Promise<readonly ArtifactImportOperation[]>;
  markGeneratedProcessing(operationId: string, occurredAt: string): Promise<void>;
  markImportProcessing(operationId: string, occurredAt: string): Promise<void>;
  mutate(input: MutateArtifactInput): Promise<ArtifactRecord>;
  reserveImport(input: ReserveArtifactImportInput): Promise<ArtifactImportOperation>;
  reserveGenerated(input: ReserveGeneratedArtifactInput): Promise<ArtifactGeneratedOperation>;
}

export interface ArtifactRepositoryFactory {
  open(scope: ProjectScope): Promise<ArtifactRepository>;
}

export interface Clock {
  now(): string;
}

export interface IdGenerator {
  generate(): string;
}

export interface ArtifactLogger {
  error(event: string, context?: Readonly<Record<string, unknown>>): void;
  info(event: string, context?: Readonly<Record<string, unknown>>): void;
}
