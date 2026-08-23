import type {
  ArtifactListState,
  ArtifactRecord,
  FileGrant,
  ProjectCreateRequest,
  ProjectDetails,
  ProjectSummary,
  SystemHealthResult,
} from '@narrativeos/contracts';

declare global {
  interface Window {
    readonly narrativeOS: {
      readonly artifacts: {
        import(
          projectId: string,
          fileGrantId: string,
          idempotencyKey: string,
        ): Promise<ArtifactRecord>;
        list(projectId: string, state?: ArtifactListState): Promise<readonly ArtifactRecord[]>;
        restore(
          projectId: string,
          artifactId: string,
          idempotencyKey: string,
        ): Promise<ArtifactRecord>;
        selectFile(): Promise<FileGrant | undefined>;
        trash(
          projectId: string,
          artifactId: string,
          idempotencyKey: string,
        ): Promise<ArtifactRecord>;
      };
      readonly projects: {
        create(input: ProjectCreateRequest['payload']): Promise<ProjectDetails>;
        list(): Promise<readonly ProjectSummary[]>;
        open(projectId: string): Promise<ProjectDetails>;
      };
      readonly system: {
        getHealth(): Promise<SystemHealthResult>;
      };
    };
  }
}

export {};
