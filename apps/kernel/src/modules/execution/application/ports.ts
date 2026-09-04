import type {
  WorkflowImportCandidate,
  WorkflowManifest,
  WorkflowRuntimeValidation,
  WorkflowRuntimeSnapshotInput,
  WorkflowValidationFinding,
} from '@narrativeos/contracts';

export interface ProjectScope {
  readonly projectId: string;
  readonly projectRoot: string;
}

export interface ProjectScopeResolver {
  resolveProjectScope(projectId: string): Promise<ProjectScope>;
}

export interface WorkflowArtifactReader {
  readVerifiedJsonArtifact(
    projectId: string,
    artifactId: string,
    maximumByteSize?: number,
  ): Promise<{
    readonly artifact: {
      readonly artifactId: string;
      readonly sha256: string;
      readonly state: 'active' | 'trashed';
    };
    readonly text: string;
  }>;
}

export interface WorkflowRuntimeInspector {
  inspect(input: {
    readonly candidate: WorkflowImportCandidate;
    readonly manifest: WorkflowManifest;
    readonly nodeTypes: readonly string[];
    readonly runtimeSnapshot?: WorkflowRuntimeSnapshotInput | undefined;
  }): Promise<{
    readonly findings: readonly WorkflowValidationFinding[];
    readonly runtime: WorkflowRuntimeValidation;
  }>;
}

export interface Clock {
  now(): string;
}

export interface IdGenerator {
  generate(): string;
}
