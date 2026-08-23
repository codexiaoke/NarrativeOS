import type {
  ArtifactListState,
  ArtifactRecord,
  CreativeClassificationSnapshot,
  FileGrant,
  NarrativeInitializeRequest,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  NarrativeRegisterSourceDocumentRequest,
  NarrativeRegisterTargetRealizationRequest,
  NarrativeSetClassificationRequest,
  NarrativeClassificationVersion,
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
      readonly creativeClassification: {
        getSnapshot(projectId: string): Promise<CreativeClassificationSnapshot>;
      };
      readonly narrative: {
        getOntology(projectId: string): Promise<NarrativeOntologySnapshot>;
        getOverview(projectId: string): Promise<NarrativeOverview | null>;
        initialize(input: NarrativeInitializeRequest['payload']): Promise<NarrativeOverview>;
        registerSourceDocument(
          input: NarrativeRegisterSourceDocumentRequest['payload'],
        ): Promise<NarrativeOverview>;
        registerTargetRealization(
          input: NarrativeRegisterTargetRealizationRequest['payload'],
        ): Promise<NarrativeOverview>;
        setClassification(
          input: NarrativeSetClassificationRequest['payload'],
        ): Promise<NarrativeClassificationVersion>;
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
