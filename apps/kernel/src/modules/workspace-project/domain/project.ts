export const PROJECT_FORMAT_VERSION = 1 as const;

export type ProjectLifecycleState = 'active' | 'creating' | 'failed';

export interface ProjectRecord {
  readonly createdAt: string;
  readonly failureCode: string | null;
  readonly formatVersion: typeof PROJECT_FORMAT_VERSION;
  readonly idempotencyKey: string;
  readonly intentName: string;
  readonly name: string;
  readonly projectId: string;
  readonly relativePath: string;
  readonly state: ProjectLifecycleState;
  readonly updatedAt: string;
  readonly workspaceId: string;
}

export interface ProjectSummary {
  readonly createdAt: string;
  readonly formatVersion: typeof PROJECT_FORMAT_VERSION;
  readonly name: string;
  readonly projectId: string;
  readonly status: 'active';
}

export function normalizeProjectName(value: string): string {
  const normalized = value.trim();

  if (normalized.length === 0 || normalized.length > 80) {
    throw new WorkspaceProjectError('VALIDATION_ERROR', 'Project name is invalid.');
  }

  return normalized;
}

export function projectRelativePath(projectId: string): string {
  return `projects/${projectId}.nosproj`;
}

export function toProjectSummary(record: ProjectRecord): ProjectSummary {
  if (record.state !== 'active') {
    throw new WorkspaceProjectError('INTERNAL_ERROR', 'Project is not active.');
  }

  return {
    createdAt: record.createdAt,
    formatVersion: record.formatVersion,
    name: record.name,
    projectId: record.projectId,
    status: 'active',
  };
}

export type WorkspaceProjectErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class WorkspaceProjectError extends Error {
  public constructor(
    public readonly code: WorkspaceProjectErrorCode,
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkspaceProjectError';
  }
}
