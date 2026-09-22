import {
  MEDIA_GENERATION_GENERATE_CHARACTER_CHANNEL,
  mediaGenerationGenerateCharacterRequestSchema,
  mediaGenerationGenerateCharacterResponseSchema,
  type MediaGenerationGenerateCharacterRequest,
} from '@narrativeos/contracts';
import {
  type DirectorBridge,
  DIRECTOR_GET_WORKSPACE_CHANNEL,
  DIRECTOR_CONFIRM_SHOT_CHANNEL,
  directorGetWorkspaceResponseSchema,
  directorConfirmShotResponseSchema,
} from '@narrativeos/contracts';
import {
  SCREENPLAY_WORKSPACE_CHANNELS,
  screenplayEditTextPayloadSchema,
  screenplayRewriteInputSchema,
  screenplayRewriteResultSchema,
  screenplayWorkspaceSaveResultSchema,
  screenplayCancelRewriteInputSchema,
  screenplayReadVersionPayloadSchema,
  screenplayRestoreVersionPayloadSchema,
  screenplayVersionSchema,
  screenplayGetReviewsInputSchema,
  screenplayGetReviewsResultSchema,
  screenplayExportInputSchema,
  screenplayExportResultSchema,
  type ScreenplayWorkspaceBridge,
  WEB_ACCESS_CHANNELS,
  webAccessSettingsSchema,
  webAccessStatusSchema,
  webAccessTestSchema,
  type WebAccessBridge,
  type WebAccessSettings,
} from '@narrativeos/contracts';
import {
  PROJECT_GET_SETTINGS_CHANNEL,
  PROJECT_UPDATE_SETTINGS_CHANNEL,
  projectGetSettingsRequestSchema,
  projectGetSettingsResponseSchema,
  projectUpdateSettingsRequestSchema,
  projectUpdateSettingsResponseSchema,
  type ProjectSettings,
  type ProjectUpdateSettingsRequest,
  type ProjectUpdateSettingsResult,
} from '@narrativeos/contracts';
import {
  PROJECT_SET_CREATIVE_BRIEF_CHANNEL,
  projectSetCreativeBriefRequestSchema,
  projectSetCreativeBriefResponseSchema,
  type ProjectCreativeBriefVersion,
  type ProjectSetCreativeBriefRequest,
} from '@narrativeos/contracts';
import { contextBridge, ipcRenderer } from 'electron';

import {
  AI_PROVIDER_DELETE_CREDENTIAL_CHANNEL,
  AI_PROVIDER_DISCOVER_MODELS_CHANNEL,
  AI_PROVIDER_GET_CATALOG_CHANNEL,
  AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL,
  AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL,
  AI_PROVIDER_TEST_CONNECTION_CHANNEL,
  AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL,
  ARTIFACT_IMPORT_CHANNEL,
  ARTIFACT_LIST_CHANNEL,
  ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL,
  ARTIFACT_READ_MEDIA_PREVIEW_CHANNEL,
  ARTIFACT_RESTORE_CHANNEL,
  ARTIFACT_SELECT_FILE_CHANNEL,
  ARTIFACT_TRASH_CHANNEL,
  CREATIVE_CLASSIFICATION_GET_SNAPSHOT_CHANNEL,
  CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL,
  CREATIVE_DOCUMENT_CHANGES_CHANNEL,
  creativeDocumentNotificationSchema,
  type CreativeDocumentNotification,
  EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL,
  EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL,
  EXECUTION_IMPORT_WORKFLOW_CANDIDATE_CHANNEL,
  EXECUTION_PUBLISH_WORKFLOW_PROFILE_CHANNEL,
  EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_CHANNEL,
  EXECUTION_VALIDATE_COMFY_UI_WORKFLOW_CHANNEL,
  LIBRARY_EVALUATE_DIRECTING_RULES_CHANNEL,
  LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_CHANNEL,
  MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL,
  MEDIA_GENERATION_CANCEL_JOB_CHANNEL,
  MEDIA_GENERATION_RETRY_JOB_CHANNEL,
  MEDIA_GENERATION_CREATE_JOB_CHANNEL,
  MEDIA_GENERATION_GET_WORKSPACE_CHANNEL,
  MEDIA_GENERATION_SAVE_PRESET_CHANNEL,
  MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL,
  MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL,
  MEDIA_GENERATION_TEST_CONNECTION_CHANNEL,
  NARRATIVE_ASSERT_STORY_FACT_CHANNEL,
  NARRATIVE_CREATE_PROPOSITION_CHANNEL,
  NARRATIVE_CREATE_STORY_ENTITY_CHANNEL,
  NARRATIVE_END_STORY_ASSERTION_CHANNEL,
  NARRATIVE_GET_AUDIENCE_DISCLOSURE_CHANNEL,
  NARRATIVE_GET_CHARACTER_KNOWLEDGE_CHANNEL,
  NARRATIVE_GET_ONTOLOGY_CHANNEL,
  NARRATIVE_GET_OVERVIEW_CHANNEL,
  NARRATIVE_GET_PLOT_PLAN_CHANNEL,
  NARRATIVE_GET_WORLD_STATE_CHANNEL,
  NARRATIVE_INITIALIZE_CHANNEL,
  NARRATIVE_ANALYZE_PLOT_PLAN_CHANNEL,
  NARRATIVE_PUBLISH_PLOT_PLAN_CHANNEL,
  NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_CHANNEL,
  NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_CHANNEL,
  NARRATIVE_GET_SCRIPT_RELEASES_CHANNEL,
  NARRATIVE_GET_DIALOGUE_FLOW_CHANNEL,
  NARRATIVE_GET_STRUCTURED_SCRIPT_CHANNEL,
  NARRATIVE_PUBLISH_SCRIPT_RELEASE_CHANNEL,
  NARRATIVE_REVOKE_SCRIPT_RELEASE_CHANNEL,
  NARRATIVE_SAVE_STRUCTURED_SCRIPT_CHANNEL,
  NARRATIVE_REGISTER_SOURCE_DOCUMENT_CHANNEL,
  NARRATIVE_REGISTER_TARGET_REALIZATION_CHANNEL,
  NARRATIVE_RECORD_STORY_EVENT_CHANNEL,
  NARRATIVE_SET_CLASSIFICATION_CHANNEL,
  NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_CHANNEL,
  NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_CHANNEL,
  NARRATIVE_START_STORY_AGENT_RUN_CHANNEL,
  NARRATIVE_GET_STORY_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_CANCEL_STORY_AGENT_RUN_CHANNEL,
  NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_CHANNEL,
  NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_CHANNEL,
  NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_GET_STORY_WORKFLOW_CHANNEL,
  NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL,
  PROJECT_START_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_GET_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_RESUME_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_CANCEL_AUTONOMOUS_CREATION_CHANNEL,
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_CHANNEL,
  NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_CHANNEL,
  NARRATIVE_START_STORY_STAGE_AGENT_RUN_CHANNEL,
  NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_CHANNEL,
  NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL,
  NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL,
  NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_RUN_STORY_VALIDATION_CHANNEL,
  NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_CHANNEL,
  NARRATIVE_CREATE_SCRIPT_HANDOFF_CHANNEL,
  NARRATIVE_START_SCREENPLAY_AGENT_RUN_CHANNEL,
  NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_CHANNEL,
  NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_CHANNEL,
  NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_CHANNEL,
  NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_CHANNEL,
  STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL,
  STORY_KNOWLEDGE_GET_SNAPSHOT_CHANNEL,
  STORY_KNOWLEDGE_INITIALIZE_CHANNEL,
  artifactImportIpcPayloadSchema,
  artifactImportResponseSchema,
  artifactListRequestSchema,
  artifactListResponseSchema,
  artifactReadImagePreviewRequestSchema,
  artifactReadImagePreviewResponseSchema,
  artifactReadMediaPreviewRequestSchema,
  artifactReadMediaPreviewResponseSchema,
  artifactRestoreRequestSchema,
  artifactRestoreResponseSchema,
  artifactSelectFileResponseSchema,
  artifactTrashRequestSchema,
  artifactTrashResponseSchema,
  aiProviderDeleteCredentialRequestSchema,
  aiProviderDeleteCredentialResponseSchema,
  aiProviderDiscoverModelsRequestSchema,
  aiProviderDiscoverModelsResponseSchema,
  aiProviderGetCatalogRequestSchema,
  aiProviderGetCatalogResponseSchema,
  aiProviderGetTextModelSettingsRequestSchema,
  aiProviderGetTextModelSettingsResponseSchema,
  aiProviderSaveCredentialRequestSchema,
  aiProviderSaveCredentialResponseSchema,
  aiProviderTestConnectionRequestSchema,
  aiProviderTestConnectionResponseSchema,
  aiProviderSetTextModelSettingsRequestSchema,
  aiProviderSetTextModelSettingsResponseSchema,
  creativeClassificationGetSnapshotRequestSchema,
  creativeClassificationGetSnapshotResponseSchema,
  creativeDocumentGetSeriesContextRequestSchema,
  creativeDocumentGetSeriesContextResponseSchema,
  executionAnalyzeComfyUiWorkflowRequestSchema,
  executionAnalyzeComfyUiWorkflowResponseSchema,
  executionGetWorkflowCatalogRequestSchema,
  executionGetWorkflowCatalogResponseSchema,
  executionImportWorkflowCandidateRequestSchema,
  executionImportWorkflowCandidateResponseSchema,
  executionPublishWorkflowProfileRequestSchema,
  executionPublishWorkflowProfileResponseSchema,
  executionReviewWorkflowDependencyRequestSchema,
  executionReviewWorkflowDependencyResponseSchema,
  executionValidateComfyUiWorkflowIpcPayloadSchema,
  executionValidateWorkflowCandidateResponseSchema,
  mediaGenerationAdoptCandidateRequestSchema,
  mediaGenerationAdoptCandidateResponseSchema,
  mediaGenerationCancelJobRequestSchema,
  mediaGenerationCancelJobResponseSchema,
  mediaGenerationRetryJobRequestSchema,
  mediaGenerationRetryJobResponseSchema,
  mediaGenerationCreateJobRequestSchema,
  mediaGenerationCreateJobResponseSchema,
  mediaGenerationGetWorkspaceRequestSchema,
  mediaGenerationGetWorkspaceResponseSchema,
  mediaGenerationSavePresetRequestSchema,
  mediaGenerationSavePresetResponseSchema,
  mediaGenerationSaveConnectionIpcPayloadSchema,
  mediaGenerationSaveConnectionResponseSchema,
  mediaGenerationSavePromptTemplateRequestSchema,
  mediaGenerationSavePromptTemplateResponseSchema,
  mediaGenerationTestConnectionIpcPayloadSchema,
  mediaGenerationTestConnectionResponseSchema,
  narrativeAssertStoryFactRequestSchema,
  narrativeAssertStoryFactResponseSchema,
  narrativeCreatePropositionRequestSchema,
  narrativeCreatePropositionResponseSchema,
  narrativeCreateStoryEntityRequestSchema,
  narrativeCreateStoryEntityResponseSchema,
  narrativeEndStoryAssertionRequestSchema,
  narrativeEndStoryAssertionResponseSchema,
  narrativeGetAudienceDisclosureRequestSchema,
  narrativeGetAudienceDisclosureResponseSchema,
  narrativeGetCharacterKnowledgeRequestSchema,
  narrativeGetCharacterKnowledgeResponseSchema,
  narrativeGetOntologyRequestSchema,
  narrativeGetOntologyResponseSchema,
  narrativeGetOverviewRequestSchema,
  narrativeGetOverviewResponseSchema,
  narrativeGetPlotPlanRequestSchema,
  narrativeGetPlotPlanResponseSchema,
  narrativeGetWorldStateRequestSchema,
  narrativeGetWorldStateResponseSchema,
  narrativeInitializeRequestSchema,
  narrativeInitializeResponseSchema,
  narrativeAnalyzePlotPlanRequestSchema,
  narrativeAnalyzePlotPlanResponseSchema,
  narrativePublishPlotPlanRequestSchema,
  narrativePublishPlotPlanResponseSchema,
  narrativeAnalyzeStructuredScriptRequestSchema,
  narrativeAnalyzeStructuredScriptResponseSchema,
  narrativeAssessScriptReleaseImpactRequestSchema,
  narrativeAssessScriptReleaseImpactResponseSchema,
  narrativeGetScriptReleasesRequestSchema,
  narrativeGetScriptReleasesResponseSchema,
  narrativeGetDialogueFlowRequestSchema,
  narrativeGetDialogueFlowResponseSchema,
  narrativeGetStructuredScriptRequestSchema,
  narrativeGetStructuredScriptResponseSchema,
  narrativePublishScriptReleaseRequestSchema,
  narrativePublishScriptReleaseResponseSchema,
  narrativeRevokeScriptReleaseRequestSchema,
  narrativeRevokeScriptReleaseResponseSchema,
  narrativeSaveStructuredScriptRequestSchema,
  narrativeSaveStructuredScriptResponseSchema,
  narrativeRegisterSourceDocumentRequestSchema,
  narrativeRegisterSourceDocumentResponseSchema,
  narrativeRegisterTargetRealizationRequestSchema,
  narrativeRegisterTargetRealizationResponseSchema,
  narrativeRecordStoryEventRequestSchema,
  narrativeRecordStoryEventResponseSchema,
  narrativeSetClassificationRequestSchema,
  narrativeSetClassificationResponseSchema,
  narrativeSetAudienceDisclosureStateRequestSchema,
  narrativeSetAudienceDisclosureStateResponseSchema,
  narrativeSetCharacterEpistemicStateRequestSchema,
  narrativeSetCharacterEpistemicStateResponseSchema,
  narrativeStartStoryAgentRunRequestSchema,
  narrativeStartStoryAgentRunResponseSchema,
  narrativeGetStoryAgentWorkspaceRequestSchema,
  narrativeGetStoryAgentWorkspaceResponseSchema,
  narrativeCancelStoryAgentRunRequestSchema,
  narrativeCancelStoryAgentRunResponseSchema,
  narrativeAdoptStoryAgentCandidateRequestSchema,
  narrativeAdoptStoryAgentCandidateResponseSchema,
  narrativeRejectStoryAgentCandidateRequestSchema,
  narrativeRejectStoryAgentCandidateResponseSchema,
  narrativeStartCreativeBriefAgentRunRequestSchema,
  narrativeStartCreativeBriefAgentRunResponseSchema,
  narrativeGetCreativeBriefAgentWorkspaceRequestSchema,
  narrativeGetCreativeBriefAgentWorkspaceResponseSchema,
  narrativeCancelCreativeBriefAgentRunRequestSchema,
  narrativeCancelCreativeBriefAgentRunResponseSchema,
  narrativeAdoptCreativeBriefAgentCandidateRequestSchema,
  narrativeAdoptCreativeBriefAgentCandidateResponseSchema,
  narrativeRejectCreativeBriefAgentCandidateRequestSchema,
  narrativeRejectCreativeBriefAgentCandidateResponseSchema,
  narrativeGetStoryWorkflowRequestSchema,
  narrativeGetStoryWorkflowResponseSchema,
  narrativeGetAutonomousStoryCreationRequestSchema,
  narrativeGetAutonomousStoryCreationResponseSchema,
  projectStartAutonomousCreationRequestSchema,
  projectStartAutonomousCreationResponseSchema,
  projectGetAutonomousCreationRequestSchema,
  projectGetAutonomousCreationResponseSchema,
  projectResumeAutonomousCreationRequestSchema,
  projectResumeAutonomousCreationResponseSchema,
  projectCancelAutonomousCreationRequestSchema,
  projectCancelAutonomousCreationResponseSchema,
  productionStartAutonomousSceneCreationRequestSchema,
  productionStartAutonomousSceneCreationResponseSchema,
  productionGetAutonomousSceneCreationRequestSchema,
  productionGetAutonomousSceneCreationResponseSchema,
  productionCancelAutonomousSceneCreationRequestSchema,
  productionCancelAutonomousSceneCreationResponseSchema,
  productionStartScenePanelImageGenerationRequestSchema,
  productionStartScenePanelImageGenerationResponseSchema,
  productionGetScenePanelImageGenerationRequestSchema,
  productionGetScenePanelImageGenerationResponseSchema,
  productionRetryScenePanelImageGenerationRequestSchema,
  productionRetryScenePanelImageGenerationResponseSchema,
  productionCancelScenePanelImageGenerationRequestSchema,
  productionCancelScenePanelImageGenerationResponseSchema,
  narrativeActivateStoryWorkflowStageRequestSchema,
  narrativeActivateStoryWorkflowStageResponseSchema,
  narrativeCompleteStoryWorkflowStageRequestSchema,
  narrativeCompleteStoryWorkflowStageResponseSchema,
  narrativeStartStoryStageAgentRunRequestSchema,
  narrativeStartStoryStageAgentRunResponseSchema,
  narrativeGetStoryStageAgentWorkspaceRequestSchema,
  narrativeGetStoryStageAgentWorkspaceResponseSchema,
  narrativeCancelStoryStageAgentRunRequestSchema,
  narrativeCancelStoryStageAgentRunResponseSchema,
  narrativeAdoptStoryStageAgentCandidateRequestSchema,
  narrativeAdoptStoryStageAgentCandidateResponseSchema,
  narrativeRejectStoryStageAgentCandidateRequestSchema,
  narrativeRejectStoryStageAgentCandidateResponseSchema,
  narrativeStartStoryPlotStageAgentRunRequestSchema,
  narrativeStartStoryPlotStageAgentRunResponseSchema,
  narrativeGetStoryPlotStageAgentWorkspaceRequestSchema,
  narrativeGetStoryPlotStageAgentWorkspaceResponseSchema,
  narrativeCancelStoryPlotStageAgentRunRequestSchema,
  narrativeCancelStoryPlotStageAgentRunResponseSchema,
  narrativeAdoptStoryPlotStageAgentCandidateRequestSchema,
  narrativeAdoptStoryPlotStageAgentCandidateResponseSchema,
  narrativeRejectStoryPlotStageAgentCandidateRequestSchema,
  narrativeRejectStoryPlotStageAgentCandidateResponseSchema,
  narrativeRunStoryValidationRequestSchema,
  narrativeRunStoryValidationResponseSchema,
  narrativeGetStoryFinalizationWorkspaceRequestSchema,
  narrativeGetStoryFinalizationWorkspaceResponseSchema,
  narrativeCreateScriptHandoffRequestSchema,
  narrativeCreateScriptHandoffResponseSchema,
  narrativeStartScreenplayAgentRunRequestSchema,
  narrativeStartScreenplayAgentRunResponseSchema,
  narrativeGetScreenplayAgentWorkspaceRequestSchema,
  narrativeGetScreenplayAgentWorkspaceResponseSchema,
  narrativeCancelScreenplayAgentRunRequestSchema,
  narrativeCancelScreenplayAgentRunResponseSchema,
  narrativeAdoptScreenplayAgentCandidateRequestSchema,
  narrativeAdoptScreenplayAgentCandidateResponseSchema,
  narrativeRejectScreenplayAgentCandidateRequestSchema,
  narrativeRejectScreenplayAgentCandidateResponseSchema,
  narrativeStartScreenplayGenerationBatchRequestSchema,
  narrativeStartScreenplayGenerationBatchResponseSchema,
  narrativeCancelScreenplayGenerationBatchRequestSchema,
  narrativeCancelScreenplayGenerationBatchResponseSchema,
  narrativeRetryScreenplayGenerationEntryRequestSchema,
  narrativeRetryScreenplayGenerationEntryResponseSchema,
  PROJECT_CREATE_CHANNEL,
  PROJECT_GET_DELIVERY_BRIEFS_CHANNEL,
  PROJECT_LIST_CHANNEL,
  PROJECT_OPEN_CHANNEL,
  PROJECT_PUBLISH_DELIVERY_BRIEF_CHANNEL,
  PROJECT_REVOKE_DELIVERY_BRIEF_CHANNEL,
  PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL,
  PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_CHANNEL,
  PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_CHANNEL,
  PRODUCTION_GET_VISUAL_CLASSIFICATION_CHANNEL,
  PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL,
  PRODUCTION_GET_VISUAL_BIBLE_CHANNEL,
  PRODUCTION_PUBLISH_VISUAL_BIBLE_CHANNEL,
  PRODUCTION_REVOKE_VISUAL_BIBLE_CHANNEL,
  PRODUCTION_SAVE_VISUAL_BIBLE_CHANNEL,
  PRODUCTION_CREATE_COVERAGE_PLAN_CHANNEL,
  PRODUCTION_CREATE_DIRECTING_PROFILE_CHANNEL,
  PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_CHANNEL,
  PRODUCTION_CREATE_STAGING_PLAN_CHANNEL,
  PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL,
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL,
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_CHANNEL,
  PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL,
  PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_CHANNEL,
  PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL,
  PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_CHANNEL,
  PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_CHANNEL,
  PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_CHANNEL,
  PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL,
  PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_CHANNEL,
  PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_CHANNEL,
  PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_CHANNEL,
  PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_CREATE_SHOT_PLAN_CHANNEL,
  PRODUCTION_CREATE_SHOT_SEQUENCE_CHANNEL,
  PRODUCTION_REORDER_SHOT_SEQUENCE_CHANNEL,
  PRODUCTION_SPLIT_SHOT_CHANNEL,
  PRODUCTION_MERGE_SHOTS_CHANNEL,
  PRODUCTION_GET_SHOT_WORKSPACE_CHANNEL,
  PRODUCTION_CREATE_STORYBOARD_DRAFT_CHANNEL,
  PRODUCTION_SAVE_STORYBOARD_DRAFT_CHANNEL,
  PRODUCTION_SUBMIT_STORYBOARD_DRAFT_CHANNEL,
  PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL,
  PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_CHANNEL,
  PRODUCTION_RECORD_CONTINUITY_DEVIATION_CHANNEL,
  PRODUCTION_CREATE_ANIMATIC_TIMELINE_CHANNEL,
  PRODUCTION_PUBLISH_STORYBOARD_RELEASE_CHANNEL,
  PRODUCTION_REVOKE_STORYBOARD_RELEASE_CHANNEL,
  PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL,
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL,
  SYSTEM_GET_HEALTH_CHANNEL,
  projectCreateRequestSchema,
  projectCreateResponseSchema,
  projectGetDeliveryBriefsRequestSchema,
  projectGetDeliveryBriefsResponseSchema,
  projectListRequestSchema,
  projectListResponseSchema,
  projectOpenRequestSchema,
  projectOpenResponseSchema,
  projectPublishDeliveryBriefRequestSchema,
  projectPublishDeliveryBriefResponseSchema,
  projectRevokeDeliveryBriefRequestSchema,
  projectRevokeDeliveryBriefResponseSchema,
  productionGetVisualClassificationRequestSchema,
  productionGetVisualClassificationResponseSchema,
  productionSetVisualClassificationRequestSchema,
  productionSetVisualClassificationResponseSchema,
  productionGetVisualBibleRequestSchema,
  productionGetVisualBibleResponseSchema,
  productionPublishVisualBibleRequestSchema,
  productionPublishVisualBibleResponseSchema,
  productionRevokeVisualBibleRequestSchema,
  productionRevokeVisualBibleResponseSchema,
  productionSaveVisualBibleRequestSchema,
  productionSaveVisualBibleResponseSchema,
  productionCreateCoveragePlanRequestSchema,
  productionCreateCoveragePlanResponseSchema,
  productionCreateDirectingProfileRequestSchema,
  productionCreateDirectingProfileResponseSchema,
  productionCreateSceneDramaticAnalysisRequestSchema,
  productionCreateSceneDramaticAnalysisResponseSchema,
  productionCreateStagingPlanRequestSchema,
  productionCreateStagingPlanResponseSchema,
  productionGetDirectingWorkspaceRequestSchema,
  productionGetDirectingWorkspaceResponseSchema,
  productionStartSceneDirectingAgentRunRequestSchema,
  productionStartSceneDirectingAgentRunResponseSchema,
  productionGetSceneDirectingAgentWorkspaceRequestSchema,
  productionGetSceneDirectingAgentWorkspaceResponseSchema,
  productionListSceneDirectingAgentWorkspacesRequestSchema,
  productionListSceneDirectingAgentWorkspacesResponseSchema,
  productionCancelSceneDirectingAgentRunRequestSchema,
  productionCancelSceneDirectingAgentRunResponseSchema,
  productionAdoptSceneDirectingAgentCandidateRequestSchema,
  productionAdoptSceneDirectingAgentCandidateResponseSchema,
  productionRejectSceneDirectingAgentCandidateRequestSchema,
  productionRejectSceneDirectingAgentCandidateResponseSchema,
  productionStartSceneShotAgentRunRequestSchema,
  productionStartSceneShotAgentRunResponseSchema,
  productionGetSceneShotAgentWorkspaceRequestSchema,
  productionGetSceneShotAgentWorkspaceResponseSchema,
  productionListSceneShotAgentWorkspacesRequestSchema,
  productionListSceneShotAgentWorkspacesResponseSchema,
  productionCancelSceneShotAgentRunRequestSchema,
  productionCancelSceneShotAgentRunResponseSchema,
  productionAdoptSceneShotAgentCandidateRequestSchema,
  productionAdoptSceneShotAgentCandidateResponseSchema,
  productionRejectSceneShotAgentCandidateRequestSchema,
  productionRejectSceneShotAgentCandidateResponseSchema,
  productionStartStoryboardPanelAgentRunRequestSchema,
  productionStartStoryboardPanelAgentRunResponseSchema,
  productionGetStoryboardPanelAgentWorkspaceRequestSchema,
  productionGetStoryboardPanelAgentWorkspaceResponseSchema,
  productionListStoryboardPanelAgentWorkspacesRequestSchema,
  productionListStoryboardPanelAgentWorkspacesResponseSchema,
  productionCancelStoryboardPanelAgentRunRequestSchema,
  productionCancelStoryboardPanelAgentRunResponseSchema,
  productionAdoptStoryboardPanelAgentCandidateRequestSchema,
  productionAdoptStoryboardPanelAgentCandidateResponseSchema,
  productionRejectStoryboardPanelAgentCandidateRequestSchema,
  productionRejectStoryboardPanelAgentCandidateResponseSchema,
  productionCreateShotPlanRequestSchema,
  productionCreateShotPlanResponseSchema,
  productionCreateShotSequenceRequestSchema,
  productionCreateShotSequenceResponseSchema,
  productionReorderShotSequenceRequestSchema,
  productionReorderShotSequenceResponseSchema,
  productionSplitShotRequestSchema,
  productionSplitShotResponseSchema,
  productionMergeShotsRequestSchema,
  productionMergeShotsResponseSchema,
  productionGetShotWorkspaceRequestSchema,
  productionGetShotWorkspaceResponseSchema,
  productionCreateStoryboardDraftRequestSchema,
  productionCreateStoryboardDraftResponseSchema,
  productionSaveStoryboardDraftRequestSchema,
  productionSaveStoryboardDraftResponseSchema,
  productionSubmitStoryboardDraftRequestSchema,
  productionSubmitStoryboardDraftResponseSchema,
  productionGetStoryboardWorkspaceRequestSchema,
  productionGetStoryboardWorkspaceResponseSchema,
  productionEvaluateStoryboardContinuityRequestSchema,
  productionEvaluateStoryboardContinuityResponseSchema,
  productionRecordContinuityDeviationRequestSchema,
  productionRecordContinuityDeviationResponseSchema,
  productionCreateAnimaticTimelineRequestSchema,
  productionCreateAnimaticTimelineResponseSchema,
  productionPublishStoryboardReleaseRequestSchema,
  productionPublishStoryboardReleaseResponseSchema,
  productionRevokeStoryboardReleaseRequestSchema,
  productionRevokeStoryboardReleaseResponseSchema,
  productionGetStoryboardReleaseWorkspaceRequestSchema,
  productionGetStoryboardReleaseWorkspaceResponseSchema,
  productionGetSceneMediaHandoffRequestSchema,
  productionGetSceneMediaHandoffResponseSchema,
  libraryEvaluateDirectingRulesRequestSchema,
  libraryEvaluateDirectingRulesResponseSchema,
  libraryGetDirectingKnowledgeCatalogRequestSchema,
  libraryGetDirectingKnowledgeCatalogResponseSchema,
  projectBindDirectingKnowledgeRequestSchema,
  projectBindDirectingKnowledgeResponseSchema,
  projectGetDirectingKnowledgeBindingRequestSchema,
  projectGetDirectingKnowledgeBindingResponseSchema,
  projectRollbackDirectingKnowledgeRequestSchema,
  projectRollbackDirectingKnowledgeResponseSchema,
  storyKnowledgeCommitChangeSetRequestSchema,
  storyKnowledgeCommitChangeSetResponseSchema,
  storyKnowledgeGetSnapshotRequestSchema,
  storyKnowledgeGetSnapshotResponseSchema,
  storyKnowledgeInitializeRequestSchema,
  storyKnowledgeInitializeResponseSchema,
  systemHealthResponseSchema,
  type ArtifactListState,
  type ArtifactImagePreview,
  type ArtifactMediaPreview,
  type ArtifactRecord,
  type AiProviderCatalog,
  type CreativeClassificationSnapshot,
  type SeriesCreativeDocumentContext,
  type FileGrant,
  type NarrativeInitializeRequest,
  type NarrativeAnalyzePlotPlanRequest,
  type NarrativeCreatePropositionRequest,
  type NarrativeAssertStoryFactRequest,
  type NarrativeCreateStoryEntityRequest,
  type NarrativeEndStoryAssertionRequest,
  type NarrativeGetAudienceDisclosureRequest,
  type NarrativeGetCharacterKnowledgeRequest,
  type NarrativeGetWorldStateRequest,
  type NarrativeGetPlotPlanRequest,
  type NarrativeOntologySnapshot,
  type NarrativeOverview,
  type NarrativeRegisterSourceDocumentRequest,
  type NarrativeRegisterTargetRealizationRequest,
  type NarrativeRecordStoryEventRequest,
  type NarrativeSetClassificationRequest,
  type NarrativeSetAudienceDisclosureStateRequest,
  type NarrativeSetCharacterEpistemicStateRequest,
  type NarrativePublishPlotPlanRequest,
  type NarrativeAnalyzeStructuredScriptRequest,
  type NarrativeAssessScriptReleaseImpactRequest,
  type NarrativeGetScriptReleasesRequest,
  type NarrativeGetDialogueFlowRequest,
  type NarrativeGetStructuredScriptRequest,
  type NarrativePublishScriptReleaseRequest,
  type NarrativeRevokeScriptReleaseRequest,
  type NarrativeSaveStructuredScriptRequest,
  type NarrativeClassificationVersion,
  type ProjectCreateRequest,
  type ProjectGetDeliveryBriefsRequest,
  type ProjectPublishDeliveryBriefRequest,
  type ProjectRevokeDeliveryBriefRequest,
  type ProjectDetails,
  type ProjectSummary,
  type SystemHealthResult,
  type StoryFactMutationResult,
  type StoryKnowledgeChangeSetInput,
  type StoryKnowledgeCommitResult,
  type StoryKnowledgeGetSnapshotRequest,
  type StoryKnowledgeProjectHead,
  type StoryKnowledgeSnapshot,
  type AudienceDisclosureSnapshot,
  type CharacterKnowledgeSnapshot,
  type CognitionMutationResult,
  type WorldStateSnapshot,
  type PlotPlanAnalysis,
  type PlotPlanSnapshot,
  type PlotPlanVersion,
  type StructuredScriptAnalysis,
  type StructuredScriptCollection,
  type StructuredScriptVersion,
  type DialogueFlowSnapshot,
  type DeliveryBriefRelease,
  type DeliveryBriefReleaseCollection,
  type ScriptRelease,
  type ScriptReleaseCollection,
  type ScriptReleaseImpactAssessment,
  type ProductionGetVisualClassificationRequest,
  type ProductionSetVisualClassificationRequest,
  type VisualClassificationCollection,
  type VisualClassificationVersion,
  type ProductionGetVisualBibleRequest,
  type ProductionPublishVisualBibleRequest,
  type ProductionRevokeVisualBibleRequest,
  type ProductionSaveVisualBibleRequest,
  type VisualBibleRelease,
  type VisualBibleVersion,
  type VisualBibleWorkspace,
  type CoveragePlanVersion,
  type DirectingProfileVersion,
  type DirectingWorkspace,
  type ProductionCreateCoveragePlanRequest,
  type ProductionCreateDirectingProfileRequest,
  type ProductionCreateSceneDramaticAnalysisRequest,
  type ProductionCreateStagingPlanRequest,
  type ProductionGetDirectingWorkspaceRequest,
  type ProductionStartSceneDirectingAgentRunRequest,
  type ProductionCancelSceneDirectingAgentRunRequest,
  type ProductionAdoptSceneDirectingAgentCandidateRequest,
  type ProductionRejectSceneDirectingAgentCandidateRequest,
  type SceneDirectingAgentAdoptionResult,
  type SceneDirectingAgentProjectWorkspace,
  type SceneDirectingAgentWorkspace,
  type AutonomousSceneCreationRun,
  type ProductionStartAutonomousSceneCreationRequest,
  type ProductionGetAutonomousSceneCreationRequest,
  type ProductionCancelAutonomousSceneCreationRequest,
  type ProductionStartScenePanelImageGenerationRequest,
  type ProductionGetScenePanelImageGenerationRequest,
  type ProductionRetryScenePanelImageGenerationRequest,
  type ProductionCancelScenePanelImageGenerationRequest,
  type ScenePanelImageGenerationRun,
  type ProductionStartSceneShotAgentRunRequest,
  type ProductionCancelSceneShotAgentRunRequest,
  type ProductionAdoptSceneShotAgentCandidateRequest,
  type ProductionRejectSceneShotAgentCandidateRequest,
  type SceneShotAgentAdoptionResult,
  type SceneShotAgentProjectWorkspace,
  type SceneShotAgentWorkspace,
  type ProductionStartStoryboardPanelAgentRunRequest,
  type ProductionCancelStoryboardPanelAgentRunRequest,
  type ProductionAdoptStoryboardPanelAgentCandidateRequest,
  type ProductionRejectStoryboardPanelAgentCandidateRequest,
  type StoryboardPanelAgentAdoptionResult,
  type StoryboardPanelAgentProjectWorkspace,
  type StoryboardPanelAgentWorkspace,
  type SceneDramaticAnalysisVersion,
  type StagingPlanVersion,
  type ProductionCreateShotPlanRequest,
  type ProductionCreateShotSequenceRequest,
  type ProductionReorderShotSequenceRequest,
  type ProductionSplitShotRequest,
  type ProductionMergeShotsRequest,
  type ProductionGetShotWorkspaceRequest,
  type ShotPlanVersion,
  type ShotSequenceVersion,
  type ShotStructureMutationResult,
  type ShotWorkspace,
  type ProductionCreateStoryboardDraftRequest,
  type ProductionSaveStoryboardDraftRequest,
  type ProductionSubmitStoryboardDraftRequest,
  type ProductionGetStoryboardWorkspaceRequest,
  type StoryboardDraftSession,
  type StoryboardSubmitResult,
  type StoryboardWorkspace,
  type ProductionEvaluateStoryboardContinuityRequest,
  type ProductionRecordContinuityDeviationRequest,
  type ProductionCreateAnimaticTimelineRequest,
  type ProductionPublishStoryboardReleaseRequest,
  type ProductionRevokeStoryboardReleaseRequest,
  type ProductionGetStoryboardReleaseWorkspaceRequest,
  type ProductionGetSceneMediaHandoffRequest,
  type ContinuityEvaluationReport,
  type IntentionalContinuityDeviationVersion,
  type AnimaticTimelineVersion,
  type StoryboardRelease,
  type StoryboardReleaseWorkspace,
  type SceneMediaGenerationWorkspace,
  type DirectingKnowledgeBindingCollection,
  type DirectingKnowledgeBindingVersion,
  type DirectingKnowledgeCatalog,
  type DirectingRuleEvaluationResult,
  type LibraryEvaluateDirectingRulesRequest,
  type ProjectBindDirectingKnowledgeRequest,
  type ProjectGetDirectingKnowledgeBindingRequest,
  type ProjectRollbackDirectingKnowledgeRequest,
  type NarrativeStartStoryAgentRunRequest,
  type NarrativeCancelStoryAgentRunRequest,
  type NarrativeAdoptStoryAgentCandidateRequest,
  type NarrativeRejectStoryAgentCandidateRequest,
  type StoryAgentWorkspace,
  type NarrativeStartCreativeBriefAgentRunRequest,
  type NarrativeCancelCreativeBriefAgentRunRequest,
  type NarrativeAdoptCreativeBriefAgentCandidateRequest,
  type NarrativeRejectCreativeBriefAgentCandidateRequest,
  type CreativeBriefAgentWorkspace,
  type NarrativeActivateStoryWorkflowStageRequest,
  type NarrativeCompleteStoryWorkflowStageRequest,
  type StoryDevelopmentWorkflow,
  type AutonomousStoryCreationRun,
  type AutonomousProjectCreationRun,
  type ProjectStartAutonomousCreationRequest,
  type ProjectGetAutonomousCreationRequest,
  type ProjectResumeAutonomousCreationRequest,
  type ProjectCancelAutonomousCreationRequest,
  type NarrativeStartStoryStageAgentRunRequest,
  type NarrativeCancelStoryStageAgentRunRequest,
  type NarrativeAdoptStoryStageAgentCandidateRequest,
  type NarrativeRejectStoryStageAgentCandidateRequest,
  type ExecutableStoryStageAgentStageId,
  type StoryStageAgentAdoptionResult,
  type StoryStageAgentWorkspace,
  type NarrativeStartStoryPlotStageAgentRunRequest,
  type NarrativeCancelStoryPlotStageAgentRunRequest,
  type NarrativeAdoptStoryPlotStageAgentCandidateRequest,
  type NarrativeRejectStoryPlotStageAgentCandidateRequest,
  type ExecutableStoryPlotStageId,
  type StoryPlotStageAgentAdoptionResult,
  type StoryPlotStageAgentWorkspace,
  type NarrativeRunStoryValidationRequest,
  type NarrativeCreateScriptHandoffRequest,
  type StoryValidationReportVersion,
  type ScriptHandoffVersion,
  type StoryFinalizationWorkspace,
  type NarrativeStartScreenplayAgentRunRequest,
  type NarrativeCancelScreenplayAgentRunRequest,
  type NarrativeAdoptScreenplayAgentCandidateRequest,
  type NarrativeRejectScreenplayAgentCandidateRequest,
  type NarrativeStartScreenplayGenerationBatchRequest,
  type NarrativeCancelScreenplayGenerationBatchRequest,
  type NarrativeRetryScreenplayGenerationEntryRequest,
  type ScreenplayAgentAdoptionResult,
  type ScreenplayAgentWorkspace,
  type ExecutionAnalyzeComfyUiWorkflowRequest,
  type ExecutionImportWorkflowCandidateRequest,
  type ExecutionPublishWorkflowProfileRequest,
  type ExecutionReviewWorkflowDependencyRequest,
  type ExecutionValidateComfyUiWorkflowIpcPayload,
  type ComfyUiWorkflowAnalysis,
  type WorkflowCatalog,
  type WorkflowImportCandidate,
  type WorkflowProfileVersion,
  type WorkflowDependencyReview,
  type WorkflowValidationReport,
  type MediaGenerationAdoptCandidateRequest,
  type MediaGenerationCancelJobRequest,
  type MediaGenerationRetryJobRequest,
  type MediaGenerationCreateJobRequest,
  type MediaGenerationSavePresetRequest,
  type MediaGenerationSaveConnectionIpcPayload,
  type MediaGenerationSavePromptTemplateRequest,
  type MediaGenerationWorkspace,
  type MediaGenerationTestConnectionIpcPayload,
  type AiProviderConnectionTestResult,
  type AiProviderCredentialStatus,
  type AiProviderDiscoverModelsRequest,
  type AiProviderDiscoveredModels,
  type TextModelConfiguration,
  type TextModelSettings,
} from '@narrativeos/contracts';
import {
  DSH_RUNTIME_ANSWER_QUESTION_CHANNEL,
  DSH_RUNTIME_CANCEL_CHANNEL,
  DSH_RUNTIME_EVENT_CHANNEL,
  DSH_RUNTIME_EXECUTE_COMMAND_CHANNEL,
  DSH_RUNTIME_LIST_COMMANDS_CHANNEL,
  DSH_RUNTIME_LIST_MODELS_CHANNEL,
  DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL,
  DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL,
  DSH_RUNTIME_SELECT_MODEL_CHANNEL,
  DSH_RUNTIME_SEND_MESSAGE_CHANNEL,
  DSH_RUNTIME_START_SESSION_CHANNEL,
  DSH_RUNTIME_STATUS_CHANNEL,
  runtimeCommandDescriptorSchema,
  runtimeAnswerQuestionInputSchema,
  runtimeEventSchema,
  runtimeExecuteCommandInputSchema,
  runtimeMessageAcceptedSchema,
  runtimeModelCatalogSchema,
  runtimeModelSelectionSchema,
  runtimeSendMessageInputSchema,
  runtimeSelectModelInputSchema,
  runtimeSessionInputSchema,
  runtimeSessionStartedSchema,
  runtimeStartSessionInputSchema,
  runtimeStoredConversationSchema,
  runtimeStoredSessionCatalogSchema,
  runtimeStatusSchema,
  type DshRuntimeBridge,
  type RuntimeCommandDescriptor,
  type RuntimeAnswerQuestionInput,
  type RuntimeEvent,
  type RuntimeExecuteCommandInput,
  type RuntimeSendMessageInput,
  type RuntimeSelectModelInput,
  type RuntimeSessionInput,
  type RuntimeStartSessionInput,
} from '@narrativeos/runtime-contracts';

export interface NarrativeOSBridge {
  readonly screenplay: ScreenplayWorkspaceBridge;
  readonly webAccess: WebAccessBridge;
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
    import(projectId: string, fileGrantId: string, idempotencyKey: string): Promise<ArtifactRecord>;
    list(projectId: string, state?: ArtifactListState): Promise<readonly ArtifactRecord[]>;
    readImagePreview(projectId: string, artifactId: string): Promise<ArtifactImagePreview>;
    readMediaPreview(projectId: string, artifactId: string): Promise<ArtifactMediaPreview>;
    restore(projectId: string, artifactId: string, idempotencyKey: string): Promise<ArtifactRecord>;
    selectFile(): Promise<FileGrant | undefined>;
    trash(projectId: string, artifactId: string, idempotencyKey: string): Promise<ArtifactRecord>;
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
    generateCharacter(
      input: MediaGenerationGenerateCharacterRequest['payload'],
    ): Promise<{ jobId: string }>;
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
  readonly creativeDocuments: {
    getSeriesContext(projectId: string): Promise<SeriesCreativeDocumentContext>;
    onChanged(listener: (event: CreativeDocumentNotification) => void): () => void;
  };
  readonly dsh: DshRuntimeBridge;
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
    analyzePlotPlan(input: NarrativeAnalyzePlotPlanRequest['payload']): Promise<PlotPlanAnalysis>;
    publishPlotPlan(input: NarrativePublishPlotPlanRequest['payload']): Promise<PlotPlanVersion>;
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
    ): Promise<{ readonly narrative: NarrativeOverview; readonly workspace: StoryAgentWorkspace }>;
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
  readonly director: DirectorBridge;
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
    splitShot(input: ProductionSplitShotRequest['payload']): Promise<ShotStructureMutationResult>;
    mergeShots(input: ProductionMergeShotsRequest['payload']): Promise<ShotStructureMutationResult>;
    getShotWorkspace(input: ProductionGetShotWorkspaceRequest['payload']): Promise<ShotWorkspace>;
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
    startSceneDirectingAgentRun(
      input: ProductionStartSceneDirectingAgentRunRequest['payload'],
    ): Promise<SceneDirectingAgentWorkspace>;
    getSceneDirectingAgentWorkspace(
      projectId: string,
      scriptSceneId: string,
    ): Promise<SceneDirectingAgentWorkspace>;
    listSceneDirectingAgentWorkspaces(
      projectId: string,
      limit?: number,
    ): Promise<SceneDirectingAgentProjectWorkspace>;
    cancelSceneDirectingAgentRun(
      input: ProductionCancelSceneDirectingAgentRunRequest['payload'],
    ): Promise<SceneDirectingAgentWorkspace>;
    adoptSceneDirectingAgentCandidate(
      input: ProductionAdoptSceneDirectingAgentCandidateRequest['payload'],
    ): Promise<SceneDirectingAgentAdoptionResult>;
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
  };
  readonly system: {
    getHealth(): Promise<SystemHealthResult>;
  };
}

const bridge: NarrativeOSBridge = Object.freeze({
  webAccess: Object.freeze({
    getStatus: async () =>
      webAccessStatusSchema.parse(await ipcRenderer.invoke(WEB_ACCESS_CHANNELS.status)),
    setSettings: async (input: WebAccessSettings) =>
      webAccessStatusSchema.parse(
        await ipcRenderer.invoke(
          WEB_ACCESS_CHANNELS.settings,
          webAccessSettingsSchema.parse(input),
        ),
      ),
    testConnection: async () =>
      webAccessTestSchema.parse(await ipcRenderer.invoke(WEB_ACCESS_CHANNELS.test)),
    openSources: async () => {
      await ipcRenderer.invoke(WEB_ACCESS_CHANNELS.sources);
    },
  }),
  aiProviders: Object.freeze({
    deleteCredential: async (profileId: string): Promise<AiProviderCredentialStatus> => {
      const payload = aiProviderDeleteCredentialRequestSchema.shape.payload.parse({ profileId });
      const rawResponse: unknown = await ipcRenderer.invoke(
        AI_PROVIDER_DELETE_CREDENTIAL_CHANNEL,
        payload,
      );
      const response = aiProviderDeleteCredentialResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    discoverModels: async (
      input: AiProviderDiscoverModelsRequest['payload'],
    ): Promise<AiProviderDiscoveredModels> => {
      const payload = aiProviderDiscoverModelsRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        AI_PROVIDER_DISCOVER_MODELS_CHANNEL,
        payload,
      );
      const response = aiProviderDiscoverModelsResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getCatalog: async (): Promise<AiProviderCatalog> => {
      const payload = aiProviderGetCatalogRequestSchema.shape.payload.parse({});
      const rawResponse: unknown = await ipcRenderer.invoke(
        AI_PROVIDER_GET_CATALOG_CHANNEL,
        payload,
      );
      const response = aiProviderGetCatalogResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getTextModelSettings: async (): Promise<TextModelSettings> => {
      const payload = aiProviderGetTextModelSettingsRequestSchema.shape.payload.parse({});
      const rawResponse: unknown = await ipcRenderer.invoke(
        AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL,
        payload,
      );
      const response = aiProviderGetTextModelSettingsResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    saveCredential: async (
      profileId: string,
      apiKey: string,
    ): Promise<AiProviderCredentialStatus> => {
      const payload = aiProviderSaveCredentialRequestSchema.shape.payload.parse({
        apiKey,
        profileId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(
        AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL,
        payload,
      );
      const response = aiProviderSaveCredentialResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    setTextModelSettings: async (input: {
      readonly configuration: TextModelConfiguration;
      readonly expectedRevision: number;
      readonly idempotencyKey: string;
    }): Promise<TextModelSettings> => {
      const payload = aiProviderSetTextModelSettingsRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL,
        payload,
      );
      const response = aiProviderSetTextModelSettingsResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    testConnection: async (profileId: string): Promise<AiProviderConnectionTestResult> => {
      const payload = aiProviderTestConnectionRequestSchema.shape.payload.parse({ profileId });
      const rawResponse: unknown = await ipcRenderer.invoke(
        AI_PROVIDER_TEST_CONNECTION_CHANNEL,
        payload,
      );
      const response = aiProviderTestConnectionResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  dsh: Object.freeze({
    answerQuestion: async (input: RuntimeAnswerQuestionInput): Promise<void> => {
      const payload = runtimeAnswerQuestionInputSchema.parse(input);
      await ipcRenderer.invoke(DSH_RUNTIME_ANSWER_QUESTION_CHANNEL, payload);
    },
    cancel: async (input: RuntimeSessionInput): Promise<void> => {
      const payload = runtimeSessionInputSchema.parse(input);
      await ipcRenderer.invoke(DSH_RUNTIME_CANCEL_CHANNEL, payload);
    },
    executeCommand: async (input: RuntimeExecuteCommandInput): Promise<void> => {
      const payload = runtimeExecuteCommandInputSchema.parse(input);
      await ipcRenderer.invoke(DSH_RUNTIME_EXECUTE_COMMAND_CHANNEL, payload);
    },
    listCommands: async (
      input: RuntimeSessionInput,
    ): Promise<readonly RuntimeCommandDescriptor[]> => {
      const payload = runtimeSessionInputSchema.parse(input);
      const response: unknown = await ipcRenderer.invoke(
        DSH_RUNTIME_LIST_COMMANDS_CHANNEL,
        payload,
      );
      return runtimeCommandDescriptorSchema.array().parse(response);
    },
    listModels: async (input: RuntimeSessionInput) => {
      const payload = runtimeSessionInputSchema.parse(input);
      const response: unknown = await ipcRenderer.invoke(DSH_RUNTIME_LIST_MODELS_CHANNEL, payload);
      return runtimeModelCatalogSchema.parse(response);
    },
    listStoredSessions: async () => {
      const response: unknown = await ipcRenderer.invoke(DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL);
      return runtimeStoredSessionCatalogSchema.parse(response);
    },
    loadStoredSession: async (input: RuntimeSessionInput) => {
      const payload = runtimeSessionInputSchema.parse(input);
      const response: unknown = await ipcRenderer.invoke(
        DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL,
        payload,
      );
      return runtimeStoredConversationSchema.parse(response);
    },
    onEvent: (listener: (event: RuntimeEvent) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, rawEvent: unknown): void => {
        const event = runtimeEventSchema.safeParse(rawEvent);
        if (event.success) listener(event.data);
      };
      ipcRenderer.on(DSH_RUNTIME_EVENT_CHANNEL, handler);
      return () => {
        ipcRenderer.removeListener(DSH_RUNTIME_EVENT_CHANNEL, handler);
      };
    },
    sendMessage: async (input: RuntimeSendMessageInput) => {
      const payload = runtimeSendMessageInputSchema.parse(input);
      const response: unknown = await ipcRenderer.invoke(DSH_RUNTIME_SEND_MESSAGE_CHANNEL, payload);
      return runtimeMessageAcceptedSchema.parse(response);
    },
    selectModel: async (input: RuntimeSelectModelInput) => {
      const payload = runtimeSelectModelInputSchema.parse(input);
      const response: unknown = await ipcRenderer.invoke(DSH_RUNTIME_SELECT_MODEL_CHANNEL, payload);
      return runtimeModelSelectionSchema.parse(response);
    },
    startSession: async (input: RuntimeStartSessionInput = {}) => {
      const payload = runtimeStartSessionInputSchema.parse(input);
      const response: unknown = await ipcRenderer.invoke(
        DSH_RUNTIME_START_SESSION_CHANNEL,
        payload,
      );
      return runtimeSessionStartedSchema.parse(response);
    },
    status: async () => {
      const response: unknown = await ipcRenderer.invoke(DSH_RUNTIME_STATUS_CHANNEL);
      return runtimeStatusSchema.parse(response);
    },
  }),
  artifacts: Object.freeze({
    import: async (
      projectId: string,
      fileGrantId: string,
      idempotencyKey: string,
    ): Promise<ArtifactRecord> => {
      const payload = artifactImportIpcPayloadSchema.parse({
        fileGrantId,
        idempotencyKey,
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(ARTIFACT_IMPORT_CHANNEL, payload);
      const response = artifactImportResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    list: async (
      projectId: string,
      state: ArtifactListState = 'all',
    ): Promise<readonly ArtifactRecord[]> => {
      const payload = artifactListRequestSchema.shape.payload.parse({
        limit: 100,
        projectId,
        state,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(ARTIFACT_LIST_CHANNEL, payload);
      const response = artifactListResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result.items;
    },
    readImagePreview: async (
      projectId: string,
      artifactId: string,
    ): Promise<ArtifactImagePreview> => {
      const payload = artifactReadImagePreviewRequestSchema.shape.payload.parse({
        artifactId,
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(
        ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL,
        payload,
      );
      const response = artifactReadImagePreviewResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    readMediaPreview: async (
      projectId: string,
      artifactId: string,
    ): Promise<ArtifactMediaPreview> => {
      const payload = artifactReadMediaPreviewRequestSchema.shape.payload.parse({
        artifactId,
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(
        ARTIFACT_READ_MEDIA_PREVIEW_CHANNEL,
        payload,
      );
      const response = artifactReadMediaPreviewResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    restore: async (
      projectId: string,
      artifactId: string,
      idempotencyKey: string,
    ): Promise<ArtifactRecord> => {
      const payload = artifactRestoreRequestSchema.shape.payload.parse({
        artifactId,
        idempotencyKey,
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(ARTIFACT_RESTORE_CHANNEL, payload);
      const response = artifactRestoreResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    selectFile: async (): Promise<FileGrant | undefined> => {
      const rawResponse: unknown = await ipcRenderer.invoke(ARTIFACT_SELECT_FILE_CHANNEL);
      const response = artifactSelectFileResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result.grant ?? undefined;
    },
    trash: async (
      projectId: string,
      artifactId: string,
      idempotencyKey: string,
    ): Promise<ArtifactRecord> => {
      const payload = artifactTrashRequestSchema.shape.payload.parse({
        artifactId,
        idempotencyKey,
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(ARTIFACT_TRASH_CHANNEL, payload);
      const response = artifactTrashResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  execution: Object.freeze({
    analyzeComfyUiWorkflow: async (input: ExecutionAnalyzeComfyUiWorkflowRequest['payload']) => {
      const payload = executionAnalyzeComfyUiWorkflowRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL,
        payload,
      );
      const response = executionAnalyzeComfyUiWorkflowResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getWorkflowCatalog: async (projectId: string) => {
      const payload = executionGetWorkflowCatalogRequestSchema.shape.payload.parse({
        limit: 200,
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(
        EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL,
        payload,
      );
      const response = executionGetWorkflowCatalogResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    importWorkflowCandidate: async (input: ExecutionImportWorkflowCandidateRequest['payload']) => {
      const payload = executionImportWorkflowCandidateRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        EXECUTION_IMPORT_WORKFLOW_CANDIDATE_CHANNEL,
        payload,
      );
      const response = executionImportWorkflowCandidateResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    publishWorkflowProfile: async (input: ExecutionPublishWorkflowProfileRequest['payload']) => {
      const payload = executionPublishWorkflowProfileRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        EXECUTION_PUBLISH_WORKFLOW_PROFILE_CHANNEL,
        payload,
      );
      const response = executionPublishWorkflowProfileResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    reviewWorkflowDependency: async (
      input: ExecutionReviewWorkflowDependencyRequest['payload'],
    ) => {
      const payload = executionReviewWorkflowDependencyRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_CHANNEL,
        payload,
      );
      const response = executionReviewWorkflowDependencyResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    validateComfyUiWorkflow: async (input: ExecutionValidateComfyUiWorkflowIpcPayload) => {
      const payload = executionValidateComfyUiWorkflowIpcPayloadSchema.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        EXECUTION_VALIDATE_COMFY_UI_WORKFLOW_CHANNEL,
        payload,
      );
      const response = executionValidateWorkflowCandidateResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  mediaGeneration: Object.freeze({
    adoptCandidate: async (input: MediaGenerationAdoptCandidateRequest['payload']) => {
      const payload = mediaGenerationAdoptCandidateRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL,
        payload,
      );
      const response = mediaGenerationAdoptCandidateResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result.asset;
    },
    cancelJob: async (input: MediaGenerationCancelJobRequest['payload']) => {
      const payload = mediaGenerationCancelJobRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        MEDIA_GENERATION_CANCEL_JOB_CHANNEL,
        payload,
      );
      const response = mediaGenerationCancelJobResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    retryJob: async (input: MediaGenerationRetryJobRequest['payload']) => {
      const payload = mediaGenerationRetryJobRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        MEDIA_GENERATION_RETRY_JOB_CHANNEL,
        payload,
      );
      const response = mediaGenerationRetryJobResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    generateCharacter: async (input: MediaGenerationGenerateCharacterRequest['payload']) => {
      const payload = mediaGenerationGenerateCharacterRequestSchema.shape.payload.parse(input);
      const response = mediaGenerationGenerateCharacterResponseSchema.parse(
        await ipcRenderer.invoke(MEDIA_GENERATION_GENERATE_CHARACTER_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(response.error.message);
      return response.result;
    },
    createJob: async (input: MediaGenerationCreateJobRequest['payload']) => {
      const payload = mediaGenerationCreateJobRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        MEDIA_GENERATION_CREATE_JOB_CHANNEL,
        payload,
      );
      const response = mediaGenerationCreateJobResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getWorkspace: async (projectId: string) => {
      const payload = mediaGenerationGetWorkspaceRequestSchema.shape.payload.parse({ projectId });
      const rawResponse: unknown = await ipcRenderer.invoke(
        MEDIA_GENERATION_GET_WORKSPACE_CHANNEL,
        payload,
      );
      const response = mediaGenerationGetWorkspaceResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    saveConnection: async (input: MediaGenerationSaveConnectionIpcPayload) => {
      const payload = mediaGenerationSaveConnectionIpcPayloadSchema.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL,
        payload,
      );
      const response = mediaGenerationSaveConnectionResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    savePreset: async (input: MediaGenerationSavePresetRequest['payload']) => {
      const payload = mediaGenerationSavePresetRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        MEDIA_GENERATION_SAVE_PRESET_CHANNEL,
        payload,
      );
      const response = mediaGenerationSavePresetResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    savePromptTemplate: async (input: MediaGenerationSavePromptTemplateRequest['payload']) => {
      const payload = mediaGenerationSavePromptTemplateRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL,
        payload,
      );
      const response = mediaGenerationSavePromptTemplateResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    testConnection: async (input: MediaGenerationTestConnectionIpcPayload) => {
      const payload = mediaGenerationTestConnectionIpcPayloadSchema.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        MEDIA_GENERATION_TEST_CONNECTION_CHANNEL,
        payload,
      );
      const response = mediaGenerationTestConnectionResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  creativeClassification: Object.freeze({
    getSnapshot: async (projectId: string): Promise<CreativeClassificationSnapshot> => {
      const payload = creativeClassificationGetSnapshotRequestSchema.shape.payload.parse({
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(
        CREATIVE_CLASSIFICATION_GET_SNAPSHOT_CHANNEL,
        payload,
      );
      const response = creativeClassificationGetSnapshotResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  screenplay: Object.freeze({
    exportDocument: async (input) =>
      screenplayExportResultSchema.parse(
        await ipcRenderer.invoke(
          SCREENPLAY_WORKSPACE_CHANNELS.exportDocument,
          screenplayExportInputSchema.parse(input),
        ),
      ),
    getReviews: async (projectId) =>
      screenplayGetReviewsResultSchema.parse(
        await ipcRenderer.invoke(
          SCREENPLAY_WORKSPACE_CHANNELS.getReviews,
          screenplayGetReviewsInputSchema.parse({ projectId }),
        ),
      ),
    readVersion: async (input) =>
      screenplayVersionSchema.parse(
        await ipcRenderer.invoke(
          SCREENPLAY_WORKSPACE_CHANNELS.readVersion,
          screenplayReadVersionPayloadSchema.parse(input),
        ),
      ),
    restoreVersion: async (input) =>
      screenplayWorkspaceSaveResultSchema.parse(
        await ipcRenderer.invoke(
          SCREENPLAY_WORKSPACE_CHANNELS.restoreVersion,
          screenplayRestoreVersionPayloadSchema.parse(input),
        ),
      ),
    editText: async (input) =>
      screenplayWorkspaceSaveResultSchema.parse(
        await ipcRenderer.invoke(
          SCREENPLAY_WORKSPACE_CHANNELS.editText,
          screenplayEditTextPayloadSchema.parse(input),
        ),
      ),
    previewRewrite: async (input) =>
      screenplayRewriteResultSchema.parse(
        await ipcRenderer.invoke(
          SCREENPLAY_WORKSPACE_CHANNELS.previewRewrite,
          screenplayRewriteInputSchema.parse(input),
        ),
      ),
    cancelRewrite: async (requestId) => {
      await ipcRenderer.invoke(
        SCREENPLAY_WORKSPACE_CHANNELS.cancelRewrite,
        screenplayCancelRewriteInputSchema.parse({ requestId }),
      );
    },
  } satisfies ScreenplayWorkspaceBridge),
  creativeDocuments: Object.freeze({
    onChanged: (listener: (event: CreativeDocumentNotification) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, input: unknown): void => {
        const event = creativeDocumentNotificationSchema.safeParse(input);
        if (event.success) listener(event.data);
      };
      ipcRenderer.on(CREATIVE_DOCUMENT_CHANGES_CHANNEL, handler);
      return () => {
        ipcRenderer.removeListener(CREATIVE_DOCUMENT_CHANGES_CHANNEL, handler);
      };
    },
    getSeriesContext: async (projectId: string): Promise<SeriesCreativeDocumentContext> => {
      const payload = creativeDocumentGetSeriesContextRequestSchema.shape.payload.parse({
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(
        CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL,
        payload,
      );
      const response = creativeDocumentGetSeriesContextResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  directingKnowledge: Object.freeze({
    bind: async (
      input: ProjectBindDirectingKnowledgeRequest['payload'],
    ): Promise<DirectingKnowledgeBindingVersion> => {
      const payload = projectBindDirectingKnowledgeRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL,
        payload,
      );
      const response = projectBindDirectingKnowledgeResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    evaluate: async (
      input: LibraryEvaluateDirectingRulesRequest['payload'],
    ): Promise<DirectingRuleEvaluationResult> => {
      const payload = libraryEvaluateDirectingRulesRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        LIBRARY_EVALUATE_DIRECTING_RULES_CHANNEL,
        payload,
      );
      const response = libraryEvaluateDirectingRulesResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getBinding: async (
      input: ProjectGetDirectingKnowledgeBindingRequest['payload'],
    ): Promise<DirectingKnowledgeBindingCollection> => {
      const payload = projectGetDirectingKnowledgeBindingRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_CHANNEL,
        payload,
      );
      const response = projectGetDirectingKnowledgeBindingResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getCatalog: async (): Promise<DirectingKnowledgeCatalog> => {
      const payload = libraryGetDirectingKnowledgeCatalogRequestSchema.shape.payload.parse({});
      const rawResponse: unknown = await ipcRenderer.invoke(
        LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_CHANNEL,
        payload,
      );
      const response = libraryGetDirectingKnowledgeCatalogResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    rollback: async (
      input: ProjectRollbackDirectingKnowledgeRequest['payload'],
    ): Promise<DirectingKnowledgeBindingVersion> => {
      const payload = projectRollbackDirectingKnowledgeRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_CHANNEL,
        payload,
      );
      const response = projectRollbackDirectingKnowledgeResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  narrative: Object.freeze({
    assertStoryFact: async (
      input: NarrativeAssertStoryFactRequest['payload'],
    ): Promise<StoryFactMutationResult> => {
      const payload = narrativeAssertStoryFactRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_ASSERT_STORY_FACT_CHANNEL,
        payload,
      );
      const response = narrativeAssertStoryFactResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createStoryEntity: async (
      input: NarrativeCreateStoryEntityRequest['payload'],
    ): Promise<StoryFactMutationResult> => {
      const payload = narrativeCreateStoryEntityRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_CREATE_STORY_ENTITY_CHANNEL,
        payload,
      );
      const response = narrativeCreateStoryEntityResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createProposition: async (
      input: NarrativeCreatePropositionRequest['payload'],
    ): Promise<CognitionMutationResult> => {
      const payload = narrativeCreatePropositionRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_CREATE_PROPOSITION_CHANNEL,
        payload,
      );
      const response = narrativeCreatePropositionResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    endStoryAssertion: async (
      input: NarrativeEndStoryAssertionRequest['payload'],
    ): Promise<StoryFactMutationResult> => {
      const payload = narrativeEndStoryAssertionRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_END_STORY_ASSERTION_CHANNEL,
        payload,
      );
      const response = narrativeEndStoryAssertionResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getOntology: async (projectId: string): Promise<NarrativeOntologySnapshot> => {
      const payload = narrativeGetOntologyRequestSchema.shape.payload.parse({ projectId });
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_GET_ONTOLOGY_CHANNEL,
        payload,
      );
      const response = narrativeGetOntologyResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getAudienceDisclosure: async (
      input: NarrativeGetAudienceDisclosureRequest['payload'],
    ): Promise<AudienceDisclosureSnapshot> => {
      const payload = narrativeGetAudienceDisclosureRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_GET_AUDIENCE_DISCLOSURE_CHANNEL,
        payload,
      );
      const response = narrativeGetAudienceDisclosureResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getCharacterKnowledge: async (
      input: NarrativeGetCharacterKnowledgeRequest['payload'],
    ): Promise<CharacterKnowledgeSnapshot> => {
      const payload = narrativeGetCharacterKnowledgeRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_GET_CHARACTER_KNOWLEDGE_CHANNEL,
        payload,
      );
      const response = narrativeGetCharacterKnowledgeResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getOverview: async (projectId: string): Promise<NarrativeOverview | null> => {
      const payload = narrativeGetOverviewRequestSchema.shape.payload.parse({ projectId });
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_GET_OVERVIEW_CHANNEL,
        payload,
      );
      const response = narrativeGetOverviewResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getPlotPlan: async (
      input: NarrativeGetPlotPlanRequest['payload'],
    ): Promise<PlotPlanSnapshot> => {
      const payload = narrativeGetPlotPlanRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_GET_PLOT_PLAN_CHANNEL,
        payload,
      );
      const response = narrativeGetPlotPlanResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getWorldState: async (
      input: NarrativeGetWorldStateRequest['payload'],
    ): Promise<WorldStateSnapshot> => {
      const payload = narrativeGetWorldStateRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_GET_WORLD_STATE_CHANNEL,
        payload,
      );
      const response = narrativeGetWorldStateResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    initialize: async (
      input: NarrativeInitializeRequest['payload'],
    ): Promise<NarrativeOverview> => {
      const payload = narrativeInitializeRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(NARRATIVE_INITIALIZE_CHANNEL, payload);
      const response = narrativeInitializeResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    analyzePlotPlan: async (
      input: NarrativeAnalyzePlotPlanRequest['payload'],
    ): Promise<PlotPlanAnalysis> => {
      const payload = narrativeAnalyzePlotPlanRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_ANALYZE_PLOT_PLAN_CHANNEL,
        payload,
      );
      const response = narrativeAnalyzePlotPlanResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    publishPlotPlan: async (
      input: NarrativePublishPlotPlanRequest['payload'],
    ): Promise<PlotPlanVersion> => {
      const payload = narrativePublishPlotPlanRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_PUBLISH_PLOT_PLAN_CHANNEL,
        payload,
      );
      const response = narrativePublishPlotPlanResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    analyzeStructuredScript: async (
      input: NarrativeAnalyzeStructuredScriptRequest['payload'],
    ): Promise<StructuredScriptAnalysis> => {
      const payload = narrativeAnalyzeStructuredScriptRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_CHANNEL,
        payload,
      );
      const response = narrativeAnalyzeStructuredScriptResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    assessScriptReleaseImpact: async (
      input: NarrativeAssessScriptReleaseImpactRequest['payload'],
    ): Promise<ScriptReleaseImpactAssessment> => {
      const payload = narrativeAssessScriptReleaseImpactRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_CHANNEL,
        payload,
      );
      const response = narrativeAssessScriptReleaseImpactResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getStructuredScript: async (
      input: NarrativeGetStructuredScriptRequest['payload'],
    ): Promise<StructuredScriptCollection> => {
      const payload = narrativeGetStructuredScriptRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_GET_STRUCTURED_SCRIPT_CHANNEL,
        payload,
      );
      const response = narrativeGetStructuredScriptResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getScriptReleases: async (
      input: NarrativeGetScriptReleasesRequest['payload'],
    ): Promise<ScriptReleaseCollection> => {
      const payload = narrativeGetScriptReleasesRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_GET_SCRIPT_RELEASES_CHANNEL,
        payload,
      );
      const response = narrativeGetScriptReleasesResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getDialogueFlow: async (
      input: NarrativeGetDialogueFlowRequest['payload'],
    ): Promise<DialogueFlowSnapshot> => {
      const payload = narrativeGetDialogueFlowRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_GET_DIALOGUE_FLOW_CHANNEL,
        payload,
      );
      const response = narrativeGetDialogueFlowResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    saveStructuredScript: async (
      input: NarrativeSaveStructuredScriptRequest['payload'],
    ): Promise<StructuredScriptVersion> => {
      const payload = narrativeSaveStructuredScriptRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_SAVE_STRUCTURED_SCRIPT_CHANNEL,
        payload,
      );
      const response = narrativeSaveStructuredScriptResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    publishScriptRelease: async (
      input: NarrativePublishScriptReleaseRequest['payload'],
    ): Promise<ScriptRelease> => {
      const payload = narrativePublishScriptReleaseRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_PUBLISH_SCRIPT_RELEASE_CHANNEL,
        payload,
      );
      const response = narrativePublishScriptReleaseResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    revokeScriptRelease: async (
      input: NarrativeRevokeScriptReleaseRequest['payload'],
    ): Promise<ScriptRelease> => {
      const payload = narrativeRevokeScriptReleaseRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_REVOKE_SCRIPT_RELEASE_CHANNEL,
        payload,
      );
      const response = narrativeRevokeScriptReleaseResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    registerSourceDocument: async (
      input: NarrativeRegisterSourceDocumentRequest['payload'],
    ): Promise<NarrativeOverview> => {
      const payload = narrativeRegisterSourceDocumentRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_REGISTER_SOURCE_DOCUMENT_CHANNEL,
        payload,
      );
      const response = narrativeRegisterSourceDocumentResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    registerTargetRealization: async (
      input: NarrativeRegisterTargetRealizationRequest['payload'],
    ): Promise<NarrativeOverview> => {
      const payload = narrativeRegisterTargetRealizationRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_REGISTER_TARGET_REALIZATION_CHANNEL,
        payload,
      );
      const response = narrativeRegisterTargetRealizationResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    recordStoryEvent: async (
      input: NarrativeRecordStoryEventRequest['payload'],
    ): Promise<StoryFactMutationResult> => {
      const payload = narrativeRecordStoryEventRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_RECORD_STORY_EVENT_CHANNEL,
        payload,
      );
      const response = narrativeRecordStoryEventResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    setClassification: async (
      input: NarrativeSetClassificationRequest['payload'],
    ): Promise<NarrativeClassificationVersion> => {
      const payload = narrativeSetClassificationRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_SET_CLASSIFICATION_CHANNEL,
        payload,
      );
      const response = narrativeSetClassificationResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    setAudienceDisclosureState: async (
      input: NarrativeSetAudienceDisclosureStateRequest['payload'],
    ): Promise<CognitionMutationResult> => {
      const payload = narrativeSetAudienceDisclosureStateRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_CHANNEL,
        payload,
      );
      const response = narrativeSetAudienceDisclosureStateResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    setCharacterEpistemicState: async (
      input: NarrativeSetCharacterEpistemicStateRequest['payload'],
    ): Promise<CognitionMutationResult> => {
      const payload = narrativeSetCharacterEpistemicStateRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_CHANNEL,
        payload,
      );
      const response = narrativeSetCharacterEpistemicStateResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startStoryAgentRun: async (
      input: NarrativeStartStoryAgentRunRequest['payload'],
    ): Promise<StoryAgentWorkspace> => {
      const payload = narrativeStartStoryAgentRunRequestSchema.shape.payload.parse(input);
      const response = narrativeStartStoryAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_START_STORY_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getStoryAgentWorkspace: async (projectId: string): Promise<StoryAgentWorkspace> => {
      const payload = narrativeGetStoryAgentWorkspaceRequestSchema.shape.payload.parse({
        projectId,
      });
      const response = narrativeGetStoryAgentWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_GET_STORY_AGENT_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelStoryAgentRun: async (
      input: NarrativeCancelStoryAgentRunRequest['payload'],
    ): Promise<StoryAgentWorkspace> => {
      const payload = narrativeCancelStoryAgentRunRequestSchema.shape.payload.parse(input);
      const response = narrativeCancelStoryAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_CANCEL_STORY_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    adoptStoryAgentCandidate: async (
      input: NarrativeAdoptStoryAgentCandidateRequest['payload'],
    ): Promise<{
      readonly narrative: NarrativeOverview;
      readonly workspace: StoryAgentWorkspace;
    }> => {
      const payload = narrativeAdoptStoryAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = narrativeAdoptStoryAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    rejectStoryAgentCandidate: async (
      input: NarrativeRejectStoryAgentCandidateRequest['payload'],
    ): Promise<StoryAgentWorkspace> => {
      const payload = narrativeRejectStoryAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = narrativeRejectStoryAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startCreativeBriefAgentRun: async (
      input: NarrativeStartCreativeBriefAgentRunRequest['payload'],
    ): Promise<CreativeBriefAgentWorkspace> => {
      const payload = narrativeStartCreativeBriefAgentRunRequestSchema.shape.payload.parse(input);
      const response = narrativeStartCreativeBriefAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getCreativeBriefAgentWorkspace: async (
      projectId: string,
    ): Promise<CreativeBriefAgentWorkspace> => {
      const payload = narrativeGetCreativeBriefAgentWorkspaceRequestSchema.shape.payload.parse({
        projectId,
      });
      const response = narrativeGetCreativeBriefAgentWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelCreativeBriefAgentRun: async (
      input: NarrativeCancelCreativeBriefAgentRunRequest['payload'],
    ): Promise<CreativeBriefAgentWorkspace> => {
      const payload = narrativeCancelCreativeBriefAgentRunRequestSchema.shape.payload.parse(input);
      const response = narrativeCancelCreativeBriefAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    adoptCreativeBriefAgentCandidate: async (
      input: NarrativeAdoptCreativeBriefAgentCandidateRequest['payload'],
    ): Promise<{ readonly workspace: CreativeBriefAgentWorkspace }> => {
      const payload =
        narrativeAdoptCreativeBriefAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = narrativeAdoptCreativeBriefAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    rejectCreativeBriefAgentCandidate: async (
      input: NarrativeRejectCreativeBriefAgentCandidateRequest['payload'],
    ): Promise<CreativeBriefAgentWorkspace> => {
      const payload =
        narrativeRejectCreativeBriefAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = narrativeRejectCreativeBriefAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getAutonomousStoryCreation: async (
      projectId: string,
    ): Promise<AutonomousStoryCreationRun | null> => {
      const payload = narrativeGetAutonomousStoryCreationRequestSchema.shape.payload.parse({
        projectId,
        runId: null,
      });
      const response = narrativeGetAutonomousStoryCreationResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL, payload),
      );
      if (!response.ok) {
        if (response.error.code === 'NOT_FOUND') return null;
        throw new Error(`${response.error.code}: ${response.error.message}`);
      }
      return response.result;
    },
    getStoryWorkflow: async (projectId: string): Promise<StoryDevelopmentWorkflow> => {
      const payload = narrativeGetStoryWorkflowRequestSchema.shape.payload.parse({ projectId });
      const response = narrativeGetStoryWorkflowResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_GET_STORY_WORKFLOW_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    activateStoryWorkflowStage: async (
      input: NarrativeActivateStoryWorkflowStageRequest['payload'],
    ): Promise<StoryDevelopmentWorkflow> => {
      const payload = narrativeActivateStoryWorkflowStageRequestSchema.shape.payload.parse(input);
      const response = narrativeActivateStoryWorkflowStageResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    completeStoryWorkflowStage: async (
      input: NarrativeCompleteStoryWorkflowStageRequest['payload'],
    ): Promise<StoryDevelopmentWorkflow> => {
      const payload = narrativeCompleteStoryWorkflowStageRequestSchema.shape.payload.parse(input);
      const response = narrativeCompleteStoryWorkflowStageResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startStoryStageAgentRun: async (
      input: NarrativeStartStoryStageAgentRunRequest['payload'],
    ): Promise<StoryStageAgentWorkspace> => {
      const payload = narrativeStartStoryStageAgentRunRequestSchema.shape.payload.parse(input);
      const response = narrativeStartStoryStageAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_START_STORY_STAGE_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getStoryStageAgentWorkspace: async (
      projectId: string,
      stageId: ExecutableStoryStageAgentStageId,
    ): Promise<StoryStageAgentWorkspace> => {
      const payload = narrativeGetStoryStageAgentWorkspaceRequestSchema.shape.payload.parse({
        projectId,
        stageId,
      });
      const response = narrativeGetStoryStageAgentWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelStoryStageAgentRun: async (
      input: NarrativeCancelStoryStageAgentRunRequest['payload'],
    ): Promise<StoryStageAgentWorkspace> => {
      const payload = narrativeCancelStoryStageAgentRunRequestSchema.shape.payload.parse(input);
      const response = narrativeCancelStoryStageAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    adoptStoryStageAgentCandidate: async (
      input: NarrativeAdoptStoryStageAgentCandidateRequest['payload'],
    ): Promise<StoryStageAgentAdoptionResult> => {
      const payload =
        narrativeAdoptStoryStageAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = narrativeAdoptStoryStageAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    rejectStoryStageAgentCandidate: async (
      input: NarrativeRejectStoryStageAgentCandidateRequest['payload'],
    ): Promise<StoryStageAgentWorkspace> => {
      const payload =
        narrativeRejectStoryStageAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = narrativeRejectStoryStageAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startStoryPlotStageAgentRun: async (
      input: NarrativeStartStoryPlotStageAgentRunRequest['payload'],
    ): Promise<StoryPlotStageAgentWorkspace> => {
      const payload = narrativeStartStoryPlotStageAgentRunRequestSchema.shape.payload.parse(input);
      const response = narrativeStartStoryPlotStageAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getStoryPlotStageAgentWorkspace: async (
      projectId: string,
      stageId: ExecutableStoryPlotStageId,
    ): Promise<StoryPlotStageAgentWorkspace> => {
      const payload = narrativeGetStoryPlotStageAgentWorkspaceRequestSchema.shape.payload.parse({
        projectId,
        stageId,
      });
      const response = narrativeGetStoryPlotStageAgentWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelStoryPlotStageAgentRun: async (
      input: NarrativeCancelStoryPlotStageAgentRunRequest['payload'],
    ): Promise<StoryPlotStageAgentWorkspace> => {
      const payload = narrativeCancelStoryPlotStageAgentRunRequestSchema.shape.payload.parse(input);
      const response = narrativeCancelStoryPlotStageAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    adoptStoryPlotStageAgentCandidate: async (
      input: NarrativeAdoptStoryPlotStageAgentCandidateRequest['payload'],
    ): Promise<StoryPlotStageAgentAdoptionResult> => {
      const payload =
        narrativeAdoptStoryPlotStageAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = narrativeAdoptStoryPlotStageAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    rejectStoryPlotStageAgentCandidate: async (
      input: NarrativeRejectStoryPlotStageAgentCandidateRequest['payload'],
    ): Promise<StoryPlotStageAgentWorkspace> => {
      const payload =
        narrativeRejectStoryPlotStageAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = narrativeRejectStoryPlotStageAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(
          NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL,
          payload,
        ),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startScreenplayAgentRun: async (
      input: NarrativeStartScreenplayAgentRunRequest['payload'],
    ): Promise<ScreenplayAgentWorkspace> => {
      const payload = narrativeStartScreenplayAgentRunRequestSchema.shape.payload.parse(input);
      const response = narrativeStartScreenplayAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_START_SCREENPLAY_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getScreenplayAgentWorkspace: async (
      projectId: string,
      episodeContractId: string | null = null,
    ): Promise<ScreenplayAgentWorkspace> => {
      const payload = narrativeGetScreenplayAgentWorkspaceRequestSchema.shape.payload.parse({
        episodeContractId,
        projectId,
      });
      const response = narrativeGetScreenplayAgentWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelScreenplayAgentRun: async (
      input: NarrativeCancelScreenplayAgentRunRequest['payload'],
    ): Promise<ScreenplayAgentWorkspace> => {
      const payload = narrativeCancelScreenplayAgentRunRequestSchema.shape.payload.parse(input);
      const response = narrativeCancelScreenplayAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    adoptScreenplayAgentCandidate: async (
      input: NarrativeAdoptScreenplayAgentCandidateRequest['payload'],
    ): Promise<ScreenplayAgentAdoptionResult> => {
      const payload =
        narrativeAdoptScreenplayAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = narrativeAdoptScreenplayAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    rejectScreenplayAgentCandidate: async (
      input: NarrativeRejectScreenplayAgentCandidateRequest['payload'],
    ): Promise<ScreenplayAgentWorkspace> => {
      const payload =
        narrativeRejectScreenplayAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = narrativeRejectScreenplayAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startScreenplayGenerationBatch: async (
      input: NarrativeStartScreenplayGenerationBatchRequest['payload'],
    ): Promise<ScreenplayAgentWorkspace> => {
      const payload =
        narrativeStartScreenplayGenerationBatchRequestSchema.shape.payload.parse(input);
      const response = narrativeStartScreenplayGenerationBatchResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelScreenplayGenerationBatch: async (
      input: NarrativeCancelScreenplayGenerationBatchRequest['payload'],
    ): Promise<ScreenplayAgentWorkspace> => {
      const payload =
        narrativeCancelScreenplayGenerationBatchRequestSchema.shape.payload.parse(input);
      const response = narrativeCancelScreenplayGenerationBatchResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    retryScreenplayGenerationEntry: async (
      input: NarrativeRetryScreenplayGenerationEntryRequest['payload'],
    ): Promise<ScreenplayAgentWorkspace> => {
      const payload =
        narrativeRetryScreenplayGenerationEntryRequestSchema.shape.payload.parse(input);
      const response = narrativeRetryScreenplayGenerationEntryResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    runStoryValidation: async (
      input: NarrativeRunStoryValidationRequest['payload'],
    ): Promise<StoryValidationReportVersion> => {
      const payload = narrativeRunStoryValidationRequestSchema.shape.payload.parse(input);
      const response = narrativeRunStoryValidationResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_RUN_STORY_VALIDATION_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getStoryFinalizationWorkspace: async (
      projectId: string,
    ): Promise<StoryFinalizationWorkspace> => {
      const payload = narrativeGetStoryFinalizationWorkspaceRequestSchema.shape.payload.parse({
        projectId,
      });
      const response = narrativeGetStoryFinalizationWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createScriptHandoff: async (
      input: NarrativeCreateScriptHandoffRequest['payload'],
    ): Promise<ScriptHandoffVersion> => {
      const payload = narrativeCreateScriptHandoffRequestSchema.shape.payload.parse(input);
      const response = narrativeCreateScriptHandoffResponseSchema.parse(
        await ipcRenderer.invoke(NARRATIVE_CREATE_SCRIPT_HANDOFF_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  storyKnowledge: Object.freeze({
    commitChangeSet: async (
      input: StoryKnowledgeChangeSetInput,
    ): Promise<StoryKnowledgeCommitResult> => {
      const payload = storyKnowledgeCommitChangeSetRequestSchema.shape.payload.parse(input);
      const response = storyKnowledgeCommitChangeSetResponseSchema.parse(
        await ipcRenderer.invoke(STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getSnapshot: async (
      input: StoryKnowledgeGetSnapshotRequest['payload'],
    ): Promise<StoryKnowledgeSnapshot> => {
      const payload = storyKnowledgeGetSnapshotRequestSchema.shape.payload.parse(input);
      const response = storyKnowledgeGetSnapshotResponseSchema.parse(
        await ipcRenderer.invoke(STORY_KNOWLEDGE_GET_SNAPSHOT_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    initializeProject: async (projectId: string): Promise<StoryKnowledgeProjectHead> => {
      const payload = storyKnowledgeInitializeRequestSchema.shape.payload.parse({ projectId });
      const response = storyKnowledgeInitializeResponseSchema.parse(
        await ipcRenderer.invoke(STORY_KNOWLEDGE_INITIALIZE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  projects: Object.freeze({
    cancelAutonomousCreation: async (
      input: ProjectCancelAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun> => {
      const payload = projectCancelAutonomousCreationRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PROJECT_CANCEL_AUTONOMOUS_CREATION_CHANNEL,
        payload,
      );
      const response = projectCancelAutonomousCreationResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    create: async (input: ProjectCreateRequest['payload']): Promise<ProjectDetails> => {
      const payload = projectCreateRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(PROJECT_CREATE_CHANNEL, payload);
      const response = projectCreateResponseSchema.parse(rawResponse);

      if (!response.ok) {
        throw new Error(`${response.error.code}: ${response.error.message}`);
      }

      return response.result;
    },
    getAutonomousCreation: async (
      input: ProjectGetAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun | null> => {
      const payload = projectGetAutonomousCreationRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PROJECT_GET_AUTONOMOUS_CREATION_CHANNEL,
        payload,
      );
      const response = projectGetAutonomousCreationResponseSchema.parse(rawResponse);
      if (!response.ok) {
        if (response.error.code === 'NOT_FOUND') return null;
        throw new Error(`${response.error.code}: ${response.error.message}`);
      }
      return response.result;
    },
    getDeliveryBriefs: async (
      input: ProjectGetDeliveryBriefsRequest['payload'],
    ): Promise<DeliveryBriefReleaseCollection> => {
      const payload = projectGetDeliveryBriefsRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PROJECT_GET_DELIVERY_BRIEFS_CHANNEL,
        payload,
      );
      const response = projectGetDeliveryBriefsResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    list: async (): Promise<readonly ProjectSummary[]> => {
      const payload = projectListRequestSchema.shape.payload.parse({ limit: 50 });
      const rawResponse: unknown = await ipcRenderer.invoke(PROJECT_LIST_CHANNEL, payload);
      const response = projectListResponseSchema.parse(rawResponse);

      if (!response.ok) {
        throw new Error(`${response.error.code}: ${response.error.message}`);
      }

      return response.result.items;
    },
    getSettings: async (projectId: string): Promise<ProjectSettings> => {
      const response = projectGetSettingsResponseSchema.parse(
        await ipcRenderer.invoke(
          PROJECT_GET_SETTINGS_CHANNEL,
          projectGetSettingsRequestSchema.shape.payload.parse({ projectId }),
        ),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    updateSettings: async (
      input: ProjectUpdateSettingsRequest['payload'],
    ): Promise<ProjectUpdateSettingsResult> => {
      const response = projectUpdateSettingsResponseSchema.parse(
        await ipcRenderer.invoke(
          PROJECT_UPDATE_SETTINGS_CHANNEL,
          projectUpdateSettingsRequestSchema.shape.payload.parse(input),
        ),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    setCreativeBrief: async (
      input: ProjectSetCreativeBriefRequest['payload'],
    ): Promise<ProjectCreativeBriefVersion> => {
      const payload = projectSetCreativeBriefRequestSchema.shape.payload.parse(input);
      const response = projectSetCreativeBriefResponseSchema.parse(
        await ipcRenderer.invoke(PROJECT_SET_CREATIVE_BRIEF_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    open: async (projectId: string): Promise<ProjectDetails> => {
      const payload = projectOpenRequestSchema.shape.payload.parse({ projectId });
      const rawResponse: unknown = await ipcRenderer.invoke(PROJECT_OPEN_CHANNEL, payload);
      const response = projectOpenResponseSchema.parse(rawResponse);

      if (!response.ok) {
        throw new Error(`${response.error.code}: ${response.error.message}`);
      }

      return response.result;
    },
    publishDeliveryBrief: async (
      input: ProjectPublishDeliveryBriefRequest['payload'],
    ): Promise<DeliveryBriefRelease> => {
      const payload = projectPublishDeliveryBriefRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PROJECT_PUBLISH_DELIVERY_BRIEF_CHANNEL,
        payload,
      );
      const response = projectPublishDeliveryBriefResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    revokeDeliveryBrief: async (
      input: ProjectRevokeDeliveryBriefRequest['payload'],
    ): Promise<DeliveryBriefRelease> => {
      const payload = projectRevokeDeliveryBriefRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PROJECT_REVOKE_DELIVERY_BRIEF_CHANNEL,
        payload,
      );
      const response = projectRevokeDeliveryBriefResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    resumeAutonomousCreation: async (
      input: ProjectResumeAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun> => {
      const payload = projectResumeAutonomousCreationRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PROJECT_RESUME_AUTONOMOUS_CREATION_CHANNEL,
        payload,
      );
      const response = projectResumeAutonomousCreationResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startAutonomousCreation: async (
      input: ProjectStartAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun> => {
      const payload = projectStartAutonomousCreationRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PROJECT_START_AUTONOMOUS_CREATION_CHANNEL,
        payload,
      );
      const response = projectStartAutonomousCreationResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  director: Object.freeze({
    getWorkspace: async (projectId: string) => {
      const response = directorGetWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(DIRECTOR_GET_WORKSPACE_CHANNEL, { projectId }),
      );
      if (!response.ok) throw new Error(response.error.message);
      return response.result;
    },
    confirmShot: async (input: Parameters<DirectorBridge['confirmShot']>[0]) => {
      const response = directorConfirmShotResponseSchema.parse(
        await ipcRenderer.invoke(DIRECTOR_CONFIRM_SHOT_CHANNEL, input),
      );
      if (!response.ok) throw new Error(response.error.message);
      return response.result;
    },
  }),
  production: Object.freeze({
    startAutonomousSceneCreation: async (
      input: ProductionStartAutonomousSceneCreationRequest['payload'],
    ): Promise<AutonomousSceneCreationRun> => {
      const payload =
        productionStartAutonomousSceneCreationRequestSchema.shape.payload.parse(input);
      const response = productionStartAutonomousSceneCreationResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getAutonomousSceneCreation: async (
      input: ProductionGetAutonomousSceneCreationRequest['payload'],
    ): Promise<AutonomousSceneCreationRun | null> => {
      const payload = productionGetAutonomousSceneCreationRequestSchema.shape.payload.parse(input);
      const response = productionGetAutonomousSceneCreationResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL, payload),
      );
      if (!response.ok && response.error.code === 'NOT_FOUND') return null;
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelAutonomousSceneCreation: async (
      input: ProductionCancelAutonomousSceneCreationRequest['payload'],
    ): Promise<AutonomousSceneCreationRun> => {
      const payload =
        productionCancelAutonomousSceneCreationRequestSchema.shape.payload.parse(input);
      const response = productionCancelAutonomousSceneCreationResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startScenePanelImageGeneration: async (
      input: ProductionStartScenePanelImageGenerationRequest['payload'],
    ): Promise<ScenePanelImageGenerationRun> => {
      const payload =
        productionStartScenePanelImageGenerationRequestSchema.shape.payload.parse(input);
      const response = productionStartScenePanelImageGenerationResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getScenePanelImageGeneration: async (
      input: ProductionGetScenePanelImageGenerationRequest['payload'],
    ): Promise<ScenePanelImageGenerationRun> => {
      const payload =
        productionGetScenePanelImageGenerationRequestSchema.shape.payload.parse(input);
      const response = productionGetScenePanelImageGenerationResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    retryScenePanelImageGeneration: async (
      input: ProductionRetryScenePanelImageGenerationRequest['payload'],
    ): Promise<ScenePanelImageGenerationRun> => {
      const payload =
        productionRetryScenePanelImageGenerationRequestSchema.shape.payload.parse(input);
      const response = productionRetryScenePanelImageGenerationResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelScenePanelImageGeneration: async (
      input: ProductionCancelScenePanelImageGenerationRequest['payload'],
    ): Promise<ScenePanelImageGenerationRun> => {
      const payload =
        productionCancelScenePanelImageGenerationRequestSchema.shape.payload.parse(input);
      const response = productionCancelScenePanelImageGenerationResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createCoveragePlan: async (
      input: ProductionCreateCoveragePlanRequest['payload'],
    ): Promise<CoveragePlanVersion> => {
      const payload = productionCreateCoveragePlanRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_CREATE_COVERAGE_PLAN_CHANNEL,
        payload,
      );
      const response = productionCreateCoveragePlanResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createDirectingProfile: async (
      input: ProductionCreateDirectingProfileRequest['payload'],
    ): Promise<DirectingProfileVersion> => {
      const payload = productionCreateDirectingProfileRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_CREATE_DIRECTING_PROFILE_CHANNEL,
        payload,
      );
      const response = productionCreateDirectingProfileResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createSceneDramaticAnalysis: async (
      input: ProductionCreateSceneDramaticAnalysisRequest['payload'],
    ): Promise<SceneDramaticAnalysisVersion> => {
      const payload = productionCreateSceneDramaticAnalysisRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_CHANNEL,
        payload,
      );
      const response = productionCreateSceneDramaticAnalysisResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createStagingPlan: async (
      input: ProductionCreateStagingPlanRequest['payload'],
    ): Promise<StagingPlanVersion> => {
      const payload = productionCreateStagingPlanRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_CREATE_STAGING_PLAN_CHANNEL,
        payload,
      );
      const response = productionCreateStagingPlanResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createShotPlan: async (
      input: ProductionCreateShotPlanRequest['payload'],
    ): Promise<ShotPlanVersion> => {
      const payload = productionCreateShotPlanRequestSchema.shape.payload.parse(input);
      const response = productionCreateShotPlanResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_CREATE_SHOT_PLAN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createShotSequence: async (
      input: ProductionCreateShotSequenceRequest['payload'],
    ): Promise<ShotSequenceVersion> => {
      const payload = productionCreateShotSequenceRequestSchema.shape.payload.parse(input);
      const response = productionCreateShotSequenceResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_CREATE_SHOT_SEQUENCE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    reorderShotSequence: async (
      input: ProductionReorderShotSequenceRequest['payload'],
    ): Promise<ShotSequenceVersion> => {
      const payload = productionReorderShotSequenceRequestSchema.shape.payload.parse(input);
      const response = productionReorderShotSequenceResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_REORDER_SHOT_SEQUENCE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    splitShot: async (
      input: ProductionSplitShotRequest['payload'],
    ): Promise<ShotStructureMutationResult> => {
      const payload = productionSplitShotRequestSchema.shape.payload.parse(input);
      const response = productionSplitShotResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_SPLIT_SHOT_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    mergeShots: async (
      input: ProductionMergeShotsRequest['payload'],
    ): Promise<ShotStructureMutationResult> => {
      const payload = productionMergeShotsRequestSchema.shape.payload.parse(input);
      const response = productionMergeShotsResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_MERGE_SHOTS_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getShotWorkspace: async (
      input: ProductionGetShotWorkspaceRequest['payload'],
    ): Promise<ShotWorkspace> => {
      const payload = productionGetShotWorkspaceRequestSchema.shape.payload.parse(input);
      const response = productionGetShotWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_GET_SHOT_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createStoryboardDraft: async (
      input: ProductionCreateStoryboardDraftRequest['payload'],
    ): Promise<StoryboardDraftSession> => {
      const payload = productionCreateStoryboardDraftRequestSchema.shape.payload.parse(input);
      const response = productionCreateStoryboardDraftResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_CREATE_STORYBOARD_DRAFT_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    saveStoryboardDraft: async (
      input: ProductionSaveStoryboardDraftRequest['payload'],
    ): Promise<StoryboardDraftSession> => {
      const payload = productionSaveStoryboardDraftRequestSchema.shape.payload.parse(input);
      const response = productionSaveStoryboardDraftResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_SAVE_STORYBOARD_DRAFT_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    submitStoryboardDraft: async (
      input: ProductionSubmitStoryboardDraftRequest['payload'],
    ): Promise<StoryboardSubmitResult> => {
      const payload = productionSubmitStoryboardDraftRequestSchema.shape.payload.parse(input);
      const response = productionSubmitStoryboardDraftResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_SUBMIT_STORYBOARD_DRAFT_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getStoryboardWorkspace: async (
      input: ProductionGetStoryboardWorkspaceRequest['payload'],
    ): Promise<StoryboardWorkspace> => {
      const payload = productionGetStoryboardWorkspaceRequestSchema.shape.payload.parse(input);
      const response = productionGetStoryboardWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    evaluateStoryboardContinuity: async (
      input: ProductionEvaluateStoryboardContinuityRequest['payload'],
    ): Promise<ContinuityEvaluationReport> => {
      const payload =
        productionEvaluateStoryboardContinuityRequestSchema.shape.payload.parse(input);
      const response = productionEvaluateStoryboardContinuityResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    recordContinuityDeviation: async (
      input: ProductionRecordContinuityDeviationRequest['payload'],
    ): Promise<IntentionalContinuityDeviationVersion> => {
      const payload = productionRecordContinuityDeviationRequestSchema.shape.payload.parse(input);
      const response = productionRecordContinuityDeviationResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_RECORD_CONTINUITY_DEVIATION_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    createAnimaticTimeline: async (
      input: ProductionCreateAnimaticTimelineRequest['payload'],
    ): Promise<AnimaticTimelineVersion> => {
      const payload = productionCreateAnimaticTimelineRequestSchema.shape.payload.parse(input);
      const response = productionCreateAnimaticTimelineResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_CREATE_ANIMATIC_TIMELINE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    publishStoryboardRelease: async (
      input: ProductionPublishStoryboardReleaseRequest['payload'],
    ): Promise<StoryboardRelease> => {
      const payload = productionPublishStoryboardReleaseRequestSchema.shape.payload.parse(input);
      const response = productionPublishStoryboardReleaseResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_PUBLISH_STORYBOARD_RELEASE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    revokeStoryboardRelease: async (
      input: ProductionRevokeStoryboardReleaseRequest['payload'],
    ): Promise<StoryboardRelease> => {
      const payload = productionRevokeStoryboardReleaseRequestSchema.shape.payload.parse(input);
      const response = productionRevokeStoryboardReleaseResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_REVOKE_STORYBOARD_RELEASE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getStoryboardReleaseWorkspace: async (
      input: ProductionGetStoryboardReleaseWorkspaceRequest['payload'],
    ): Promise<StoryboardReleaseWorkspace> => {
      const payload =
        productionGetStoryboardReleaseWorkspaceRequestSchema.shape.payload.parse(input);
      const response = productionGetStoryboardReleaseWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getSceneMediaGenerationHandoff: async (
      input: ProductionGetSceneMediaHandoffRequest['payload'],
    ): Promise<SceneMediaGenerationWorkspace> => {
      const payload = productionGetSceneMediaHandoffRequestSchema.shape.payload.parse(input);
      const response = productionGetSceneMediaHandoffResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getDirectingWorkspace: async (
      input: ProductionGetDirectingWorkspaceRequest['payload'],
    ): Promise<DirectingWorkspace> => {
      const payload = productionGetDirectingWorkspaceRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL,
        payload,
      );
      const response = productionGetDirectingWorkspaceResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startSceneDirectingAgentRun: async (
      input: ProductionStartSceneDirectingAgentRunRequest['payload'],
    ): Promise<SceneDirectingAgentWorkspace> => {
      const payload = productionStartSceneDirectingAgentRunRequestSchema.shape.payload.parse(input);
      const response = productionStartSceneDirectingAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getSceneDirectingAgentWorkspace: async (
      projectId: string,
      scriptSceneId: string,
    ): Promise<SceneDirectingAgentWorkspace> => {
      const payload = productionGetSceneDirectingAgentWorkspaceRequestSchema.shape.payload.parse({
        projectId,
        scriptSceneId,
      });
      const response = productionGetSceneDirectingAgentWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    listSceneDirectingAgentWorkspaces: async (
      projectId: string,
      limit = 50,
    ): Promise<SceneDirectingAgentProjectWorkspace> => {
      const payload = productionListSceneDirectingAgentWorkspacesRequestSchema.shape.payload.parse({
        limit,
        projectId,
      });
      const response = productionListSceneDirectingAgentWorkspacesResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelSceneDirectingAgentRun: async (
      input: ProductionCancelSceneDirectingAgentRunRequest['payload'],
    ): Promise<SceneDirectingAgentWorkspace> => {
      const payload =
        productionCancelSceneDirectingAgentRunRequestSchema.shape.payload.parse(input);
      const response = productionCancelSceneDirectingAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    adoptSceneDirectingAgentCandidate: async (
      input: ProductionAdoptSceneDirectingAgentCandidateRequest['payload'],
    ): Promise<SceneDirectingAgentAdoptionResult> => {
      const payload =
        productionAdoptSceneDirectingAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = productionAdoptSceneDirectingAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    rejectSceneDirectingAgentCandidate: async (
      input: ProductionRejectSceneDirectingAgentCandidateRequest['payload'],
    ): Promise<SceneDirectingAgentWorkspace> => {
      const payload =
        productionRejectSceneDirectingAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = productionRejectSceneDirectingAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(
          PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL,
          payload,
        ),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startSceneShotAgentRun: async (
      input: ProductionStartSceneShotAgentRunRequest['payload'],
    ): Promise<SceneShotAgentWorkspace> => {
      const payload = productionStartSceneShotAgentRunRequestSchema.shape.payload.parse(input);
      const response = productionStartSceneShotAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getSceneShotAgentWorkspace: async (
      projectId: string,
      scriptSceneId: string,
    ): Promise<SceneShotAgentWorkspace> => {
      const payload = productionGetSceneShotAgentWorkspaceRequestSchema.shape.payload.parse({
        projectId,
        scriptSceneId,
      });
      const response = productionGetSceneShotAgentWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    listSceneShotAgentWorkspaces: async (
      projectId: string,
      limit = 50,
    ): Promise<SceneShotAgentProjectWorkspace> => {
      const payload = productionListSceneShotAgentWorkspacesRequestSchema.shape.payload.parse({
        limit,
        projectId,
      });
      const response = productionListSceneShotAgentWorkspacesResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelSceneShotAgentRun: async (
      input: ProductionCancelSceneShotAgentRunRequest['payload'],
    ): Promise<SceneShotAgentWorkspace> => {
      const payload = productionCancelSceneShotAgentRunRequestSchema.shape.payload.parse(input);
      const response = productionCancelSceneShotAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    adoptSceneShotAgentCandidate: async (
      input: ProductionAdoptSceneShotAgentCandidateRequest['payload'],
    ): Promise<SceneShotAgentAdoptionResult> => {
      const payload =
        productionAdoptSceneShotAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = productionAdoptSceneShotAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    rejectSceneShotAgentCandidate: async (
      input: ProductionRejectSceneShotAgentCandidateRequest['payload'],
    ): Promise<SceneShotAgentWorkspace> => {
      const payload =
        productionRejectSceneShotAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = productionRejectSceneShotAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    startStoryboardPanelAgentRun: async (
      input: ProductionStartStoryboardPanelAgentRunRequest['payload'],
    ): Promise<StoryboardPanelAgentWorkspace> => {
      const payload =
        productionStartStoryboardPanelAgentRunRequestSchema.shape.payload.parse(input);
      const response = productionStartStoryboardPanelAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getStoryboardPanelAgentWorkspace: async (
      projectId: string,
      scriptSceneId: string,
    ): Promise<StoryboardPanelAgentWorkspace> => {
      const payload = productionGetStoryboardPanelAgentWorkspaceRequestSchema.shape.payload.parse({
        projectId,
        scriptSceneId,
      });
      const response = productionGetStoryboardPanelAgentWorkspaceResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    listStoryboardPanelAgentWorkspaces: async (
      projectId: string,
      limit = 50,
    ): Promise<StoryboardPanelAgentProjectWorkspace> => {
      const payload = productionListStoryboardPanelAgentWorkspacesRequestSchema.shape.payload.parse(
        {
          limit,
          projectId,
        },
      );
      const response = productionListStoryboardPanelAgentWorkspacesResponseSchema.parse(
        await ipcRenderer.invoke(
          PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_CHANNEL,
          payload,
        ),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    cancelStoryboardPanelAgentRun: async (
      input: ProductionCancelStoryboardPanelAgentRunRequest['payload'],
    ): Promise<StoryboardPanelAgentWorkspace> => {
      const payload =
        productionCancelStoryboardPanelAgentRunRequestSchema.shape.payload.parse(input);
      const response = productionCancelStoryboardPanelAgentRunResponseSchema.parse(
        await ipcRenderer.invoke(PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_CHANNEL, payload),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    adoptStoryboardPanelAgentCandidate: async (
      input: ProductionAdoptStoryboardPanelAgentCandidateRequest['payload'],
    ): Promise<StoryboardPanelAgentAdoptionResult> => {
      const payload =
        productionAdoptStoryboardPanelAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = productionAdoptStoryboardPanelAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(
          PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL,
          payload,
        ),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    rejectStoryboardPanelAgentCandidate: async (
      input: ProductionRejectStoryboardPanelAgentCandidateRequest['payload'],
    ): Promise<StoryboardPanelAgentWorkspace> => {
      const payload =
        productionRejectStoryboardPanelAgentCandidateRequestSchema.shape.payload.parse(input);
      const response = productionRejectStoryboardPanelAgentCandidateResponseSchema.parse(
        await ipcRenderer.invoke(
          PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL,
          payload,
        ),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getVisualBible: async (
      input: ProductionGetVisualBibleRequest['payload'],
    ): Promise<VisualBibleWorkspace> => {
      const payload = productionGetVisualBibleRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_GET_VISUAL_BIBLE_CHANNEL,
        payload,
      );
      const response = productionGetVisualBibleResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    getVisualClassification: async (
      input: ProductionGetVisualClassificationRequest['payload'],
    ): Promise<VisualClassificationCollection> => {
      const payload = productionGetVisualClassificationRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_GET_VISUAL_CLASSIFICATION_CHANNEL,
        payload,
      );
      const response = productionGetVisualClassificationResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    setVisualClassification: async (
      input: ProductionSetVisualClassificationRequest['payload'],
    ): Promise<VisualClassificationVersion> => {
      const payload = productionSetVisualClassificationRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL,
        payload,
      );
      const response = productionSetVisualClassificationResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    publishVisualBible: async (
      input: ProductionPublishVisualBibleRequest['payload'],
    ): Promise<VisualBibleRelease> => {
      const payload = productionPublishVisualBibleRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_PUBLISH_VISUAL_BIBLE_CHANNEL,
        payload,
      );
      const response = productionPublishVisualBibleResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    revokeVisualBible: async (
      input: ProductionRevokeVisualBibleRequest['payload'],
    ): Promise<VisualBibleRelease> => {
      const payload = productionRevokeVisualBibleRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_REVOKE_VISUAL_BIBLE_CHANNEL,
        payload,
      );
      const response = productionRevokeVisualBibleResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    saveVisualBible: async (
      input: ProductionSaveVisualBibleRequest['payload'],
    ): Promise<VisualBibleVersion> => {
      const payload = productionSaveVisualBibleRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(
        PRODUCTION_SAVE_VISUAL_BIBLE_CHANNEL,
        payload,
      );
      const response = productionSaveVisualBibleResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  system: Object.freeze({
    getHealth: async (): Promise<SystemHealthResult> => {
      const rawResponse: unknown = await ipcRenderer.invoke(SYSTEM_GET_HEALTH_CHANNEL);
      const response = systemHealthResponseSchema.parse(rawResponse);

      if (!response.ok) {
        throw new Error(`${response.error.code}: ${response.error.message}`);
      }

      return response.result;
    },
  }),
});

contextBridge.exposeInMainWorld('narrativeOS', bridge);
