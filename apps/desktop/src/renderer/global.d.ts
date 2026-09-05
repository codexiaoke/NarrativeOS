import type {
  ProjectSettings,
  ProjectUpdateSettingsRequest,
  ProjectUpdateSettingsResult,
} from '@narrativeos/contracts';
import type {
  ProjectCreativeBriefVersion,
  ProjectSetCreativeBriefRequest,
} from '@narrativeos/contracts';
import type {
  AiProviderCatalog,
  AiProviderConnectionTestResult,
  AiProviderCredentialStatus,
  AiProviderDiscoverModelsRequest,
  AiProviderDiscoveredModels,
  TextModelConfiguration,
  TextModelSettings,
  ArtifactListState,
  ArtifactImagePreview,
  ArtifactMediaPreview,
  ArtifactRecord,
  AudienceDisclosureSnapshot,
  CharacterKnowledgeSnapshot,
  CognitionMutationResult,
  CreativeClassificationSnapshot,
  SeriesCreativeDocumentContext,
  FileGrant,
  NarrativeInitializeRequest,
  NarrativeAnalyzePlotPlanRequest,
  NarrativeCreatePropositionRequest,
  NarrativeAssertStoryFactRequest,
  NarrativeCreateStoryEntityRequest,
  NarrativeEndStoryAssertionRequest,
  NarrativeGetAudienceDisclosureRequest,
  NarrativeGetCharacterKnowledgeRequest,
  NarrativeGetWorldStateRequest,
  NarrativeGetPlotPlanRequest,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  NarrativeRegisterSourceDocumentRequest,
  NarrativeRegisterTargetRealizationRequest,
  NarrativeRecordStoryEventRequest,
  NarrativeSetClassificationRequest,
  NarrativeSetAudienceDisclosureStateRequest,
  NarrativeSetCharacterEpistemicStateRequest,
  NarrativePublishPlotPlanRequest,
  NarrativeAnalyzeStructuredScriptRequest,
  NarrativeAssessScriptReleaseImpactRequest,
  NarrativeGetScriptReleasesRequest,
  NarrativeGetDialogueFlowRequest,
  NarrativeGetStructuredScriptRequest,
  NarrativePublishScriptReleaseRequest,
  NarrativeRevokeScriptReleaseRequest,
  NarrativeSaveStructuredScriptRequest,
  NarrativeClassificationVersion,
  NarrativeStartStoryAgentRunRequest,
  NarrativeCancelStoryAgentRunRequest,
  NarrativeAdoptStoryAgentCandidateRequest,
  NarrativeRejectStoryAgentCandidateRequest,
  NarrativeActivateStoryWorkflowStageRequest,
  NarrativeCompleteStoryWorkflowStageRequest,
  AutonomousStoryCreationRun,
  AutonomousProjectCreationRun,
  ProjectStartAutonomousCreationRequest,
  ProjectGetAutonomousCreationRequest,
  ProjectResumeAutonomousCreationRequest,
  ProjectCancelAutonomousCreationRequest,
  StoryDevelopmentWorkflow,
  StoryAgentWorkspace,
  NarrativeStartCreativeBriefAgentRunRequest,
  NarrativeCancelCreativeBriefAgentRunRequest,
  NarrativeAdoptCreativeBriefAgentCandidateRequest,
  NarrativeRejectCreativeBriefAgentCandidateRequest,
  CreativeBriefAgentWorkspace,
  NarrativeStartStoryStageAgentRunRequest,
  NarrativeCancelStoryStageAgentRunRequest,
  NarrativeAdoptStoryStageAgentCandidateRequest,
  NarrativeRejectStoryStageAgentCandidateRequest,
  ExecutableStoryStageAgentStageId,
  StoryStageAgentAdoptionResult,
  StoryStageAgentWorkspace,
  NarrativeStartStoryPlotStageAgentRunRequest,
  NarrativeCancelStoryPlotStageAgentRunRequest,
  NarrativeAdoptStoryPlotStageAgentCandidateRequest,
  NarrativeRejectStoryPlotStageAgentCandidateRequest,
  ExecutableStoryPlotStageId,
  StoryPlotStageAgentAdoptionResult,
  StoryPlotStageAgentWorkspace,
  NarrativeRunStoryValidationRequest,
  NarrativeCreateScriptHandoffRequest,
  StoryValidationReportVersion,
  ScriptHandoffVersion,
  StoryFinalizationWorkspace,
  NarrativeStartScreenplayAgentRunRequest,
  NarrativeCancelScreenplayAgentRunRequest,
  NarrativeAdoptScreenplayAgentCandidateRequest,
  NarrativeRejectScreenplayAgentCandidateRequest,
  NarrativeStartScreenplayGenerationBatchRequest,
  NarrativeCancelScreenplayGenerationBatchRequest,
  NarrativeRetryScreenplayGenerationEntryRequest,
  ScreenplayAgentAdoptionResult,
  ScreenplayAgentWorkspace,
  ProjectCreateRequest,
  ProjectGetDeliveryBriefsRequest,
  ProjectPublishDeliveryBriefRequest,
  ProjectRevokeDeliveryBriefRequest,
  ProjectDetails,
  ProjectSummary,
  SystemHealthResult,
  StoryFactMutationResult,
  StoryKnowledgeChangeSetInput,
  StoryKnowledgeCommitResult,
  StoryKnowledgeGetSnapshotRequest,
  StoryKnowledgeProjectHead,
  StoryKnowledgeSnapshot,
  WorldStateSnapshot,
  PlotPlanAnalysis,
  PlotPlanSnapshot,
  PlotPlanVersion,
  StructuredScriptAnalysis,
  StructuredScriptCollection,
  StructuredScriptVersion,
  DialogueFlowSnapshot,
  DeliveryBriefRelease,
  DeliveryBriefReleaseCollection,
  ScriptRelease,
  ScriptReleaseCollection,
  ScriptReleaseImpactAssessment,
  ProductionGetVisualClassificationRequest,
  ProductionSetVisualClassificationRequest,
  VisualClassificationCollection,
  VisualClassificationVersion,
  ProductionGetVisualBibleRequest,
  ProductionPublishVisualBibleRequest,
  ProductionRevokeVisualBibleRequest,
  ProductionSaveVisualBibleRequest,
  VisualBibleRelease,
  VisualBibleVersion,
  VisualBibleWorkspace,
  CoveragePlanVersion,
  DirectingProfileVersion,
  DirectingWorkspace,
  ProductionCreateCoveragePlanRequest,
  ProductionCreateDirectingProfileRequest,
  ProductionCreateSceneDramaticAnalysisRequest,
  ProductionCreateStagingPlanRequest,
  ProductionGetDirectingWorkspaceRequest,
  ProductionStartSceneDirectingAgentRunRequest,
  ProductionCancelSceneDirectingAgentRunRequest,
  ProductionAdoptSceneDirectingAgentCandidateRequest,
  ProductionRejectSceneDirectingAgentCandidateRequest,
  SceneDirectingAgentAdoptionResult,
  SceneDirectingAgentProjectWorkspace,
  SceneDirectingAgentWorkspace,
  AutonomousSceneCreationRun,
  ProductionStartAutonomousSceneCreationRequest,
  ProductionGetAutonomousSceneCreationRequest,
  ProductionCancelAutonomousSceneCreationRequest,
  ProductionStartScenePanelImageGenerationRequest,
  ProductionGetScenePanelImageGenerationRequest,
  ProductionRetryScenePanelImageGenerationRequest,
  ProductionCancelScenePanelImageGenerationRequest,
  ScenePanelImageGenerationRun,
  ProductionStartSceneShotAgentRunRequest,
  ProductionCancelSceneShotAgentRunRequest,
  ProductionAdoptSceneShotAgentCandidateRequest,
  ProductionRejectSceneShotAgentCandidateRequest,
  SceneShotAgentAdoptionResult,
  SceneShotAgentProjectWorkspace,
  SceneShotAgentWorkspace,
  ProductionStartStoryboardPanelAgentRunRequest,
  ProductionCancelStoryboardPanelAgentRunRequest,
  ProductionAdoptStoryboardPanelAgentCandidateRequest,
  ProductionRejectStoryboardPanelAgentCandidateRequest,
  StoryboardPanelAgentAdoptionResult,
  StoryboardPanelAgentProjectWorkspace,
  StoryboardPanelAgentWorkspace,
  SceneDramaticAnalysisVersion,
  StagingPlanVersion,
  ProductionCreateShotPlanRequest,
  ProductionCreateShotSequenceRequest,
  ProductionReorderShotSequenceRequest,
  ProductionSplitShotRequest,
  ProductionMergeShotsRequest,
  ProductionGetShotWorkspaceRequest,
  ShotPlanVersion,
  ShotSequenceVersion,
  ShotStructureMutationResult,
  ShotWorkspace,
  ProductionCreateStoryboardDraftRequest,
  ProductionSaveStoryboardDraftRequest,
  ProductionSubmitStoryboardDraftRequest,
  ProductionGetStoryboardWorkspaceRequest,
  StoryboardDraftSession,
  StoryboardSubmitResult,
  StoryboardWorkspace,
  ProductionEvaluateStoryboardContinuityRequest,
  ProductionRecordContinuityDeviationRequest,
  ProductionCreateAnimaticTimelineRequest,
  ProductionPublishStoryboardReleaseRequest,
  ProductionRevokeStoryboardReleaseRequest,
  ProductionGetStoryboardReleaseWorkspaceRequest,
  ProductionGetSceneMediaHandoffRequest,
  ContinuityEvaluationReport,
  IntentionalContinuityDeviationVersion,
  AnimaticTimelineVersion,
  StoryboardRelease,
  StoryboardReleaseWorkspace,
  SceneMediaGenerationWorkspace,
  DirectingKnowledgeBindingCollection,
  DirectingKnowledgeBindingVersion,
  DirectingKnowledgeCatalog,
  DirectingRuleEvaluationResult,
  LibraryEvaluateDirectingRulesRequest,
  ProjectBindDirectingKnowledgeRequest,
  ProjectGetDirectingKnowledgeBindingRequest,
  ProjectRollbackDirectingKnowledgeRequest,
  MediaGenerationAdoptCandidateRequest,
  MediaGenerationCancelJobRequest,
  MediaGenerationRetryJobRequest,
  MediaGenerationCreateJobRequest,
  MediaGenerationSaveConnectionIpcPayload,
  MediaGenerationSavePresetRequest,
  MediaGenerationSavePromptTemplateRequest,
  MediaGenerationWorkspace,
  MediaGenerationTestConnectionIpcPayload,
  ComfyUiWorkflowAnalysis,
  ExecutionAnalyzeComfyUiWorkflowRequest,
  ExecutionImportWorkflowCandidateRequest,
  ExecutionPublishWorkflowProfileRequest,
  ExecutionReviewWorkflowDependencyRequest,
  ExecutionValidateComfyUiWorkflowIpcPayload,
  WorkflowCatalog,
  WorkflowImportCandidate,
  WorkflowDependencyReview,
  WorkflowProfileVersion,
  WorkflowValidationReport,
} from '@narrativeos/contracts';
import type { DshRuntimeBridge } from '@narrativeos/runtime-contracts';

declare global {
  interface Window {
    readonly narrativeOS: {
      readonly aiProviders: {
        deleteCredential(profileId: string): Promise<AiProviderCredentialStatus>;
        discoverModels(
          input: AiProviderDiscoverModelsRequest['payload'],
        ): Promise<AiProviderDiscoveredModels>;
        getCatalog(): Promise<AiProviderCatalog>;
        getTextModelSettings(): Promise<TextModelSettings>;
        saveCredential(profileId: string, apiKey: string): Promise<AiProviderCredentialStatus>;
        setTextModelSettings(input: {
          readonly configuration: TextModelConfiguration;
          readonly expectedRevision: number;
          readonly idempotencyKey: string;
        }): Promise<TextModelSettings>;
        testConnection(profileId: string): Promise<AiProviderConnectionTestResult>;
      };
      readonly artifacts: {
        import(
          projectId: string,
          fileGrantId: string,
          idempotencyKey: string,
        ): Promise<ArtifactRecord>;
        list(projectId: string, state?: ArtifactListState): Promise<readonly ArtifactRecord[]>;
        readImagePreview(projectId: string, artifactId: string): Promise<ArtifactImagePreview>;
        readMediaPreview(projectId: string, artifactId: string): Promise<ArtifactMediaPreview>;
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
      readonly execution: {
        analyzeComfyUiWorkflow(
          input: ExecutionAnalyzeComfyUiWorkflowRequest['payload'],
        ): Promise<ComfyUiWorkflowAnalysis>;
        getWorkflowCatalog(projectId: string): Promise<WorkflowCatalog>;
        importWorkflowCandidate(
          input: ExecutionImportWorkflowCandidateRequest['payload'],
        ): Promise<WorkflowImportCandidate>;
        publishWorkflowProfile(
          input: ExecutionPublishWorkflowProfileRequest['payload'],
        ): Promise<WorkflowProfileVersion>;
        reviewWorkflowDependency(
          input: ExecutionReviewWorkflowDependencyRequest['payload'],
        ): Promise<WorkflowDependencyReview>;
        validateComfyUiWorkflow(
          input: ExecutionValidateComfyUiWorkflowIpcPayload,
        ): Promise<WorkflowValidationReport>;
      };
      readonly mediaGeneration: {
        adoptCandidate(
          input: MediaGenerationAdoptCandidateRequest['payload'],
        ): Promise<MediaGenerationWorkspace['assets'][number]>;
        cancelJob(
          input: MediaGenerationCancelJobRequest['payload'],
        ): Promise<MediaGenerationWorkspace['jobs'][number]>;
        retryJob(
          input: MediaGenerationRetryJobRequest['payload'],
        ): Promise<MediaGenerationWorkspace['jobs'][number]>;
        createJob(
          input: MediaGenerationCreateJobRequest['payload'],
        ): Promise<MediaGenerationWorkspace['jobs'][number]>;
        getWorkspace(projectId: string): Promise<MediaGenerationWorkspace>;
        saveConnection(
          input: MediaGenerationSaveConnectionIpcPayload,
        ): Promise<MediaGenerationWorkspace['connections'][number]>;
        savePreset(
          input: MediaGenerationSavePresetRequest['payload'],
        ): Promise<MediaGenerationWorkspace['presets'][number]>;
        savePromptTemplate(
          input: MediaGenerationSavePromptTemplateRequest['payload'],
        ): Promise<MediaGenerationWorkspace['promptTemplates'][number]>;
        testConnection(
          input: MediaGenerationTestConnectionIpcPayload,
        ): Promise<MediaGenerationWorkspace['connections'][number]>;
      };
      readonly creativeClassification: {
        getSnapshot(projectId: string): Promise<CreativeClassificationSnapshot>;
      };
      readonly dsh: DshRuntimeBridge;
      readonly creativeDocuments: {
        getSeriesContext(projectId: string): Promise<SeriesCreativeDocumentContext>;
      };
      readonly directingKnowledge: {
        bind(
          input: ProjectBindDirectingKnowledgeRequest['payload'],
        ): Promise<DirectingKnowledgeBindingVersion>;
        evaluate(
          input: LibraryEvaluateDirectingRulesRequest['payload'],
        ): Promise<DirectingRuleEvaluationResult>;
        getBinding(
          input: ProjectGetDirectingKnowledgeBindingRequest['payload'],
        ): Promise<DirectingKnowledgeBindingCollection>;
        getCatalog(): Promise<DirectingKnowledgeCatalog>;
        rollback(
          input: ProjectRollbackDirectingKnowledgeRequest['payload'],
        ): Promise<DirectingKnowledgeBindingVersion>;
      };
      readonly narrative: {
        assertStoryFact(
          input: NarrativeAssertStoryFactRequest['payload'],
        ): Promise<StoryFactMutationResult>;
        createStoryEntity(
          input: NarrativeCreateStoryEntityRequest['payload'],
        ): Promise<StoryFactMutationResult>;
        createProposition(
          input: NarrativeCreatePropositionRequest['payload'],
        ): Promise<CognitionMutationResult>;
        endStoryAssertion(
          input: NarrativeEndStoryAssertionRequest['payload'],
        ): Promise<StoryFactMutationResult>;
        getOntology(projectId: string): Promise<NarrativeOntologySnapshot>;
        getAudienceDisclosure(
          input: NarrativeGetAudienceDisclosureRequest['payload'],
        ): Promise<AudienceDisclosureSnapshot>;
        getCharacterKnowledge(
          input: NarrativeGetCharacterKnowledgeRequest['payload'],
        ): Promise<CharacterKnowledgeSnapshot>;
        getOverview(projectId: string): Promise<NarrativeOverview | null>;
        getPlotPlan(input: NarrativeGetPlotPlanRequest['payload']): Promise<PlotPlanSnapshot>;
        getWorldState(input: NarrativeGetWorldStateRequest['payload']): Promise<WorldStateSnapshot>;
        initialize(input: NarrativeInitializeRequest['payload']): Promise<NarrativeOverview>;
        analyzePlotPlan(
          input: NarrativeAnalyzePlotPlanRequest['payload'],
        ): Promise<PlotPlanAnalysis>;
        publishPlotPlan(
          input: NarrativePublishPlotPlanRequest['payload'],
        ): Promise<PlotPlanVersion>;
        analyzeStructuredScript(
          input: NarrativeAnalyzeStructuredScriptRequest['payload'],
        ): Promise<StructuredScriptAnalysis>;
        assessScriptReleaseImpact(
          input: NarrativeAssessScriptReleaseImpactRequest['payload'],
        ): Promise<ScriptReleaseImpactAssessment>;
        getScriptReleases(
          input: NarrativeGetScriptReleasesRequest['payload'],
        ): Promise<ScriptReleaseCollection>;
        getDialogueFlow(
          input: NarrativeGetDialogueFlowRequest['payload'],
        ): Promise<DialogueFlowSnapshot>;
        getStructuredScript(
          input: NarrativeGetStructuredScriptRequest['payload'],
        ): Promise<StructuredScriptCollection>;
        saveStructuredScript(
          input: NarrativeSaveStructuredScriptRequest['payload'],
        ): Promise<StructuredScriptVersion>;
        publishScriptRelease(
          input: NarrativePublishScriptReleaseRequest['payload'],
        ): Promise<ScriptRelease>;
        revokeScriptRelease(
          input: NarrativeRevokeScriptReleaseRequest['payload'],
        ): Promise<ScriptRelease>;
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
        setAudienceDisclosureState(
          input: NarrativeSetAudienceDisclosureStateRequest['payload'],
        ): Promise<CognitionMutationResult>;
        setCharacterEpistemicState(
          input: NarrativeSetCharacterEpistemicStateRequest['payload'],
        ): Promise<CognitionMutationResult>;
        startStoryAgentRun(
          input: NarrativeStartStoryAgentRunRequest['payload'],
        ): Promise<StoryAgentWorkspace>;
        getStoryAgentWorkspace(projectId: string): Promise<StoryAgentWorkspace>;
        cancelStoryAgentRun(
          input: NarrativeCancelStoryAgentRunRequest['payload'],
        ): Promise<StoryAgentWorkspace>;
        adoptStoryAgentCandidate(
          input: NarrativeAdoptStoryAgentCandidateRequest['payload'],
        ): Promise<{
          readonly narrative: NarrativeOverview;
          readonly workspace: StoryAgentWorkspace;
        }>;
        rejectStoryAgentCandidate(
          input: NarrativeRejectStoryAgentCandidateRequest['payload'],
        ): Promise<StoryAgentWorkspace>;
        startCreativeBriefAgentRun(
          input: NarrativeStartCreativeBriefAgentRunRequest['payload'],
        ): Promise<CreativeBriefAgentWorkspace>;
        getCreativeBriefAgentWorkspace(projectId: string): Promise<CreativeBriefAgentWorkspace>;
        cancelCreativeBriefAgentRun(
          input: NarrativeCancelCreativeBriefAgentRunRequest['payload'],
        ): Promise<CreativeBriefAgentWorkspace>;
        adoptCreativeBriefAgentCandidate(
          input: NarrativeAdoptCreativeBriefAgentCandidateRequest['payload'],
        ): Promise<{ readonly workspace: CreativeBriefAgentWorkspace }>;
        rejectCreativeBriefAgentCandidate(
          input: NarrativeRejectCreativeBriefAgentCandidateRequest['payload'],
        ): Promise<CreativeBriefAgentWorkspace>;
        getAutonomousStoryCreation(projectId: string): Promise<AutonomousStoryCreationRun | null>;
        getStoryWorkflow(projectId: string): Promise<StoryDevelopmentWorkflow>;
        activateStoryWorkflowStage(
          input: NarrativeActivateStoryWorkflowStageRequest['payload'],
        ): Promise<StoryDevelopmentWorkflow>;
        completeStoryWorkflowStage(
          input: NarrativeCompleteStoryWorkflowStageRequest['payload'],
        ): Promise<StoryDevelopmentWorkflow>;
        startStoryStageAgentRun(
          input: NarrativeStartStoryStageAgentRunRequest['payload'],
        ): Promise<StoryStageAgentWorkspace>;
        getStoryStageAgentWorkspace(
          projectId: string,
          stageId: ExecutableStoryStageAgentStageId,
        ): Promise<StoryStageAgentWorkspace>;
        cancelStoryStageAgentRun(
          input: NarrativeCancelStoryStageAgentRunRequest['payload'],
        ): Promise<StoryStageAgentWorkspace>;
        adoptStoryStageAgentCandidate(
          input: NarrativeAdoptStoryStageAgentCandidateRequest['payload'],
        ): Promise<StoryStageAgentAdoptionResult>;
        rejectStoryStageAgentCandidate(
          input: NarrativeRejectStoryStageAgentCandidateRequest['payload'],
        ): Promise<StoryStageAgentWorkspace>;
        startStoryPlotStageAgentRun(
          input: NarrativeStartStoryPlotStageAgentRunRequest['payload'],
        ): Promise<StoryPlotStageAgentWorkspace>;
        getStoryPlotStageAgentWorkspace(
          projectId: string,
          stageId: ExecutableStoryPlotStageId,
        ): Promise<StoryPlotStageAgentWorkspace>;
        cancelStoryPlotStageAgentRun(
          input: NarrativeCancelStoryPlotStageAgentRunRequest['payload'],
        ): Promise<StoryPlotStageAgentWorkspace>;
        adoptStoryPlotStageAgentCandidate(
          input: NarrativeAdoptStoryPlotStageAgentCandidateRequest['payload'],
        ): Promise<StoryPlotStageAgentAdoptionResult>;
        rejectStoryPlotStageAgentCandidate(
          input: NarrativeRejectStoryPlotStageAgentCandidateRequest['payload'],
        ): Promise<StoryPlotStageAgentWorkspace>;
        startScreenplayAgentRun(
          input: NarrativeStartScreenplayAgentRunRequest['payload'],
        ): Promise<ScreenplayAgentWorkspace>;
        getScreenplayAgentWorkspace(
          projectId: string,
          episodeContractId?: string | null,
        ): Promise<ScreenplayAgentWorkspace>;
        cancelScreenplayAgentRun(
          input: NarrativeCancelScreenplayAgentRunRequest['payload'],
        ): Promise<ScreenplayAgentWorkspace>;
        adoptScreenplayAgentCandidate(
          input: NarrativeAdoptScreenplayAgentCandidateRequest['payload'],
        ): Promise<ScreenplayAgentAdoptionResult>;
        rejectScreenplayAgentCandidate(
          input: NarrativeRejectScreenplayAgentCandidateRequest['payload'],
        ): Promise<ScreenplayAgentWorkspace>;
        startScreenplayGenerationBatch(
          input: NarrativeStartScreenplayGenerationBatchRequest['payload'],
        ): Promise<ScreenplayAgentWorkspace>;
        cancelScreenplayGenerationBatch(
          input: NarrativeCancelScreenplayGenerationBatchRequest['payload'],
        ): Promise<ScreenplayAgentWorkspace>;
        retryScreenplayGenerationEntry(
          input: NarrativeRetryScreenplayGenerationEntryRequest['payload'],
        ): Promise<ScreenplayAgentWorkspace>;
        runStoryValidation(
          input: NarrativeRunStoryValidationRequest['payload'],
        ): Promise<StoryValidationReportVersion>;
        getStoryFinalizationWorkspace(projectId: string): Promise<StoryFinalizationWorkspace>;
        createScriptHandoff(
          input: NarrativeCreateScriptHandoffRequest['payload'],
        ): Promise<ScriptHandoffVersion>;
      };
      readonly storyKnowledge: {
        commitChangeSet(input: StoryKnowledgeChangeSetInput): Promise<StoryKnowledgeCommitResult>;
        getSnapshot(
          input: StoryKnowledgeGetSnapshotRequest['payload'],
        ): Promise<StoryKnowledgeSnapshot>;
        initializeProject(projectId: string): Promise<StoryKnowledgeProjectHead>;
      };
      readonly projects: {
        cancelAutonomousCreation(
          input: ProjectCancelAutonomousCreationRequest['payload'],
        ): Promise<AutonomousProjectCreationRun>;
        create(input: ProjectCreateRequest['payload']): Promise<ProjectDetails>;
        getAutonomousCreation(
          input: ProjectGetAutonomousCreationRequest['payload'],
        ): Promise<AutonomousProjectCreationRun | null>;
        getDeliveryBriefs(
          input: ProjectGetDeliveryBriefsRequest['payload'],
        ): Promise<DeliveryBriefReleaseCollection>;
        list(): Promise<readonly ProjectSummary[]>;
        open(projectId: string): Promise<ProjectDetails>;
        getSettings(projectId: string): Promise<ProjectSettings>;
        updateSettings(
          input: ProjectUpdateSettingsRequest['payload'],
        ): Promise<ProjectUpdateSettingsResult>;
        setCreativeBrief(
          input: ProjectSetCreativeBriefRequest['payload'],
        ): Promise<ProjectCreativeBriefVersion>;
        publishDeliveryBrief(
          input: ProjectPublishDeliveryBriefRequest['payload'],
        ): Promise<DeliveryBriefRelease>;
        revokeDeliveryBrief(
          input: ProjectRevokeDeliveryBriefRequest['payload'],
        ): Promise<DeliveryBriefRelease>;
        resumeAutonomousCreation(
          input: ProjectResumeAutonomousCreationRequest['payload'],
        ): Promise<AutonomousProjectCreationRun>;
        startAutonomousCreation(
          input: ProjectStartAutonomousCreationRequest['payload'],
        ): Promise<AutonomousProjectCreationRun>;
      };
      readonly production: {
        startAutonomousSceneCreation(
          input: ProductionStartAutonomousSceneCreationRequest['payload'],
        ): Promise<AutonomousSceneCreationRun>;
        getAutonomousSceneCreation(
          input: ProductionGetAutonomousSceneCreationRequest['payload'],
        ): Promise<AutonomousSceneCreationRun | null>;
        cancelAutonomousSceneCreation(
          input: ProductionCancelAutonomousSceneCreationRequest['payload'],
        ): Promise<AutonomousSceneCreationRun>;
        startScenePanelImageGeneration(
          input: ProductionStartScenePanelImageGenerationRequest['payload'],
        ): Promise<ScenePanelImageGenerationRun>;
        getScenePanelImageGeneration(
          input: ProductionGetScenePanelImageGenerationRequest['payload'],
        ): Promise<ScenePanelImageGenerationRun>;
        retryScenePanelImageGeneration(
          input: ProductionRetryScenePanelImageGenerationRequest['payload'],
        ): Promise<ScenePanelImageGenerationRun>;
        cancelScenePanelImageGeneration(
          input: ProductionCancelScenePanelImageGenerationRequest['payload'],
        ): Promise<ScenePanelImageGenerationRun>;
        adoptSceneDirectingAgentCandidate(
          input: ProductionAdoptSceneDirectingAgentCandidateRequest['payload'],
        ): Promise<SceneDirectingAgentAdoptionResult>;
        cancelSceneDirectingAgentRun(
          input: ProductionCancelSceneDirectingAgentRunRequest['payload'],
        ): Promise<SceneDirectingAgentWorkspace>;
        createCoveragePlan(
          input: ProductionCreateCoveragePlanRequest['payload'],
        ): Promise<CoveragePlanVersion>;
        createDirectingProfile(
          input: ProductionCreateDirectingProfileRequest['payload'],
        ): Promise<DirectingProfileVersion>;
        createSceneDramaticAnalysis(
          input: ProductionCreateSceneDramaticAnalysisRequest['payload'],
        ): Promise<SceneDramaticAnalysisVersion>;
        createStagingPlan(
          input: ProductionCreateStagingPlanRequest['payload'],
        ): Promise<StagingPlanVersion>;
        createShotPlan(input: ProductionCreateShotPlanRequest['payload']): Promise<ShotPlanVersion>;
        createShotSequence(
          input: ProductionCreateShotSequenceRequest['payload'],
        ): Promise<ShotSequenceVersion>;
        reorderShotSequence(
          input: ProductionReorderShotSequenceRequest['payload'],
        ): Promise<ShotSequenceVersion>;
        splitShot(
          input: ProductionSplitShotRequest['payload'],
        ): Promise<ShotStructureMutationResult>;
        mergeShots(
          input: ProductionMergeShotsRequest['payload'],
        ): Promise<ShotStructureMutationResult>;
        getShotWorkspace(
          input: ProductionGetShotWorkspaceRequest['payload'],
        ): Promise<ShotWorkspace>;
        createStoryboardDraft(
          input: ProductionCreateStoryboardDraftRequest['payload'],
        ): Promise<StoryboardDraftSession>;
        saveStoryboardDraft(
          input: ProductionSaveStoryboardDraftRequest['payload'],
        ): Promise<StoryboardDraftSession>;
        submitStoryboardDraft(
          input: ProductionSubmitStoryboardDraftRequest['payload'],
        ): Promise<StoryboardSubmitResult>;
        getStoryboardWorkspace(
          input: ProductionGetStoryboardWorkspaceRequest['payload'],
        ): Promise<StoryboardWorkspace>;
        evaluateStoryboardContinuity(
          input: ProductionEvaluateStoryboardContinuityRequest['payload'],
        ): Promise<ContinuityEvaluationReport>;
        recordContinuityDeviation(
          input: ProductionRecordContinuityDeviationRequest['payload'],
        ): Promise<IntentionalContinuityDeviationVersion>;
        createAnimaticTimeline(
          input: ProductionCreateAnimaticTimelineRequest['payload'],
        ): Promise<AnimaticTimelineVersion>;
        publishStoryboardRelease(
          input: ProductionPublishStoryboardReleaseRequest['payload'],
        ): Promise<StoryboardRelease>;
        revokeStoryboardRelease(
          input: ProductionRevokeStoryboardReleaseRequest['payload'],
        ): Promise<StoryboardRelease>;
        getStoryboardReleaseWorkspace(
          input: ProductionGetStoryboardReleaseWorkspaceRequest['payload'],
        ): Promise<StoryboardReleaseWorkspace>;
        getSceneMediaGenerationHandoff(
          input: ProductionGetSceneMediaHandoffRequest['payload'],
        ): Promise<SceneMediaGenerationWorkspace>;
        getDirectingWorkspace(
          input: ProductionGetDirectingWorkspaceRequest['payload'],
        ): Promise<DirectingWorkspace>;
        getSceneDirectingAgentWorkspace(
          projectId: string,
          scriptSceneId: string,
        ): Promise<SceneDirectingAgentWorkspace>;
        listSceneDirectingAgentWorkspaces(
          projectId: string,
          limit?: number,
        ): Promise<SceneDirectingAgentProjectWorkspace>;
        getVisualBible(
          input: ProductionGetVisualBibleRequest['payload'],
        ): Promise<VisualBibleWorkspace>;
        getVisualClassification(
          input: ProductionGetVisualClassificationRequest['payload'],
        ): Promise<VisualClassificationCollection>;
        setVisualClassification(
          input: ProductionSetVisualClassificationRequest['payload'],
        ): Promise<VisualClassificationVersion>;
        publishVisualBible(
          input: ProductionPublishVisualBibleRequest['payload'],
        ): Promise<VisualBibleRelease>;
        revokeVisualBible(
          input: ProductionRevokeVisualBibleRequest['payload'],
        ): Promise<VisualBibleRelease>;
        saveVisualBible(
          input: ProductionSaveVisualBibleRequest['payload'],
        ): Promise<VisualBibleVersion>;
        startSceneDirectingAgentRun(
          input: ProductionStartSceneDirectingAgentRunRequest['payload'],
        ): Promise<SceneDirectingAgentWorkspace>;
        rejectSceneDirectingAgentCandidate(
          input: ProductionRejectSceneDirectingAgentCandidateRequest['payload'],
        ): Promise<SceneDirectingAgentWorkspace>;
        startSceneShotAgentRun(
          input: ProductionStartSceneShotAgentRunRequest['payload'],
        ): Promise<SceneShotAgentWorkspace>;
        getSceneShotAgentWorkspace(
          projectId: string,
          scriptSceneId: string,
        ): Promise<SceneShotAgentWorkspace>;
        listSceneShotAgentWorkspaces(
          projectId: string,
          limit?: number,
        ): Promise<SceneShotAgentProjectWorkspace>;
        cancelSceneShotAgentRun(
          input: ProductionCancelSceneShotAgentRunRequest['payload'],
        ): Promise<SceneShotAgentWorkspace>;
        adoptSceneShotAgentCandidate(
          input: ProductionAdoptSceneShotAgentCandidateRequest['payload'],
        ): Promise<SceneShotAgentAdoptionResult>;
        rejectSceneShotAgentCandidate(
          input: ProductionRejectSceneShotAgentCandidateRequest['payload'],
        ): Promise<SceneShotAgentWorkspace>;
        startStoryboardPanelAgentRun(
          input: ProductionStartStoryboardPanelAgentRunRequest['payload'],
        ): Promise<StoryboardPanelAgentWorkspace>;
        getStoryboardPanelAgentWorkspace(
          projectId: string,
          scriptSceneId: string,
        ): Promise<StoryboardPanelAgentWorkspace>;
        listStoryboardPanelAgentWorkspaces(
          projectId: string,
          limit?: number,
        ): Promise<StoryboardPanelAgentProjectWorkspace>;
        cancelStoryboardPanelAgentRun(
          input: ProductionCancelStoryboardPanelAgentRunRequest['payload'],
        ): Promise<StoryboardPanelAgentWorkspace>;
        adoptStoryboardPanelAgentCandidate(
          input: ProductionAdoptStoryboardPanelAgentCandidateRequest['payload'],
        ): Promise<StoryboardPanelAgentAdoptionResult>;
        rejectStoryboardPanelAgentCandidate(
          input: ProductionRejectStoryboardPanelAgentCandidateRequest['payload'],
        ): Promise<StoryboardPanelAgentWorkspace>;
      };
      readonly system: {
        getHealth(): Promise<SystemHealthResult>;
      };
    };
  }
}

export {};
