import type { CreativeSourceVersions } from '@narrativeos/contracts';
import type {
  CreativeDocument,
  CreativeDocumentAuthorType,
  CreativeDocumentCommittedEvent,
  CreativeDocumentDependency,
  CreativeDocumentType,
  CreativeDocumentVersion,
  JsonObject,
} from '../domain/creative-document';

export interface ProjectScope {
  readonly projectId: string;
  readonly projectRoot: string;
}

export interface ProjectScopeResolver {
  resolveProjectScope(projectId: string): Promise<ProjectScope>;
}

export interface CommitCreativeDocumentRecordInput {
  readonly batchDependencies: readonly {
    readonly inputIndex: number;
    readonly dependencyKind: string;
  }[];
  readonly authorType: CreativeDocumentAuthorType;
  readonly changeSet: JsonObject;
  readonly changeSummary: string;
  readonly content: JsonObject;
  readonly createdAt: string;
  readonly dependencies: readonly CreativeDocumentDependency[];
  readonly documentId: string;
  readonly documentKey: string;
  readonly documentType: CreativeDocumentType;
  readonly eventId: string;
  readonly expectedCurrentVersionId: string | null;
  readonly idempotencyKey: string;
  readonly inputHash: string;
  readonly modelId: string | null;
  readonly projectId: string;
  readonly providerId: string | null;
  readonly requestedDocumentId: string | null;
  readonly skillName: string | null;
  readonly skillVersion: string | null;
  readonly expectedSourceVersions?: CreativeSourceVersions | undefined;
  readonly requireCurrentDependencies?: boolean;
  readonly skipIfUnchanged?: boolean;
  readonly versionId: string;
}

export interface CommitCreativeDocumentResult {
  readonly document: CreativeDocument;
  readonly event: CreativeDocumentCommittedEvent | null;
  readonly replayed: boolean;
}

export interface CreativeDocumentRepository {
  close(): Promise<void>;
  commit(input: CommitCreativeDocumentRecordInput): Promise<CommitCreativeDocumentResult>;
  commitBatch(
    inputs: readonly CommitCreativeDocumentRecordInput[],
    command?: CreativeDocumentCommandReceiptKey,
  ): Promise<readonly CommitCreativeDocumentResult[]>;
  findCommand(
    command: CreativeDocumentCommandReceiptKey,
  ): Promise<readonly CommitCreativeDocumentResult[] | undefined>;
  findCurrentById(documentId: string): Promise<CreativeDocument | undefined>;
  findCurrentByKey(
    documentType: CreativeDocumentType,
    documentKey: string,
  ): Promise<CreativeDocument | undefined>;
  findVersion(versionId: string): Promise<CreativeDocumentVersion | undefined>;
  listCurrentByType(documentType: CreativeDocumentType): Promise<readonly CreativeDocument[]>;
  listVersions(documentId: string): Promise<readonly CreativeDocumentVersion[]>;
}

export interface CreativeDocumentCommandReceiptKey {
  readonly projectId: string;
  readonly operation: string;
  readonly idempotencyKey: string;
  readonly intentHash: string;
}

export interface CreativeDocumentRepositoryFactory {
  open(scope: ProjectScope): Promise<CreativeDocumentRepository>;
}

export interface Clock {
  now(): string;
}

export interface IdGenerator {
  generate(): string;
}
