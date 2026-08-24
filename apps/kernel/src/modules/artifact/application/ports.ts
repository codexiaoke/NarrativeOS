import type {
  ArtifactImportOperation,
  ArtifactListState,
  ArtifactMediaType,
  ArtifactRecord,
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
  finalize(projectRoot: string, operation: ArtifactImportOperation): Promise<void>;
  ingest(
    projectRoot: string,
    operation: ArtifactImportOperation,
    grant: TrustedFileGrant,
  ): Promise<IngestedArtifactObject>;
  reconcile(
    projectRoot: string,
    operation: ArtifactImportOperation,
  ): Promise<IngestedArtifactObject | undefined>;
  readVerifiedText(
    projectRoot: string,
    artifact: ArtifactRecord,
    maximumByteSize: number,
  ): Promise<string>;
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
  completeImport(input: CompleteArtifactImportInput): Promise<ArtifactRecord>;
  failImport(operationId: string, failureCode: string, occurredAt: string): Promise<void>;
  findArtifact(artifactId: string): Promise<ArtifactRecord | undefined>;
  list(limit: number, state: ArtifactListState): Promise<readonly ArtifactRecord[]>;
  listImportsForMaintenance(): Promise<readonly ArtifactImportOperation[]>;
  markImportProcessing(operationId: string, occurredAt: string): Promise<void>;
  mutate(input: MutateArtifactInput): Promise<ArtifactRecord>;
  reserveImport(input: ReserveArtifactImportInput): Promise<ArtifactImportOperation>;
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
