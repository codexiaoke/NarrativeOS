import type { ProjectRecord } from '../domain/project';

export interface Clock {
  now(): string;
}

export interface IdGenerator {
  generate(): string;
}

export interface ProjectPackageStore {
  ensurePackage(project: ProjectRecord): Promise<void>;
  validatePackage(project: ProjectRecord): Promise<void>;
}

export interface ReserveProjectInput {
  readonly createdAt: string;
  readonly idempotencyKey: string;
  readonly intentName: string;
  readonly name: string;
  readonly projectId: string;
  readonly relativePath: string;
}

export interface WorkspaceRepository {
  close(): Promise<void>;
  findActiveById(projectId: string): Promise<ProjectRecord | undefined>;
  listActive(limit: number): Promise<readonly ProjectRecord[]>;
  listCreating(): Promise<readonly ProjectRecord[]>;
  markActive(projectId: string, occurredAt: string): Promise<ProjectRecord>;
  markCreating(projectId: string, occurredAt: string): Promise<ProjectRecord>;
  markFailed(projectId: string, failureCode: string, occurredAt: string): Promise<void>;
  reserveProject(input: ReserveProjectInput): Promise<ProjectRecord>;
}

export interface WorkspaceProjectLogger {
  error(event: string, context?: Readonly<Record<string, unknown>>): void;
  info(event: string, context?: Readonly<Record<string, unknown>>): void;
}
