import type {
  ProjectSettings,
  ProjectUpdateSettingsRequest,
  ProjectUpdateSettingsResult,
} from '@narrativeos/contracts';
import type {
  ProjectCreativeBrief,
  ProjectCreativeBriefVersion,
  ProjectSetCreativeBriefRequest,
} from '@narrativeos/contracts';
import type {
  DeliveryClassificationSelection,
  ProjectCreationSource,
  ProjectPackageSnapshot,
  ProjectRecord,
} from '../domain/project';
import type { TextModelConfiguration, TextModelSettings } from '../domain/text-model-settings';

export interface Clock {
  now(): string;
}

export interface IdGenerator {
  generate(): string;
}

export interface ProjectPackageStore {
  getSettings(project: ProjectRecord): Promise<ProjectSettings>;
  updateSettings(
    project: ProjectRecord,
    input: ProjectUpdateSettingsRequest['payload'],
    now: string,
  ): Promise<ProjectUpdateSettingsResult>;
  setCreativeBrief(
    project: ProjectRecord,
    input: ProjectSetCreativeBriefRequest['payload'],
    updatedAt: string,
  ): Promise<ProjectCreativeBriefVersion>;
  ensurePackage(project: ProjectRecord): Promise<void>;
  preparePackage(project: ProjectRecord): Promise<void>;
  readPackage(project: ProjectRecord): Promise<ProjectPackageSnapshot>;
  resolvePackageRoot(project: ProjectRecord): Promise<string>;
}

export interface ProjectScope {
  readonly projectId: string;
  readonly projectRoot: string;
}

export interface ReserveProjectInput {
  readonly creativeBrief?: ProjectCreativeBrief | undefined;
  readonly createdAt: string;
  readonly creationSource: ProjectCreationSource;
  readonly deliveryClassification: DeliveryClassificationSelection;
  readonly deliveryClassificationVersionId: string;
  readonly idempotencyKey: string;
  readonly intentFingerprint: string;
  readonly name: string;
  readonly projectId: string;
  readonly relativePath: string;
}

export interface WorkspaceRepository {
  close(): Promise<void>;
  findActiveById(projectId: string): Promise<ProjectRecord | undefined>;
  getTextModelSettings(): Promise<TextModelSettings>;
  listActive(limit: number): Promise<readonly ProjectRecord[]>;
  listActiveForMaintenance(): Promise<readonly ProjectRecord[]>;
  listCreating(): Promise<readonly ProjectRecord[]>;
  markActive(projectId: string, occurredAt: string): Promise<ProjectRecord>;
  markCreating(projectId: string, occurredAt: string): Promise<ProjectRecord>;
  markFailed(projectId: string, failureCode: string, occurredAt: string): Promise<void>;
  reserveProject(input: ReserveProjectInput): Promise<ProjectRecord>;
  setTextModelSettings(input: {
    readonly configuration: TextModelConfiguration;
    readonly expectedRevision: number;
    readonly idempotencyKey: string;
    readonly updatedAt: string;
  }): Promise<TextModelSettings>;
}

export interface WorkspaceProjectLogger {
  error(event: string, context?: Readonly<Record<string, unknown>>): void;
  info(event: string, context?: Readonly<Record<string, unknown>>): void;
}
