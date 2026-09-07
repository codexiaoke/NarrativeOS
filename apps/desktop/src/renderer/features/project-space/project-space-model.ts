import type {
  ScreenplayWorkspaceBridge,
  ProjectSettings,
  ProjectUpdateSettingsRequest,
  ProjectUpdateSettingsResult,
} from '@narrativeos/contracts';
import type {
  ProjectCreativeBriefVersion,
  ProjectSetCreativeBriefRequest,
  ProjectDetails,
} from '@narrativeos/contracts';
import type {
  CreativeDocumentNotification,
  ArtifactListState,
  ArtifactImagePreview,
  ArtifactMediaPreview,
  ArtifactRecord,
  ComfyUiWorkflowAnalysis,
  AutonomousProjectCreationRun,
  AutonomousSceneCreationRun,
  AutonomousStoryCreationRun,
  CharacterVisualCreativeDocument,
  CreativeBriefAgentWorkspace,
  EpisodeStorylineCreativeDocument,
  MainAgentCharacterDesignSnapshot,
  MediaGenerationAdoptCandidateRequest,
  MediaGenerationCancelJobRequest,
  MediaGenerationRetryJobRequest,
  MediaGenerationCreateJobRequest,
  MediaGenerationSavePresetRequest,
  MediaGenerationSavePromptTemplateRequest,
  MediaGenerationWorkspace,
  ExecutionAnalyzeComfyUiWorkflowRequest,
  ExecutionImportWorkflowCandidateRequest,
  ExecutionPublishWorkflowProfileRequest,
  ExecutionReviewWorkflowDependencyRequest,
  ExecutionValidateComfyUiWorkflowIpcPayload,
  FileGrant,
  NarrativeAdoptCreativeBriefAgentCandidateRequest,
  NarrativeAdoptScreenplayAgentCandidateRequest,
  NarrativeAdoptStoryAgentCandidateRequest,
  NarrativeAdoptStoryPlotStageAgentCandidateRequest,
  NarrativeAdoptStoryStageAgentCandidateRequest,
  NarrativeGetPlotPlanRequest,
  NarrativeGetStructuredScriptRequest,
  NarrativeGetWorldStateRequest,
  NarrativeOverview,
  NarrativeRejectCreativeBriefAgentCandidateRequest,
  NarrativeRejectScreenplayAgentCandidateRequest,
  NarrativeRejectStoryAgentCandidateRequest,
  NarrativeRejectStoryPlotStageAgentCandidateRequest,
  NarrativeRejectStoryStageAgentCandidateRequest,
  PlotPlanSnapshot,
  ProductionGetVisualBibleRequest,
  ProductionGetDirectingWorkspaceRequest,
  DirectingWorkspace,
  ProductionGetShotWorkspaceRequest,
  ProductionGetStoryboardReleaseWorkspaceRequest,
  ProductionGetStoryboardWorkspaceRequest,
  ProductionGetSceneMediaHandoffRequest,
  ProductionAdoptSceneDirectingAgentCandidateRequest,
  ProductionAdoptSceneShotAgentCandidateRequest,
  ProductionAdoptStoryboardPanelAgentCandidateRequest,
  ProductionCancelAutonomousSceneCreationRequest,
  ProductionGetAutonomousSceneCreationRequest,
  ProductionRejectSceneDirectingAgentCandidateRequest,
  ProductionRejectSceneShotAgentCandidateRequest,
  ProductionRejectStoryboardPanelAgentCandidateRequest,
  ProductionStartAutonomousSceneCreationRequest,
  ProductionStartScenePanelImageGenerationRequest,
  ProductionGetScenePanelImageGenerationRequest,
  ProductionRetryScenePanelImageGenerationRequest,
  ProductionCancelScenePanelImageGenerationRequest,
  ProjectSummary,
  ProjectCancelAutonomousCreationRequest,
  ProjectGetAutonomousCreationRequest,
  ProjectResumeAutonomousCreationRequest,
  ProjectStartAutonomousCreationRequest,
  SceneDirectingAgentAdoptionResult,
  SceneDirectingAgentProjectWorkspace,
  SceneShotAgentAdoptionResult,
  SceneShotAgentProjectWorkspace,
  SceneShotAgentWorkspace,
  SceneMediaGenerationWorkspace,
  ScenePanelImageGenerationRun,
  SeriesCreativeDocumentContext,
  ScreenplayAgentAdoptionResult,
  ScreenplayAgentWorkspace,
  ShotWorkspace,
  StoryPlotStageAgentAdoptionResult,
  StoryPlotStageAgentWorkspace,
  StoryboardReleaseWorkspace,
  StoryboardPanelAgentAdoptionResult,
  StoryboardPanelAgentProjectWorkspace,
  StoryboardPanelAgentWorkspace,
  StoryboardWorkspace,
  StoryCreativeDocument,
  StoryDevelopmentWorkflow,
  StoryAgentWorkspace,
  StoryStageAgentAdoptionResult,
  StoryStageAgentWorkspace,
  StoryAgentProvider,
  StoryKnowledgeGetSnapshotRequest,
  StoryKnowledgeProjectHead,
  StoryKnowledgeSnapshot,
  StructuredScriptCollection,
  TextModelSettings,
  VisualBibleWorkspace,
  WorkflowCatalog,
  WorkflowImportCandidate,
  WorkflowDependencyReview,
  WorkflowProfileVersion,
  WorkflowValidationReport,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

export type ProjectSpaceModuleId =
  'assets' | 'generation' | 'production' | 'script' | 'story' | 'storyboard';

export type ProjectSpaceTabId =
  | 'all-assets'
  | 'audio-assets'
  | 'board'
  | 'characters'
  | 'continuity'
  | 'documents'
  | 'episodes'
  | 'generation-tasks'
  | 'generation-workbench'
  | 'images'
  | 'media-library'
  | 'overview'
  | 'pending'
  | 'production-issues'
  | 'progress'
  | 'prompt-templates'
  | 'scenes'
  | 'script-quality'
  | 'script-versions'
  | 'shots'
  | 'storyline'
  | 'versions'
  | 'world';

export interface ProjectSpaceModuleDefinition {
  readonly description: string;
  readonly glyph: string;
  readonly id: ProjectSpaceModuleId;
  readonly label: string;
  readonly tabs: readonly ProjectSpaceTabDefinition[];
}

export interface ProjectSpaceTabDefinition {
  readonly id: ProjectSpaceTabId;
  readonly label: string;
}

export interface ProjectSpaceStoryboardSceneOption {
  readonly heading: string;
  readonly label: string;
  readonly scriptSceneId: string;
}

export interface ProjectSpaceMediaTargetRoleOption {
  readonly label: string;
  readonly negativePrompt: string | null;
  readonly positivePrompt: string | null;
  readonly value: string;
}

export interface ProjectSpaceMediaTargetOption {
  readonly id: string;
  readonly label: string;
  readonly roles: readonly ProjectSpaceMediaTargetRoleOption[];
  readonly targetType: MediaGenerationWorkspace['jobs'][number]['targetType'];
}

export const PROJECT_SPACE_MODULES: readonly ProjectSpaceModuleDefinition[] = [
  {
    description: '故事事实与结构',
    glyph: '故',
    id: 'story',
    label: '故事',
    tabs: [
      { id: 'overview', label: '总览' },
      { id: 'characters', label: '人物' },
      { id: 'world', label: '世界' },
      { id: 'storyline', label: '故事线' },
    ],
  },
  {
    description: '分集、场景、质量与版本',
    glyph: '剧',
    id: 'script',
    label: '剧本',
    tabs: [
      { id: 'episodes', label: '分集' },
      { id: 'scenes', label: '场景' },
      { id: 'script-quality', label: '质量' },
      { id: 'script-versions', label: '版本' },
    ],
  },
  {
    description: '镜头、面板与连续性',
    glyph: '镜',
    id: 'storyboard',
    label: '分镜',
    tabs: [
      { id: 'board', label: '分镜板' },
      { id: 'shots', label: '镜头' },
      { id: 'continuity', label: '连续性' },
    ],
  },
  {
    description: '生成准备与交付规格',
    glyph: '生',
    id: 'generation',
    label: '生成',
    tabs: [
      { id: 'generation-workbench', label: '工作台' },
      { id: 'media-library', label: '素材库' },
      { id: 'prompt-templates', label: '提示词模板' },
      { id: 'generation-tasks', label: '生成任务' },
    ],
  },
  {
    description: '项目导入内容',
    glyph: '素',
    id: 'assets',
    label: '素材',
    tabs: [
      { id: 'all-assets', label: '全部' },
      { id: 'images', label: '图片' },
      { id: 'audio-assets', label: '音频' },
      { id: 'documents', label: '文档' },
    ],
  },
  {
    description: '进度、确认与问题',
    glyph: '制',
    id: 'production',
    label: '制作',
    tabs: [
      { id: 'progress', label: '进度' },
      { id: 'pending', label: '待确认' },
      { id: 'production-issues', label: '问题' },
      { id: 'versions', label: '版本' },
    ],
  },
] as const;

export interface ProjectSpaceBridge {
  readonly screenplay?: ScreenplayWorkspaceBridge;
  readonly aiProviders: {
    getTextModelSettings(): Promise<TextModelSettings>;
  };
  readonly artifacts: {
    import?(
      projectId: string,
      fileGrantId: string,
      idempotencyKey: string,
    ): Promise<ArtifactRecord>;
    list(projectId: string, state?: ArtifactListState): Promise<readonly ArtifactRecord[]>;
    readImagePreview?(projectId: string, artifactId: string): Promise<ArtifactImagePreview>;
    readMediaPreview?(projectId: string, artifactId: string): Promise<ArtifactMediaPreview>;
    selectFile?(): Promise<FileGrant | undefined>;
  };
  readonly creativeDocuments?: {
    getSeriesContext(projectId: string): Promise<SeriesCreativeDocumentContext>;
    onChanged?(listener: (event: CreativeDocumentNotification) => void): () => void;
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
    savePreset(
      input: MediaGenerationSavePresetRequest['payload'],
    ): Promise<MediaGenerationWorkspace['presets'][number]>;
    savePromptTemplate(
      input: MediaGenerationSavePromptTemplateRequest['payload'],
    ): Promise<MediaGenerationWorkspace['promptTemplates'][number]>;
  };
  readonly execution?: {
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
  readonly projects: {
    open(projectId: string): Promise<ProjectDetails>;
    getSettings?(projectId: string): Promise<ProjectSettings>;
    updateSettings?(
      input: ProjectUpdateSettingsRequest['payload'],
    ): Promise<ProjectUpdateSettingsResult>;
    setCreativeBrief(
      input: ProjectSetCreativeBriefRequest['payload'],
    ): Promise<ProjectCreativeBriefVersion>;
    cancelAutonomousCreation(
      input: ProjectCancelAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun>;
    getAutonomousCreation(
      input: ProjectGetAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun | null>;
    resumeAutonomousCreation(
      input: ProjectResumeAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun>;
    startAutonomousCreation(
      input: ProjectStartAutonomousCreationRequest['payload'],
    ): Promise<AutonomousProjectCreationRun>;
  };
  readonly narrative: {
    adoptCreativeBriefAgentCandidate?(
      input: NarrativeAdoptCreativeBriefAgentCandidateRequest['payload'],
    ): Promise<{ readonly workspace: CreativeBriefAgentWorkspace }>;
    adoptStoryAgentCandidate?(
      input: NarrativeAdoptStoryAgentCandidateRequest['payload'],
    ): Promise<{ readonly narrative: NarrativeOverview; readonly workspace: StoryAgentWorkspace }>;
    adoptScreenplayAgentCandidate?(
      input: NarrativeAdoptScreenplayAgentCandidateRequest['payload'],
    ): Promise<ScreenplayAgentAdoptionResult>;
    adoptStoryPlotStageAgentCandidate?(
      input: NarrativeAdoptStoryPlotStageAgentCandidateRequest['payload'],
    ): Promise<StoryPlotStageAgentAdoptionResult>;
    adoptStoryStageAgentCandidate?(
      input: NarrativeAdoptStoryStageAgentCandidateRequest['payload'],
    ): Promise<StoryStageAgentAdoptionResult>;
    getCreativeBriefAgentWorkspace?(projectId: string): Promise<CreativeBriefAgentWorkspace>;
    getAutonomousStoryCreation?(projectId: string): Promise<AutonomousStoryCreationRun | null>;
    getOverview(projectId: string): Promise<NarrativeOverview | null>;
    getPlotPlan(input: NarrativeGetPlotPlanRequest['payload']): Promise<PlotPlanSnapshot>;
    getScreenplayAgentWorkspace(
      projectId: string,
      episodeContractId?: string | null,
    ): Promise<ScreenplayAgentWorkspace>;
    getStoryAgentWorkspace?(projectId: string): Promise<StoryAgentWorkspace>;
    getStoryPlotStageAgentWorkspace?(
      projectId: string,
      stageId: 'plot_structure' | 'scene_planning',
    ): Promise<StoryPlotStageAgentWorkspace>;
    getStoryStageAgentWorkspace?(
      projectId: string,
      stageId: 'storyline' | 'world_building',
    ): Promise<StoryStageAgentWorkspace>;
    getStoryWorkflow(projectId: string): Promise<StoryDevelopmentWorkflow>;
    getStructuredScript(
      input: NarrativeGetStructuredScriptRequest['payload'],
    ): Promise<StructuredScriptCollection>;
    getWorldState(input: NarrativeGetWorldStateRequest['payload']): Promise<WorldStateSnapshot>;
    rejectCreativeBriefAgentCandidate?(
      input: NarrativeRejectCreativeBriefAgentCandidateRequest['payload'],
    ): Promise<CreativeBriefAgentWorkspace>;
    rejectStoryAgentCandidate?(
      input: NarrativeRejectStoryAgentCandidateRequest['payload'],
    ): Promise<StoryAgentWorkspace>;
    rejectScreenplayAgentCandidate?(
      input: NarrativeRejectScreenplayAgentCandidateRequest['payload'],
    ): Promise<ScreenplayAgentWorkspace>;
    rejectStoryPlotStageAgentCandidate?(
      input: NarrativeRejectStoryPlotStageAgentCandidateRequest['payload'],
    ): Promise<StoryPlotStageAgentWorkspace>;
    rejectStoryStageAgentCandidate?(
      input: NarrativeRejectStoryStageAgentCandidateRequest['payload'],
    ): Promise<StoryStageAgentWorkspace>;
  };
  readonly production: {
    getDirectingWorkspace?(
      input: ProductionGetDirectingWorkspaceRequest['payload'],
    ): Promise<DirectingWorkspace>;
    cancelAutonomousSceneCreation(
      input: ProductionCancelAutonomousSceneCreationRequest['payload'],
    ): Promise<AutonomousSceneCreationRun>;
    adoptSceneDirectingAgentCandidate?(
      input: ProductionAdoptSceneDirectingAgentCandidateRequest['payload'],
    ): Promise<SceneDirectingAgentAdoptionResult>;
    adoptSceneShotAgentCandidate?(
      input: ProductionAdoptSceneShotAgentCandidateRequest['payload'],
    ): Promise<SceneShotAgentAdoptionResult>;
    adoptStoryboardPanelAgentCandidate?(
      input: ProductionAdoptStoryboardPanelAgentCandidateRequest['payload'],
    ): Promise<StoryboardPanelAgentAdoptionResult>;
    getVisualBible?(
      input: ProductionGetVisualBibleRequest['payload'],
    ): Promise<VisualBibleWorkspace>;
    getShotWorkspace(input: ProductionGetShotWorkspaceRequest['payload']): Promise<ShotWorkspace>;
    getStoryboardReleaseWorkspace(
      input: ProductionGetStoryboardReleaseWorkspaceRequest['payload'],
    ): Promise<StoryboardReleaseWorkspace>;
    getSceneMediaGenerationHandoff(
      input: ProductionGetSceneMediaHandoffRequest['payload'],
    ): Promise<SceneMediaGenerationWorkspace>;
    getStoryboardWorkspace(
      input: ProductionGetStoryboardWorkspaceRequest['payload'],
    ): Promise<StoryboardWorkspace>;
    getAutonomousSceneCreation(
      input: ProductionGetAutonomousSceneCreationRequest['payload'],
    ): Promise<AutonomousSceneCreationRun | null>;
    listSceneDirectingAgentWorkspaces?(
      projectId: string,
      limit?: number,
    ): Promise<SceneDirectingAgentProjectWorkspace>;
    listSceneShotAgentWorkspaces?(
      projectId: string,
      limit?: number,
    ): Promise<SceneShotAgentProjectWorkspace>;
    listStoryboardPanelAgentWorkspaces?(
      projectId: string,
      limit?: number,
    ): Promise<StoryboardPanelAgentProjectWorkspace>;
    rejectSceneDirectingAgentCandidate?(
      input: ProductionRejectSceneDirectingAgentCandidateRequest['payload'],
    ): Promise<SceneDirectingAgentProjectWorkspace['items'][number]>;
    rejectSceneShotAgentCandidate?(
      input: ProductionRejectSceneShotAgentCandidateRequest['payload'],
    ): Promise<SceneShotAgentWorkspace>;
    rejectStoryboardPanelAgentCandidate?(
      input: ProductionRejectStoryboardPanelAgentCandidateRequest['payload'],
    ): Promise<StoryboardPanelAgentWorkspace>;
    startAutonomousSceneCreation(
      input: ProductionStartAutonomousSceneCreationRequest['payload'],
    ): Promise<AutonomousSceneCreationRun>;
    startScenePanelImageGeneration?(
      input: ProductionStartScenePanelImageGenerationRequest['payload'],
    ): Promise<ScenePanelImageGenerationRun>;
    getScenePanelImageGeneration?(
      input: ProductionGetScenePanelImageGenerationRequest['payload'],
    ): Promise<ScenePanelImageGenerationRun>;
    retryScenePanelImageGeneration?(
      input: ProductionRetryScenePanelImageGenerationRequest['payload'],
    ): Promise<ScenePanelImageGenerationRun>;
    cancelScenePanelImageGeneration?(
      input: ProductionCancelScenePanelImageGenerationRequest['payload'],
    ): Promise<ScenePanelImageGenerationRun>;
  };
  readonly storyKnowledge: {
    getSnapshot(
      input: StoryKnowledgeGetSnapshotRequest['payload'],
    ): Promise<StoryKnowledgeSnapshot>;
    initializeProject(projectId: string): Promise<StoryKnowledgeProjectHead>;
  };
}

export type ProjectSpaceViewData =
  | { readonly kind: 'artifacts'; readonly items: readonly ArtifactRecord[] }
  | {
      readonly design: MainAgentCharacterDesignSnapshot;
      readonly kind: 'characterDocuments';
      readonly mediaWorkspace: MediaGenerationWorkspace;
      readonly relationshipVersion: number | null;
      readonly visualDocument: CharacterVisualCreativeDocument | null;
    }
  | {
      readonly kind: 'characters';
      readonly snapshot: WorldStateSnapshot | null;
      readonly visualBible: VisualBibleWorkspace | null;
    }
  | {
      readonly kind: 'generation';
      readonly imageRun: ScenePanelImageGenerationRun | null;
      readonly mediaWorkspace: MediaGenerationWorkspace;
      readonly outdatedImageRun: ScenePanelImageGenerationRun | null;
      readonly scenes: readonly ProjectSpaceStoryboardSceneOption[];
      readonly selectedSceneId: string | null;
      readonly targets: readonly ProjectSpaceMediaTargetOption[];
      readonly workspace: SceneMediaGenerationWorkspace;
    }
  | {
      readonly kind: 'overview';
      readonly overview: NarrativeOverview | null;
      readonly storyDocument?: StoryCreativeDocument | null;
    }
  | { readonly kind: 'plot'; readonly snapshot: PlotPlanSnapshot }
  | {
      readonly kind: 'scriptEpisodes';
      readonly plot: PlotPlanSnapshot;
      readonly workspace: ScreenplayAgentWorkspace;
    }
  | {
      readonly collection: StructuredScriptCollection;
      readonly kind: 'scriptScenes';
      readonly snapshot: WorldStateSnapshot | null;
      readonly workspace: ScreenplayAgentWorkspace;
    }
  | {
      readonly context: SeriesCreativeDocumentContext;
      readonly kind: 'scriptDocuments';
      readonly view: 'episodes' | 'quality' | 'scenes' | 'versions';
    }
  | {
      readonly creativeBrief: CreativeBriefAgentWorkspace;
      readonly directing: SceneDirectingAgentProjectWorkspace;
      readonly kind: 'pending';
      readonly plot: PlotPlanSnapshot;
      readonly plotStructure: StoryPlotStageAgentWorkspace;
      readonly scenePlanning: StoryPlotStageAgentWorkspace;
      readonly screenplays: readonly ScreenplayAgentWorkspace[];
      readonly scripts: StructuredScriptCollection;
      readonly shotDesign: SceneShotAgentProjectWorkspace;
      readonly storyboardPanels: StoryboardPanelAgentProjectWorkspace;
      readonly storyCore: StoryAgentWorkspace;
      readonly worldSnapshot: WorldStateSnapshot | null;
    }
  | { readonly kind: 'productionIssues'; readonly workspace: StoryboardReleaseWorkspace }
  | {
      readonly kind: 'projectVersions';
      readonly overview: NarrativeOverview | null;
      readonly plot: PlotPlanSnapshot;
      readonly scripts: StructuredScriptCollection;
    }
  | { readonly kind: 'scripts'; readonly collection: StructuredScriptCollection }
  | { readonly document: StoryCreativeDocument; readonly kind: 'storyWorldDocument' }
  | {
      readonly documents: readonly EpisodeStorylineCreativeDocument[];
      readonly kind: 'storylineDocuments';
    }
  | { readonly kind: 'storyKnowledge'; readonly snapshot: StoryKnowledgeSnapshot }
  | {
      readonly kind: 'shots';
      readonly scenes: readonly ProjectSpaceStoryboardSceneOption[];
      readonly selectedSceneId: string | null;
      readonly workspace: ShotWorkspace;
    }
  | {
      readonly autonomousRun: AutonomousSceneCreationRun | null;
      readonly kind: 'storyboard';
      readonly scenes: readonly ProjectSpaceStoryboardSceneOption[];
      readonly selectedSceneId: string | null;
      readonly workspace: StoryboardWorkspace;
    }
  | {
      readonly kind: 'storyboardRelease';
      readonly scenes: readonly ProjectSpaceStoryboardSceneOption[];
      readonly selectedSceneId: string | null;
      readonly workspace: StoryboardReleaseWorkspace;
    }
  | {
      readonly autonomousRun: AutonomousStoryCreationRun | null;
      readonly kind: 'workflow';
      readonly projectRun: AutonomousProjectCreationRun | null;
      readonly workflow: StoryDevelopmentWorkflow;
    }
  | { readonly kind: 'world'; readonly snapshot: WorldStateSnapshot | null };

const LATEST_WORLD_ORDINAL = 2_147_483_647;

export function getProjectSpaceModule(
  moduleId: ProjectSpaceModuleId,
): ProjectSpaceModuleDefinition {
  const module = PROJECT_SPACE_MODULES.find((candidate) => candidate.id === moduleId);
  if (module !== undefined) return module;
  const fallback = PROJECT_SPACE_MODULES.find((candidate) => candidate.id === 'story');
  if (fallback === undefined) throw new Error('Project space must define its Story module.');
  return fallback;
}

export function getDefaultProjectSpaceTab(moduleId: ProjectSpaceModuleId): ProjectSpaceTabId {
  const first = getProjectSpaceModule(moduleId).tabs[0];
  return first?.id ?? 'overview';
}

export function resolveProjectSpaceStoryAgentProvider(
  settings: TextModelSettings,
  selectionOverride?: {
    readonly modelId: string;
    readonly providerId: string;
  },
): StoryAgentProvider {
  const selection = selectionOverride ?? settings.selection;
  const profile =
    settings.profiles.find(
      (candidate) =>
        candidate.id === selection.providerId &&
        candidate.models.some((model) => model.id === selection.modelId),
    ) ??
    settings.profiles.find((candidate) =>
      candidate.models.some((model) => model.id === selection.modelId),
    );
  if (profile === undefined) {
    throw new Error('当前选择的模型已失效，请在模型设置中重新选择。');
  }
  if (profile.authentication.kind === 'api-key') {
    return {
      baseUrl: profile.baseUrl,
      credentialRef: profile.authentication.credentialRef,
      dataOutboundApproved: true,
      modelId: selection.modelId,
      providerId: profile.id,
    };
  }
  if (isLoopbackHttpUrl(profile.baseUrl)) {
    return {
      baseUrl: profile.baseUrl,
      modelId: selection.modelId,
      providerId: 'loopback_openai',
    };
  }
  throw new Error('当前远程模型还没有配置 API Key，请先完成模型设置。');
}

export async function loadProjectSpaceView(input: {
  readonly bridge: ProjectSpaceBridge;
  readonly moduleId: ProjectSpaceModuleId;
  readonly project: ProjectSummary;
  readonly storyboardSceneId?: string | null;
  readonly tabId: ProjectSpaceTabId;
}): Promise<ProjectSpaceViewData> {
  const { bridge, moduleId, project, storyboardSceneId = null, tabId } = input;

  if (moduleId === 'story') {
    if (tabId === 'overview') {
      if (bridge.creativeDocuments !== undefined) {
        const context = await bridge.creativeDocuments.getSeriesContext(project.projectId);
        if (context.story !== null) {
          return { kind: 'overview', overview: null, storyDocument: context.story };
        }
      }
      return { kind: 'overview', overview: await bridge.narrative.getOverview(project.projectId) };
    }
    if (tabId === 'characters' || tabId === 'world' || tabId === 'storyline') {
      if ((tabId === 'characters' || tabId === 'world') && bridge.creativeDocuments !== undefined) {
        const context = await bridge.creativeDocuments.getSeriesContext(project.projectId);
        if (tabId === 'world' && context.story !== null) {
          return { document: context.story, kind: 'storyWorldDocument' };
        }
        if (context.characters !== null) {
          return {
            design: {
              characterBindings: [],
              committedAt: context.characters.updatedAt,
              content: {
                ...context.characters.current.content,
                relationships: context.characterRelationships?.current.content.relationships ?? [],
              },
              version: context.characters.current.versionNumber,
            },
            kind: 'characterDocuments',
            mediaWorkspace: await bridge.mediaGeneration.getWorkspace(project.projectId),
            relationshipVersion: context.characterRelationships?.current.versionNumber ?? null,
            visualDocument: context.characterVisual ?? null,
          };
        }
      }
      if (tabId === 'storyline' && bridge.creativeDocuments !== undefined) {
        const context = await bridge.creativeDocuments.getSeriesContext(project.projectId);
        if (context.story !== null) {
          return { documents: context.storylines, kind: 'storylineDocuments' };
        }
      }
      const head = await bridge.storyKnowledge.initializeProject(project.projectId);
      return {
        kind: 'storyKnowledge',
        snapshot: await bridge.storyKnowledge.getSnapshot({
          branchId: head.branchId,
          projectId: project.projectId,
          revisionId: head.currentRevision.revisionId,
          worldOrdinal: LATEST_WORLD_ORDINAL,
        }),
      };
    }
    return { kind: 'plot', snapshot: await getCurrentPlot(bridge, project.projectId) };
  }

  if (moduleId === 'script') {
    if (bridge.creativeDocuments !== undefined) {
      const context = await bridge.creativeDocuments.getSeriesContext(project.projectId);
      return {
        context,
        kind: 'scriptDocuments',
        view:
          tabId === 'scenes'
            ? 'scenes'
            : tabId === 'script-quality'
              ? 'quality'
              : tabId === 'script-versions'
                ? 'versions'
                : 'episodes',
      };
    }
    if (tabId === 'script-versions') {
      return { kind: 'scripts', collection: await getScripts(bridge, project.projectId) };
    }
    if (tabId === 'episodes') {
      const [plot, workspace] = await Promise.all([
        getCurrentPlot(bridge, project.projectId),
        bridge.narrative.getScreenplayAgentWorkspace(project.projectId, null),
      ]);
      return { kind: 'scriptEpisodes', plot, workspace };
    }
    const [collection, overview, workspace] = await Promise.all([
      getScripts(bridge, project.projectId),
      bridge.narrative.getOverview(project.projectId),
      bridge.narrative.getScreenplayAgentWorkspace(project.projectId, null),
    ]);
    return {
      collection,
      kind: 'scriptScenes',
      snapshot:
        overview === null ? null : await getCurrentWorldState(bridge, project.projectId, overview),
      workspace,
    };
  }

  if (moduleId === 'storyboard') {
    const scenes = await getProductionSceneOptions(bridge, project.projectId);
    const selectedSceneId =
      scenes.find((scene) => scene.scriptSceneId === storyboardSceneId)?.scriptSceneId ??
      scenes[0]?.scriptSceneId ??
      null;
    if (tabId === 'shots') {
      return {
        kind: 'shots',
        scenes,
        selectedSceneId,
        workspace: await bridge.production.getShotWorkspace({
          projectId: project.projectId,
          scriptSceneId: selectedSceneId,
        }),
      };
    }
    if (tabId === 'continuity') {
      return {
        kind: 'storyboardRelease',
        scenes,
        selectedSceneId,
        workspace: await getStoryboardReleaseWorkspace(bridge, project.projectId, selectedSceneId),
      };
    }
    const [workspace, autonomousRun] = await Promise.all([
      bridge.production.getStoryboardWorkspace({
        projectId: project.projectId,
        scriptSceneId: selectedSceneId,
      }),
      selectedSceneId === null
        ? Promise.resolve(null)
        : bridge.production.getAutonomousSceneCreation({
            projectId: project.projectId,
            runId: null,
            scriptSceneId: selectedSceneId,
          }),
    ]);
    return {
      autonomousRun,
      kind: 'storyboard',
      scenes,
      selectedSceneId,
      workspace,
    };
  }

  if (moduleId === 'generation') {
    const scenes = await getProductionSceneOptions(bridge, project.projectId, true);
    const selectedSceneId =
      scenes.find((scene) => scene.scriptSceneId === storyboardSceneId)?.scriptSceneId ??
      scenes[0]?.scriptSceneId ??
      null;
    const [workspace, latestImageRun, mediaWorkspace, seriesContext] = await Promise.all([
      bridge.production.getSceneMediaGenerationHandoff({
        projectId: project.projectId,
        scriptSceneId: selectedSceneId,
      }),
      getScenePanelImageGeneration(bridge, project.projectId, selectedSceneId),
      bridge.mediaGeneration.getWorkspace(project.projectId),
      bridge.creativeDocuments?.getSeriesContext(project.projectId) ?? Promise.resolve(null),
    ]);
    const imageRunMatchesCurrentHandoff =
      latestImageRun !== null &&
      workspace.currentHandoff !== null &&
      latestImageRun.generationHandoffVersionId ===
        workspace.currentHandoff.generationHandoffVersionId &&
      latestImageRun.generationHandoffContentHash === workspace.currentHandoff.contentHash;
    return {
      imageRun: imageRunMatchesCurrentHandoff ? latestImageRun : null,
      kind: 'generation',
      mediaWorkspace,
      outdatedImageRun:
        latestImageRun !== null && !imageRunMatchesCurrentHandoff ? latestImageRun : null,
      scenes,
      selectedSceneId,
      targets: mediaGenerationTargetOptions(seriesContext, scenes, workspace),
      workspace,
    };
  }

  if (moduleId === 'assets') {
    return {
      kind: 'artifacts',
      items: await bridge.artifacts.list(project.projectId, 'active'),
    };
  }

  if (tabId === 'progress') {
    const [workflow, autonomousRun] = await Promise.all([
      bridge.narrative.getStoryWorkflow(project.projectId),
      bridge.narrative.getAutonomousStoryCreation?.(project.projectId) ?? Promise.resolve(null),
    ]);
    const projectRun =
      autonomousRun === null
        ? await bridge.projects.getAutonomousCreation({ projectId: project.projectId, runId: null })
        : null;
    return {
      autonomousRun,
      kind: 'workflow',
      projectRun,
      workflow,
    };
  }
  if (tabId === 'pending') {
    const getCreativeBrief = bridge.narrative.getCreativeBriefAgentWorkspace;
    const getStoryCore = bridge.narrative.getStoryAgentWorkspace;
    const getStoryPlotStage = bridge.narrative.getStoryPlotStageAgentWorkspace;
    const listDirecting = bridge.production.listSceneDirectingAgentWorkspaces;
    const listShotDesign = bridge.production.listSceneShotAgentWorkspaces;
    const listStoryboardPanels = bridge.production.listStoryboardPanelAgentWorkspaces;
    if (
      getCreativeBrief === undefined ||
      getStoryCore === undefined ||
      getStoryPlotStage === undefined ||
      listDirecting === undefined
    ) {
      throw new Error('当前桌面版本不支持 AI 候选审阅。');
    }
    const [
      creativeBrief,
      storyCore,
      plotStructure,
      scenePlanning,
      screenplays,
      scripts,
      directing,
      shotDesign,
      storyboardPanels,
      worldSnapshot,
      plot,
    ] = await Promise.all([
      getCreativeBrief(project.projectId),
      getStoryCore(project.projectId),
      getStoryPlotStage(project.projectId, 'plot_structure'),
      getStoryPlotStage(project.projectId, 'scene_planning'),
      getPendingScreenplayWorkspaces(bridge, project.projectId),
      getScripts(bridge, project.projectId),
      listDirecting(project.projectId),
      listShotDesign?.(project.projectId) ??
        Promise.resolve({ items: [], projectId: project.projectId, truncated: false }),
      listStoryboardPanels?.(project.projectId) ??
        Promise.resolve({ items: [], projectId: project.projectId, truncated: false }),
      getPendingWorldState(bridge, project.projectId),
      getCurrentPlot(bridge, project.projectId),
    ]);
    return {
      creativeBrief,
      directing,
      kind: 'pending',
      plot,
      plotStructure,
      scenePlanning,
      screenplays,
      scripts,
      shotDesign,
      storyboardPanels,
      storyCore,
      worldSnapshot,
    };
  }
  if (tabId === 'production-issues') {
    return {
      kind: 'productionIssues',
      workspace: await getStoryboardReleaseWorkspace(bridge, project.projectId),
    };
  }

  const [overview, plot, scripts] = await Promise.all([
    bridge.narrative.getOverview(project.projectId),
    getCurrentPlot(bridge, project.projectId),
    getScripts(bridge, project.projectId),
  ]);
  return { kind: 'projectVersions', overview, plot, scripts };
}

function isLoopbackHttpUrl(value: string): boolean {
  const url = new URL(value);
  return url.protocol === 'http:' && ['127.0.0.1', '::1', 'localhost'].includes(url.hostname);
}

async function getPendingScreenplayWorkspaces(
  bridge: ProjectSpaceBridge,
  projectId: string,
): Promise<readonly ScreenplayAgentWorkspace[]> {
  const overview = await bridge.narrative.getScreenplayAgentWorkspace(projectId, null);
  const reviewableEpisodeIds = overview.episodes
    .filter(
      (episode) =>
        episode.state === 'failed' ||
        episode.state === 'generating' ||
        episode.state === 'reviewable',
    )
    .map((episode) => episode.episodeContractId);
  if (reviewableEpisodeIds.length === 0) return [overview];
  return Promise.all(
    reviewableEpisodeIds.map((episodeContractId) =>
      bridge.narrative.getScreenplayAgentWorkspace(projectId, episodeContractId),
    ),
  );
}

function getCurrentPlot(bridge: ProjectSpaceBridge, projectId: string): Promise<PlotPlanSnapshot> {
  return bridge.narrative.getPlotPlan({ plotPlanVersionId: null, projectId });
}

function getScripts(
  bridge: ProjectSpaceBridge,
  projectId: string,
): Promise<StructuredScriptCollection> {
  return bridge.narrative.getStructuredScript({
    narrativeRealizationId: null,
    projectId,
    structuredScriptVersionId: null,
  });
}

async function getOptionalScripts(
  bridge: ProjectSpaceBridge,
  projectId: string,
): Promise<StructuredScriptCollection> {
  try {
    return await getScripts(bridge, projectId);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('NOT_FOUND:')) {
      return { items: [], projectId, state: 'empty' };
    }
    throw error;
  }
}

function getCurrentWorldState(
  bridge: ProjectSpaceBridge,
  projectId: string,
  overview: NarrativeOverview,
): Promise<WorldStateSnapshot> {
  const baseline = overview.currentStoryBaseline;
  return bridge.narrative.getWorldState({
    branchId: baseline.mainBranchId,
    canonScopeId: baseline.canonScopeId,
    entityIds: [],
    projectId,
    realityFrameId: baseline.mainRealityFrameId,
    reviewScope: 'accepted',
    storyBaselineId: baseline.storyBaselineId,
    worldOrdinal: LATEST_WORLD_ORDINAL,
  });
}

async function getPendingWorldState(
  bridge: ProjectSpaceBridge,
  projectId: string,
): Promise<WorldStateSnapshot | null> {
  const overview = await bridge.narrative.getOverview(projectId);
  return overview === null ? null : getCurrentWorldState(bridge, projectId, overview);
}

function getStoryboardReleaseWorkspace(
  bridge: ProjectSpaceBridge,
  projectId: string,
  scriptSceneId: string | null = null,
): Promise<StoryboardReleaseWorkspace> {
  return bridge.production.getStoryboardReleaseWorkspace({
    projectId,
    scriptSceneId,
    storyboardReleaseId: null,
  });
}

async function getScenePanelImageGeneration(
  bridge: ProjectSpaceBridge,
  projectId: string,
  scriptSceneId: string | null,
): Promise<ScenePanelImageGenerationRun | null> {
  const getRun = bridge.production.getScenePanelImageGeneration;
  if (scriptSceneId === null || getRun === undefined) return null;
  try {
    return await getRun({ projectId, runId: null, scriptSceneId });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('NOT_FOUND:')) return null;
    throw error;
  }
}

async function getProductionSceneOptions(
  bridge: ProjectSpaceBridge,
  projectId: string,
  allowEmptyLegacy = false,
): Promise<readonly ProjectSpaceStoryboardSceneOption[]> {
  if (bridge.production.getDirectingWorkspace) {
    const workspace = await bridge.production.getDirectingWorkspace({
      projectId,
      scriptSceneId: null,
    });
    return workspace.scenes.map(({ scene }, index) => ({
      heading: scene.heading,
      label: `${scene.episodeNumber === undefined ? '' : `第 ${String(scene.episodeNumber)} 集 · `}第 ${String(scene.sceneNumber ?? index + 1)} 场`,
      scriptSceneId: scene.scriptSceneId,
    }));
  }
  // Compatibility for older desktop bridges. The current bridge always uses the
  // production source boundary, which resolves canonical screenplay scene IDs.
  const scripts = allowEmptyLegacy
    ? await getOptionalScripts(bridge, projectId)
    : await getScripts(bridge, projectId);
  return storyboardSceneOptions(scripts);
}

function storyboardSceneOptions(
  collection: StructuredScriptCollection,
): readonly ProjectSpaceStoryboardSceneOption[] {
  const latestScripts = collection.items
    .toSorted((left, right) => right.version - left.version)
    .filter(
      (script, index, scripts) =>
        scripts.findIndex(
          (candidate) => candidate.narrativeRealizationId === script.narrativeRealizationId,
        ) === index,
    );
  const scenes = latestScripts.flatMap((script) =>
    script.scenes
      .toSorted((left, right) => left.order - right.order)
      .map((scene, index) => ({
        heading: scene.heading,
        label: `${script.title} · 第 ${String(index + 1)} 场`,
        scriptSceneId: scene.scriptSceneId,
      })),
  );
  return scenes.filter(
    (scene, index) =>
      scenes.findIndex((candidate) => candidate.scriptSceneId === scene.scriptSceneId) === index,
  );
}

function mediaGenerationTargetOptions(
  context: SeriesCreativeDocumentContext | null,
  scenes: readonly ProjectSpaceStoryboardSceneOption[],
  workspace: SceneMediaGenerationWorkspace,
): readonly ProjectSpaceMediaTargetOption[] {
  const visuals = new Map(
    (context?.characterVisual?.current.content.characters ?? []).map((character) => [
      character.characterKey,
      character,
    ]),
  );
  const characters = (context?.characters?.current.content.characters ?? []).map((character) => {
    const visual = visuals.get(character.characterKey);
    const visualRoles = (visual?.prompts ?? []).map((prompt) => ({
      label: characterImagePromptLabel(prompt.assetKind, prompt.view),
      negativePrompt: prompt.effectiveNegativePrompt,
      positivePrompt: prompt.effectivePositivePrompt,
      value: characterImagePromptGenerationRole(prompt.view),
    }));
    return {
      id: character.characterKey,
      label: character.name,
      roles:
        visualRoles.length > 0
          ? visualRoles
          : [
              {
                label: '人物标准图',
                negativePrompt: null,
                positivePrompt: null,
                value: '人物标准图',
              },
            ],
      targetType: 'character' as const,
    };
  });
  const sceneTargets = scenes.map((scene) => ({
    id: scene.scriptSceneId,
    label: `${scene.label} · ${scene.heading}`,
    roles: [
      {
        label: '场景设定图',
        negativePrompt: null,
        positivePrompt: null,
        value: '场景设定图',
      },
    ],
    targetType: 'scene' as const,
  }));
  const panelTargets = (workspace.currentHandoff?.units ?? [])
    .filter((unit) => unit.kind === 'panel_image')
    .map((unit, index) => ({
      id: unit.panelVersionIds[0]!,
      label: unit.intent.caption || unit.intent.purpose || `分镜画面 ${String(index + 1)}`,
      roles: [
        {
          label: '分镜关键帧',
          negativePrompt: null,
          positivePrompt: null,
          value: '分镜关键帧',
        },
      ],
      targetType: 'storyboard_panel' as const,
    }));
  return [...characters, ...sceneTargets, ...panelTargets];
}

export function characterImagePromptLabel(
  assetKind: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number]['assetKind'],
  view: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number]['view'],
): string {
  const asset = {
    costume_reference: '服装参考',
    expression_sheet: '表情表',
    face_closeup: '脸部近景',
    pose_sheet: '姿态表',
    turnaround: '三视图',
  }[assetKind];
  const angle = {
    back_full_body: '背面全身',
    costume_reference: '服装拆解',
    expression_sheet: '六宫格表情',
    face_closeup: '正面脸部',
    front_full_body: '正面全身',
    pose_sheet: '动作姿态',
    side_full_body: '侧面全身',
    three_quarter: '四分之三全身',
  }[view];
  return `${asset} · ${angle}`;
}

export function characterImagePromptGenerationRole(
  view: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number]['view'],
): string {
  return {
    back_full_body: '背面全身标准图',
    costume_reference: '服装拆解参考图',
    expression_sheet: '六宫格表情表',
    face_closeup: '正面脸部近景',
    front_full_body: '正面全身标准图',
    pose_sheet: '动作姿态表',
    side_full_body: '侧面全身标准图',
    three_quarter: '四分之三全身标准图',
  }[view];
}
