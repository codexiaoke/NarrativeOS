import type {
  ArtifactListState,
  ArtifactRecord,
  CreativeClassificationSnapshot,
  FileGrant,
  NarrativeInitializeRequest,
  NarrativeAssertStoryFactRequest,
  NarrativeCreateStoryEntityRequest,
  NarrativeEndStoryAssertionRequest,
  NarrativeGetWorldStateRequest,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  NarrativeRegisterSourceDocumentRequest,
  NarrativeRegisterTargetRealizationRequest,
  NarrativeRecordStoryEventRequest,
  NarrativeSetClassificationRequest,
  NarrativeClassificationVersion,
  ProjectCreateRequest,
  ProjectDetails,
  ProjectSummary,
  SystemHealthResult,
  StoryFactMutationResult,
  WorldStateSnapshot,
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
        assertStoryFact(
          input: NarrativeAssertStoryFactRequest['payload'],
        ): Promise<StoryFactMutationResult>;
        createStoryEntity(
          input: NarrativeCreateStoryEntityRequest['payload'],
        ): Promise<StoryFactMutationResult>;
        endStoryAssertion(
          input: NarrativeEndStoryAssertionRequest['payload'],
        ): Promise<StoryFactMutationResult>;
        getOntology(projectId: string): Promise<NarrativeOntologySnapshot>;
        getOverview(projectId: string): Promise<NarrativeOverview | null>;
        getWorldState(input: NarrativeGetWorldStateRequest['payload']): Promise<WorldStateSnapshot>;
        initialize(input: NarrativeInitializeRequest['payload']): Promise<NarrativeOverview>;
        registerSourceDocument(
          input: NarrativeRegisterSourceDocumentRequest['payload'],
        ): Promise<NarrativeOverview>;
        registerTargetRealization(
          input: NarrativeRegisterTargetRealizationRequest['payload'],
        ): Promise<NarrativeOverview>;
        recordStoryEvent(
          input: NarrativeRecordStoryEventRequest['payload'],
        ): Promise<StoryFactMutationResult>;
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
