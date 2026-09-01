import { dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import path from 'node:path';

import {
  ARTIFACT_IMPORT_CHANNEL,
  ARTIFACT_IMPORT_OPERATION,
  ARTIFACT_LIST_CHANNEL,
  ARTIFACT_LIST_OPERATION,
  ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL,
  ARTIFACT_READ_IMAGE_PREVIEW_OPERATION,
  ARTIFACT_RESTORE_CHANNEL,
  ARTIFACT_RESTORE_OPERATION,
  ARTIFACT_SELECT_FILE_CHANNEL,
  ARTIFACT_TRASH_CHANNEL,
  ARTIFACT_TRASH_OPERATION,
  CREATIVE_CLASSIFICATION_GET_SNAPSHOT_CHANNEL,
  CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION,
  LIBRARY_EVALUATE_DIRECTING_RULES_CHANNEL,
  LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION,
  LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_CHANNEL,
  LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_OPERATION,
  artifactImportIpcPayloadSchema,
  artifactImportResponseSchema,
  artifactListRequestSchema,
  artifactListResponseSchema,
  artifactReadImagePreviewRequestSchema,
  artifactReadImagePreviewResponseSchema,
  artifactRestoreRequestSchema,
  artifactRestoreResponseSchema,
  artifactTrashRequestSchema,
  artifactTrashResponseSchema,
  createArtifactImportErrorResponse,
  createArtifactListErrorResponse,
  createArtifactListRequest,
  createArtifactReadImagePreviewErrorResponse,
  createArtifactReadImagePreviewRequest,
  createArtifactRestoreErrorResponse,
  createArtifactRestoreRequest,
  createArtifactSelectFileErrorResponse,
  createArtifactSelectFileResponse,
  createArtifactTrashErrorResponse,
  createArtifactTrashRequest,
  createCreativeClassificationErrorResponse,
  createCreativeClassificationGetSnapshotRequest,
  createNarrativeErrorResponse,
  createNarrativeAssertStoryFactRequest,
  createNarrativeCognitionErrorResponse,
  createNarrativeCreatePropositionRequest,
  createNarrativeCreateStoryEntityRequest,
  createNarrativeEndStoryAssertionRequest,
  createNarrativeGetAudienceDisclosureRequest,
  createNarrativeGetCharacterKnowledgeRequest,
  createNarrativeGetWorldStateRequest,
  createNarrativeGraphErrorResponse,
  createStoryKnowledgeCommitChangeSetRequest,
  createStoryKnowledgeErrorResponse,
  createStoryKnowledgeGetSnapshotRequest,
  createStoryKnowledgeInitializeRequest,
  createNarrativeGetOntologyErrorResponse,
  createNarrativeGetOntologyRequest,
  createNarrativeGetOverviewRequest,
  createNarrativeGetPlotPlanRequest,
  createNarrativeInitializeRequest,
  createNarrativeAnalyzePlotPlanRequest,
  createNarrativePlotErrorResponse,
  createNarrativePublishPlotPlanRequest,
  createNarrativeAnalyzeStructuredScriptRequest,
  createNarrativeAssessScriptReleaseImpactRequest,
  createNarrativeGetScriptReleasesRequest,
  createNarrativeGetDialogueFlowRequest,
  createNarrativeGetStructuredScriptRequest,
  createNarrativePublishScriptReleaseRequest,
  createNarrativeRevokeScriptReleaseRequest,
  createNarrativeSaveStructuredScriptRequest,
  createNarrativeStructuredScriptErrorResponse,
  createProjectGetDeliveryBriefsRequest,
  createProjectPublishDeliveryBriefRequest,
  createProjectRevokeDeliveryBriefRequest,
  createReleaseErrorResponse,
  createNarrativeRegisterSourceDocumentRequest,
  createNarrativeRegisterTargetRealizationRequest,
  createNarrativeRecordStoryEventRequest,
  createNarrativeSetClassificationRequest,
  createNarrativeSetAudienceDisclosureStateRequest,
  createNarrativeSetCharacterEpistemicStateRequest,
  createNarrativeStartStoryAgentRunRequest,
  createNarrativeGetStoryAgentWorkspaceRequest,
  createNarrativeCancelStoryAgentRunRequest,
  createNarrativeAdoptStoryAgentCandidateRequest,
  createNarrativeRejectStoryAgentCandidateRequest,
  createStoryAgentErrorResponse,
  createNarrativeStartCreativeBriefAgentRunRequest,
  createNarrativeGetCreativeBriefAgentWorkspaceRequest,
  createNarrativeCancelCreativeBriefAgentRunRequest,
  createNarrativeAdoptCreativeBriefAgentCandidateRequest,
  createNarrativeRejectCreativeBriefAgentCandidateRequest,
  createCreativeBriefAgentErrorResponse,
  createNarrativeGetAutonomousStoryCreationErrorResponse,
  createNarrativeGetAutonomousStoryCreationRequest,
  createProductionStartAutonomousSceneCreationErrorResponse,
  createProductionStartAutonomousSceneCreationRequest,
  createProductionGetAutonomousSceneCreationErrorResponse,
  createProductionGetAutonomousSceneCreationRequest,
  createProductionCancelAutonomousSceneCreationErrorResponse,
  createProductionCancelAutonomousSceneCreationRequest,
  createProductionCancelScenePanelImageGenerationRequest,
  createProductionGetScenePanelImageGenerationRequest,
  createProductionRetryScenePanelImageGenerationRequest,
  createProductionStartScenePanelImageGenerationRequest,
  createScenePanelImageGenerationErrorResponse,
  createStoryWorkflowErrorResponse,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeActivateStoryWorkflowStageRequest,
  createNarrativeCompleteStoryWorkflowStageRequest,
  createNarrativeStartStoryStageAgentRunRequest,
  createNarrativeGetStoryStageAgentWorkspaceRequest,
  createNarrativeCancelStoryStageAgentRunRequest,
  createNarrativeAdoptStoryStageAgentCandidateRequest,
  createNarrativeRejectStoryStageAgentCandidateRequest,
  createStoryStageAgentErrorResponse,
  createNarrativeStartStoryPlotStageAgentRunRequest,
  createNarrativeGetStoryPlotStageAgentWorkspaceRequest,
  createNarrativeCancelStoryPlotStageAgentRunRequest,
  createNarrativeAdoptStoryPlotStageAgentCandidateRequest,
  createNarrativeRejectStoryPlotStageAgentCandidateRequest,
  createStoryPlotStageAgentErrorResponse,
  createNarrativeRunStoryValidationRequest,
  createNarrativeGetStoryFinalizationWorkspaceRequest,
  createNarrativeCreateScriptHandoffRequest,
  createStoryFinalizationErrorResponse,
  createNarrativeStartScreenplayAgentRunRequest,
  createNarrativeGetScreenplayAgentWorkspaceRequest,
  createNarrativeCancelScreenplayAgentRunRequest,
  createNarrativeAdoptScreenplayAgentCandidateRequest,
  createNarrativeRejectScreenplayAgentCandidateRequest,
  createNarrativeStartScreenplayGenerationBatchRequest,
  createNarrativeCancelScreenplayGenerationBatchRequest,
  createNarrativeRetryScreenplayGenerationEntryRequest,
  createScreenplayAgentErrorResponse,
  NARRATIVE_ASSERT_STORY_FACT_CHANNEL,
  NARRATIVE_ASSERT_STORY_FACT_OPERATION,
  NARRATIVE_CREATE_PROPOSITION_CHANNEL,
  NARRATIVE_CREATE_PROPOSITION_OPERATION,
  NARRATIVE_CREATE_STORY_ENTITY_CHANNEL,
  NARRATIVE_CREATE_STORY_ENTITY_OPERATION,
  NARRATIVE_END_STORY_ASSERTION_CHANNEL,
  NARRATIVE_END_STORY_ASSERTION_OPERATION,
  NARRATIVE_GET_AUDIENCE_DISCLOSURE_CHANNEL,
  NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION,
  NARRATIVE_GET_CHARACTER_KNOWLEDGE_CHANNEL,
  NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION,
  NARRATIVE_GET_ONTOLOGY_CHANNEL,
  NARRATIVE_GET_ONTOLOGY_OPERATION,
  NARRATIVE_GET_OVERVIEW_CHANNEL,
  NARRATIVE_GET_OVERVIEW_OPERATION,
  NARRATIVE_GET_PLOT_PLAN_CHANNEL,
  NARRATIVE_GET_PLOT_PLAN_OPERATION,
  NARRATIVE_GET_WORLD_STATE_CHANNEL,
  NARRATIVE_GET_WORLD_STATE_OPERATION,
  STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL,
  STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION,
  STORY_KNOWLEDGE_GET_SNAPSHOT_CHANNEL,
  STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION,
  STORY_KNOWLEDGE_INITIALIZE_CHANNEL,
  STORY_KNOWLEDGE_INITIALIZE_OPERATION,
  NARRATIVE_INITIALIZE_CHANNEL,
  NARRATIVE_INITIALIZE_OPERATION,
  NARRATIVE_ANALYZE_PLOT_PLAN_CHANNEL,
  NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION,
  NARRATIVE_PUBLISH_PLOT_PLAN_CHANNEL,
  NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION,
  NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_CHANNEL,
  NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION,
  NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_CHANNEL,
  NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION,
  NARRATIVE_GET_SCRIPT_RELEASES_CHANNEL,
  NARRATIVE_GET_SCRIPT_RELEASES_OPERATION,
  NARRATIVE_GET_DIALOGUE_FLOW_CHANNEL,
  NARRATIVE_GET_DIALOGUE_FLOW_OPERATION,
  NARRATIVE_GET_STRUCTURED_SCRIPT_CHANNEL,
  NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
  NARRATIVE_PUBLISH_SCRIPT_RELEASE_CHANNEL,
  NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION,
  NARRATIVE_REVOKE_SCRIPT_RELEASE_CHANNEL,
  NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION,
  NARRATIVE_SAVE_STRUCTURED_SCRIPT_CHANNEL,
  NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION,
  NARRATIVE_REGISTER_SOURCE_DOCUMENT_CHANNEL,
  NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION,
  NARRATIVE_REGISTER_TARGET_REALIZATION_CHANNEL,
  NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
  NARRATIVE_RECORD_STORY_EVENT_CHANNEL,
  NARRATIVE_RECORD_STORY_EVENT_OPERATION,
  NARRATIVE_SET_CLASSIFICATION_CHANNEL,
  NARRATIVE_SET_CLASSIFICATION_OPERATION,
  NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_CHANNEL,
  NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION,
  NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_CHANNEL,
  NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION,
  NARRATIVE_START_STORY_AGENT_RUN_CHANNEL,
  NARRATIVE_START_STORY_AGENT_RUN_OPERATION,
  NARRATIVE_GET_STORY_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_CANCEL_STORY_AGENT_RUN_CHANNEL,
  NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION,
  NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_CHANNEL,
  NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION,
  NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_CHANNEL,
  NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION,
  NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_GET_STORY_WORKFLOW_CHANNEL,
  NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
  NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL,
  NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_OPERATION,
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
  PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_OPERATION,
  PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
  NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_CHANNEL,
  NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
  NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_CHANNEL,
  NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
  NARRATIVE_START_STORY_STAGE_AGENT_RUN_CHANNEL,
  NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION,
  NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_CHANNEL,
  NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION,
  NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL,
  NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL,
  NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_RUN_STORY_VALIDATION_CHANNEL,
  NARRATIVE_RUN_STORY_VALIDATION_OPERATION,
  NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_CHANNEL,
  NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION,
  NARRATIVE_CREATE_SCRIPT_HANDOFF_CHANNEL,
  NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION,
  NARRATIVE_START_SCREENPLAY_AGENT_RUN_CHANNEL,
  NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION,
  NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
  NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_CHANNEL,
  NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION,
  NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
  NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_CHANNEL,
  NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_OPERATION,
  NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_CHANNEL,
  NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_OPERATION,
  NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_CHANNEL,
  NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_OPERATION,
  PROJECT_CREATE_CHANNEL,
  PROJECT_CREATE_OPERATION,
  PROJECT_GET_DELIVERY_BRIEFS_CHANNEL,
  PROJECT_GET_DELIVERY_BRIEFS_OPERATION,
  PROJECT_LIST_CHANNEL,
  PROJECT_LIST_OPERATION,
  PROJECT_OPEN_CHANNEL,
  PROJECT_OPEN_OPERATION,
  PROJECT_PUBLISH_DELIVERY_BRIEF_CHANNEL,
  PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION,
  PROJECT_REVOKE_DELIVERY_BRIEF_CHANNEL,
  PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION,
  PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL,
  PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION,
  PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_CHANNEL,
  PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_OPERATION,
  PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_CHANNEL,
  PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION,
  PRODUCTION_GET_VISUAL_CLASSIFICATION_CHANNEL,
  PRODUCTION_GET_VISUAL_CLASSIFICATION_OPERATION,
  PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL,
  PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION,
  PRODUCTION_GET_VISUAL_BIBLE_CHANNEL,
  PRODUCTION_GET_VISUAL_BIBLE_OPERATION,
  PRODUCTION_PUBLISH_VISUAL_BIBLE_CHANNEL,
  PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION,
  PRODUCTION_REVOKE_VISUAL_BIBLE_CHANNEL,
  PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION,
  PRODUCTION_SAVE_VISUAL_BIBLE_CHANNEL,
  PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION,
  PRODUCTION_CREATE_COVERAGE_PLAN_CHANNEL,
  PRODUCTION_CREATE_COVERAGE_PLAN_OPERATION,
  PRODUCTION_CREATE_DIRECTING_PROFILE_CHANNEL,
  PRODUCTION_CREATE_DIRECTING_PROFILE_OPERATION,
  PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_CHANNEL,
  PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_OPERATION,
  PRODUCTION_CREATE_STAGING_PLAN_CHANNEL,
  PRODUCTION_CREATE_STAGING_PLAN_OPERATION,
  PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL,
  PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL,
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_CHANNEL,
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL,
  PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_OPERATION,
  PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_CHANNEL,
  PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION,
  PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL,
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
  PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_CHANNEL,
  PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_CHANNEL,
  PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_OPERATION,
  PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_CHANNEL,
  PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION,
  PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL,
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_CHANNEL,
  PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_CHANNEL,
  PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_OPERATION,
  PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_CHANNEL,
  PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
  PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
  PRODUCTION_CREATE_SHOT_PLAN_CHANNEL,
  PRODUCTION_CREATE_SHOT_PLAN_OPERATION,
  PRODUCTION_CREATE_SHOT_SEQUENCE_CHANNEL,
  PRODUCTION_CREATE_SHOT_SEQUENCE_OPERATION,
  PRODUCTION_REORDER_SHOT_SEQUENCE_CHANNEL,
  PRODUCTION_REORDER_SHOT_SEQUENCE_OPERATION,
  PRODUCTION_SPLIT_SHOT_CHANNEL,
  PRODUCTION_SPLIT_SHOT_OPERATION,
  PRODUCTION_MERGE_SHOTS_CHANNEL,
  PRODUCTION_MERGE_SHOTS_OPERATION,
  PRODUCTION_GET_SHOT_WORKSPACE_CHANNEL,
  PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
  PRODUCTION_CREATE_STORYBOARD_DRAFT_CHANNEL,
  PRODUCTION_CREATE_STORYBOARD_DRAFT_OPERATION,
  PRODUCTION_SAVE_STORYBOARD_DRAFT_CHANNEL,
  PRODUCTION_SAVE_STORYBOARD_DRAFT_OPERATION,
  PRODUCTION_SUBMIT_STORYBOARD_DRAFT_CHANNEL,
  PRODUCTION_SUBMIT_STORYBOARD_DRAFT_OPERATION,
  PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL,
  PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
  PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_CHANNEL,
  PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION,
  PRODUCTION_RECORD_CONTINUITY_DEVIATION_CHANNEL,
  PRODUCTION_RECORD_CONTINUITY_DEVIATION_OPERATION,
  PRODUCTION_CREATE_ANIMATIC_TIMELINE_CHANNEL,
  PRODUCTION_CREATE_ANIMATIC_TIMELINE_OPERATION,
  PRODUCTION_PUBLISH_STORYBOARD_RELEASE_CHANNEL,
  PRODUCTION_PUBLISH_STORYBOARD_RELEASE_OPERATION,
  PRODUCTION_REVOKE_STORYBOARD_RELEASE_CHANNEL,
  PRODUCTION_REVOKE_STORYBOARD_RELEASE_OPERATION,
  PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL,
  PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL,
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
  SYSTEM_GET_HEALTH_CHANNEL,
  createProjectCreateErrorResponse,
  createProjectCreateRequest,
  createProjectListErrorResponse,
  createProjectListRequest,
  createProjectOpenErrorResponse,
  createProjectOpenRequest,
  createSystemHealthErrorResponse,
  createSystemHealthRequest,
  createProductionGetVisualClassificationRequest,
  createProductionSetVisualClassificationRequest,
  createVisualClassificationErrorResponse,
  createProductionGetVisualBibleRequest,
  createProductionPublishVisualBibleRequest,
  createProductionRevokeVisualBibleRequest,
  createProductionSaveVisualBibleRequest,
  createVisualBibleErrorResponse,
  createDirectingPlansErrorResponse,
  createProductionCreateCoveragePlanRequest,
  createProductionCreateDirectingProfileRequest,
  createProductionCreateSceneDramaticAnalysisRequest,
  createProductionCreateStagingPlanRequest,
  createProductionGetDirectingWorkspaceRequest,
  createProductionStartSceneDirectingAgentRunRequest,
  createProductionGetSceneDirectingAgentWorkspaceRequest,
  createProductionListSceneDirectingAgentWorkspacesRequest,
  createProductionCancelSceneDirectingAgentRunRequest,
  createProductionAdoptSceneDirectingAgentCandidateRequest,
  createProductionRejectSceneDirectingAgentCandidateRequest,
  createSceneDirectingAgentErrorResponse,
  createProductionStartSceneShotAgentRunRequest,
  createProductionGetSceneShotAgentWorkspaceRequest,
  createProductionListSceneShotAgentWorkspacesRequest,
  createProductionCancelSceneShotAgentRunRequest,
  createProductionAdoptSceneShotAgentCandidateRequest,
  createProductionRejectSceneShotAgentCandidateRequest,
  createSceneShotAgentErrorResponse,
  createProductionStartStoryboardPanelAgentRunRequest,
  createProductionGetStoryboardPanelAgentWorkspaceRequest,
  createProductionListStoryboardPanelAgentWorkspacesRequest,
  createProductionCancelStoryboardPanelAgentRunRequest,
  createProductionAdoptStoryboardPanelAgentCandidateRequest,
  createProductionRejectStoryboardPanelAgentCandidateRequest,
  createStoryboardPanelAgentErrorResponse,
  createProductionCreateShotPlanRequest,
  createProductionCreateShotSequenceRequest,
  createProductionReorderShotSequenceRequest,
  createProductionSplitShotRequest,
  createProductionMergeShotsRequest,
  createProductionGetShotWorkspaceRequest,
  createShotContractsErrorResponse,
  createProductionCreateStoryboardDraftRequest,
  createProductionSaveStoryboardDraftRequest,
  createProductionSubmitStoryboardDraftRequest,
  createProductionGetStoryboardWorkspaceRequest,
  createStoryboardPanelsErrorResponse,
  createProductionEvaluateStoryboardContinuityRequest,
  createProductionRecordContinuityDeviationRequest,
  createProductionCreateAnimaticTimelineRequest,
  createProductionPublishStoryboardReleaseRequest,
  createProductionRevokeStoryboardReleaseRequest,
  createProductionGetStoryboardReleaseWorkspaceRequest,
  createStoryboardReleaseErrorResponse,
  createProductionGetSceneMediaHandoffRequest,
  createSceneMediaHandoffErrorResponse,
  createDirectingKnowledgeErrorResponse,
  createLibraryEvaluateDirectingRulesRequest,
  createLibraryGetDirectingKnowledgeCatalogRequest,
  createProjectBindDirectingKnowledgeRequest,
  createProjectGetDirectingKnowledgeBindingRequest,
  createProjectRollbackDirectingKnowledgeRequest,
  creativeClassificationGetSnapshotRequestSchema,
  creativeClassificationGetSnapshotResponseSchema,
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
  productionCancelScenePanelImageGenerationRequestSchema,
  productionCancelScenePanelImageGenerationResponseSchema,
  productionGetScenePanelImageGenerationRequestSchema,
  productionGetScenePanelImageGenerationResponseSchema,
  productionRetryScenePanelImageGenerationRequestSchema,
  productionRetryScenePanelImageGenerationResponseSchema,
  productionStartScenePanelImageGenerationRequestSchema,
  productionStartScenePanelImageGenerationResponseSchema,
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
  storyKnowledgeCommitChangeSetRequestSchema,
  storyKnowledgeCommitChangeSetResponseSchema,
  storyKnowledgeGetSnapshotRequestSchema,
  storyKnowledgeGetSnapshotResponseSchema,
  storyKnowledgeInitializeRequestSchema,
  storyKnowledgeInitializeResponseSchema,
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
  narrativeGetAutonomousStoryCreationRequestSchema,
  narrativeGetAutonomousStoryCreationResponseSchema,
  narrativeGetStoryWorkflowRequestSchema,
  narrativeGetStoryWorkflowResponseSchema,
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
  narrativeRejectStoryAgentCandidateResponseSchema,
  systemHealthResponseSchema,
  type ProjectCreateResponse,
  type ArtifactImportResponse,
  type ArtifactListResponse,
  type ArtifactReadImagePreviewResponse,
  type ArtifactRestoreResponse,
  type ArtifactSelectFileResponse,
  type ArtifactTrashResponse,
  type CreativeClassificationResponse,
  type ProjectListResponse,
  type ProjectOpenResponse,
  type ProtocolError,
  type NarrativeGetAutonomousStoryCreationResponse,
  type StoryWorkflowResponse,
  type SystemHealthResponse,
  type NarrativeResponse,
  type NarrativeGetOntologyResponse,
  type NarrativeGraphResponse,
  type StoryKnowledgeOperation,
  type StoryKnowledgeResponse,
  productionStartAutonomousSceneCreationRequestSchema,
  productionStartAutonomousSceneCreationResponseSchema,
  productionGetAutonomousSceneCreationRequestSchema,
  productionGetAutonomousSceneCreationResponseSchema,
  productionCancelAutonomousSceneCreationRequestSchema,
  productionCancelAutonomousSceneCreationResponseSchema,
  type ProductionStartAutonomousSceneCreationResponse,
  type ProductionGetAutonomousSceneCreationResponse,
  type ProductionCancelAutonomousSceneCreationResponse,
  type NarrativeCognitionResponse,
  type NarrativePlotResponse,
  type NarrativeStructuredScriptResponse,
  type ReleaseResponse,
  type VisualClassificationResponse,
  type VisualBibleResponse,
  type DirectingKnowledgeOperation,
  type DirectingKnowledgeResponse,
  type DirectingPlansOperation,
  type DirectingPlansResponse,
  type SceneDirectingAgentResponse,
  type SceneShotAgentResponse,
  type StoryboardPanelAgentResponse,
  type ShotContractsOperation,
  type ShotContractsResponse,
  type StoryboardPanelsOperation,
  type StoryboardPanelsResponse,
  type StoryboardReleaseOperation,
  type StoryboardReleaseResponse,
  type SceneMediaHandoffOperation,
  type SceneMediaHandoffResponse,
  type ScenePanelImageGenerationOperation,
  type ScenePanelImageGenerationResponse,
  type StoryAgentResponse,
  type CreativeBriefAgentResponse,
  type StoryStageAgentResponse,
  type StoryPlotStageAgentResponse,
  type ScreenplayAgentResponse,
  type StoryFinalizationResponse,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import { KernelClientError, type KernelClient } from '@narrativeos/kernel-client';

import type { AiProviderService } from './ai-provider-service';
import { registerAiProviderIpc } from './ai-provider-ipc';

export function registerDesktopIpc(
  kernelClient: KernelClient,
  logger: Logger,
  aiProviderService?: AiProviderService,
): () => void {
  const fileGrants = new Map<string, PrivateFileGrant>();
  const disposeAiProviderIpc =
    aiProviderService === undefined
      ? undefined
      : registerAiProviderIpc(aiProviderService, kernelClient, logger);

  ipcMain.handle(SYSTEM_GET_HEALTH_CHANNEL, async (): Promise<SystemHealthResponse> => {
    const requestId = randomUUID();

    try {
      const response = await kernelClient.request(createSystemHealthRequest(requestId));
      return systemHealthResponseSchema.parse(response);
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logger.error('desktop.kernel-request-failed', {
        code: protocolError.code,
        requestId,
      });
      return createSystemHealthErrorResponse(requestId, protocolError);
    }
  });

  ipcMain.handle(
    PROJECT_CREATE_CHANNEL,
    async (_event, payload: unknown): Promise<ProjectCreateResponse> => {
      const requestId = randomUUID();
      const parsedPayload = projectCreateRequestSchema.shape.payload.safeParse(payload);

      if (!parsedPayload.success) {
        return createProjectCreateErrorResponse(requestId, validationError(requestId));
      }

      try {
        const response = await kernelClient.request(
          createProjectCreateRequest(requestId, parsedPayload.data),
        );
        return projectCreateResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, PROJECT_CREATE_OPERATION, protocolError, requestId);
        return createProjectCreateErrorResponse(requestId, protocolError);
      }
    },
  );
  registerNarrativeGraphHandler({
    channel: NARRATIVE_CREATE_STORY_ENTITY_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeCreateStoryEntityRequest(
        requestId,
        narrativeCreateStoryEntityRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_CREATE_STORY_ENTITY_OPERATION,
    payloadSchema: narrativeCreateStoryEntityRequestSchema.shape.payload,
    responseSchema: narrativeCreateStoryEntityResponseSchema,
  });
  registerNarrativeGraphHandler({
    channel: NARRATIVE_RECORD_STORY_EVENT_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRecordStoryEventRequest(
        requestId,
        narrativeRecordStoryEventRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_RECORD_STORY_EVENT_OPERATION,
    payloadSchema: narrativeRecordStoryEventRequestSchema.shape.payload,
    responseSchema: narrativeRecordStoryEventResponseSchema,
  });
  registerNarrativeGraphHandler({
    channel: NARRATIVE_ASSERT_STORY_FACT_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeAssertStoryFactRequest(
        requestId,
        narrativeAssertStoryFactRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_ASSERT_STORY_FACT_OPERATION,
    payloadSchema: narrativeAssertStoryFactRequestSchema.shape.payload,
    responseSchema: narrativeAssertStoryFactResponseSchema,
  });
  registerNarrativeGraphHandler({
    channel: NARRATIVE_END_STORY_ASSERTION_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeEndStoryAssertionRequest(
        requestId,
        narrativeEndStoryAssertionRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_END_STORY_ASSERTION_OPERATION,
    payloadSchema: narrativeEndStoryAssertionRequestSchema.shape.payload,
    responseSchema: narrativeEndStoryAssertionResponseSchema,
  });
  registerNarrativeGraphHandler({
    channel: NARRATIVE_GET_WORLD_STATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetWorldStateRequest(
        requestId,
        narrativeGetWorldStateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_WORLD_STATE_OPERATION,
    payloadSchema: narrativeGetWorldStateRequestSchema.shape.payload,
    responseSchema: narrativeGetWorldStateResponseSchema,
  });
  registerStoryKnowledgeHandler({
    channel: STORY_KNOWLEDGE_INITIALIZE_CHANNEL,
    createRequest: (requestId, payload) =>
      createStoryKnowledgeInitializeRequest(
        requestId,
        storyKnowledgeInitializeRequestSchema.shape.payload.parse(payload).projectId,
      ),
    kernelClient,
    logger,
    operation: STORY_KNOWLEDGE_INITIALIZE_OPERATION,
    requestSchema: storyKnowledgeInitializeRequestSchema,
    responseSchema: storyKnowledgeInitializeResponseSchema,
  });
  registerStoryKnowledgeHandler({
    channel: STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL,
    createRequest: (requestId, payload) =>
      createStoryKnowledgeCommitChangeSetRequest(
        requestId,
        storyKnowledgeCommitChangeSetRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION,
    requestSchema: storyKnowledgeCommitChangeSetRequestSchema,
    responseSchema: storyKnowledgeCommitChangeSetResponseSchema,
  });
  registerStoryKnowledgeHandler({
    channel: STORY_KNOWLEDGE_GET_SNAPSHOT_CHANNEL,
    createRequest: (requestId, payload) =>
      createStoryKnowledgeGetSnapshotRequest(
        requestId,
        storyKnowledgeGetSnapshotRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION,
    requestSchema: storyKnowledgeGetSnapshotRequestSchema,
    responseSchema: storyKnowledgeGetSnapshotResponseSchema,
  });
  registerNarrativeCognitionHandler({
    channel: NARRATIVE_CREATE_PROPOSITION_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeCreatePropositionRequest(
        requestId,
        narrativeCreatePropositionRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_CREATE_PROPOSITION_OPERATION,
    payloadSchema: narrativeCreatePropositionRequestSchema.shape.payload,
    responseSchema: narrativeCreatePropositionResponseSchema,
  });
  registerNarrativeCognitionHandler({
    channel: NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeSetCharacterEpistemicStateRequest(
        requestId,
        narrativeSetCharacterEpistemicStateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION,
    payloadSchema: narrativeSetCharacterEpistemicStateRequestSchema.shape.payload,
    responseSchema: narrativeSetCharacterEpistemicStateResponseSchema,
  });
  registerNarrativeCognitionHandler({
    channel: NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeSetAudienceDisclosureStateRequest(
        requestId,
        narrativeSetAudienceDisclosureStateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION,
    payloadSchema: narrativeSetAudienceDisclosureStateRequestSchema.shape.payload,
    responseSchema: narrativeSetAudienceDisclosureStateResponseSchema,
  });
  registerNarrativeCognitionHandler({
    channel: NARRATIVE_GET_CHARACTER_KNOWLEDGE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetCharacterKnowledgeRequest(
        requestId,
        narrativeGetCharacterKnowledgeRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION,
    payloadSchema: narrativeGetCharacterKnowledgeRequestSchema.shape.payload,
    responseSchema: narrativeGetCharacterKnowledgeResponseSchema,
  });
  registerNarrativeCognitionHandler({
    channel: NARRATIVE_GET_AUDIENCE_DISCLOSURE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetAudienceDisclosureRequest(
        requestId,
        narrativeGetAudienceDisclosureRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION,
    payloadSchema: narrativeGetAudienceDisclosureRequestSchema.shape.payload,
    responseSchema: narrativeGetAudienceDisclosureResponseSchema,
  });
  registerNarrativePlotHandler({
    channel: NARRATIVE_PUBLISH_PLOT_PLAN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativePublishPlotPlanRequest(
        requestId,
        narrativePublishPlotPlanRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION,
    payloadSchema: narrativePublishPlotPlanRequestSchema.shape.payload,
    responseSchema: narrativePublishPlotPlanResponseSchema,
  });
  registerNarrativePlotHandler({
    channel: NARRATIVE_GET_PLOT_PLAN_CHANNEL,
    createRequest: (requestId, payload) => {
      const input = narrativeGetPlotPlanRequestSchema.shape.payload.parse(payload);
      return createNarrativeGetPlotPlanRequest(requestId, input.projectId, input.plotPlanVersionId);
    },
    kernelClient,
    logger,
    operation: NARRATIVE_GET_PLOT_PLAN_OPERATION,
    payloadSchema: narrativeGetPlotPlanRequestSchema.shape.payload,
    responseSchema: narrativeGetPlotPlanResponseSchema,
  });
  registerNarrativePlotHandler({
    channel: NARRATIVE_ANALYZE_PLOT_PLAN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeAnalyzePlotPlanRequest(
        requestId,
        narrativeAnalyzePlotPlanRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION,
    payloadSchema: narrativeAnalyzePlotPlanRequestSchema.shape.payload,
    responseSchema: narrativeAnalyzePlotPlanResponseSchema,
  });
  registerNarrativeStructuredScriptHandler({
    channel: NARRATIVE_SAVE_STRUCTURED_SCRIPT_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeSaveStructuredScriptRequest(
        requestId,
        narrativeSaveStructuredScriptRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION,
    payloadSchema: narrativeSaveStructuredScriptRequestSchema.shape.payload,
    responseSchema: narrativeSaveStructuredScriptResponseSchema,
  });
  registerNarrativeStructuredScriptHandler({
    channel: NARRATIVE_GET_STRUCTURED_SCRIPT_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetStructuredScriptRequest(
        requestId,
        narrativeGetStructuredScriptRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
    payloadSchema: narrativeGetStructuredScriptRequestSchema.shape.payload,
    responseSchema: narrativeGetStructuredScriptResponseSchema,
  });
  registerNarrativeStructuredScriptHandler({
    channel: NARRATIVE_GET_DIALOGUE_FLOW_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetDialogueFlowRequest(
        requestId,
        narrativeGetDialogueFlowRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_DIALOGUE_FLOW_OPERATION,
    payloadSchema: narrativeGetDialogueFlowRequestSchema.shape.payload,
    responseSchema: narrativeGetDialogueFlowResponseSchema,
  });
  registerNarrativeStructuredScriptHandler({
    channel: NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeAnalyzeStructuredScriptRequest(
        requestId,
        narrativeAnalyzeStructuredScriptRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION,
    payloadSchema: narrativeAnalyzeStructuredScriptRequestSchema.shape.payload,
    responseSchema: narrativeAnalyzeStructuredScriptResponseSchema,
  });
  registerReleaseHandler({
    channel: PROJECT_PUBLISH_DELIVERY_BRIEF_CHANNEL,
    createRequest: (requestId, payload) =>
      createProjectPublishDeliveryBriefRequest(
        requestId,
        projectPublishDeliveryBriefRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION,
    payloadSchema: projectPublishDeliveryBriefRequestSchema.shape.payload,
    responseSchema: projectPublishDeliveryBriefResponseSchema,
  });
  registerReleaseHandler({
    channel: PROJECT_GET_DELIVERY_BRIEFS_CHANNEL,
    createRequest: (requestId, payload) =>
      createProjectGetDeliveryBriefsRequest(
        requestId,
        projectGetDeliveryBriefsRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PROJECT_GET_DELIVERY_BRIEFS_OPERATION,
    payloadSchema: projectGetDeliveryBriefsRequestSchema.shape.payload,
    responseSchema: projectGetDeliveryBriefsResponseSchema,
  });
  registerReleaseHandler({
    channel: PROJECT_REVOKE_DELIVERY_BRIEF_CHANNEL,
    createRequest: (requestId, payload) =>
      createProjectRevokeDeliveryBriefRequest(
        requestId,
        projectRevokeDeliveryBriefRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION,
    payloadSchema: projectRevokeDeliveryBriefRequestSchema.shape.payload,
    responseSchema: projectRevokeDeliveryBriefResponseSchema,
  });
  registerReleaseHandler({
    channel: NARRATIVE_PUBLISH_SCRIPT_RELEASE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativePublishScriptReleaseRequest(
        requestId,
        narrativePublishScriptReleaseRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION,
    payloadSchema: narrativePublishScriptReleaseRequestSchema.shape.payload,
    responseSchema: narrativePublishScriptReleaseResponseSchema,
  });
  registerReleaseHandler({
    channel: NARRATIVE_GET_SCRIPT_RELEASES_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetScriptReleasesRequest(
        requestId,
        narrativeGetScriptReleasesRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_SCRIPT_RELEASES_OPERATION,
    payloadSchema: narrativeGetScriptReleasesRequestSchema.shape.payload,
    responseSchema: narrativeGetScriptReleasesResponseSchema,
  });
  registerReleaseHandler({
    channel: NARRATIVE_REVOKE_SCRIPT_RELEASE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRevokeScriptReleaseRequest(
        requestId,
        narrativeRevokeScriptReleaseRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION,
    payloadSchema: narrativeRevokeScriptReleaseRequestSchema.shape.payload,
    responseSchema: narrativeRevokeScriptReleaseResponseSchema,
  });
  registerReleaseHandler({
    channel: NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeAssessScriptReleaseImpactRequest(
        requestId,
        narrativeAssessScriptReleaseImpactRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION,
    payloadSchema: narrativeAssessScriptReleaseImpactRequestSchema.shape.payload,
    responseSchema: narrativeAssessScriptReleaseImpactResponseSchema,
  });
  registerVisualClassificationHandler({
    channel: PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionSetVisualClassificationRequest(
        requestId,
        productionSetVisualClassificationRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION,
    payloadSchema: productionSetVisualClassificationRequestSchema.shape.payload,
    responseSchema: productionSetVisualClassificationResponseSchema,
  });
  registerDirectingKnowledgeHandler({
    channel: LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_CHANNEL,
    createRequest: (requestId) => createLibraryGetDirectingKnowledgeCatalogRequest(requestId),
    kernelClient,
    logger,
    operation: LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_OPERATION,
    payloadSchema: libraryGetDirectingKnowledgeCatalogRequestSchema.shape.payload,
    responseSchema: libraryGetDirectingKnowledgeCatalogResponseSchema,
  });
  registerDirectingKnowledgeHandler({
    channel: PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProjectBindDirectingKnowledgeRequest(
        requestId,
        projectBindDirectingKnowledgeRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION,
    payloadSchema: projectBindDirectingKnowledgeRequestSchema.shape.payload,
    responseSchema: projectBindDirectingKnowledgeResponseSchema,
  });
  registerDirectingKnowledgeHandler({
    channel: PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProjectRollbackDirectingKnowledgeRequest(
        requestId,
        projectRollbackDirectingKnowledgeRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION,
    payloadSchema: projectRollbackDirectingKnowledgeRequestSchema.shape.payload,
    responseSchema: projectRollbackDirectingKnowledgeResponseSchema,
  });
  registerDirectingKnowledgeHandler({
    channel: PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_CHANNEL,
    createRequest: (requestId, payload) =>
      createProjectGetDirectingKnowledgeBindingRequest(
        requestId,
        projectGetDirectingKnowledgeBindingRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_OPERATION,
    payloadSchema: projectGetDirectingKnowledgeBindingRequestSchema.shape.payload,
    responseSchema: projectGetDirectingKnowledgeBindingResponseSchema,
  });
  registerDirectingKnowledgeHandler({
    channel: LIBRARY_EVALUATE_DIRECTING_RULES_CHANNEL,
    createRequest: (requestId, payload) =>
      createLibraryEvaluateDirectingRulesRequest(
        requestId,
        libraryEvaluateDirectingRulesRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION,
    payloadSchema: libraryEvaluateDirectingRulesRequestSchema.shape.payload,
    responseSchema: libraryEvaluateDirectingRulesResponseSchema,
  });
  registerVisualBibleHandler({
    channel: PRODUCTION_SAVE_VISUAL_BIBLE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionSaveVisualBibleRequest(
        requestId,
        productionSaveVisualBibleRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION,
    payloadSchema: productionSaveVisualBibleRequestSchema.shape.payload,
    responseSchema: productionSaveVisualBibleResponseSchema,
  });
  registerVisualBibleHandler({
    channel: PRODUCTION_PUBLISH_VISUAL_BIBLE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionPublishVisualBibleRequest(
        requestId,
        productionPublishVisualBibleRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION,
    payloadSchema: productionPublishVisualBibleRequestSchema.shape.payload,
    responseSchema: productionPublishVisualBibleResponseSchema,
  });
  registerVisualBibleHandler({
    channel: PRODUCTION_GET_VISUAL_BIBLE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetVisualBibleRequest(
        requestId,
        productionGetVisualBibleRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_VISUAL_BIBLE_OPERATION,
    payloadSchema: productionGetVisualBibleRequestSchema.shape.payload,
    responseSchema: productionGetVisualBibleResponseSchema,
  });
  registerVisualBibleHandler({
    channel: PRODUCTION_REVOKE_VISUAL_BIBLE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionRevokeVisualBibleRequest(
        requestId,
        productionRevokeVisualBibleRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION,
    payloadSchema: productionRevokeVisualBibleRequestSchema.shape.payload,
    responseSchema: productionRevokeVisualBibleResponseSchema,
  });
  registerDirectingPlansHandler({
    channel: PRODUCTION_CREATE_DIRECTING_PROFILE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCreateDirectingProfileRequest(
        requestId,
        productionCreateDirectingProfileRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CREATE_DIRECTING_PROFILE_OPERATION,
    payloadSchema: productionCreateDirectingProfileRequestSchema.shape.payload,
    responseSchema: productionCreateDirectingProfileResponseSchema,
  });
  registerDirectingPlansHandler({
    channel: PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCreateSceneDramaticAnalysisRequest(
        requestId,
        productionCreateSceneDramaticAnalysisRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_OPERATION,
    payloadSchema: productionCreateSceneDramaticAnalysisRequestSchema.shape.payload,
    responseSchema: productionCreateSceneDramaticAnalysisResponseSchema,
  });
  registerDirectingPlansHandler({
    channel: PRODUCTION_CREATE_STAGING_PLAN_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCreateStagingPlanRequest(
        requestId,
        productionCreateStagingPlanRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CREATE_STAGING_PLAN_OPERATION,
    payloadSchema: productionCreateStagingPlanRequestSchema.shape.payload,
    responseSchema: productionCreateStagingPlanResponseSchema,
  });
  registerDirectingPlansHandler({
    channel: PRODUCTION_CREATE_COVERAGE_PLAN_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCreateCoveragePlanRequest(
        requestId,
        productionCreateCoveragePlanRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CREATE_COVERAGE_PLAN_OPERATION,
    payloadSchema: productionCreateCoveragePlanRequestSchema.shape.payload,
    responseSchema: productionCreateCoveragePlanResponseSchema,
  });
  registerDirectingPlansHandler({
    channel: PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetDirectingWorkspaceRequest(
        requestId,
        productionGetDirectingWorkspaceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
    payloadSchema: productionGetDirectingWorkspaceRequestSchema.shape.payload,
    responseSchema: productionGetDirectingWorkspaceResponseSchema,
  });
  registerSceneDirectingAgentHandler({
    channel: PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionStartSceneDirectingAgentRunRequest(
        requestId,
        productionStartSceneDirectingAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION,
    requestSchema: productionStartSceneDirectingAgentRunRequestSchema,
    responseSchema: productionStartSceneDirectingAgentRunResponseSchema,
  });
  registerSceneDirectingAgentHandler({
    channel: PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetSceneDirectingAgentWorkspaceRequest(
        requestId,
        productionGetSceneDirectingAgentWorkspaceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
    requestSchema: productionGetSceneDirectingAgentWorkspaceRequestSchema,
    responseSchema: productionGetSceneDirectingAgentWorkspaceResponseSchema,
  });
  registerSceneDirectingAgentHandler({
    channel: PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionListSceneDirectingAgentWorkspacesRequest(
        requestId,
        productionListSceneDirectingAgentWorkspacesRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_OPERATION,
    requestSchema: productionListSceneDirectingAgentWorkspacesRequestSchema,
    responseSchema: productionListSceneDirectingAgentWorkspacesResponseSchema,
  });
  registerSceneDirectingAgentHandler({
    channel: PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCancelSceneDirectingAgentRunRequest(
        requestId,
        productionCancelSceneDirectingAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION,
    requestSchema: productionCancelSceneDirectingAgentRunRequestSchema,
    responseSchema: productionCancelSceneDirectingAgentRunResponseSchema,
  });
  registerSceneDirectingAgentHandler({
    channel: PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionAdoptSceneDirectingAgentCandidateRequest(
        requestId,
        productionAdoptSceneDirectingAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
    requestSchema: productionAdoptSceneDirectingAgentCandidateRequestSchema,
    responseSchema: productionAdoptSceneDirectingAgentCandidateResponseSchema,
  });
  registerSceneDirectingAgentHandler({
    channel: PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionRejectSceneDirectingAgentCandidateRequest(
        requestId,
        productionRejectSceneDirectingAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION,
    requestSchema: productionRejectSceneDirectingAgentCandidateRequestSchema,
    responseSchema: productionRejectSceneDirectingAgentCandidateResponseSchema,
  });
  registerSceneShotAgentHandler({
    channel: PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionStartSceneShotAgentRunRequest(
        requestId,
        productionStartSceneShotAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION,
    requestSchema: productionStartSceneShotAgentRunRequestSchema,
    responseSchema: productionStartSceneShotAgentRunResponseSchema,
  });
  registerSceneShotAgentHandler({
    channel: PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetSceneShotAgentWorkspaceRequest(
        requestId,
        productionGetSceneShotAgentWorkspaceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION,
    requestSchema: productionGetSceneShotAgentWorkspaceRequestSchema,
    responseSchema: productionGetSceneShotAgentWorkspaceResponseSchema,
  });
  registerSceneShotAgentHandler({
    channel: PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionListSceneShotAgentWorkspacesRequest(
        requestId,
        productionListSceneShotAgentWorkspacesRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_OPERATION,
    requestSchema: productionListSceneShotAgentWorkspacesRequestSchema,
    responseSchema: productionListSceneShotAgentWorkspacesResponseSchema,
  });
  registerSceneShotAgentHandler({
    channel: PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCancelSceneShotAgentRunRequest(
        requestId,
        productionCancelSceneShotAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION,
    requestSchema: productionCancelSceneShotAgentRunRequestSchema,
    responseSchema: productionCancelSceneShotAgentRunResponseSchema,
  });
  registerSceneShotAgentHandler({
    channel: PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionAdoptSceneShotAgentCandidateRequest(
        requestId,
        productionAdoptSceneShotAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
    requestSchema: productionAdoptSceneShotAgentCandidateRequestSchema,
    responseSchema: productionAdoptSceneShotAgentCandidateResponseSchema,
  });
  registerSceneShotAgentHandler({
    channel: PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionRejectSceneShotAgentCandidateRequest(
        requestId,
        productionRejectSceneShotAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION,
    requestSchema: productionRejectSceneShotAgentCandidateRequestSchema,
    responseSchema: productionRejectSceneShotAgentCandidateResponseSchema,
  });
  registerStoryboardPanelAgentHandler({
    channel: PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionStartStoryboardPanelAgentRunRequest(
        requestId,
        productionStartStoryboardPanelAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
    requestSchema: productionStartStoryboardPanelAgentRunRequestSchema,
    responseSchema: productionStartStoryboardPanelAgentRunResponseSchema,
  });
  registerStoryboardPanelAgentHandler({
    channel: PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetStoryboardPanelAgentWorkspaceRequest(
        requestId,
        productionGetStoryboardPanelAgentWorkspaceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION,
    requestSchema: productionGetStoryboardPanelAgentWorkspaceRequestSchema,
    responseSchema: productionGetStoryboardPanelAgentWorkspaceResponseSchema,
  });
  registerStoryboardPanelAgentHandler({
    channel: PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionListStoryboardPanelAgentWorkspacesRequest(
        requestId,
        productionListStoryboardPanelAgentWorkspacesRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_OPERATION,
    requestSchema: productionListStoryboardPanelAgentWorkspacesRequestSchema,
    responseSchema: productionListStoryboardPanelAgentWorkspacesResponseSchema,
  });
  registerStoryboardPanelAgentHandler({
    channel: PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCancelStoryboardPanelAgentRunRequest(
        requestId,
        productionCancelStoryboardPanelAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION,
    requestSchema: productionCancelStoryboardPanelAgentRunRequestSchema,
    responseSchema: productionCancelStoryboardPanelAgentRunResponseSchema,
  });
  registerStoryboardPanelAgentHandler({
    channel: PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionAdoptStoryboardPanelAgentCandidateRequest(
        requestId,
        productionAdoptStoryboardPanelAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
    requestSchema: productionAdoptStoryboardPanelAgentCandidateRequestSchema,
    responseSchema: productionAdoptStoryboardPanelAgentCandidateResponseSchema,
  });
  registerStoryboardPanelAgentHandler({
    channel: PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionRejectStoryboardPanelAgentCandidateRequest(
        requestId,
        productionRejectStoryboardPanelAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION,
    requestSchema: productionRejectStoryboardPanelAgentCandidateRequestSchema,
    responseSchema: productionRejectStoryboardPanelAgentCandidateResponseSchema,
  });
  registerShotContractsHandler({
    channel: PRODUCTION_CREATE_SHOT_PLAN_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCreateShotPlanRequest(
        requestId,
        productionCreateShotPlanRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CREATE_SHOT_PLAN_OPERATION,
    payloadSchema: productionCreateShotPlanRequestSchema.shape.payload,
    responseSchema: productionCreateShotPlanResponseSchema,
  });
  registerShotContractsHandler({
    channel: PRODUCTION_CREATE_SHOT_SEQUENCE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCreateShotSequenceRequest(
        requestId,
        productionCreateShotSequenceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CREATE_SHOT_SEQUENCE_OPERATION,
    payloadSchema: productionCreateShotSequenceRequestSchema.shape.payload,
    responseSchema: productionCreateShotSequenceResponseSchema,
  });
  registerShotContractsHandler({
    channel: PRODUCTION_REORDER_SHOT_SEQUENCE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionReorderShotSequenceRequest(
        requestId,
        productionReorderShotSequenceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_REORDER_SHOT_SEQUENCE_OPERATION,
    payloadSchema: productionReorderShotSequenceRequestSchema.shape.payload,
    responseSchema: productionReorderShotSequenceResponseSchema,
  });
  registerShotContractsHandler({
    channel: PRODUCTION_SPLIT_SHOT_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionSplitShotRequest(
        requestId,
        productionSplitShotRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_SPLIT_SHOT_OPERATION,
    payloadSchema: productionSplitShotRequestSchema.shape.payload,
    responseSchema: productionSplitShotResponseSchema,
  });
  registerShotContractsHandler({
    channel: PRODUCTION_MERGE_SHOTS_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionMergeShotsRequest(
        requestId,
        productionMergeShotsRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_MERGE_SHOTS_OPERATION,
    payloadSchema: productionMergeShotsRequestSchema.shape.payload,
    responseSchema: productionMergeShotsResponseSchema,
  });
  registerShotContractsHandler({
    channel: PRODUCTION_GET_SHOT_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetShotWorkspaceRequest(
        requestId,
        productionGetShotWorkspaceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_SHOT_WORKSPACE_OPERATION,
    payloadSchema: productionGetShotWorkspaceRequestSchema.shape.payload,
    responseSchema: productionGetShotWorkspaceResponseSchema,
  });
  registerStoryboardPanelsHandler({
    channel: PRODUCTION_CREATE_STORYBOARD_DRAFT_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCreateStoryboardDraftRequest(
        requestId,
        productionCreateStoryboardDraftRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CREATE_STORYBOARD_DRAFT_OPERATION,
    payloadSchema: productionCreateStoryboardDraftRequestSchema.shape.payload,
    responseSchema: productionCreateStoryboardDraftResponseSchema,
  });
  registerStoryboardPanelsHandler({
    channel: PRODUCTION_SAVE_STORYBOARD_DRAFT_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionSaveStoryboardDraftRequest(
        requestId,
        productionSaveStoryboardDraftRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_SAVE_STORYBOARD_DRAFT_OPERATION,
    payloadSchema: productionSaveStoryboardDraftRequestSchema.shape.payload,
    responseSchema: productionSaveStoryboardDraftResponseSchema,
  });
  registerStoryboardPanelsHandler({
    channel: PRODUCTION_SUBMIT_STORYBOARD_DRAFT_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionSubmitStoryboardDraftRequest(
        requestId,
        productionSubmitStoryboardDraftRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_SUBMIT_STORYBOARD_DRAFT_OPERATION,
    payloadSchema: productionSubmitStoryboardDraftRequestSchema.shape.payload,
    responseSchema: productionSubmitStoryboardDraftResponseSchema,
  });
  registerStoryboardPanelsHandler({
    channel: PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetStoryboardWorkspaceRequest(
        requestId,
        productionGetStoryboardWorkspaceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
    payloadSchema: productionGetStoryboardWorkspaceRequestSchema.shape.payload,
    responseSchema: productionGetStoryboardWorkspaceResponseSchema,
  });
  registerStoryboardReleaseHandler({
    channel: PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionEvaluateStoryboardContinuityRequest(
        requestId,
        productionEvaluateStoryboardContinuityRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_OPERATION,
    payloadSchema: productionEvaluateStoryboardContinuityRequestSchema.shape.payload,
    responseSchema: productionEvaluateStoryboardContinuityResponseSchema,
  });
  registerStoryboardReleaseHandler({
    channel: PRODUCTION_RECORD_CONTINUITY_DEVIATION_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionRecordContinuityDeviationRequest(
        requestId,
        productionRecordContinuityDeviationRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_RECORD_CONTINUITY_DEVIATION_OPERATION,
    payloadSchema: productionRecordContinuityDeviationRequestSchema.shape.payload,
    responseSchema: productionRecordContinuityDeviationResponseSchema,
  });
  registerStoryboardReleaseHandler({
    channel: PRODUCTION_CREATE_ANIMATIC_TIMELINE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCreateAnimaticTimelineRequest(
        requestId,
        productionCreateAnimaticTimelineRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CREATE_ANIMATIC_TIMELINE_OPERATION,
    payloadSchema: productionCreateAnimaticTimelineRequestSchema.shape.payload,
    responseSchema: productionCreateAnimaticTimelineResponseSchema,
  });
  registerStoryboardReleaseHandler({
    channel: PRODUCTION_PUBLISH_STORYBOARD_RELEASE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionPublishStoryboardReleaseRequest(
        requestId,
        productionPublishStoryboardReleaseRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_PUBLISH_STORYBOARD_RELEASE_OPERATION,
    payloadSchema: productionPublishStoryboardReleaseRequestSchema.shape.payload,
    responseSchema: productionPublishStoryboardReleaseResponseSchema,
  });
  registerStoryboardReleaseHandler({
    channel: PRODUCTION_REVOKE_STORYBOARD_RELEASE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionRevokeStoryboardReleaseRequest(
        requestId,
        productionRevokeStoryboardReleaseRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_REVOKE_STORYBOARD_RELEASE_OPERATION,
    payloadSchema: productionRevokeStoryboardReleaseRequestSchema.shape.payload,
    responseSchema: productionRevokeStoryboardReleaseResponseSchema,
  });
  registerStoryboardReleaseHandler({
    channel: PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetStoryboardReleaseWorkspaceRequest(
        requestId,
        productionGetStoryboardReleaseWorkspaceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_OPERATION,
    payloadSchema: productionGetStoryboardReleaseWorkspaceRequestSchema.shape.payload,
    responseSchema: productionGetStoryboardReleaseWorkspaceResponseSchema,
  });
  registerSceneMediaHandoffHandler({
    channel: PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetSceneMediaHandoffRequest(
        requestId,
        productionGetSceneMediaHandoffRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
    payloadSchema: productionGetSceneMediaHandoffRequestSchema.shape.payload,
    responseSchema: productionGetSceneMediaHandoffResponseSchema,
  });
  registerScenePanelImageGenerationHandler({
    channel: PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionStartScenePanelImageGenerationRequest(
        requestId,
        productionStartScenePanelImageGenerationRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
    payloadSchema: productionStartScenePanelImageGenerationRequestSchema.shape.payload,
    responseSchema: productionStartScenePanelImageGenerationResponseSchema,
  });
  registerScenePanelImageGenerationHandler({
    channel: PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetScenePanelImageGenerationRequest(
        requestId,
        productionGetScenePanelImageGenerationRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
    payloadSchema: productionGetScenePanelImageGenerationRequestSchema.shape.payload,
    responseSchema: productionGetScenePanelImageGenerationResponseSchema,
  });
  registerScenePanelImageGenerationHandler({
    channel: PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionRetryScenePanelImageGenerationRequest(
        requestId,
        productionRetryScenePanelImageGenerationRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
    payloadSchema: productionRetryScenePanelImageGenerationRequestSchema.shape.payload,
    responseSchema: productionRetryScenePanelImageGenerationResponseSchema,
  });
  registerScenePanelImageGenerationHandler({
    channel: PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionCancelScenePanelImageGenerationRequest(
        requestId,
        productionCancelScenePanelImageGenerationRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_OPERATION,
    payloadSchema: productionCancelScenePanelImageGenerationRequestSchema.shape.payload,
    responseSchema: productionCancelScenePanelImageGenerationResponseSchema,
  });
  registerVisualClassificationHandler({
    channel: PRODUCTION_GET_VISUAL_CLASSIFICATION_CHANNEL,
    createRequest: (requestId, payload) =>
      createProductionGetVisualClassificationRequest(
        requestId,
        productionGetVisualClassificationRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: PRODUCTION_GET_VISUAL_CLASSIFICATION_OPERATION,
    payloadSchema: productionGetVisualClassificationRequestSchema.shape.payload,
    responseSchema: productionGetVisualClassificationResponseSchema,
  });

  ipcMain.handle(
    PROJECT_LIST_CHANNEL,
    async (_event, payload: unknown): Promise<ProjectListResponse> => {
      const requestId = randomUUID();
      const parsedPayload = projectListRequestSchema.shape.payload.safeParse(payload);

      if (!parsedPayload.success) {
        return createProjectListErrorResponse(requestId, validationError(requestId));
      }

      try {
        const response = await kernelClient.request(
          createProjectListRequest(requestId, parsedPayload.data.limit),
        );
        return projectListResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, PROJECT_LIST_OPERATION, protocolError, requestId);
        return createProjectListErrorResponse(requestId, protocolError);
      }
    },
  );

  ipcMain.handle(
    PROJECT_OPEN_CHANNEL,
    async (_event, payload: unknown): Promise<ProjectOpenResponse> => {
      const requestId = randomUUID();
      const parsedPayload = projectOpenRequestSchema.shape.payload.safeParse(payload);

      if (!parsedPayload.success) {
        return createProjectOpenErrorResponse(requestId, validationError(requestId));
      }

      try {
        const response = await kernelClient.request(
          createProjectOpenRequest(requestId, parsedPayload.data.projectId),
        );
        return projectOpenResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, PROJECT_OPEN_OPERATION, protocolError, requestId);
        return createProjectOpenErrorResponse(requestId, protocolError);
      }
    },
  );

  ipcMain.handle(
    ARTIFACT_SELECT_FILE_CHANNEL,
    async (event: IpcMainInvokeEvent): Promise<ArtifactSelectFileResponse> => {
      const requestId = randomUUID();

      try {
        pruneExpiredFileGrants(fileGrants);
        const selection = await dialog.showOpenDialog({
          filters: [
            {
              extensions: [
                'gif',
                'json',
                'jpeg',
                'jpg',
                'markdown',
                'md',
                'mov',
                'mp3',
                'mp4',
                'pdf',
                'png',
                'txt',
                'wav',
                'webp',
              ],
              name: '支持的素材',
            },
          ],
          properties: ['openFile'],
          title: '选择要导入的素材',
        });

        if (selection.canceled || selection.filePaths[0] === undefined) {
          return createArtifactSelectFileResponse(requestId, null);
        }

        const sourcePath = selection.filePaths[0];
        const sourceStat = await lstat(sourcePath);

        if (
          sourceStat.isSymbolicLink() ||
          !sourceStat.isFile() ||
          sourceStat.size < 1 ||
          sourceStat.size > 67_108_864
        ) {
          return createArtifactSelectFileErrorResponse(requestId, {
            code: 'VALIDATION_ERROR',
            message: 'Selected file is not supported.',
            retryable: false,
            traceId: requestId,
          });
        }

        const grantId = randomUUID();
        const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
        const grant: PrivateFileGrant = {
          byteSize: sourceStat.size,
          displayName: path.basename(sourcePath),
          expiresAt,
          grantId,
          modifiedAtMilliseconds: Math.trunc(sourceStat.mtimeMs),
          sourcePath,
          webContentsId: event.sender.id,
        };
        fileGrants.set(grantId, grant);
        return createArtifactSelectFileResponse(requestId, {
          byteSize: grant.byteSize,
          displayName: grant.displayName,
          expiresAt: grant.expiresAt,
          grantId: grant.grantId,
        });
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, ARTIFACT_SELECT_FILE_CHANNEL, protocolError, requestId);
        return createArtifactSelectFileErrorResponse(requestId, protocolError);
      }
    },
  );

  ipcMain.handle(
    ARTIFACT_IMPORT_CHANNEL,
    async (event: IpcMainInvokeEvent, payload: unknown): Promise<ArtifactImportResponse> => {
      const requestId = randomUUID();
      const parsedPayload = artifactImportIpcPayloadSchema.safeParse(payload);

      if (!parsedPayload.success) {
        return createArtifactImportErrorResponse(requestId, validationError(requestId));
      }

      pruneExpiredFileGrants(fileGrants);
      const grant = fileGrants.get(parsedPayload.data.fileGrantId);
      if (grant === undefined || grant.webContentsId !== event.sender.id) {
        return createArtifactImportErrorResponse(requestId, validationError(requestId));
      }

      try {
        const response = await kernelClient.request(
          createInternalArtifactImportRequest(requestId, {
            ...parsedPayload.data,
            grant: {
              byteSize: grant.byteSize,
              displayName: grant.displayName,
              expiresAt: grant.expiresAt,
              grantId: grant.grantId,
              modifiedAtMilliseconds: grant.modifiedAtMilliseconds,
              sourcePath: grant.sourcePath,
            },
          }),
          { timeoutMilliseconds: 30_000 },
        );
        const validated = artifactImportResponseSchema.parse(response);
        if (validated.ok) fileGrants.delete(grant.grantId);
        return validated;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, ARTIFACT_IMPORT_OPERATION, protocolError, requestId);
        return createArtifactImportErrorResponse(requestId, protocolError);
      }
    },
  );

  ipcMain.handle(
    ARTIFACT_LIST_CHANNEL,
    async (_event, payload: unknown): Promise<ArtifactListResponse> => {
      const requestId = randomUUID();
      const parsedPayload = artifactListRequestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createArtifactListErrorResponse(requestId, validationError(requestId));
      }
      try {
        const response = await kernelClient.request(
          createArtifactListRequest(
            requestId,
            parsedPayload.data.projectId,
            parsedPayload.data.state,
            parsedPayload.data.limit,
          ),
        );
        return artifactListResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, ARTIFACT_LIST_OPERATION, protocolError, requestId);
        return createArtifactListErrorResponse(requestId, protocolError);
      }
    },
  );
  ipcMain.handle(
    ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL,
    async (_event, payload: unknown): Promise<ArtifactReadImagePreviewResponse> => {
      const requestId = randomUUID();
      const parsedPayload = artifactReadImagePreviewRequestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createArtifactReadImagePreviewErrorResponse(requestId, validationError(requestId));
      }
      try {
        const response = await kernelClient.request(
          createArtifactReadImagePreviewRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return artifactReadImagePreviewResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, ARTIFACT_READ_IMAGE_PREVIEW_OPERATION, protocolError, requestId);
        return createArtifactReadImagePreviewErrorResponse(requestId, protocolError);
      }
    },
  );

  registerArtifactMutationHandler({
    channel: ARTIFACT_TRASH_CHANNEL,
    createError: createArtifactTrashErrorResponse,
    createRequest: createArtifactTrashRequest,
    kernelClient,
    logger,
    operation: ARTIFACT_TRASH_OPERATION,
    requestSchema: artifactTrashRequestSchema,
    responseSchema: artifactTrashResponseSchema,
  });

  registerNarrativeHandler({
    channel: NARRATIVE_INITIALIZE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeInitializeRequest(
        requestId,
        narrativeInitializeRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_INITIALIZE_OPERATION,
    requestSchema: narrativeInitializeRequestSchema,
    responseSchema: narrativeInitializeResponseSchema,
  });
  registerNarrativeHandler({
    channel: NARRATIVE_GET_OVERVIEW_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetOverviewRequest(
        requestId,
        narrativeGetOverviewRequestSchema.shape.payload.parse(payload).projectId,
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_OVERVIEW_OPERATION,
    requestSchema: narrativeGetOverviewRequestSchema,
    responseSchema: narrativeGetOverviewResponseSchema,
  });
  ipcMain.handle(
    NARRATIVE_GET_ONTOLOGY_CHANNEL,
    async (_event, payload: unknown): Promise<NarrativeGetOntologyResponse> => {
      const requestId = randomUUID();
      const parsedPayload = narrativeGetOntologyRequestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createNarrativeGetOntologyErrorResponse(requestId, validationError(requestId));
      }
      try {
        const response = await kernelClient.request(
          createNarrativeGetOntologyRequest(requestId, parsedPayload.data.projectId),
        );
        return narrativeGetOntologyResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, NARRATIVE_GET_ONTOLOGY_OPERATION, protocolError, requestId);
        return createNarrativeGetOntologyErrorResponse(requestId, protocolError);
      }
    },
  );
  registerNarrativeHandler({
    channel: NARRATIVE_REGISTER_SOURCE_DOCUMENT_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRegisterSourceDocumentRequest(
        requestId,
        narrativeRegisterSourceDocumentRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION,
    requestSchema: narrativeRegisterSourceDocumentRequestSchema,
    responseSchema: narrativeRegisterSourceDocumentResponseSchema,
  });
  registerNarrativeHandler({
    channel: NARRATIVE_REGISTER_TARGET_REALIZATION_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRegisterTargetRealizationRequest(
        requestId,
        narrativeRegisterTargetRealizationRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
    requestSchema: narrativeRegisterTargetRealizationRequestSchema,
    responseSchema: narrativeRegisterTargetRealizationResponseSchema,
  });
  registerStoryAgentHandler({
    channel: NARRATIVE_START_STORY_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeStartStoryAgentRunRequest(
        requestId,
        narrativeStartStoryAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_START_STORY_AGENT_RUN_OPERATION,
    requestSchema: narrativeStartStoryAgentRunRequestSchema,
    responseSchema: narrativeStartStoryAgentRunResponseSchema,
  });
  registerStoryStageAgentHandler({
    channel: NARRATIVE_START_STORY_STAGE_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeStartStoryStageAgentRunRequest(
        requestId,
        narrativeStartStoryStageAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION,
    requestSchema: narrativeStartStoryStageAgentRunRequestSchema,
    responseSchema: narrativeStartStoryStageAgentRunResponseSchema,
  });
  registerStoryStageAgentHandler({
    channel: NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetStoryStageAgentWorkspaceRequest(
        requestId,
        narrativeGetStoryStageAgentWorkspaceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION,
    requestSchema: narrativeGetStoryStageAgentWorkspaceRequestSchema,
    responseSchema: narrativeGetStoryStageAgentWorkspaceResponseSchema,
  });
  registerStoryStageAgentHandler({
    channel: NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeCancelStoryStageAgentRunRequest(
        requestId,
        narrativeCancelStoryStageAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION,
    requestSchema: narrativeCancelStoryStageAgentRunRequestSchema,
    responseSchema: narrativeCancelStoryStageAgentRunResponseSchema,
  });
  registerStoryStageAgentHandler({
    channel: NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeAdoptStoryStageAgentCandidateRequest(
        requestId,
        narrativeAdoptStoryStageAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
    requestSchema: narrativeAdoptStoryStageAgentCandidateRequestSchema,
    responseSchema: narrativeAdoptStoryStageAgentCandidateResponseSchema,
  });
  registerStoryStageAgentHandler({
    channel: NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRejectStoryStageAgentCandidateRequest(
        requestId,
        narrativeRejectStoryStageAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
    requestSchema: narrativeRejectStoryStageAgentCandidateRequestSchema,
    responseSchema: narrativeRejectStoryStageAgentCandidateResponseSchema,
  });
  registerStoryPlotStageAgentHandler({
    channel: NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeStartStoryPlotStageAgentRunRequest(
        requestId,
        narrativeStartStoryPlotStageAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
    requestSchema: narrativeStartStoryPlotStageAgentRunRequestSchema,
    responseSchema: narrativeStartStoryPlotStageAgentRunResponseSchema,
  });
  registerStoryPlotStageAgentHandler({
    channel: NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetStoryPlotStageAgentWorkspaceRequest(
        requestId,
        narrativeGetStoryPlotStageAgentWorkspaceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION,
    requestSchema: narrativeGetStoryPlotStageAgentWorkspaceRequestSchema,
    responseSchema: narrativeGetStoryPlotStageAgentWorkspaceResponseSchema,
  });
  registerStoryPlotStageAgentHandler({
    channel: NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeCancelStoryPlotStageAgentRunRequest(
        requestId,
        narrativeCancelStoryPlotStageAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
    requestSchema: narrativeCancelStoryPlotStageAgentRunRequestSchema,
    responseSchema: narrativeCancelStoryPlotStageAgentRunResponseSchema,
  });
  registerStoryPlotStageAgentHandler({
    channel: NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeAdoptStoryPlotStageAgentCandidateRequest(
        requestId,
        narrativeAdoptStoryPlotStageAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
    requestSchema: narrativeAdoptStoryPlotStageAgentCandidateRequestSchema,
    responseSchema: narrativeAdoptStoryPlotStageAgentCandidateResponseSchema,
  });
  registerStoryPlotStageAgentHandler({
    channel: NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRejectStoryPlotStageAgentCandidateRequest(
        requestId,
        narrativeRejectStoryPlotStageAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
    requestSchema: narrativeRejectStoryPlotStageAgentCandidateRequestSchema,
    responseSchema: narrativeRejectStoryPlotStageAgentCandidateResponseSchema,
  });
  registerScreenplayAgentHandler({
    channel: NARRATIVE_START_SCREENPLAY_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeStartScreenplayAgentRunRequest(
        requestId,
        narrativeStartScreenplayAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION,
    requestSchema: narrativeStartScreenplayAgentRunRequestSchema,
    responseSchema: narrativeStartScreenplayAgentRunResponseSchema,
  });
  registerScreenplayAgentHandler({
    channel: NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetScreenplayAgentWorkspaceRequest(
        requestId,
        narrativeGetScreenplayAgentWorkspaceRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION,
    requestSchema: narrativeGetScreenplayAgentWorkspaceRequestSchema,
    responseSchema: narrativeGetScreenplayAgentWorkspaceResponseSchema,
  });
  registerScreenplayAgentHandler({
    channel: NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeCancelScreenplayAgentRunRequest(
        requestId,
        narrativeCancelScreenplayAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION,
    requestSchema: narrativeCancelScreenplayAgentRunRequestSchema,
    responseSchema: narrativeCancelScreenplayAgentRunResponseSchema,
  });
  registerScreenplayAgentHandler({
    channel: NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeAdoptScreenplayAgentCandidateRequest(
        requestId,
        narrativeAdoptScreenplayAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
    requestSchema: narrativeAdoptScreenplayAgentCandidateRequestSchema,
    responseSchema: narrativeAdoptScreenplayAgentCandidateResponseSchema,
  });
  registerScreenplayAgentHandler({
    channel: NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRejectScreenplayAgentCandidateRequest(
        requestId,
        narrativeRejectScreenplayAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION,
    requestSchema: narrativeRejectScreenplayAgentCandidateRequestSchema,
    responseSchema: narrativeRejectScreenplayAgentCandidateResponseSchema,
  });
  registerScreenplayAgentHandler({
    channel: NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeStartScreenplayGenerationBatchRequest(
        requestId,
        narrativeStartScreenplayGenerationBatchRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_OPERATION,
    requestSchema: narrativeStartScreenplayGenerationBatchRequestSchema,
    responseSchema: narrativeStartScreenplayGenerationBatchResponseSchema,
  });
  registerScreenplayAgentHandler({
    channel: NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeCancelScreenplayGenerationBatchRequest(
        requestId,
        narrativeCancelScreenplayGenerationBatchRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_OPERATION,
    requestSchema: narrativeCancelScreenplayGenerationBatchRequestSchema,
    responseSchema: narrativeCancelScreenplayGenerationBatchResponseSchema,
  });
  registerScreenplayAgentHandler({
    channel: NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRetryScreenplayGenerationEntryRequest(
        requestId,
        narrativeRetryScreenplayGenerationEntryRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_OPERATION,
    requestSchema: narrativeRetryScreenplayGenerationEntryRequestSchema,
    responseSchema: narrativeRetryScreenplayGenerationEntryResponseSchema,
  });
  registerStoryFinalizationHandler({
    channel: NARRATIVE_RUN_STORY_VALIDATION_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRunStoryValidationRequest(
        requestId,
        narrativeRunStoryValidationRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_RUN_STORY_VALIDATION_OPERATION,
    requestSchema: narrativeRunStoryValidationRequestSchema,
    responseSchema: narrativeRunStoryValidationResponseSchema,
  });
  registerStoryFinalizationHandler({
    channel: NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetStoryFinalizationWorkspaceRequest(
        requestId,
        narrativeGetStoryFinalizationWorkspaceRequestSchema.shape.payload.parse(payload).projectId,
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION,
    requestSchema: narrativeGetStoryFinalizationWorkspaceRequestSchema,
    responseSchema: narrativeGetStoryFinalizationWorkspaceResponseSchema,
  });
  registerStoryFinalizationHandler({
    channel: NARRATIVE_CREATE_SCRIPT_HANDOFF_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeCreateScriptHandoffRequest(
        requestId,
        narrativeCreateScriptHandoffRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION,
    requestSchema: narrativeCreateScriptHandoffRequestSchema,
    responseSchema: narrativeCreateScriptHandoffResponseSchema,
  });
  ipcMain.handle(
    NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL,
    async (_event, payload: unknown): Promise<NarrativeGetAutonomousStoryCreationResponse> => {
      const requestId = randomUUID();
      const parsedPayload =
        narrativeGetAutonomousStoryCreationRequestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createNarrativeGetAutonomousStoryCreationErrorResponse(
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await kernelClient.request(
          createNarrativeGetAutonomousStoryCreationRequest(requestId, parsedPayload.data),
        );
        return narrativeGetAutonomousStoryCreationResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(
          logger,
          NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_OPERATION,
          protocolError,
          requestId,
        );
        return createNarrativeGetAutonomousStoryCreationErrorResponse(requestId, protocolError);
      }
    },
  );
  ipcMain.handle(
    PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL,
    async (_event, payload: unknown): Promise<ProductionStartAutonomousSceneCreationResponse> => {
      const requestId = randomUUID();
      const parsedPayload =
        productionStartAutonomousSceneCreationRequestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createProductionStartAutonomousSceneCreationErrorResponse(
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await kernelClient.request(
          createProductionStartAutonomousSceneCreationRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return productionStartAutonomousSceneCreationResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(
          logger,
          PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_OPERATION,
          protocolError,
          requestId,
        );
        return createProductionStartAutonomousSceneCreationErrorResponse(requestId, protocolError);
      }
    },
  );
  ipcMain.handle(
    PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL,
    async (_event, payload: unknown): Promise<ProductionGetAutonomousSceneCreationResponse> => {
      const requestId = randomUUID();
      const parsedPayload =
        productionGetAutonomousSceneCreationRequestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createProductionGetAutonomousSceneCreationErrorResponse(
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await kernelClient.request(
          createProductionGetAutonomousSceneCreationRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return productionGetAutonomousSceneCreationResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(
          logger,
          PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
          protocolError,
          requestId,
        );
        return createProductionGetAutonomousSceneCreationErrorResponse(requestId, protocolError);
      }
    },
  );
  ipcMain.handle(
    PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL,
    async (_event, payload: unknown): Promise<ProductionCancelAutonomousSceneCreationResponse> => {
      const requestId = randomUUID();
      const parsedPayload =
        productionCancelAutonomousSceneCreationRequestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createProductionCancelAutonomousSceneCreationErrorResponse(
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await kernelClient.request(
          createProductionCancelAutonomousSceneCreationRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return productionCancelAutonomousSceneCreationResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(
          logger,
          PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_OPERATION,
          protocolError,
          requestId,
        );
        return createProductionCancelAutonomousSceneCreationErrorResponse(requestId, protocolError);
      }
    },
  );
  registerStoryWorkflowHandler({
    channel: NARRATIVE_GET_STORY_WORKFLOW_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetStoryWorkflowRequest(
        requestId,
        narrativeGetStoryWorkflowRequestSchema.shape.payload.parse(payload).projectId,
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
    requestSchema: narrativeGetStoryWorkflowRequestSchema,
    responseSchema: narrativeGetStoryWorkflowResponseSchema,
  });
  registerStoryWorkflowHandler({
    channel: NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeActivateStoryWorkflowStageRequest(
        requestId,
        narrativeActivateStoryWorkflowStageRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
    requestSchema: narrativeActivateStoryWorkflowStageRequestSchema,
    responseSchema: narrativeActivateStoryWorkflowStageResponseSchema,
  });
  registerStoryWorkflowHandler({
    channel: NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeCompleteStoryWorkflowStageRequest(
        requestId,
        narrativeCompleteStoryWorkflowStageRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
    requestSchema: narrativeCompleteStoryWorkflowStageRequestSchema,
    responseSchema: narrativeCompleteStoryWorkflowStageResponseSchema,
  });
  registerStoryAgentHandler({
    channel: NARRATIVE_GET_STORY_AGENT_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetStoryAgentWorkspaceRequest(
        requestId,
        narrativeGetStoryAgentWorkspaceRequestSchema.shape.payload.parse(payload).projectId,
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION,
    requestSchema: narrativeGetStoryAgentWorkspaceRequestSchema,
    responseSchema: narrativeGetStoryAgentWorkspaceResponseSchema,
  });
  registerStoryAgentHandler({
    channel: NARRATIVE_CANCEL_STORY_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeCancelStoryAgentRunRequest(
        requestId,
        narrativeCancelStoryAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION,
    requestSchema: narrativeCancelStoryAgentRunRequestSchema,
    responseSchema: narrativeCancelStoryAgentRunResponseSchema,
  });
  registerStoryAgentHandler({
    channel: NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeAdoptStoryAgentCandidateRequest(
        requestId,
        narrativeAdoptStoryAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION,
    requestSchema: narrativeAdoptStoryAgentCandidateRequestSchema,
    responseSchema: narrativeAdoptStoryAgentCandidateResponseSchema,
  });
  registerStoryAgentHandler({
    channel: NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRejectStoryAgentCandidateRequest(
        requestId,
        narrativeRejectStoryAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION,
    requestSchema: narrativeRejectStoryAgentCandidateRequestSchema,
    responseSchema: narrativeRejectStoryAgentCandidateResponseSchema,
  });
  registerCreativeBriefAgentHandler({
    channel: NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeStartCreativeBriefAgentRunRequest(
        requestId,
        narrativeStartCreativeBriefAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION,
    requestSchema: narrativeStartCreativeBriefAgentRunRequestSchema,
    responseSchema: narrativeStartCreativeBriefAgentRunResponseSchema,
  });
  registerCreativeBriefAgentHandler({
    channel: NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeGetCreativeBriefAgentWorkspaceRequest(
        requestId,
        narrativeGetCreativeBriefAgentWorkspaceRequestSchema.shape.payload.parse(payload).projectId,
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION,
    requestSchema: narrativeGetCreativeBriefAgentWorkspaceRequestSchema,
    responseSchema: narrativeGetCreativeBriefAgentWorkspaceResponseSchema,
  });
  registerCreativeBriefAgentHandler({
    channel: NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeCancelCreativeBriefAgentRunRequest(
        requestId,
        narrativeCancelCreativeBriefAgentRunRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION,
    requestSchema: narrativeCancelCreativeBriefAgentRunRequestSchema,
    responseSchema: narrativeCancelCreativeBriefAgentRunResponseSchema,
  });
  registerCreativeBriefAgentHandler({
    channel: NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeAdoptCreativeBriefAgentCandidateRequest(
        requestId,
        narrativeAdoptCreativeBriefAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
    requestSchema: narrativeAdoptCreativeBriefAgentCandidateRequestSchema,
    responseSchema: narrativeAdoptCreativeBriefAgentCandidateResponseSchema,
  });
  registerCreativeBriefAgentHandler({
    channel: NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL,
    createRequest: (requestId, payload) =>
      createNarrativeRejectCreativeBriefAgentCandidateRequest(
        requestId,
        narrativeRejectCreativeBriefAgentCandidateRequestSchema.shape.payload.parse(payload),
      ),
    kernelClient,
    logger,
    operation: NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
    requestSchema: narrativeRejectCreativeBriefAgentCandidateRequestSchema,
    responseSchema: narrativeRejectCreativeBriefAgentCandidateResponseSchema,
  });
  ipcMain.handle(
    CREATIVE_CLASSIFICATION_GET_SNAPSHOT_CHANNEL,
    async (_event, payload: unknown): Promise<CreativeClassificationResponse> => {
      const requestId = randomUUID();
      const parsedPayload =
        creativeClassificationGetSnapshotRequestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createCreativeClassificationErrorResponse(
          CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await kernelClient.request(
          createCreativeClassificationGetSnapshotRequest(requestId, parsedPayload.data.projectId),
        );
        return creativeClassificationGetSnapshotResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(
          logger,
          CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION,
          protocolError,
          requestId,
        );
        return createCreativeClassificationErrorResponse(
          CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION,
          requestId,
          protocolError,
        );
      }
    },
  );
  ipcMain.handle(
    NARRATIVE_SET_CLASSIFICATION_CHANNEL,
    async (_event, payload: unknown): Promise<CreativeClassificationResponse> => {
      const requestId = randomUUID();
      const parsedPayload =
        narrativeSetClassificationRequestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createCreativeClassificationErrorResponse(
          NARRATIVE_SET_CLASSIFICATION_OPERATION,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await kernelClient.request(
          createNarrativeSetClassificationRequest(requestId, parsedPayload.data),
        );
        return narrativeSetClassificationResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, NARRATIVE_SET_CLASSIFICATION_OPERATION, protocolError, requestId);
        return createCreativeClassificationErrorResponse(
          NARRATIVE_SET_CLASSIFICATION_OPERATION,
          requestId,
          protocolError,
        );
      }
    },
  );
  registerArtifactMutationHandler({
    channel: ARTIFACT_RESTORE_CHANNEL,
    createError: createArtifactRestoreErrorResponse,
    createRequest: createArtifactRestoreRequest,
    kernelClient,
    logger,
    operation: ARTIFACT_RESTORE_OPERATION,
    requestSchema: artifactRestoreRequestSchema,
    responseSchema: artifactRestoreResponseSchema,
  });

  return () => {
    disposeAiProviderIpc?.();
    fileGrants.clear();
    ipcMain.removeHandler(ARTIFACT_IMPORT_CHANNEL);
    ipcMain.removeHandler(ARTIFACT_LIST_CHANNEL);
    ipcMain.removeHandler(ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL);
    ipcMain.removeHandler(ARTIFACT_RESTORE_CHANNEL);
    ipcMain.removeHandler(ARTIFACT_SELECT_FILE_CHANNEL);
    ipcMain.removeHandler(ARTIFACT_TRASH_CHANNEL);
    ipcMain.removeHandler(CREATIVE_CLASSIFICATION_GET_SNAPSHOT_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_ASSERT_STORY_FACT_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_CREATE_STORY_ENTITY_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_CREATE_PROPOSITION_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_END_STORY_ASSERTION_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_AUDIENCE_DISCLOSURE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_CHARACTER_KNOWLEDGE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_ONTOLOGY_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_OVERVIEW_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_WORLD_STATE_CHANNEL);
    ipcMain.removeHandler(STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL);
    ipcMain.removeHandler(STORY_KNOWLEDGE_GET_SNAPSHOT_CHANNEL);
    ipcMain.removeHandler(STORY_KNOWLEDGE_INITIALIZE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_INITIALIZE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_ANALYZE_PLOT_PLAN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_PLOT_PLAN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_PUBLISH_PLOT_PLAN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_SCRIPT_RELEASES_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_DIALOGUE_FLOW_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_STRUCTURED_SCRIPT_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_PUBLISH_SCRIPT_RELEASE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_REVOKE_SCRIPT_RELEASE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_SAVE_STRUCTURED_SCRIPT_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_REGISTER_SOURCE_DOCUMENT_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_REGISTER_TARGET_REALIZATION_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_RECORD_STORY_EVENT_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_SET_CLASSIFICATION_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_START_STORY_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_STORY_AGENT_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_CANCEL_STORY_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_STORY_WORKFLOW_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_START_STORY_STAGE_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_START_SCREENPLAY_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_RUN_STORY_VALIDATION_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(NARRATIVE_CREATE_SCRIPT_HANDOFF_CHANNEL);
    ipcMain.removeHandler(PROJECT_CREATE_CHANNEL);
    ipcMain.removeHandler(PROJECT_GET_DELIVERY_BRIEFS_CHANNEL);
    ipcMain.removeHandler(PROJECT_LIST_CHANNEL);
    ipcMain.removeHandler(PROJECT_OPEN_CHANNEL);
    ipcMain.removeHandler(PROJECT_PUBLISH_DELIVERY_BRIEF_CHANNEL);
    ipcMain.removeHandler(PROJECT_REVOKE_DELIVERY_BRIEF_CHANNEL);
    ipcMain.removeHandler(LIBRARY_EVALUATE_DIRECTING_RULES_CHANNEL);
    ipcMain.removeHandler(LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_CHANNEL);
    ipcMain.removeHandler(PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL);
    ipcMain.removeHandler(PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_CHANNEL);
    ipcMain.removeHandler(PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_VISUAL_CLASSIFICATION_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_VISUAL_BIBLE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_PUBLISH_VISUAL_BIBLE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_REVOKE_VISUAL_BIBLE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_SAVE_VISUAL_BIBLE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CREATE_DIRECTING_PROFILE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CREATE_STAGING_PLAN_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CREATE_COVERAGE_PLAN_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CREATE_SHOT_PLAN_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CREATE_SHOT_SEQUENCE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_REORDER_SHOT_SEQUENCE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_SPLIT_SHOT_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_MERGE_SHOTS_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_SHOT_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CREATE_STORYBOARD_DRAFT_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_SAVE_STORYBOARD_DRAFT_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_SUBMIT_STORYBOARD_DRAFT_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_EVALUATE_STORYBOARD_CONTINUITY_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_RECORD_CONTINUITY_DEVIATION_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_CREATE_ANIMATIC_TIMELINE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_PUBLISH_STORYBOARD_RELEASE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_REVOKE_STORYBOARD_RELEASE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL);
    ipcMain.removeHandler(SYSTEM_GET_HEALTH_CHANNEL);
  };
}

function registerDirectingPlansHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation: DirectingPlansOperation;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): DirectingPlansResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<DirectingPlansResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createDirectingPlansErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, payload),
        );
        return options.responseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createDirectingPlansErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerSceneDirectingAgentHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_OPERATION
    | typeof PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION
    | typeof PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_OPERATION
    | typeof PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_OPERATION
    | typeof PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION
    | typeof PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_OPERATION;
  readonly requestSchema:
    | typeof productionStartSceneDirectingAgentRunRequestSchema
    | typeof productionGetSceneDirectingAgentWorkspaceRequestSchema
    | typeof productionListSceneDirectingAgentWorkspacesRequestSchema
    | typeof productionCancelSceneDirectingAgentRunRequestSchema
    | typeof productionAdoptSceneDirectingAgentCandidateRequestSchema
    | typeof productionRejectSceneDirectingAgentCandidateRequestSchema;
  readonly responseSchema:
    | typeof productionStartSceneDirectingAgentRunResponseSchema
    | typeof productionGetSceneDirectingAgentWorkspaceResponseSchema
    | typeof productionListSceneDirectingAgentWorkspacesResponseSchema
    | typeof productionCancelSceneDirectingAgentRunResponseSchema
    | typeof productionAdoptSceneDirectingAgentCandidateResponseSchema
    | typeof productionRejectSceneDirectingAgentCandidateResponseSchema;
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<SceneDirectingAgentResponse> => {
      const requestId = randomUUID();
      const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createSceneDirectingAgentErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return options.responseSchema.parse(response) as SceneDirectingAgentResponse;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createSceneDirectingAgentErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerSceneShotAgentHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof PRODUCTION_START_SCENE_SHOT_AGENT_RUN_OPERATION
    | typeof PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_OPERATION
    | typeof PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_OPERATION
    | typeof PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_OPERATION
    | typeof PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION
    | typeof PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_OPERATION;
  readonly requestSchema:
    | typeof productionStartSceneShotAgentRunRequestSchema
    | typeof productionGetSceneShotAgentWorkspaceRequestSchema
    | typeof productionListSceneShotAgentWorkspacesRequestSchema
    | typeof productionCancelSceneShotAgentRunRequestSchema
    | typeof productionAdoptSceneShotAgentCandidateRequestSchema
    | typeof productionRejectSceneShotAgentCandidateRequestSchema;
  readonly responseSchema:
    | typeof productionStartSceneShotAgentRunResponseSchema
    | typeof productionGetSceneShotAgentWorkspaceResponseSchema
    | typeof productionListSceneShotAgentWorkspacesResponseSchema
    | typeof productionCancelSceneShotAgentRunResponseSchema
    | typeof productionAdoptSceneShotAgentCandidateResponseSchema
    | typeof productionRejectSceneShotAgentCandidateResponseSchema;
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<SceneShotAgentResponse> => {
      const requestId = randomUUID();
      const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createSceneShotAgentErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return options.responseSchema.parse(response) as SceneShotAgentResponse;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createSceneShotAgentErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerStoryboardPanelAgentHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_OPERATION
    | typeof PRODUCTION_GET_STORYBOARD_PANEL_AGENT_WORKSPACE_OPERATION
    | typeof PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_OPERATION
    | typeof PRODUCTION_CANCEL_STORYBOARD_PANEL_AGENT_RUN_OPERATION
    | typeof PRODUCTION_ADOPT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION
    | typeof PRODUCTION_REJECT_STORYBOARD_PANEL_AGENT_CANDIDATE_OPERATION;
  readonly requestSchema:
    | typeof productionStartStoryboardPanelAgentRunRequestSchema
    | typeof productionGetStoryboardPanelAgentWorkspaceRequestSchema
    | typeof productionListStoryboardPanelAgentWorkspacesRequestSchema
    | typeof productionCancelStoryboardPanelAgentRunRequestSchema
    | typeof productionAdoptStoryboardPanelAgentCandidateRequestSchema
    | typeof productionRejectStoryboardPanelAgentCandidateRequestSchema;
  readonly responseSchema:
    | typeof productionStartStoryboardPanelAgentRunResponseSchema
    | typeof productionGetStoryboardPanelAgentWorkspaceResponseSchema
    | typeof productionListStoryboardPanelAgentWorkspacesResponseSchema
    | typeof productionCancelStoryboardPanelAgentRunResponseSchema
    | typeof productionAdoptStoryboardPanelAgentCandidateResponseSchema
    | typeof productionRejectStoryboardPanelAgentCandidateResponseSchema;
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<StoryboardPanelAgentResponse> => {
      const requestId = randomUUID();
      const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createStoryboardPanelAgentErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return options.responseSchema.parse(response) as StoryboardPanelAgentResponse;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createStoryboardPanelAgentErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerShotContractsHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation: ShotContractsOperation;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): ShotContractsResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<ShotContractsResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createShotContractsErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        return options.responseSchema.parse(
          await options.kernelClient.request(options.createRequest(requestId, payload)),
        );
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createShotContractsErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerStoryboardPanelsHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation: StoryboardPanelsOperation;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): StoryboardPanelsResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<StoryboardPanelsResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createStoryboardPanelsErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        return options.responseSchema.parse(
          await options.kernelClient.request(options.createRequest(requestId, payload)),
        );
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createStoryboardPanelsErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerStoryboardReleaseHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation: StoryboardReleaseOperation;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): StoryboardReleaseResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<StoryboardReleaseResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createStoryboardReleaseErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        return options.responseSchema.parse(
          await options.kernelClient.request(options.createRequest(requestId, payload)),
        );
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createStoryboardReleaseErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerSceneMediaHandoffHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation: SceneMediaHandoffOperation;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): SceneMediaHandoffResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<SceneMediaHandoffResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createSceneMediaHandoffErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        return options.responseSchema.parse(
          await options.kernelClient.request(options.createRequest(requestId, payload)),
        );
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createSceneMediaHandoffErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerScenePanelImageGenerationHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation: ScenePanelImageGenerationOperation;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): ScenePanelImageGenerationResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<ScenePanelImageGenerationResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createScenePanelImageGenerationErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        return options.responseSchema.parse(
          await options.kernelClient.request(options.createRequest(requestId, payload), {
            timeoutMilliseconds: 30_000,
          }),
        );
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createScenePanelImageGenerationErrorResponse(
          options.operation,
          requestId,
          protocolError,
        );
      }
    },
  );
}

function registerDirectingKnowledgeHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation: DirectingKnowledgeOperation;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): DirectingKnowledgeResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<DirectingKnowledgeResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createDirectingKnowledgeErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, payload),
        );
        return options.responseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createDirectingKnowledgeErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerVisualBibleHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof PRODUCTION_GET_VISUAL_BIBLE_OPERATION
    | typeof PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION
    | typeof PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION
    | typeof PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): VisualBibleResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<VisualBibleResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createVisualBibleErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, payload),
        );
        return options.responseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createVisualBibleErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerVisualClassificationHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof PRODUCTION_GET_VISUAL_CLASSIFICATION_OPERATION
    | typeof PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): VisualClassificationResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<VisualClassificationResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createVisualClassificationErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, payload),
        );
        return options.responseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createVisualClassificationErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerReleaseHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION
    | typeof PROJECT_GET_DELIVERY_BRIEFS_OPERATION
    | typeof PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION
    | typeof NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION
    | typeof NARRATIVE_GET_SCRIPT_RELEASES_OPERATION
    | typeof NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION
    | typeof NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): ReleaseResponse };
}): void {
  ipcMain.handle(options.channel, async (_event, payload: unknown): Promise<ReleaseResponse> => {
    const requestId = randomUUID();
    if (!options.payloadSchema.safeParse(payload).success) {
      return createReleaseErrorResponse(options.operation, requestId, validationError(requestId));
    }
    try {
      const response = await options.kernelClient.request(
        options.createRequest(requestId, payload),
      );
      return options.responseSchema.parse(response);
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logKernelFailure(options.logger, options.operation, protocolError, requestId);
      return createReleaseErrorResponse(options.operation, requestId, protocolError);
    }
  });
}

function registerNarrativeStructuredScriptHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION
    | typeof NARRATIVE_GET_DIALOGUE_FLOW_OPERATION
    | typeof NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION
    | typeof NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): NarrativeStructuredScriptResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<NarrativeStructuredScriptResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createNarrativeStructuredScriptErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, payload),
        );
        return options.responseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createNarrativeStructuredScriptErrorResponse(
          options.operation,
          requestId,
          protocolError,
        );
      }
    },
  );
}

function registerNarrativePlotHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION
    | typeof NARRATIVE_GET_PLOT_PLAN_OPERATION
    | typeof NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): NarrativePlotResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<NarrativePlotResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createNarrativePlotErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, payload),
        );
        return options.responseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createNarrativePlotErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerNarrativeCognitionHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_CREATE_PROPOSITION_OPERATION
    | typeof NARRATIVE_GET_AUDIENCE_DISCLOSURE_OPERATION
    | typeof NARRATIVE_GET_CHARACTER_KNOWLEDGE_OPERATION
    | typeof NARRATIVE_SET_AUDIENCE_DISCLOSURE_STATE_OPERATION
    | typeof NARRATIVE_SET_CHARACTER_EPISTEMIC_STATE_OPERATION;
  readonly payloadSchema: { safeParse(payload: unknown): { readonly success: boolean } };
  readonly responseSchema: { parse(response: unknown): NarrativeCognitionResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<NarrativeCognitionResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createNarrativeCognitionErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, payload),
        );
        return options.responseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createNarrativeCognitionErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerNarrativeGraphHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_ASSERT_STORY_FACT_OPERATION
    | typeof NARRATIVE_CREATE_STORY_ENTITY_OPERATION
    | typeof NARRATIVE_END_STORY_ASSERTION_OPERATION
    | typeof NARRATIVE_GET_WORLD_STATE_OPERATION
    | typeof NARRATIVE_RECORD_STORY_EVENT_OPERATION;
  readonly payloadSchema: {
    safeParse(payload: unknown): { readonly success: boolean };
  };
  readonly responseSchema: { parse(response: unknown): NarrativeGraphResponse };
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<NarrativeGraphResponse> => {
      const requestId = randomUUID();
      if (!options.payloadSchema.safeParse(payload).success) {
        return createNarrativeGraphErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, payload),
        );
        return options.responseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createNarrativeGraphErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerStoryKnowledgeHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation: StoryKnowledgeOperation;
  readonly requestSchema:
    | typeof storyKnowledgeInitializeRequestSchema
    | typeof storyKnowledgeCommitChangeSetRequestSchema
    | typeof storyKnowledgeGetSnapshotRequestSchema;
  readonly responseSchema:
    | typeof storyKnowledgeInitializeResponseSchema
    | typeof storyKnowledgeCommitChangeSetResponseSchema
    | typeof storyKnowledgeGetSnapshotResponseSchema;
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<StoryKnowledgeResponse> => {
      const requestId = randomUUID();
      const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createStoryKnowledgeErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, parsedPayload.data),
        );
        return options.responseSchema.parse(response) as StoryKnowledgeResponse;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createStoryKnowledgeErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerNarrativeHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_GET_OVERVIEW_OPERATION
    | typeof NARRATIVE_INITIALIZE_OPERATION
    | typeof NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION
    | typeof NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION;
  readonly requestSchema:
    | typeof narrativeGetOverviewRequestSchema
    | typeof narrativeInitializeRequestSchema
    | typeof narrativeRegisterSourceDocumentRequestSchema
    | typeof narrativeRegisterTargetRealizationRequestSchema;
  readonly responseSchema:
    | typeof narrativeGetOverviewResponseSchema
    | typeof narrativeInitializeResponseSchema
    | typeof narrativeRegisterSourceDocumentResponseSchema
    | typeof narrativeRegisterTargetRealizationResponseSchema;
}): void {
  ipcMain.handle(options.channel, async (_event, payload: unknown): Promise<NarrativeResponse> => {
    const requestId = randomUUID();
    const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
    if (!parsedPayload.success) {
      return createNarrativeErrorResponse(options.operation, requestId, validationError(requestId));
    }
    try {
      const response = await options.kernelClient.request(
        options.createRequest(requestId, parsedPayload.data),
      );
      return options.responseSchema.parse(response) as NarrativeResponse;
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logKernelFailure(options.logger, options.operation, protocolError, requestId);
      return createNarrativeErrorResponse(options.operation, requestId, protocolError);
    }
  });
}

function registerStoryAgentHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_START_STORY_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION;
  readonly requestSchema:
    | typeof narrativeStartStoryAgentRunRequestSchema
    | typeof narrativeGetStoryAgentWorkspaceRequestSchema
    | typeof narrativeCancelStoryAgentRunRequestSchema
    | typeof narrativeAdoptStoryAgentCandidateRequestSchema
    | typeof narrativeRejectStoryAgentCandidateRequestSchema;
  readonly responseSchema:
    | typeof narrativeStartStoryAgentRunResponseSchema
    | typeof narrativeGetStoryAgentWorkspaceResponseSchema
    | typeof narrativeCancelStoryAgentRunResponseSchema
    | typeof narrativeAdoptStoryAgentCandidateResponseSchema
    | typeof narrativeRejectStoryAgentCandidateResponseSchema;
}): void {
  ipcMain.handle(options.channel, async (_event, payload: unknown): Promise<StoryAgentResponse> => {
    const requestId = randomUUID();
    const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
    if (!parsedPayload.success) {
      return createStoryAgentErrorResponse(
        options.operation,
        requestId,
        validationError(requestId),
      );
    }
    try {
      const response = await options.kernelClient.request(
        options.createRequest(requestId, parsedPayload.data),
        { timeoutMilliseconds: 15_000 },
      );
      return options.responseSchema.parse(response) as StoryAgentResponse;
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logKernelFailure(options.logger, options.operation, protocolError, requestId);
      return createStoryAgentErrorResponse(options.operation, requestId, protocolError);
    }
  });
}

function registerCreativeBriefAgentHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION;
  readonly requestSchema:
    | typeof narrativeStartCreativeBriefAgentRunRequestSchema
    | typeof narrativeGetCreativeBriefAgentWorkspaceRequestSchema
    | typeof narrativeCancelCreativeBriefAgentRunRequestSchema
    | typeof narrativeAdoptCreativeBriefAgentCandidateRequestSchema
    | typeof narrativeRejectCreativeBriefAgentCandidateRequestSchema;
  readonly responseSchema:
    | typeof narrativeStartCreativeBriefAgentRunResponseSchema
    | typeof narrativeGetCreativeBriefAgentWorkspaceResponseSchema
    | typeof narrativeCancelCreativeBriefAgentRunResponseSchema
    | typeof narrativeAdoptCreativeBriefAgentCandidateResponseSchema
    | typeof narrativeRejectCreativeBriefAgentCandidateResponseSchema;
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<CreativeBriefAgentResponse> => {
      const requestId = randomUUID();
      const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createCreativeBriefAgentErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 15_000 },
        );
        return options.responseSchema.parse(response) as CreativeBriefAgentResponse;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createCreativeBriefAgentErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerStoryStageAgentHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION;
  readonly requestSchema:
    | typeof narrativeStartStoryStageAgentRunRequestSchema
    | typeof narrativeGetStoryStageAgentWorkspaceRequestSchema
    | typeof narrativeCancelStoryStageAgentRunRequestSchema
    | typeof narrativeAdoptStoryStageAgentCandidateRequestSchema
    | typeof narrativeRejectStoryStageAgentCandidateRequestSchema;
  readonly responseSchema:
    | typeof narrativeStartStoryStageAgentRunResponseSchema
    | typeof narrativeGetStoryStageAgentWorkspaceResponseSchema
    | typeof narrativeCancelStoryStageAgentRunResponseSchema
    | typeof narrativeAdoptStoryStageAgentCandidateResponseSchema
    | typeof narrativeRejectStoryStageAgentCandidateResponseSchema;
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<StoryStageAgentResponse> => {
      const requestId = randomUUID();
      const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createStoryStageAgentErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return options.responseSchema.parse(response) as StoryStageAgentResponse;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createStoryStageAgentErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerStoryPlotStageAgentHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION;
  readonly requestSchema:
    | typeof narrativeStartStoryPlotStageAgentRunRequestSchema
    | typeof narrativeGetStoryPlotStageAgentWorkspaceRequestSchema
    | typeof narrativeCancelStoryPlotStageAgentRunRequestSchema
    | typeof narrativeAdoptStoryPlotStageAgentCandidateRequestSchema
    | typeof narrativeRejectStoryPlotStageAgentCandidateRequestSchema;
  readonly responseSchema:
    | typeof narrativeStartStoryPlotStageAgentRunResponseSchema
    | typeof narrativeGetStoryPlotStageAgentWorkspaceResponseSchema
    | typeof narrativeCancelStoryPlotStageAgentRunResponseSchema
    | typeof narrativeAdoptStoryPlotStageAgentCandidateResponseSchema
    | typeof narrativeRejectStoryPlotStageAgentCandidateResponseSchema;
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<StoryPlotStageAgentResponse> => {
      const requestId = randomUUID();
      const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createStoryPlotStageAgentErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return options.responseSchema.parse(response) as StoryPlotStageAgentResponse;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createStoryPlotStageAgentErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerScreenplayAgentHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_START_SCREENPLAY_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_SCREENPLAY_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_SCREENPLAY_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_SCREENPLAY_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_SCREENPLAY_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_START_SCREENPLAY_GENERATION_BATCH_OPERATION
    | typeof NARRATIVE_CANCEL_SCREENPLAY_GENERATION_BATCH_OPERATION
    | typeof NARRATIVE_RETRY_SCREENPLAY_GENERATION_ENTRY_OPERATION;
  readonly requestSchema:
    | typeof narrativeStartScreenplayAgentRunRequestSchema
    | typeof narrativeGetScreenplayAgentWorkspaceRequestSchema
    | typeof narrativeCancelScreenplayAgentRunRequestSchema
    | typeof narrativeAdoptScreenplayAgentCandidateRequestSchema
    | typeof narrativeRejectScreenplayAgentCandidateRequestSchema
    | typeof narrativeStartScreenplayGenerationBatchRequestSchema
    | typeof narrativeCancelScreenplayGenerationBatchRequestSchema
    | typeof narrativeRetryScreenplayGenerationEntryRequestSchema;
  readonly responseSchema:
    | typeof narrativeStartScreenplayAgentRunResponseSchema
    | typeof narrativeGetScreenplayAgentWorkspaceResponseSchema
    | typeof narrativeCancelScreenplayAgentRunResponseSchema
    | typeof narrativeAdoptScreenplayAgentCandidateResponseSchema
    | typeof narrativeRejectScreenplayAgentCandidateResponseSchema
    | typeof narrativeStartScreenplayGenerationBatchResponseSchema
    | typeof narrativeCancelScreenplayGenerationBatchResponseSchema
    | typeof narrativeRetryScreenplayGenerationEntryResponseSchema;
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<ScreenplayAgentResponse> => {
      const requestId = randomUUID();
      const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createScreenplayAgentErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return options.responseSchema.parse(response) as ScreenplayAgentResponse;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createScreenplayAgentErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerStoryFinalizationHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_RUN_STORY_VALIDATION_OPERATION
    | typeof NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION
    | typeof NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION;
  readonly requestSchema:
    | typeof narrativeRunStoryValidationRequestSchema
    | typeof narrativeGetStoryFinalizationWorkspaceRequestSchema
    | typeof narrativeCreateScriptHandoffRequestSchema;
  readonly responseSchema:
    | typeof narrativeRunStoryValidationResponseSchema
    | typeof narrativeGetStoryFinalizationWorkspaceResponseSchema
    | typeof narrativeCreateScriptHandoffResponseSchema;
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<StoryFinalizationResponse> => {
      const requestId = randomUUID();
      const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createStoryFinalizationErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, parsedPayload.data),
          { timeoutMilliseconds: 30_000 },
        );
        return options.responseSchema.parse(response) as StoryFinalizationResponse;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createStoryFinalizationErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

function registerStoryWorkflowHandler(options: {
  readonly channel: string;
  readonly createRequest: (
    requestId: string,
    payload: unknown,
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation:
    | typeof NARRATIVE_GET_STORY_WORKFLOW_OPERATION
    | typeof NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION
    | typeof NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION;
  readonly requestSchema:
    | typeof narrativeGetStoryWorkflowRequestSchema
    | typeof narrativeActivateStoryWorkflowStageRequestSchema
    | typeof narrativeCompleteStoryWorkflowStageRequestSchema;
  readonly responseSchema:
    | typeof narrativeGetStoryWorkflowResponseSchema
    | typeof narrativeActivateStoryWorkflowStageResponseSchema
    | typeof narrativeCompleteStoryWorkflowStageResponseSchema;
}): void {
  ipcMain.handle(
    options.channel,
    async (_event, payload: unknown): Promise<StoryWorkflowResponse> => {
      const requestId = randomUUID();
      const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
      if (!parsedPayload.success) {
        return createStoryWorkflowErrorResponse(
          options.operation,
          requestId,
          validationError(requestId),
        );
      }
      try {
        const response = await options.kernelClient.request(
          options.createRequest(requestId, parsedPayload.data),
        );
        return options.responseSchema.parse(response) as StoryWorkflowResponse;
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(options.logger, options.operation, protocolError, requestId);
        return createStoryWorkflowErrorResponse(options.operation, requestId, protocolError);
      }
    },
  );
}

interface PrivateFileGrant {
  readonly byteSize: number;
  readonly displayName: string;
  readonly expiresAt: string;
  readonly grantId: string;
  readonly modifiedAtMilliseconds: number;
  readonly sourcePath: string;
  readonly webContentsId: number;
}

function pruneExpiredFileGrants(grants: Map<string, PrivateFileGrant>): void {
  const now = Date.now();
  for (const [grantId, grant] of grants) {
    if (Date.parse(grant.expiresAt) <= now) grants.delete(grantId);
  }
}

function registerArtifactMutationHandler(options: {
  readonly channel: string;
  readonly createError: (
    requestId: string,
    error: ProtocolError,
  ) => ArtifactRestoreResponse | ArtifactTrashResponse;
  readonly createRequest: (
    requestId: string,
    payload: {
      readonly artifactId: string;
      readonly idempotencyKey: string;
      readonly projectId: string;
    },
  ) => Parameters<KernelClient['request']>[0];
  readonly kernelClient: KernelClient;
  readonly logger: Logger;
  readonly operation: typeof ARTIFACT_RESTORE_OPERATION | typeof ARTIFACT_TRASH_OPERATION;
  readonly requestSchema: typeof artifactRestoreRequestSchema | typeof artifactTrashRequestSchema;
  readonly responseSchema:
    typeof artifactRestoreResponseSchema | typeof artifactTrashResponseSchema;
}): void {
  ipcMain.handle(options.channel, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsedPayload = options.requestSchema.shape.payload.safeParse(payload);
    if (!parsedPayload.success) return options.createError(requestId, validationError(requestId));

    try {
      const response = await options.kernelClient.request(
        options.createRequest(requestId, parsedPayload.data),
      );
      return options.responseSchema.parse(response);
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logKernelFailure(options.logger, options.operation, protocolError, requestId);
      return options.createError(requestId, protocolError);
    }
  });
}

function mapProtocolError(error: unknown, traceId: string): ProtocolError {
  if (error instanceof KernelClientError && error.code === 'KERNEL_TIMEOUT') {
    return {
      code: 'KERNEL_TIMEOUT',
      message: 'Production Kernel did not respond in time.',
      retryable: true,
      traceId,
    };
  }

  if (error instanceof KernelClientError) {
    return {
      code: 'KERNEL_UNAVAILABLE',
      message: 'Production Kernel is unavailable.',
      retryable: true,
      traceId,
    };
  }

  return {
    code: 'INTERNAL_ERROR',
    message: 'The desktop request failed.',
    retryable: false,
    traceId,
  };
}

function validationError(traceId: string): ProtocolError {
  return {
    code: 'VALIDATION_ERROR',
    message: 'The request is invalid.',
    retryable: false,
    traceId,
  };
}

function logKernelFailure(
  logger: Logger,
  operation: string,
  error: ProtocolError,
  requestId: string,
): void {
  logger.error('desktop.kernel-request-failed', {
    code: error.code,
    operation,
    requestId,
  });
}
