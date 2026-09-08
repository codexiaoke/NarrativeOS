import {
  DIRECTOR_SAVE_VIDEO_PROMPT_OPERATION,
  directorSaveVideoPromptRequestSchema,
} from '@narrativeos/contracts';
import { DirectorWorkbenchService } from './modules/media-generation/application/director-workbench-service';
import {
  DIRECTOR_GET_WORKSPACE_OPERATION,
  DIRECTOR_CONFIRM_SHOT_OPERATION,
  directorGetWorkspaceRequestSchema,
  directorConfirmShotRequestSchema,
} from '@narrativeos/contracts';
import { ComfyUiStoryboardBinding } from './modules/media-generation/application/comfyui-storyboard-binding';
import {
  CREATIVE_DOCUMENT_GET_PRODUCTION_DESIGN_OPERATION,
  CREATIVE_DOCUMENT_WRITE_PRODUCTION_DESIGN_OPERATION,
  CREATIVE_DOCUMENT_RESTORE_PRODUCTION_DESIGN_OPERATION,
  creativeDocumentGetProductionDesignRequestSchema,
  creativeDocumentWriteProductionDesignRequestSchema,
  creativeDocumentRestoreProductionDesignRequestSchema,
} from '@narrativeos/contracts';
import { CreativeProductionSourceService } from './modules/production/source/creative-production-source-service';
import {
  SCREENPLAY_EDIT_TEXT_OPERATION,
  SCREENPLAY_READ_VERSION_OPERATION,
  SCREENPLAY_RESTORE_VERSION_OPERATION,
  screenplayEditTextRequestSchema,
  screenplayReadVersionRequestSchema,
  screenplayRestoreVersionRequestSchema,
} from '@narrativeos/contracts';
import {
  PROJECT_GET_SETTINGS_OPERATION,
  PROJECT_UPDATE_SETTINGS_OPERATION,
  projectGetSettingsRequestSchema,
  projectUpdateSettingsRequestSchema,
} from '@narrativeos/contracts';
import {
  PROJECT_SET_CREATIVE_BRIEF_OPERATION,
  projectSetCreativeBriefRequestSchema,
} from '@narrativeos/contracts';
import { CommandBus, QueryBus } from '@narrativeos/command-bus';
import {
  PROTOCOL_VERSION,
  AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION,
  AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
  ARTIFACT_IMPORT_OPERATION,
  ARTIFACT_LIST_OPERATION,
  ARTIFACT_READ_IMAGE_PREVIEW_OPERATION,
  ARTIFACT_READ_MEDIA_PREVIEW_OPERATION,
  ARTIFACT_RESTORE_OPERATION,
  ARTIFACT_TRASH_OPERATION,
  CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION,
  CREATIVE_DOCUMENT_CHECK_STORY_CONTINUITY_OPERATION,
  CREATIVE_DOCUMENT_REVIEW_CHARACTER_VISUAL_SOURCES_OPERATION,
  CREATIVE_DOCUMENT_RESTORE_CHARACTER_VISUAL_VERSION_OPERATION,
  CREATIVE_DOCUMENT_REVISE_CHARACTER_VISUAL_PROMPT_OPERATION,
  CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION,
  CREATIVE_DOCUMENT_PATCH_STORY_OPERATION,
  CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION,
  CREATIVE_DOCUMENT_WRITE_STORY_OPERATION,
  CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION,
  CREATIVE_DOCUMENT_WRITE_CHARACTER_VISUALS_OPERATION,
  EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_OPERATION,
  EXECUTION_GET_WORKFLOW_CATALOG_OPERATION,
  EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION,
  EXECUTION_MATCH_WORKFLOW_PROFILES_OPERATION,
  EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION,
  EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION,
  EXECUTION_REVOKE_WORKFLOW_PROFILE_OPERATION,
  EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION,
  NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION,
  NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION,
  NARRATIVE_CREATE_PROPOSITION_OPERATION,
  NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION,
  NARRATIVE_COMMIT_MAIN_AGENT_SCREENPLAY_EPISODE_OPERATION,
  NARRATIVE_COMMIT_MAIN_AGENT_STORYLINE_DESIGN_OPERATION,
  NARRATIVE_GET_MAIN_AGENT_STORYLINE_DESIGN_OPERATION,
  NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION,
  NARRATIVE_ASSERT_STORY_FACT_OPERATION,
  NARRATIVE_CREATE_STORY_ENTITY_OPERATION,
  NARRATIVE_END_STORY_ASSERTION_OPERATION,
  NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION,
  NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION,
  NARRATIVE_GET_ONTOLOGY_OPERATION,
  NARRATIVE_GET_PLOT_PLAN_OPERATION,
  NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
  NARRATIVE_GET_DIALOGUE_FLOW_OPERATION,
  NARRATIVE_GET_OVERVIEW_OPERATION,
  NARRATIVE_GET_WORLD_STATE_OPERATION,
  NARRATIVE_INITIALIZE_OPERATION,
  NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION,
  NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
  NARRATIVE_RECORD_STORY_EVENT_OPERATION,
  NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION,
  NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION,
  NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION,
  NARRATIVE_GET_SCRIPT_RELEASES_OPERATION,
  NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION,
  NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION,
  NARRATIVE_SET_CLASSIFICATION_OPERATION,
  narrativeCommitMainAgentStoryCoreRequestSchema,
  narrativeCommitMainAgentCharacterDesignRequestSchema,
  narrativeCommitMainAgentScreenplayEpisodeRequestSchema,
  narrativeCommitMainAgentStorylineDesignRequestSchema,
  narrativeGetMainAgentStorylineDesignRequestSchema,
  NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION,
  NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION,
  NARRATIVE_START_STORY_AGENT_RUN_OPERATION,
  NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION,
  NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION,
  NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION,
  NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
  NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
  NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
  NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION,
  NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION,
  NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION,
  NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_RUN_STORY_VALIDATION_OPERATION,
  NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION,
  NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION,
  NARRATIVE_START_AUTONOMOUS_STORY_CREATION_OPERATION,
  NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_OPERATION,
  NARRATIVE_CANCEL_AUTONOMOUS_STORY_CREATION_OPERATION,
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
  PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_OPERATION,
  NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION,
  NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION,
  NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_OPERATION,
  NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_OPERATION,
  NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_OPERATION,
  STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION,
  STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION,
  STORY_KNOWLEDGE_INITIALIZE_OPERATION,
  PROJECT_CREATE_OPERATION,
  PROJECT_START_AUTONOMOUS_CREATION_OPERATION,
  PROJECT_GET_AUTONOMOUS_CREATION_OPERATION,
  PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION,
  PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION,
  PROJECT_LIST_OPERATION,
  PROJECT_OPEN_OPERATION,
  PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION,
  PROJECT_GET_DELIVERY_BRIEFS_OPERATION,
  PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION,
  PRODUCTION_GET_VISUAL_CLASSIFICATION_OPERATION,
  PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION,
  PRODUCTION_GET_VISUAL_BIBLE_OPERATION,
  PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION,
  PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION,
  PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION,
  PRODUCTION_CREATE_COVERAGE_PLAN_OPERATION,
  PRODUCTION_CREATE_DIRECTING_PROFILE_OPERATION,
  PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_OPERATION,
  PRODUCTION_CREATE_STAGING_PLAN_OPERATION,
  PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_OPERATION,
  PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
  PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_OPERATION,
  PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION,
  PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_OPERATION,
  PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_CREATE_SHOT_PLAN_OPERATION,
  PRODUCTION_CREATE_SHOT_SEQUENCE_OPERATION,
  PRODUCTION_REORDER_SHOT_SEQUENCE_OPERATION,
  PRODUCTION_SPLIT_SHOT_OPERATION,
  PRODUCTION_MERGE_SHOTS_OPERATION,
  PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
  PRODUCTION_CREATE_STORYBOARD_DRAFT_OPERATION,
  PRODUCTION_SAVE_STORYBOARD_DRAFT_OPERATION,
  PRODUCTION_SUBMIT_STORYBOARD_DRAFT_OPERATION,
  PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
  PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION,
  PRODUCTION_RECORD_CONTINUITY_DEVIATION_OPERATION,
  PRODUCTION_CREATE_ANIMATIC_TIMELINE_OPERATION,
  PRODUCTION_PUBLISH_STORYBOARD_RELEASE_OPERATION,
  PRODUCTION_REVOKE_STORYBOARD_RELEASE_OPERATION,
  PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
  PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION,
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
  PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_OPERATION,
  MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
  MEDIA_GENERATION_CANCEL_JOB_OPERATION,
  MEDIA_GENERATION_RETRY_JOB_OPERATION,
  MEDIA_GENERATION_CREATE_JOB_OPERATION,
  MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
  MEDIA_GENERATION_MARK_CONNECTION_CHECKED_OPERATION,
  MEDIA_GENERATION_SAVE_CONNECTION_OPERATION,
  MEDIA_GENERATION_SAVE_PRESET_OPERATION,
  MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION,
  PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION,
  PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION,
  PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_OPERATION,
  LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION,
  SYSTEM_GET_HEALTH_OPERATION,
  createKernelErrorResponse,
  aiProviderGetTextModelSettingsRequestSchema,
  aiProviderSetTextModelSettingsRequestSchema,
  artifactListRequestSchema,
  artifactReadImagePreviewRequestSchema,
  artifactReadMediaPreviewRequestSchema,
  artifactRestoreRequestSchema,
  artifactTrashRequestSchema,
  creativeClassificationGetSnapshotRequestSchema,
  creativeDocumentCheckStoryContinuityRequestSchema,
  creativeDocumentReviseCharacterVisualPromptRequestSchema,
  creativeDocumentGetSeriesContextRequestSchema,
  creativeDocumentReviewCharacterVisualSourcesRequestSchema,
  creativeDocumentRestoreCharacterVisualVersionRequestSchema,
  creativeDocumentPatchStoryRequestSchema,
  creativeDocumentWriteCharactersRequestSchema,
  creativeDocumentWriteStoryRequestSchema,
  creativeDocumentWriteStorylineRequestSchema,
  creativeDocumentWriteCharacterVisualsRequestSchema,
  executionAnalyzeComfyUiWorkflowRequestSchema,
  executionGetWorkflowCatalogRequestSchema,
  executionImportWorkflowCandidateRequestSchema,
  executionMatchWorkflowProfilesRequestSchema,
  executionPublishWorkflowProfileRequestSchema,
  executionReviewWorkflowDependencyRequestSchema,
  executionRevokeWorkflowProfileRequestSchema,
  executionValidateWorkflowCandidateRequestSchema,
  narrativeAnalyzePlotPlanRequestSchema,
  narrativeAnalyzeStructuredScriptRequestSchema,
  narrativeCreatePropositionRequestSchema,
  narrativeAssertStoryFactRequestSchema,
  narrativeCreateStoryEntityRequestSchema,
  narrativeEndStoryAssertionRequestSchema,
  narrativeGetAudienceDisclosureRequestSchema,
  narrativeGetCharacterKnowledgeRequestSchema,
  narrativeGetOntologyRequestSchema,
  narrativeGetPlotPlanRequestSchema,
  narrativeGetStructuredScriptRequestSchema,
  narrativeGetDialogueFlowRequestSchema,
  narrativeGetOverviewRequestSchema,
  narrativeGetWorldStateRequestSchema,
  narrativeInitializeRequestSchema,
  narrativeRegisterSourceDocumentRequestSchema,
  narrativeRegisterTargetRealizationRequestSchema,
  narrativeRecordStoryEventRequestSchema,
  narrativePublishPlotPlanRequestSchema,
  narrativeSaveStructuredScriptRequestSchema,
  narrativePublishScriptReleaseRequestSchema,
  narrativeGetScriptReleasesRequestSchema,
  narrativeRevokeScriptReleaseRequestSchema,
  narrativeAssessScriptReleaseImpactRequestSchema,
  narrativeSetClassificationRequestSchema,
  narrativeSetAudienceDisclosureStateRequestSchema,
  narrativeSetCharacterEpistemicStateRequestSchema,
  narrativeStartStoryAgentRunRequestSchema,
  narrativeGetStoryAgentWorkspaceRequestSchema,
  narrativeCancelStoryAgentRunRequestSchema,
  narrativeAdoptStoryAgentCandidateRequestSchema,
  narrativeRejectStoryAgentCandidateRequestSchema,
  narrativeStartCreativeBriefAgentRunRequestSchema,
  narrativeGetCreativeBriefAgentWorkspaceRequestSchema,
  narrativeCancelCreativeBriefAgentRunRequestSchema,
  narrativeAdoptCreativeBriefAgentCandidateRequestSchema,
  narrativeRejectCreativeBriefAgentCandidateRequestSchema,
  narrativeGetStoryWorkflowRequestSchema,
  narrativeActivateStoryWorkflowStageRequestSchema,
  narrativeCompleteStoryWorkflowStageRequestSchema,
  narrativeStartCurrentStoryStageAgentRunRequestSchema,
  narrativeStartStoryStageAgentRunRequestSchema,
  narrativeGetStoryStageAgentWorkspaceRequestSchema,
  narrativeCancelStoryStageAgentRunRequestSchema,
  narrativeAdoptStoryStageAgentCandidateRequestSchema,
  narrativeRejectStoryStageAgentCandidateRequestSchema,
  narrativeStartStoryPlotStageAgentRunRequestSchema,
  narrativeGetStoryPlotStageAgentWorkspaceRequestSchema,
  narrativeCancelStoryPlotStageAgentRunRequestSchema,
  narrativeAdoptStoryPlotStageAgentCandidateRequestSchema,
  narrativeRejectStoryPlotStageAgentCandidateRequestSchema,
  narrativeRunStoryValidationRequestSchema,
  narrativeGetStoryFinalizationWorkspaceRequestSchema,
  narrativeCreateScriptHandoffRequestSchema,
  narrativeStartAutonomousStoryCreationRequestSchema,
  narrativeGetAutonomousStoryCreationRequestSchema,
  narrativeCancelAutonomousStoryCreationRequestSchema,
  productionStartAutonomousSceneCreationRequestSchema,
  productionGetAutonomousSceneCreationRequestSchema,
  productionCancelAutonomousSceneCreationRequestSchema,
  narrativeStartScreenplayAgentRunRequestSchema,
  narrativeGetScreenplayAgentWorkspaceRequestSchema,
  narrativeCancelScreenplayAgentRunRequestSchema,
  narrativeAdoptScreenplayAgentCandidateRequestSchema,
  narrativeRejectScreenplayAgentCandidateRequestSchema,
  narrativeStartScreenplayGenerationBatchRequestSchema,
  narrativeCancelScreenplayGenerationBatchRequestSchema,
  narrativeRetryScreenplayGenerationEntryRequestSchema,
  storyKnowledgeCommitChangeSetRequestSchema,
  storyKnowledgeGetSnapshotRequestSchema,
  storyKnowledgeInitializeRequestSchema,
  projectCreateRequestSchema,
  projectStartAutonomousCreationRequestSchema,
  projectGetAutonomousCreationRequestSchema,
  projectResumeAutonomousCreationRequestSchema,
  projectCancelAutonomousCreationRequestSchema,
  projectListRequestSchema,
  projectOpenRequestSchema,
  projectPublishDeliveryBriefRequestSchema,
  projectGetDeliveryBriefsRequestSchema,
  projectRevokeDeliveryBriefRequestSchema,
  productionGetVisualClassificationRequestSchema,
  productionSetVisualClassificationRequestSchema,
  productionGetVisualBibleRequestSchema,
  productionPublishVisualBibleRequestSchema,
  productionRevokeVisualBibleRequestSchema,
  productionSaveVisualBibleRequestSchema,
  productionCreateCoveragePlanRequestSchema,
  productionCreateDirectingProfileRequestSchema,
  productionCreateSceneDramaticAnalysisRequestSchema,
  productionCreateStagingPlanRequestSchema,
  productionGetDirectingWorkspaceRequestSchema,
  productionStartSceneDirectingAgentRunRequestSchema,
  productionGetSceneDirectingAgentWorkspaceRequestSchema,
  productionListSceneDirectingAgentWorkspacesRequestSchema,
  productionCancelSceneDirectingAgentRunRequestSchema,
  productionAdoptSceneDirectingAgentCandidateRequestSchema,
  productionRejectSceneDirectingAgentCandidateRequestSchema,
  productionStartSceneShotAgentRunRequestSchema,
  productionGetSceneShotAgentWorkspaceRequestSchema,
  productionListSceneShotAgentWorkspacesRequestSchema,
  productionCancelSceneShotAgentRunRequestSchema,
  productionAdoptSceneShotAgentCandidateRequestSchema,
  productionRejectSceneShotAgentCandidateRequestSchema,
  productionStartStoryboardPanelAgentRunRequestSchema,
  productionGetStoryboardPanelAgentWorkspaceRequestSchema,
  productionListStoryboardPanelAgentWorkspacesRequestSchema,
  productionCancelStoryboardPanelAgentRunRequestSchema,
  productionAdoptStoryboardPanelAgentCandidateRequestSchema,
  productionRejectStoryboardPanelAgentCandidateRequestSchema,
  productionCreateShotPlanRequestSchema,
  productionCreateShotSequenceRequestSchema,
  productionReorderShotSequenceRequestSchema,
  productionSplitShotRequestSchema,
  productionMergeShotsRequestSchema,
  productionGetShotWorkspaceRequestSchema,
  productionCreateStoryboardDraftRequestSchema,
  productionSaveStoryboardDraftRequestSchema,
  productionSubmitStoryboardDraftRequestSchema,
  productionGetStoryboardWorkspaceRequestSchema,
  productionEvaluateStoryboardContinuityRequestSchema,
  productionRecordContinuityDeviationRequestSchema,
  productionCreateAnimaticTimelineRequestSchema,
  productionPublishStoryboardReleaseRequestSchema,
  productionRevokeStoryboardReleaseRequestSchema,
  productionGetStoryboardReleaseWorkspaceRequestSchema,
  productionPrepareSceneMediaHandoffRequestSchema,
  productionGetSceneMediaHandoffRequestSchema,
  productionStartScenePanelImageGenerationRequestSchema,
  productionGetScenePanelImageGenerationRequestSchema,
  productionRetryScenePanelImageGenerationRequestSchema,
  productionCancelScenePanelImageGenerationRequestSchema,
  libraryGetDirectingKnowledgeCatalogRequestSchema,
  projectBindDirectingKnowledgeRequestSchema,
  projectRollbackDirectingKnowledgeRequestSchema,
  projectGetDirectingKnowledgeBindingRequestSchema,
  libraryEvaluateDirectingRulesRequestSchema,
  mediaGenerationAdoptCandidateRequestSchema,
  mediaGenerationCancelJobRequestSchema,
  mediaGenerationRetryJobRequestSchema,
  mediaGenerationCreateJobRequestSchema,
  mediaGenerationGetWorkspaceRequestSchema,
  mediaGenerationMarkConnectionCheckedRequestSchema,
  mediaGenerationSaveConnectionRequestSchema,
  mediaGenerationSavePresetRequestSchema,
  mediaGenerationSavePromptTemplateRequestSchema,
  kernelRequestSchema,
  systemHealthResultSchema,
  type ProtocolError,
} from '@narrativeos/contracts';
import {
  INTERNAL_ARTIFACT_READ_WORKFLOW_OPERATION,
  INTERNAL_MEDIA_GENERATION_ADD_CANDIDATE_OPERATION,
  INTERNAL_MEDIA_GENERATION_START_ATTEMPT_OPERATION,
  INTERNAL_MEDIA_GENERATION_UPDATE_ATTEMPT_OPERATION,
  internalArtifactReadWorkflowRequestSchema,
  internalArtifactImportRequestSchema,
  internalMediaGenerationAddCandidateRequestSchema,
  internalMediaGenerationStartAttemptRequestSchema,
  internalMediaGenerationUpdateAttemptRequestSchema,
  internalKernelRequestSchema,
  internalKernelResponseSchema,
  type InternalKernelRequest,
  type InternalKernelResponse,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';

import {
  createDeliveryBriefService,
  createWorkspaceProjectService,
  createDirectingKnowledgeBindingService,
  WorkspaceProjectError,
} from './modules/workspace-project';
import {
  DirectingKnowledgeError,
  createDirectingKnowledgeLibraryService,
  createDirectingRuleEvaluationService,
} from './modules/library';
import { ArtifactError, createArtifactService } from './modules/artifact';
import { WorkflowCatalogError, createWorkflowCatalogService } from './modules/execution';
import {
  CreativeDocumentError,
  createCharacterDocumentService,
  createCharacterVisualDocumentService,
  createProductionDesignDocumentService,
  createCreativeDocumentService,
  type CreativeDocumentCommittedEvent,
  createScreenplayDocumentService,
  createStoryDocumentService,
  createStorylineDocumentService,
} from './modules/creative-document';
import { PromptAssetError, PromptAssetService } from './modules/prompt-asset';
import { MediaGenerationError, MediaGenerationService } from './modules/media-generation';
import {
  NarrativeError,
  createNarrativeCognitionService,
  createNarrativePlotService,
  createStructuredScriptService,
  createScriptReleaseService,
  createNarrativeService,
  createMainAgentCharacterService,
  createMainAgentStorylineService,
  createMainAgentStoryService,
  createTemporalNarrativeGraphService,
  createStoryAgentService,
  createStoryStageAgentService,
  createStoryPlotStageAgentService,
  createStoryWorkflowService,
  createCurrentStoryStageAgentService,
  createAutonomousStoryCreationService,
  createStoryFinalizationService,
  createScreenplayAgentService,
  createCreativeBriefAgentService,
  createCreativeBriefResearchService,
} from './modules/narrative';
import { StoryKnowledgeError, StoryKnowledgeService } from './modules/story-knowledge';
import {
  createAutonomousProductionFoundationService,
  createAutonomousProjectCreationService,
} from './modules/autonomous-project-creation';
import type { AgentRuntimePort } from './platform/agent-runtime/agent-runtime-port';
import type { ImageGenerationRuntimePort } from './platform/image-generation-runtime/image-generation-runtime-port';
import type { ResearchRuntimePort } from './platform/research-runtime/research-runtime-port';
import {
  ProductionDirectingError,
  ProductionShotError,
  ProductionStoryboardError,
  ProductionMediaGenerationError,
  ProductionVisualError,
  createDirectingPlansService,
  createSceneDirectingAgentService,
  createSceneShotAgentService,
  createShotContractsService,
  createStoryboardPanelsService,
  createStoryboardPanelAgentService,
  createAutonomousSceneCreationService,
  createStoryboardReleaseService,
  createSceneMediaGenerationHandoffService,
  createScenePanelImageGenerationService,
  createVisualBibleService,
  createVisualClassificationService,
} from './modules/production';
import { composeCreativeClassificationSnapshot } from './read-models/creative-classification';

export interface KernelService {
  close(): Promise<void>;
  handle(message: unknown): Promise<InternalKernelResponse | undefined>;
}

export async function createKernelService(options: {
  readonly onCreativeDocumentsCommitted?:
    ((events: readonly CreativeDocumentCommittedEvent[]) => void) | undefined;
  readonly agentRuntime?: AgentRuntimePort;
  readonly imageGenerationRuntime?: ImageGenerationRuntimePort;
  readonly logger: Logger;
  readonly researchRuntime?: ResearchRuntimePort;
  readonly startedAt?: string;
  readonly workspaceRoot: string;
}): Promise<KernelService> {
  const commandBus = new CommandBus();
  const queryBus = new QueryBus();
  const startedAt = options.startedAt ?? new Date().toISOString();
  const workspaceProjects = await createWorkspaceProjectService({
    logger: options.logger,
    workspaceRoot: options.workspaceRoot,
  });
  const creativeDocuments = createCreativeDocumentService({
    projectScopes: workspaceProjects,
    onCommitted: (events) => {
      try {
        options.onCreativeDocumentsCommitted?.(events);
      } catch {
        options.logger.warn('creative-document.notification-failed');
      }
    },
  });
  const storyDocuments = createStoryDocumentService({
    documents: creativeDocuments,
    projects: workspaceProjects,
  });
  const characterDocuments = createCharacterDocumentService({
    documents: creativeDocuments,
    projects: workspaceProjects,
  });
  const promptAssets = new PromptAssetService({
    projectScopes: workspaceProjects,
    workspaceRoot: options.workspaceRoot,
  });
  const productionDesignDocuments = createProductionDesignDocumentService({
    documents: creativeDocuments,
  });
  const characterVisualDocuments = createCharacterVisualDocumentService({
    documents: creativeDocuments,
    prompts: promptAssets,
  });
  const storylineDocuments = createStorylineDocumentService({
    documents: creativeDocuments,
    projects: workspaceProjects,
  });
  const storyKnowledge = new StoryKnowledgeService(workspaceProjects);
  const screenplayDocuments = createScreenplayDocumentService({
    documents: creativeDocuments,
    knowledge: storyKnowledge,
    projects: workspaceProjects,
  });
  const artifacts = await createArtifactService({
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const workflowCatalog = createWorkflowCatalogService({
    artifacts,
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const mediaGeneration = new MediaGenerationService({
    assertVideo: (projectId, manifest, input, workflowProfileVersionId) =>
      directorWorkbench.assertVideo(projectId, manifest, input, workflowProfileVersionId),
    projectScopes: workspaceProjects,
    readWorkflowProfile: (projectId, versionId) => workflowCatalog.getProfile(projectId, versionId),
    workspaceRoot: options.workspaceRoot,
  });
  const directingKnowledgeLibrary = createDirectingKnowledgeLibraryService({
    logger: options.logger,
    workspaceRoot: options.workspaceRoot,
  });
  const directingKnowledgeBindings = createDirectingKnowledgeBindingService({
    library: directingKnowledgeLibrary,
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const directingRuleEvaluation = createDirectingRuleEvaluationService({
    bindings: directingKnowledgeBindings,
    library: directingKnowledgeLibrary,
    logger: options.logger,
  });
  const narrative = createNarrativeService({
    artifacts,
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const mainAgentStories = createMainAgentStoryService({
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const mainAgentCharacters = createMainAgentCharacterService({
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const mainAgentStorylines = createMainAgentStorylineService({
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const narrativeGraph = createTemporalNarrativeGraphService({
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const narrativeCognition = createNarrativeCognitionService({
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const narrativePlot = createNarrativePlotService({
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const storyWorkflows = createStoryWorkflowService({
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const creativeBriefResearch = createCreativeBriefResearchService({
    logger: options.logger,
    projectPolicy: workspaceProjects,
    projectScopes: workspaceProjects,
    runtime: options.researchRuntime ?? unavailableResearchRuntime,
  });
  const creativeBriefAgents = createCreativeBriefAgentService({
    logger: options.logger,
    narrative,
    projectPolicy: workspaceProjects,
    projectScopes: workspaceProjects,
    research: creativeBriefResearch,
    runtime: options.agentRuntime ?? unavailableAgentRuntime,
    workflows: storyWorkflows,
  });
  const storyAgents = createStoryAgentService({
    creativeBriefs: creativeBriefAgents,
    logger: options.logger,
    narrative,
    plots: narrativePlot,
    projectPolicy: workspaceProjects,
    projectScopes: workspaceProjects,
    runtime: options.agentRuntime ?? unavailableAgentRuntime,
    worldState: narrativeGraph,
    workflows: storyWorkflows,
  });
  const storyStageAgents = createStoryStageAgentService({
    logger: options.logger,
    narrative,
    plots: narrativePlot,
    projectPolicy: workspaceProjects,
    projectScopes: workspaceProjects,
    runtime: options.agentRuntime ?? unavailableAgentRuntime,
    worldState: narrativeGraph,
    workflows: storyWorkflows,
  });
  const storyPlotStageAgents = createStoryPlotStageAgentService({
    logger: options.logger,
    narrative,
    plots: narrativePlot,
    projectPolicy: workspaceProjects,
    projectScopes: workspaceProjects,
    runtime: options.agentRuntime ?? unavailableAgentRuntime,
    worldState: narrativeGraph,
    workflows: storyWorkflows,
  });
  const currentStoryStageAgents = createCurrentStoryStageAgentService({
    creativeBriefAgents,
    narrative,
    plots: narrativePlot,
    projectPolicy: workspaceProjects,
    storyAgents,
    storyPlotStageAgents,
    storyStageAgents,
    workflows: storyWorkflows,
  });
  const storyFinalization = createStoryFinalizationService({
    logger: options.logger,
    narrative,
    plots: narrativePlot,
    projectScopes: workspaceProjects,
    workflows: storyWorkflows,
    worldState: narrativeGraph,
  });
  const autonomousStoryCreation = createAutonomousStoryCreationService({
    creativeBriefs: creativeBriefAgents,
    currentStages: currentStoryStageAgents,
    finalization: storyFinalization,
    logger: options.logger,
    plotStages: storyPlotStageAgents,
    projectScopes: workspaceProjects,
    storyCore: storyAgents,
    storyStages: storyStageAgents,
    workflows: storyWorkflows,
  });
  const structuredScript = createStructuredScriptService({
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const screenplayAgents = createScreenplayAgentService({
    finalization: storyFinalization,
    logger: options.logger,
    narrative,
    plots: narrativePlot,
    projectPolicy: workspaceProjects,
    projectScopes: workspaceProjects,
    runtime: options.agentRuntime ?? unavailableAgentRuntime,
    scripts: structuredScript,
    worldState: narrativeGraph,
  });
  const deliveryBriefs = createDeliveryBriefService({
    logger: options.logger,
    projectScopes: workspaceProjects,
  });
  const scriptReleases = createScriptReleaseService({
    deliveryBriefs,
    logger: options.logger,
    narrative,
    plots: narrativePlot,
    projectScopes: workspaceProjects,
    structuredScripts: structuredScript,
  });
  const visualClassification = createVisualClassificationService({
    deliveryBriefs,
    logger: options.logger,
    projectScopes: workspaceProjects,
    scriptReleases,
  });
  const visualBible = createVisualBibleService({
    artifacts,
    logger: options.logger,
    projectScopes: workspaceProjects,
    scriptReleases,
    structuredScripts: structuredScript,
    visualClassifications: visualClassification,
    worldState: narrativeGraph,
  });
  const creativeProductionSource = new CreativeProductionSourceService({
    documents: creativeDocuments,
    projects: workspaceProjects,
    deliveries: deliveryBriefs,
  });
  const directingPlans = createDirectingPlansService({
    creativeSource: creativeProductionSource,
    deliveryBriefs,
    directingBindings: directingKnowledgeBindings,
    directingKnowledge: directingKnowledgeLibrary,
    logger: options.logger,
    projectScopes: workspaceProjects,
    scriptReleases,
    structuredScripts: structuredScript,
    visualBibles: visualBible,
    worldState: narrativeGraph,
  });
  const sceneDirectingAgents = createSceneDirectingAgentService({
    directingPlans,
    logger: options.logger,
    projectPolicy: workspaceProjects,
    projectScopes: workspaceProjects,
    runtime: options.agentRuntime ?? unavailableAgentRuntime,
  });
  const shotContracts = createShotContractsService({
    creativeSource: creativeProductionSource,
    deliveryBriefs,
    directingKnowledge: directingKnowledgeLibrary,
    directingPlans,
    logger: options.logger,
    projectScopes: workspaceProjects,
    visualBibles: visualBible,
  });
  const sceneShotAgents = createSceneShotAgentService({
    logger: options.logger,
    projectPolicy: workspaceProjects,
    projectScopes: workspaceProjects,
    runtime: options.agentRuntime ?? unavailableAgentRuntime,
    shots: shotContracts,
  });
  const storyboardPanels = createStoryboardPanelsService({
    artifacts,
    logger: options.logger,
    projectScopes: workspaceProjects,
    shots: shotContracts,
  });
  const storyboardPanelAgents = createStoryboardPanelAgentService({
    logger: options.logger,
    panels: storyboardPanels,
    projectPolicy: workspaceProjects,
    projectScopes: workspaceProjects,
    runtime: options.agentRuntime ?? unavailableAgentRuntime,
  });
  const storyboardRelease = createStoryboardReleaseService({
    artifacts,
    logger: options.logger,
    panels: storyboardPanels,
    projectScopes: workspaceProjects,
    shots: shotContracts,
  });
  const autonomousSceneCreation = createAutonomousSceneCreationService({
    formalDirecting: directingPlans,
    formalShots: shotContracts,
    directing: sceneDirectingAgents,
    logger: options.logger,
    panels: storyboardPanelAgents,
    projectScopes: workspaceProjects,
    releases: storyboardRelease,
    shots: sceneShotAgents,
  });
  const autonomousProductionFoundation = createAutonomousProductionFoundationService({
    deliveryBriefs,
    directingBindings: directingKnowledgeBindings,
    logger: options.logger,
    projects: workspaceProjects,
    scriptReleases,
    visualBibles: visualBible,
    visualClassifications: visualClassification,
  });
  const autonomousProjectCreation = createAutonomousProjectCreationService({
    logger: options.logger,
    productionFoundation: autonomousProductionFoundation,
    projectScopes: workspaceProjects,
    scenes: autonomousSceneCreation,
    screenplays: screenplayAgents,
    scripts: structuredScript,
    stories: autonomousStoryCreation,
    storyboards: storyboardPanels,
  });
  const sceneMediaGenerationHandoffs = createSceneMediaGenerationHandoffService({
    logger: options.logger,
    panels: storyboardPanels,
    projectPolicy: workspaceProjects,
    projectScopes: workspaceProjects,
    releases: storyboardRelease,
    shots: shotContracts,
  });
  const directorWorkbench = new DirectorWorkbenchService({
    projectScopes: workspaceProjects,
    directing: directingPlans,
    shots: shotContracts,
    panels: storyboardPanels,
    handoffs: sceneMediaGenerationHandoffs,
  });
  queryBus.register(DIRECTOR_GET_WORKSPACE_OPERATION, async (payload) =>
    directorWorkbench.getWorkspace(
      directorGetWorkspaceRequestSchema.shape.payload.parse(payload).projectId,
    ),
  );
  commandBus.register(DIRECTOR_SAVE_VIDEO_PROMPT_OPERATION, async (payload) =>
    directorWorkbench.saveVideoPrompt(
      directorSaveVideoPromptRequestSchema.shape.payload.parse(payload),
    ),
  );
  commandBus.register(DIRECTOR_CONFIRM_SHOT_OPERATION, async (payload) =>
    directorWorkbench.confirm(directorConfirmShotRequestSchema.shape.payload.parse(payload)),
  );
  const comfyStoryboard = new ComfyUiStoryboardBinding(
    mediaGeneration,
    sceneMediaGenerationHandoffs,
    storyboardPanels,
  );
  const scenePanelImages = createScenePanelImageGenerationService({
    artifacts,
    handoffs: sceneMediaGenerationHandoffs,
    logger: options.logger,
    panels: storyboardPanels,
    projectScopes: workspaceProjects,
    runtime: options.imageGenerationRuntime ?? unavailableImageGenerationRuntime,
  });

  commandBus.register(PROJECT_CREATE_OPERATION, async (payload) => {
    const input = projectCreateRequestSchema.shape.payload.parse(payload);
    return workspaceProjects.createProject(input);
  });
  queryBus.register(CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION, async (payload) => {
    const input = creativeDocumentGetSeriesContextRequestSchema.shape.payload.parse(payload);
    const [context, screenplays, screenplayVersions, screenplayQuality] = await Promise.all([
      storyDocuments.readContext(input.projectId),
      screenplayDocuments.read(input.projectId),
      screenplayDocuments.readVersions(input.projectId),
      screenplayDocuments.checkQuality(input.projectId),
    ]);
    return { ...context, screenplayQuality, screenplayVersions, screenplays };
  });
  commandBus.register(CREATIVE_DOCUMENT_WRITE_STORY_OPERATION, async (payload) => {
    return storyDocuments.write(
      creativeDocumentWriteStoryRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(SCREENPLAY_EDIT_TEXT_OPERATION, async (payload) => {
    return screenplayDocuments.editText(
      screenplayEditTextRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(SCREENPLAY_READ_VERSION_OPERATION, async (payload) =>
    screenplayDocuments.readVersion(
      screenplayReadVersionRequestSchema.shape.payload.parse(payload),
    ),
  );
  commandBus.register(SCREENPLAY_RESTORE_VERSION_OPERATION, async (payload) =>
    screenplayDocuments.restoreVersion(
      screenplayRestoreVersionRequestSchema.shape.payload.parse(payload),
    ),
  );
  commandBus.register(CREATIVE_DOCUMENT_PATCH_STORY_OPERATION, async (payload) => {
    return storyDocuments.patch(
      creativeDocumentPatchStoryRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION, async (payload) => {
    return characterDocuments.write(
      creativeDocumentWriteCharactersRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION, async (payload) => {
    const episodes = await storylineDocuments.write(
      creativeDocumentWriteStorylineRequestSchema.shape.payload.parse(payload),
    );
    return {
      episodes,
      affectedEpisodeNumbers: episodes[0]?.document.current.changeSet.affectedEpisodeNumbers ?? [],
    };
  });
  queryBus.register(CREATIVE_DOCUMENT_GET_PRODUCTION_DESIGN_OPERATION, async (payload) => {
    const input = creativeDocumentGetProductionDesignRequestSchema.shape.payload.parse(payload);
    return productionDesignDocuments.getContext(input.projectId);
  });
  commandBus.register(CREATIVE_DOCUMENT_WRITE_PRODUCTION_DESIGN_OPERATION, async (payload) =>
    productionDesignDocuments.write(
      creativeDocumentWriteProductionDesignRequestSchema.shape.payload.parse(payload),
    ),
  );
  commandBus.register(CREATIVE_DOCUMENT_RESTORE_PRODUCTION_DESIGN_OPERATION, async (payload) =>
    productionDesignDocuments.restoreVersion(
      creativeDocumentRestoreProductionDesignRequestSchema.shape.payload.parse(payload),
    ),
  );
  commandBus.register(
    CREATIVE_DOCUMENT_REVIEW_CHARACTER_VISUAL_SOURCES_OPERATION,
    async (payload) =>
      characterVisualDocuments.reviewSources(
        creativeDocumentReviewCharacterVisualSourcesRequestSchema.shape.payload.parse(payload),
      ),
  );
  commandBus.register(CREATIVE_DOCUMENT_WRITE_CHARACTER_VISUALS_OPERATION, async (payload) => {
    return characterVisualDocuments.write(
      creativeDocumentWriteCharacterVisualsRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(
    CREATIVE_DOCUMENT_RESTORE_CHARACTER_VISUAL_VERSION_OPERATION,
    async (payload) => {
      return characterVisualDocuments.restoreVersion(
        creativeDocumentRestoreCharacterVisualVersionRequestSchema.shape.payload.parse(payload),
      );
    },
  );
  commandBus.register(
    CREATIVE_DOCUMENT_REVISE_CHARACTER_VISUAL_PROMPT_OPERATION,
    async (payload) => {
      return characterVisualDocuments.revisePrompt(
        creativeDocumentReviseCharacterVisualPromptRequestSchema.shape.payload.parse(payload),
      );
    },
  );
  queryBus.register(CREATIVE_DOCUMENT_CHECK_STORY_CONTINUITY_OPERATION, async (payload) => {
    const input = creativeDocumentCheckStoryContinuityRequestSchema.shape.payload.parse(payload);
    return storyDocuments.checkContinuity(input.projectId);
  });
  queryBus.register(AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION, async (payload) => {
    aiProviderGetTextModelSettingsRequestSchema.shape.payload.parse(payload);
    return workspaceProjects.getTextModelSettings();
  });
  commandBus.register(AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION, async (payload) => {
    return workspaceProjects.setTextModelSettings(
      aiProviderSetTextModelSettingsRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PROJECT_LIST_OPERATION, async (payload) => {
    const input = projectListRequestSchema.shape.payload.parse(payload);
    return { items: await workspaceProjects.listProjects(input.limit) };
  });
  queryBus.register(PROJECT_GET_SETTINGS_OPERATION, async (payload) =>
    workspaceProjects.getSettings(
      projectGetSettingsRequestSchema.shape.payload.parse(payload).projectId,
    ),
  );
  commandBus.register(PROJECT_UPDATE_SETTINGS_OPERATION, async (payload) =>
    workspaceProjects.updateSettings(
      projectUpdateSettingsRequestSchema.shape.payload.parse(payload),
    ),
  );
  commandBus.register(PROJECT_SET_CREATIVE_BRIEF_OPERATION, async (payload) =>
    workspaceProjects.setCreativeBrief(
      projectSetCreativeBriefRequestSchema.shape.payload.parse(payload),
    ),
  );
  queryBus.register(PROJECT_OPEN_OPERATION, async (payload) => {
    const input = projectOpenRequestSchema.shape.payload.parse(payload);
    return workspaceProjects.openProject(input.projectId);
  });
  commandBus.register(PROJECT_START_AUTONOMOUS_CREATION_OPERATION, async (payload) => {
    return autonomousProjectCreation.start(
      projectStartAutonomousCreationRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PROJECT_GET_AUTONOMOUS_CREATION_OPERATION, async (payload) => {
    return autonomousProjectCreation.get(
      projectGetAutonomousCreationRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION, async (payload) => {
    return autonomousProjectCreation.resume(
      projectResumeAutonomousCreationRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION, async (payload) => {
    return autonomousProjectCreation.cancel(
      projectCancelAutonomousCreationRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION, async (payload) => {
    return deliveryBriefs.publish(
      projectPublishDeliveryBriefRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PROJECT_GET_DELIVERY_BRIEFS_OPERATION, async (payload) => {
    return deliveryBriefs.get(projectGetDeliveryBriefsRequestSchema.shape.payload.parse(payload));
  });
  commandBus.register(PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION, async (payload) => {
    return deliveryBriefs.revoke(
      projectRevokeDeliveryBriefRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(ARTIFACT_IMPORT_OPERATION, async (payload) => {
    const input = internalArtifactImportRequestSchema.shape.payload.parse(payload);
    return artifacts.importArtifact(input);
  });
  queryBus.register(INTERNAL_ARTIFACT_READ_WORKFLOW_OPERATION, async (payload) => {
    const input = internalArtifactReadWorkflowRequestSchema.shape.payload.parse(payload);
    const resolved = await artifacts.readVerifiedJsonArtifact(input.projectId, input.artifactId);
    return {
      artifactId: resolved.artifact.artifactId,
      json: JSON.parse(resolved.text) as Readonly<Record<string, unknown>>,
      sha256: resolved.artifact.sha256,
    };
  });
  queryBus.register(ARTIFACT_LIST_OPERATION, async (payload) => {
    const input = artifactListRequestSchema.shape.payload.parse(payload);
    return { items: await artifacts.listArtifacts(input.projectId, input.state, input.limit) };
  });
  queryBus.register(ARTIFACT_READ_IMAGE_PREVIEW_OPERATION, async (payload) => {
    const input = artifactReadImagePreviewRequestSchema.shape.payload.parse(payload);
    return artifacts.readImagePreview(input.projectId, input.artifactId);
  });
  queryBus.register(ARTIFACT_READ_MEDIA_PREVIEW_OPERATION, async (payload) => {
    const input = artifactReadMediaPreviewRequestSchema.shape.payload.parse(payload);
    return artifacts.readMediaPreview(input.projectId, input.artifactId);
  });
  commandBus.register(ARTIFACT_TRASH_OPERATION, async (payload) => {
    const input = artifactTrashRequestSchema.shape.payload.parse(payload);
    return artifacts.trashArtifact(input);
  });
  commandBus.register(ARTIFACT_RESTORE_OPERATION, async (payload) => {
    const input = artifactRestoreRequestSchema.shape.payload.parse(payload);
    return artifacts.restoreArtifact(input);
  });
  queryBus.register(MEDIA_GENERATION_GET_WORKSPACE_OPERATION, async (payload) => {
    const input = mediaGenerationGetWorkspaceRequestSchema.shape.payload.parse(payload);
    return mediaGeneration.getWorkspace(input.projectId);
  });
  commandBus.register(MEDIA_GENERATION_SAVE_CONNECTION_OPERATION, async (payload) => {
    return mediaGeneration.saveConnection(
      mediaGenerationSaveConnectionRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(MEDIA_GENERATION_MARK_CONNECTION_CHECKED_OPERATION, async (payload) => {
    return mediaGeneration.markConnectionChecked(
      mediaGenerationMarkConnectionCheckedRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION, async (payload) => {
    return mediaGeneration.savePromptTemplate(
      mediaGenerationSavePromptTemplateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(MEDIA_GENERATION_SAVE_PRESET_OPERATION, async (payload) => {
    return mediaGeneration.savePreset(
      mediaGenerationSavePresetRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(MEDIA_GENERATION_CREATE_JOB_OPERATION, async (payload) => {
    return comfyStoryboard.createJob(
      mediaGenerationCreateJobRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(INTERNAL_MEDIA_GENERATION_START_ATTEMPT_OPERATION, async (payload) => {
    return mediaGeneration.startAttempt(
      internalMediaGenerationStartAttemptRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(INTERNAL_MEDIA_GENERATION_UPDATE_ATTEMPT_OPERATION, async (payload) => {
    const input = internalMediaGenerationUpdateAttemptRequestSchema.shape.payload.parse(payload);
    return mediaGeneration.updateAttempt({
      attemptId: input.attemptId,
      ...(input.errorCode === undefined ? {} : { errorCode: input.errorCode }),
      ...(input.errorMessage === undefined ? {} : { errorMessage: input.errorMessage }),
      ...(input.externalJobId === undefined ? {} : { externalJobId: input.externalJobId }),
      ...(input.externalMetadata === undefined ? {} : { externalMetadata: input.externalMetadata }),
      progress: input.progress,
      projectId: input.projectId,
      status: input.status,
    });
  });
  commandBus.register(INTERNAL_MEDIA_GENERATION_ADD_CANDIDATE_OPERATION, async (payload) => {
    return mediaGeneration.addCandidate(
      internalMediaGenerationAddCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(MEDIA_GENERATION_CANCEL_JOB_OPERATION, async (payload) => {
    const input = mediaGenerationCancelJobRequestSchema.shape.payload.parse(payload);
    return mediaGeneration.requestCancel(input.projectId, input.jobId);
  });
  commandBus.register(MEDIA_GENERATION_RETRY_JOB_OPERATION, async (payload) => {
    const input = mediaGenerationRetryJobRequestSchema.shape.payload.parse(payload);
    return mediaGeneration.requestRetry(input.projectId, input.jobId);
  });
  commandBus.register(MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION, async (payload) => {
    return comfyStoryboard.adoptCandidate(
      mediaGenerationAdoptCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_INITIALIZE_OPERATION, async (payload) => {
    const input = narrativeInitializeRequestSchema.shape.payload.parse(payload);
    return narrative.initialize(input);
  });
  commandBus.register(NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION, async (payload) => {
    return mainAgentStories.commit(
      narrativeCommitMainAgentStoryCoreRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION, async (payload) => {
    return mainAgentCharacters.commit(
      narrativeCommitMainAgentCharacterDesignRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_COMMIT_MAIN_AGENT_STORYLINE_DESIGN_OPERATION, async (payload) => {
    return mainAgentStorylines.commit(
      narrativeCommitMainAgentStorylineDesignRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_COMMIT_MAIN_AGENT_SCREENPLAY_EPISODE_OPERATION, async (payload) => {
    const input =
      narrativeCommitMainAgentScreenplayEpisodeRequestSchema.shape.payload.parse(payload);
    return (await screenplayDocuments.commit(input)).result;
  });
  queryBus.register(NARRATIVE_GET_MAIN_AGENT_STORYLINE_DESIGN_OPERATION, async (payload) => {
    const input = narrativeGetMainAgentStorylineDesignRequestSchema.shape.payload.parse(payload);
    return { storylineDesign: await mainAgentStorylines.get(input.projectId) };
  });
  queryBus.register(NARRATIVE_GET_OVERVIEW_OPERATION, async (payload) => {
    const input = narrativeGetOverviewRequestSchema.shape.payload.parse(payload);
    return narrative.getOverview(input.projectId);
  });
  queryBus.register(NARRATIVE_GET_ONTOLOGY_OPERATION, async (payload) => {
    const input = narrativeGetOntologyRequestSchema.shape.payload.parse(payload);
    return narrative.getOntology(input.projectId);
  });
  commandBus.register(NARRATIVE_CREATE_STORY_ENTITY_OPERATION, async (payload) => {
    return narrativeGraph.createStoryEntity(
      narrativeCreateStoryEntityRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_RECORD_STORY_EVENT_OPERATION, async (payload) => {
    return narrativeGraph.recordStoryEvent(
      narrativeRecordStoryEventRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_ASSERT_STORY_FACT_OPERATION, async (payload) => {
    return narrativeGraph.assertStoryFact(
      narrativeAssertStoryFactRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_END_STORY_ASSERTION_OPERATION, async (payload) => {
    return narrativeGraph.endStoryAssertion(
      narrativeEndStoryAssertionRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_WORLD_STATE_OPERATION, async (payload) => {
    return narrativeGraph.getWorldState(
      narrativeGetWorldStateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(STORY_KNOWLEDGE_INITIALIZE_OPERATION, async (payload) => {
    const input = storyKnowledgeInitializeRequestSchema.shape.payload.parse(payload);
    return storyKnowledge.initializeProject(input.projectId);
  });
  commandBus.register(STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION, async (payload) => {
    return storyKnowledge.commitChangeSet(
      storyKnowledgeCommitChangeSetRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION, async (payload) => {
    return storyKnowledge.getSnapshot(
      storyKnowledgeGetSnapshotRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_CREATE_PROPOSITION_OPERATION, async (payload) => {
    return narrativeCognition.createProposition(
      narrativeCreatePropositionRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION, async (payload) => {
    return narrativeCognition.setCharacterEpistemicState(
      narrativeSetCharacterEpistemicStateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION, async (payload) => {
    return narrativeCognition.setAudienceDisclosureState(
      narrativeSetAudienceDisclosureStateRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION, async (payload) => {
    return narrativeCognition.getCharacterKnowledge(
      narrativeGetCharacterKnowledgeRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION, async (payload) => {
    return narrativeCognition.getAudienceDisclosure(
      narrativeGetAudienceDisclosureRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION, async (payload) => {
    return narrativePlot.publish(
      narrativePublishPlotPlanRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_PLOT_PLAN_OPERATION, async (payload) => {
    return narrativePlot.get(narrativeGetPlotPlanRequestSchema.shape.payload.parse(payload));
  });
  queryBus.register(NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION, async (payload) => {
    return narrativePlot.analyze(
      narrativeAnalyzePlotPlanRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION, async (payload) => {
    return structuredScript.save(
      narrativeSaveStructuredScriptRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION, async (payload) => {
    return structuredScript.get(
      narrativeGetStructuredScriptRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION, async (payload) => {
    return structuredScript.analyze(
      narrativeAnalyzeStructuredScriptRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION, async (payload) => {
    return scriptReleases.publish(
      narrativePublishScriptReleaseRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_SCRIPT_RELEASES_OPERATION, async (payload) => {
    return scriptReleases.get(narrativeGetScriptReleasesRequestSchema.shape.payload.parse(payload));
  });
  queryBus.register(NARRATIVE_GET_DIALOGUE_FLOW_OPERATION, async (payload) => {
    return scriptReleases.getDialogueFlow(
      narrativeGetDialogueFlowRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION, async (payload) => {
    return scriptReleases.revoke(
      narrativeRevokeScriptReleaseRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION, async (payload) => {
    return scriptReleases.assessImpact(
      narrativeAssessScriptReleaseImpactRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION, async (payload) => {
    const input = narrativeRegisterSourceDocumentRequestSchema.shape.payload.parse(payload);
    return narrative.registerSourceDocument(input);
  });
  commandBus.register(NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION, async (payload) => {
    const input = narrativeRegisterTargetRealizationRequestSchema.shape.payload.parse(payload);
    return narrative.registerTargetRealization(input);
  });
  commandBus.register(NARRATIVE_SET_CLASSIFICATION_OPERATION, async (payload) => {
    const input = narrativeSetClassificationRequestSchema.shape.payload.parse(payload);
    return narrative.setClassification(input);
  });
  commandBus.register(NARRATIVE_START_STORY_AGENT_RUN_OPERATION, async (payload) => {
    return storyAgents.start(narrativeStartStoryAgentRunRequestSchema.shape.payload.parse(payload));
  });
  commandBus.register(NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION, async (payload) => {
    return creativeBriefAgents.start(
      narrativeStartCreativeBriefAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION, async (payload) => {
    const input = narrativeGetCreativeBriefAgentWorkspaceRequestSchema.shape.payload.parse(payload);
    return creativeBriefAgents.getWorkspace(input.projectId);
  });
  commandBus.register(NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION, async (payload) => {
    return creativeBriefAgents.cancel(
      narrativeCancelCreativeBriefAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION, async (payload) => {
    return creativeBriefAgents.adopt(
      narrativeAdoptCreativeBriefAgentCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(
    NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
    async (payload) => {
      return creativeBriefAgents.reject(
        narrativeRejectCreativeBriefAgentCandidateRequestSchema.shape.payload.parse(payload),
      );
    },
  );
  queryBus.register(NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION, async (payload) => {
    const input = narrativeGetStoryAgentWorkspaceRequestSchema.shape.payload.parse(payload);
    return storyAgents.getWorkspace(input.projectId);
  });
  commandBus.register(NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION, async (payload) => {
    return storyAgents.cancel(
      narrativeCancelStoryAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION, async (payload) => {
    return storyAgents.adopt(
      narrativeAdoptStoryAgentCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION, async (payload) => {
    return storyAgents.reject(
      narrativeRejectStoryAgentCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_STORY_WORKFLOW_OPERATION, async (payload) => {
    const input = narrativeGetStoryWorkflowRequestSchema.shape.payload.parse(payload);
    return storyWorkflows.get(input.projectId);
  });
  commandBus.register(NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION, async (payload) => {
    return storyWorkflows.activate(
      narrativeActivateStoryWorkflowStageRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION, async (payload) => {
    return storyWorkflows.complete(
      narrativeCompleteStoryWorkflowStageRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION, async (payload) => {
    return currentStoryStageAgents.start(
      narrativeStartCurrentStoryStageAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION, async (payload) => {
    return storyStageAgents.start(
      narrativeStartStoryStageAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION, async (payload) => {
    const input = narrativeGetStoryStageAgentWorkspaceRequestSchema.shape.payload.parse(payload);
    return storyStageAgents.getWorkspace(input.projectId, input.stageId);
  });
  commandBus.register(NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION, async (payload) => {
    return storyStageAgents.cancel(
      narrativeCancelStoryStageAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION, async (payload) => {
    return storyStageAgents.adopt(
      narrativeAdoptStoryStageAgentCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION, async (payload) => {
    return storyStageAgents.reject(
      narrativeRejectStoryStageAgentCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION, async (payload) => {
    return storyPlotStageAgents.start(
      narrativeStartStoryPlotStageAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION, async (payload) => {
    const input =
      narrativeGetStoryPlotStageAgentWorkspaceRequestSchema.shape.payload.parse(payload);
    return storyPlotStageAgents.getWorkspace(input.projectId, input.stageId);
  });
  commandBus.register(NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION, async (payload) => {
    return storyPlotStageAgents.cancel(
      narrativeCancelStoryPlotStageAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(
    NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
    async (payload) => {
      return storyPlotStageAgents.adopt(
        narrativeAdoptStoryPlotStageAgentCandidateRequestSchema.shape.payload.parse(payload),
      );
    },
  );
  commandBus.register(
    NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
    async (payload) => {
      return storyPlotStageAgents.reject(
        narrativeRejectStoryPlotStageAgentCandidateRequestSchema.shape.payload.parse(payload),
      );
    },
  );
  commandBus.register(NARRATIVE_RUN_STORY_VALIDATION_OPERATION, async (payload) => {
    return storyFinalization.runValidation(
      narrativeRunStoryValidationRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION, async (payload) => {
    const input = narrativeGetStoryFinalizationWorkspaceRequestSchema.shape.payload.parse(payload);
    return storyFinalization.getWorkspace(input.projectId);
  });
  commandBus.register(NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION, async (payload) => {
    return storyFinalization.createHandoff(
      narrativeCreateScriptHandoffRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_START_AUTONOMOUS_STORY_CREATION_OPERATION, async (payload) => {
    return autonomousStoryCreation.start(
      narrativeStartAutonomousStoryCreationRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_OPERATION, async (payload) => {
    return autonomousStoryCreation.get(
      narrativeGetAutonomousStoryCreationRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_CANCEL_AUTONOMOUS_STORY_CREATION_OPERATION, async (payload) => {
    return autonomousStoryCreation.cancel(
      narrativeCancelAutonomousStoryCreationRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION, async (payload) => {
    return autonomousSceneCreation.start(
      productionStartAutonomousSceneCreationRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION, async (payload) => {
    return autonomousSceneCreation.get(
      productionGetAutonomousSceneCreationRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_OPERATION, async (payload) => {
    return autonomousSceneCreation.cancel(
      productionCancelAutonomousSceneCreationRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION, async (payload) => {
    return screenplayAgents.start(
      narrativeStartScreenplayAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION, async (payload) => {
    const input = narrativeGetScreenplayAgentWorkspaceRequestSchema.shape.payload.parse(payload);
    return screenplayAgents.getWorkspace(input.projectId, input.episodeContractId);
  });
  commandBus.register(NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION, async (payload) => {
    return screenplayAgents.cancel(
      narrativeCancelScreenplayAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION, async (payload) => {
    return screenplayAgents.adopt(
      narrativeAdoptScreenplayAgentCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION, async (payload) => {
    return screenplayAgents.reject(
      narrativeRejectScreenplayAgentCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_OPERATION, async (payload) => {
    return screenplayAgents.startGenerationBatch(
      narrativeStartScreenplayGenerationBatchRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_OPERATION, async (payload) => {
    return screenplayAgents.cancelGenerationBatch(
      narrativeCancelScreenplayGenerationBatchRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_OPERATION, async (payload) => {
    return screenplayAgents.retryGenerationEntry(
      narrativeRetryScreenplayGenerationEntryRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION, async (payload) => {
    return visualClassification.set(
      productionSetVisualClassificationRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PRODUCTION_GET_VISUAL_CLASSIFICATION_OPERATION, async (payload) => {
    return visualClassification.get(
      productionGetVisualClassificationRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION, async (payload) => {
    return visualBible.save(productionSaveVisualBibleRequestSchema.shape.payload.parse(payload));
  });
  commandBus.register(PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION, async (payload) => {
    return visualBible.publish(
      productionPublishVisualBibleRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PRODUCTION_GET_VISUAL_BIBLE_OPERATION, async (payload) => {
    return visualBible.get(productionGetVisualBibleRequestSchema.shape.payload.parse(payload));
  });
  commandBus.register(PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION, async (payload) => {
    return visualBible.revoke(
      productionRevokeVisualBibleRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_CREATE_DIRECTING_PROFILE_OPERATION, async (payload) => {
    return directingPlans.createProfile(
      productionCreateDirectingProfileRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_OPERATION, async (payload) => {
    return directingPlans.createAnalysis(
      productionCreateSceneDramaticAnalysisRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_CREATE_STAGING_PLAN_OPERATION, async (payload) => {
    return directingPlans.createStaging(
      productionCreateStagingPlanRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_CREATE_COVERAGE_PLAN_OPERATION, async (payload) => {
    return directingPlans.createCoverage(
      productionCreateCoveragePlanRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION, async (payload) => {
    return directingPlans.getWorkspace(
      productionGetDirectingWorkspaceRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION, async (payload) => {
    return sceneDirectingAgents.start(
      productionStartSceneDirectingAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION, async (payload) => {
    const input =
      productionGetSceneDirectingAgentWorkspaceRequestSchema.shape.payload.parse(payload);
    return sceneDirectingAgents.getWorkspace(input.projectId, input.scriptSceneId);
  });
  queryBus.register(PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_OPERATION, async (payload) => {
    const input =
      productionListSceneDirectingAgentWorkspacesRequestSchema.shape.payload.parse(payload);
    return sceneDirectingAgents.listProjectWorkspaces(input.projectId, input.limit);
  });
  commandBus.register(PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION, async (payload) => {
    return sceneDirectingAgents.cancel(
      productionCancelSceneDirectingAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(
    PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
    async (payload) => {
      return sceneDirectingAgents.adopt(
        productionAdoptSceneDirectingAgentCandidateRequestSchema.shape.payload.parse(payload),
      );
    },
  );
  commandBus.register(
    PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
    async (payload) => {
      return sceneDirectingAgents.reject(
        productionRejectSceneDirectingAgentCandidateRequestSchema.shape.payload.parse(payload),
      );
    },
  );
  commandBus.register(PRODUCTION_CREATE_SHOT_PLAN_OPERATION, async (payload) => {
    return shotContracts.createPlan(
      productionCreateShotPlanRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_CREATE_SHOT_SEQUENCE_OPERATION, async (payload) => {
    return shotContracts.createSequence(
      productionCreateShotSequenceRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_REORDER_SHOT_SEQUENCE_OPERATION, async (payload) => {
    return shotContracts.reorder(
      productionReorderShotSequenceRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_SPLIT_SHOT_OPERATION, async (payload) => {
    return shotContracts.split(productionSplitShotRequestSchema.shape.payload.parse(payload));
  });
  commandBus.register(PRODUCTION_MERGE_SHOTS_OPERATION, async (payload) => {
    return shotContracts.merge(productionMergeShotsRequestSchema.shape.payload.parse(payload));
  });
  queryBus.register(PRODUCTION_GET_SHOT_WORKSPACE_OPERATION, async (payload) => {
    return shotContracts.getWorkspace(
      productionGetShotWorkspaceRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION, async (payload) => {
    return sceneShotAgents.start(
      productionStartSceneShotAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION, async (payload) => {
    const input = productionGetSceneShotAgentWorkspaceRequestSchema.shape.payload.parse(payload);
    return sceneShotAgents.getWorkspace(input.projectId, input.scriptSceneId);
  });
  queryBus.register(PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_OPERATION, async (payload) => {
    const input = productionListSceneShotAgentWorkspacesRequestSchema.shape.payload.parse(payload);
    return sceneShotAgents.listProjectWorkspaces(input.projectId, input.limit);
  });
  commandBus.register(PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION, async (payload) => {
    return sceneShotAgents.cancel(
      productionCancelSceneShotAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION, async (payload) => {
    return sceneShotAgents.adopt(
      productionAdoptSceneShotAgentCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION, async (payload) => {
    return sceneShotAgents.reject(
      productionRejectSceneShotAgentCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_CREATE_STORYBOARD_DRAFT_OPERATION, async (payload) => {
    return storyboardPanels.createDraft(
      productionCreateStoryboardDraftRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_SAVE_STORYBOARD_DRAFT_OPERATION, async (payload) => {
    return storyboardPanels.saveDraft(
      productionSaveStoryboardDraftRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_SUBMIT_STORYBOARD_DRAFT_OPERATION, async (payload) => {
    return storyboardPanels.submitDraft(
      productionSubmitStoryboardDraftRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION, async (payload) => {
    return storyboardPanels.getWorkspace(
      productionGetStoryboardWorkspaceRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION, async (payload) => {
    return storyboardPanelAgents.start(
      productionStartStoryboardPanelAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION, async (payload) => {
    const input =
      productionGetStoryboardPanelAgentWorkspaceRequestSchema.shape.payload.parse(payload);
    return storyboardPanelAgents.getWorkspace(input.projectId, input.scriptSceneId);
  });
  queryBus.register(
    PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_OPERATION,
    async (payload) => {
      const input =
        productionListStoryboardPanelAgentWorkspacesRequestSchema.shape.payload.parse(payload);
      return storyboardPanelAgents.listProjectWorkspaces(input.projectId, input.limit);
    },
  );
  commandBus.register(PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION, async (payload) => {
    return storyboardPanelAgents.cancel(
      productionCancelStoryboardPanelAgentRunRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(
    PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
    async (payload) => {
      return storyboardPanelAgents.adopt(
        productionAdoptStoryboardPanelAgentCandidateRequestSchema.shape.payload.parse(payload),
      );
    },
  );
  commandBus.register(
    PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
    async (payload) => {
      return storyboardPanelAgents.reject(
        productionRejectStoryboardPanelAgentCandidateRequestSchema.shape.payload.parse(payload),
      );
    },
  );
  commandBus.register(PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION, async (payload) => {
    return storyboardRelease.evaluate(
      productionEvaluateStoryboardContinuityRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_RECORD_CONTINUITY_DEVIATION_OPERATION, async (payload) => {
    return storyboardRelease.recordDeviation(
      productionRecordContinuityDeviationRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_CREATE_ANIMATIC_TIMELINE_OPERATION, async (payload) => {
    return storyboardRelease.createAnimatic(
      productionCreateAnimaticTimelineRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_PUBLISH_STORYBOARD_RELEASE_OPERATION, async (payload) => {
    return storyboardRelease.publish(
      productionPublishStoryboardReleaseRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_REVOKE_STORYBOARD_RELEASE_OPERATION, async (payload) => {
    return storyboardRelease.revoke(
      productionRevokeStoryboardReleaseRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION, async (payload) => {
    return storyboardRelease.getWorkspace(
      productionGetStoryboardReleaseWorkspaceRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION, async (payload) => {
    return sceneMediaGenerationHandoffs.prepare(
      productionPrepareSceneMediaHandoffRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION, async (payload) => {
    return sceneMediaGenerationHandoffs.getWorkspace(
      productionGetSceneMediaHandoffRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_OPERATION, async (payload) => {
    productionStartScenePanelImageGenerationRequestSchema.shape.payload.parse(payload);
    throw new MediaGenerationError(
      'CONFLICT',
      '图片生成已统一接入 ComfyUI，请通过 Agent 按当前分镜创建生成任务，再选择候选采用。',
    );
  });
  queryBus.register(PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_OPERATION, async (payload) => {
    return scenePanelImages.get(
      productionGetScenePanelImageGenerationRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_OPERATION, async (payload) => {
    productionRetryScenePanelImageGenerationRequestSchema.shape.payload.parse(payload);
    throw new MediaGenerationError(
      'CONFLICT',
      '旧图片模型任务已停止新增执行，请基于当前分镜创建 ComfyUI 任务；已有图片仍可查看。',
    );
  });
  commandBus.register(PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_OPERATION, async (payload) => {
    return scenePanelImages.cancel(
      productionCancelScenePanelImageGenerationRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_OPERATION, async (payload) => {
    return workflowCatalog.analyzeComfyUiWorkflow(
      executionAnalyzeComfyUiWorkflowRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION, async (payload) => {
    return workflowCatalog.importCandidate(
      executionImportWorkflowCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION, async (payload) => {
    return workflowCatalog.validateCandidate(
      executionValidateWorkflowCandidateRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION, async (payload) => {
    return workflowCatalog.reviewDependency(
      executionReviewWorkflowDependencyRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION, async (payload) => {
    return workflowCatalog.publishProfile(
      executionPublishWorkflowProfileRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(EXECUTION_REVOKE_WORKFLOW_PROFILE_OPERATION, async (payload) => {
    return workflowCatalog.revokeProfile(
      executionRevokeWorkflowProfileRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(EXECUTION_GET_WORKFLOW_CATALOG_OPERATION, async (payload) => {
    return workflowCatalog.getCatalog(
      executionGetWorkflowCatalogRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(EXECUTION_MATCH_WORKFLOW_PROFILES_OPERATION, async (payload) => {
    return workflowCatalog.matchProfiles(
      executionMatchWorkflowProfilesRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_OPERATION, (payload) => {
    libraryGetDirectingKnowledgeCatalogRequestSchema.shape.payload.parse(payload);
    return directingKnowledgeLibrary.getCatalog();
  });
  commandBus.register(PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION, async (payload) => {
    return directingKnowledgeBindings.bind(
      projectBindDirectingKnowledgeRequestSchema.shape.payload.parse(payload),
    );
  });
  commandBus.register(PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION, async (payload) => {
    return directingKnowledgeBindings.rollback(
      projectRollbackDirectingKnowledgeRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_OPERATION, async (payload) => {
    return directingKnowledgeBindings.get(
      projectGetDirectingKnowledgeBindingRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION, async (payload) => {
    return directingRuleEvaluation.evaluate(
      libraryEvaluateDirectingRulesRequestSchema.shape.payload.parse(payload),
    );
  });
  queryBus.register(CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION, async (payload) => {
    const input = creativeClassificationGetSnapshotRequestSchema.shape.payload.parse(payload);
    const [project, narrativeClassification, visual] = await Promise.all([
      workspaceProjects.openProject(input.projectId),
      narrative.getClassificationSnapshotData(input.projectId),
      visualClassification.get({
        projectId: input.projectId,
        visualClassificationVersionId: null,
      }),
    ]);
    return composeCreativeClassificationSnapshot({
      composedAt: new Date().toISOString(),
      narrative: narrativeClassification,
      project,
      visual,
    });
  });
  queryBus.register(SYSTEM_GET_HEALTH_OPERATION, () =>
    systemHealthResultSchema.parse({
      protocolVersion: PROTOCOL_VERSION,
      service: 'production-kernel',
      startedAt,
      status: 'ready',
    }),
  );

  const maintenanceProjectIds = (await workspaceProjects.listProjectScopesForMaintenance()).map(
    ({ projectId }) => projectId,
  );
  await Promise.all([
    autonomousProjectCreation.recover(maintenanceProjectIds),
    autonomousStoryCreation.recover(maintenanceProjectIds),
    autonomousSceneCreation.recover(maintenanceProjectIds),
    scenePanelImages.recover(maintenanceProjectIds),
  ]);

  return {
    close: async () => {
      await autonomousProjectCreation.close();
      await autonomousStoryCreation.close();
      await autonomousSceneCreation.close();
      await scenePanelImages.close();
      await storyboardPanelAgents.close();
      await sceneShotAgents.close();
      await sceneDirectingAgents.close();
      await screenplayAgents.close();
      await creativeBriefAgents.close();
      await creativeBriefResearch.close();
      await storyPlotStageAgents.close();
      await storyStageAgents.close();
      await storyAgents.close();
      await directingKnowledgeLibrary.close();
      await workspaceProjects.close();
    },
    handle: async (message) => {
      const parsedRequest = internalKernelRequestSchema.safeParse(message);

      if (!parsedRequest.success) {
        options.logger.warn('kernel.request-rejected');
        return undefined;
      }

      return handleRequest(commandBus, queryBus, parsedRequest.data, options.logger);
    },
  };
}

async function handleRequest(
  commandBus: CommandBus,
  queryBus: QueryBus,
  request: InternalKernelRequest,
  logger: Logger,
): Promise<InternalKernelResponse> {
  try {
    const result = isCommandOperation(request.operation)
      ? await commandBus.execute(request.operation, request.payload)
      : await queryBus.execute(request.operation, request.payload);

    return internalKernelResponseSchema.parse({
      ok: true,
      operation: request.operation,
      protocolVersion: PROTOCOL_VERSION,
      requestId: request.requestId,
      result,
    });
  } catch (error) {
    const protocolError = mapProtocolError(error, request.requestId);
    logger.error('kernel.request-failed', {
      code: protocolError.code,
      error: describeError(error),
      operation: request.operation,
      requestId: request.requestId,
    });
    const publicRequest = kernelRequestSchema.safeParse(request);
    if (publicRequest.success) return createKernelErrorResponse(publicRequest.data, protocolError);

    return internalKernelResponseSchema.parse({
      error: protocolError,
      ok: false,
      operation: request.operation,
      protocolVersion: PROTOCOL_VERSION,
      requestId: request.requestId,
    });
  }
}

function describeError(error: unknown): string {
  const messages: string[] = [];
  const seen = new Set<unknown>();
  let current = error;
  while (current instanceof Error && !seen.has(current) && messages.length < 3) {
    seen.add(current);
    messages.push(`${current.name}: ${current.message}`);
    current = current.cause;
  }
  return (messages.length > 0 ? messages.join(' <- ') : String(error)).slice(0, 2_000);
}

function mapProtocolError(error: unknown, traceId: string): ProtocolError {
  if (error instanceof StoryKnowledgeError) {
    return {
      code: error.code,
      message: error.message.slice(0, 4000) || 'Story knowledge request failed.',
      retryable: false,
      traceId,
    };
  }
  if (
    error instanceof WorkspaceProjectError ||
    error instanceof CreativeDocumentError ||
    error instanceof PromptAssetError ||
    error instanceof MediaGenerationError ||
    error instanceof ArtifactError ||
    error instanceof NarrativeError ||
    error instanceof ProductionDirectingError ||
    error instanceof ProductionShotError ||
    error instanceof ProductionStoryboardError ||
    error instanceof ProductionMediaGenerationError ||
    error instanceof ProductionVisualError ||
    error instanceof DirectingKnowledgeError ||
    error instanceof WorkflowCatalogError
  ) {
    return {
      code: error.code,
      message: error.message.slice(0, 4000) || 'Project operation failed.',
      retryable: error.retryable,
      traceId,
    };
  }

  return {
    code: 'INTERNAL_ERROR',
    message: 'Production Kernel could not complete the request.',
    retryable: false,
    traceId,
  };
}

function isCommandOperation(operation: InternalKernelRequest['operation']): boolean {
  return (
    operation === AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION ||
    operation === ARTIFACT_IMPORT_OPERATION ||
    operation === INTERNAL_MEDIA_GENERATION_START_ATTEMPT_OPERATION ||
    operation === INTERNAL_MEDIA_GENERATION_UPDATE_ATTEMPT_OPERATION ||
    operation === INTERNAL_MEDIA_GENERATION_ADD_CANDIDATE_OPERATION ||
    operation === ARTIFACT_RESTORE_OPERATION ||
    operation === ARTIFACT_TRASH_OPERATION ||
    operation === MEDIA_GENERATION_SAVE_CONNECTION_OPERATION ||
    operation === MEDIA_GENERATION_MARK_CONNECTION_CHECKED_OPERATION ||
    operation === MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION ||
    operation === MEDIA_GENERATION_SAVE_PRESET_OPERATION ||
    operation === MEDIA_GENERATION_CREATE_JOB_OPERATION ||
    operation === MEDIA_GENERATION_CANCEL_JOB_OPERATION ||
    operation === MEDIA_GENERATION_RETRY_JOB_OPERATION ||
    operation === MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION ||
    operation === PROJECT_CREATE_OPERATION ||
    operation === PROJECT_SET_CREATIVE_BRIEF_OPERATION ||
    operation === PROJECT_UPDATE_SETTINGS_OPERATION ||
    operation === PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION ||
    operation === PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION ||
    operation === CREATIVE_DOCUMENT_WRITE_STORY_OPERATION ||
    operation === SCREENPLAY_EDIT_TEXT_OPERATION ||
    operation === SCREENPLAY_RESTORE_VERSION_OPERATION ||
    operation === CREATIVE_DOCUMENT_PATCH_STORY_OPERATION ||
    operation === CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION ||
    operation === CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION ||
    operation === CREATIVE_DOCUMENT_WRITE_PRODUCTION_DESIGN_OPERATION ||
    operation === CREATIVE_DOCUMENT_RESTORE_PRODUCTION_DESIGN_OPERATION ||
    operation === CREATIVE_DOCUMENT_REVIEW_CHARACTER_VISUAL_SOURCES_OPERATION ||
    operation === CREATIVE_DOCUMENT_WRITE_CHARACTER_VISUALS_OPERATION ||
    operation === CREATIVE_DOCUMENT_RESTORE_CHARACTER_VISUAL_VERSION_OPERATION ||
    operation === CREATIVE_DOCUMENT_REVISE_CHARACTER_VISUAL_PROMPT_OPERATION ||
    operation === NARRATIVE_INITIALIZE_OPERATION ||
    operation === NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION ||
    operation === NARRATIVE_COMMIT_MAIN_AGENT_SCREENPLAY_EPISODE_OPERATION ||
    operation === NARRATIVE_COMMIT_MAIN_AGENT_STORYLINE_DESIGN_OPERATION ||
    operation === NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION ||
    operation === NARRATIVE_CREATE_STORY_ENTITY_OPERATION ||
    operation === NARRATIVE_RECORD_STORY_EVENT_OPERATION ||
    operation === NARRATIVE_ASSERT_STORY_FACT_OPERATION ||
    operation === NARRATIVE_END_STORY_ASSERTION_OPERATION ||
    operation === STORY_KNOWLEDGE_INITIALIZE_OPERATION ||
    operation === STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION ||
    operation === NARRATIVE_CREATE_PROPOSITION_OPERATION ||
    operation === NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION ||
    operation === NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION ||
    operation === NARRATIVE_START_STORY_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION ||
    operation === NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION ||
    operation === NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION ||
    operation === NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION ||
    operation === NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION ||
    operation === NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION ||
    operation === NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION ||
    operation === NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION ||
    operation === NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION ||
    operation === NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION ||
    operation === NARRATIVE_RUN_STORY_VALIDATION_OPERATION ||
    operation === NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION ||
    operation === PROJECT_START_AUTONOMOUS_CREATION_OPERATION ||
    operation === PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION ||
    operation === PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION ||
    operation === NARRATIVE_START_AUTONOMOUS_STORY_CREATION_OPERATION ||
    operation === NARRATIVE_CANCEL_AUTONOMOUS_STORY_CREATION_OPERATION ||
    operation === PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION ||
    operation === PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_OPERATION ||
    operation === NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION ||
    operation === NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION ||
    operation === NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION ||
    operation === NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_OPERATION ||
    operation === NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_OPERATION ||
    operation === NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_OPERATION ||
    operation === NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION ||
    operation === NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION ||
    operation === NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION ||
    operation === NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION ||
    operation === NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION ||
    operation === NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION ||
    operation === NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION ||
    operation === NARRATIVE_SET_CLASSIFICATION_OPERATION ||
    operation === PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION ||
    operation === PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION ||
    operation === PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION ||
    operation === PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION ||
    operation === PRODUCTION_CREATE_DIRECTING_PROFILE_OPERATION ||
    operation === PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_OPERATION ||
    operation === PRODUCTION_CREATE_STAGING_PLAN_OPERATION ||
    operation === PRODUCTION_CREATE_COVERAGE_PLAN_OPERATION ||
    operation === PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION ||
    operation === PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION ||
    operation === PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION ||
    operation === PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION ||
    operation === PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION ||
    operation === PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION ||
    operation === PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION ||
    operation === PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION ||
    operation === PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION ||
    operation === PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION ||
    operation === PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION ||
    operation === PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION ||
    operation === PRODUCTION_CREATE_SHOT_PLAN_OPERATION ||
    operation === PRODUCTION_CREATE_SHOT_SEQUENCE_OPERATION ||
    operation === PRODUCTION_REORDER_SHOT_SEQUENCE_OPERATION ||
    operation === PRODUCTION_SPLIT_SHOT_OPERATION ||
    operation === PRODUCTION_MERGE_SHOTS_OPERATION ||
    operation === PRODUCTION_CREATE_STORYBOARD_DRAFT_OPERATION ||
    operation === PRODUCTION_SAVE_STORYBOARD_DRAFT_OPERATION ||
    operation === PRODUCTION_SUBMIT_STORYBOARD_DRAFT_OPERATION ||
    operation === PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION ||
    operation === PRODUCTION_RECORD_CONTINUITY_DEVIATION_OPERATION ||
    operation === PRODUCTION_CREATE_ANIMATIC_TIMELINE_OPERATION ||
    operation === PRODUCTION_PUBLISH_STORYBOARD_RELEASE_OPERATION ||
    operation === PRODUCTION_REVOKE_STORYBOARD_RELEASE_OPERATION ||
    operation === PRODUCTION_PREPARE_SCENE_MEDIA_HANDOFF_OPERATION ||
    operation === PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_OPERATION ||
    operation === PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_OPERATION ||
    operation === PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_OPERATION ||
    operation === PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION ||
    operation === PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION ||
    operation === EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION ||
    operation === EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION ||
    operation === EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION ||
    operation === EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION ||
    operation === EXECUTION_REVOKE_WORKFLOW_PROFILE_OPERATION
  );
}

const unavailableAgentRuntime: AgentRuntimePort = {
  cancel: async () => false,
  execute: async (request) => ({
    error: { code: 'AGENT_RUNTIME_UNAVAILABLE', message: 'Agent Runtime is unavailable.' },
    ok: false,
    operation: request.operation,
    requestId: request.requestId,
  }),
};

const unavailableImageGenerationRuntime: ImageGenerationRuntimePort = {
  cancel: async () => false,
  generate: async (request) => ({
    error: {
      code: 'IMAGE_PROVIDER_NOT_CONFIGURED',
      message: 'Image Generation Runtime is unavailable.',
      retryable: true,
    },
    ok: false,
    operation: request.operation,
    requestId: request.requestId,
  }),
};

const unavailableResearchRuntime: ResearchRuntimePort = {
  search: async (request) => ({
    error: {
      code: 'RESEARCH_RUNTIME_UNAVAILABLE',
      message: 'Research Runtime is unavailable.',
      retryable: true,
    },
    ok: false,
    operation: request.operation,
    requestId: request.requestId,
  }),
};
