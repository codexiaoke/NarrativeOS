import { describe, expect, it, vi } from 'vitest';

import type {
  AutonomousSceneCreationRun,
  AutonomousStoryCreationRun,
  CreativeBriefAgentWorkspace,
  DirectingWorkspace,
  NarrativeOverview,
  ProjectSummary,
  ScreenplayAgentWorkspace,
  StoryDevelopmentWorkflow,
  StoryAgentWorkspace,
  StoryPlotStageAgentWorkspace,
  StoryStageAgentWorkspace,
  StoryKnowledgeProjectHead,
  StoryKnowledgeSnapshot,
  StoryboardWorkspace,
  StructuredScriptCollection,
  TextModelSettings,
} from '@narrativeos/contracts';

import {
  loadProjectSpaceView,
  resolveProjectSpaceStoryAgentProvider,
  type ProjectSpaceBridge,
  type ProjectSpaceModuleId,
  type ProjectSpaceTabId,
} from './project-space-model';

const project: ProjectSummary = {
  createdAt: '2026-08-29T00:00:00.000Z',
  formatVersion: 1,
  name: '雾灯',
  projectId: 'b899d28e-e9e5-4cb8-b45e-458944fa12f2',
  status: 'active',
};
const knowledgeHead: StoryKnowledgeProjectHead = {
  branchId: '2bfd24c9-7ef8-4865-9a25-41959c614077',
  currentRevision: {
    branchId: '2bfd24c9-7ef8-4865-9a25-41959c614077',
    createdAt: '2026-08-29T00:00:00.000Z',
    ontologyPackageId: 'nos.story-knowledge.core@1',
    parentRevisionId: null,
    projectId: project.projectId,
    revisionId: '5e513641-4cca-4e5b-baba-865908046714',
    sequence: 1,
    status: 'draft',
  },
};
const emptyKnowledgeSnapshot: StoryKnowledgeSnapshot = {
  events: [],
  facts: [],
  nodes: [],
  relationships: [],
  revision: knowledgeHead.currentRevision,
  worldOrdinal: 2_147_483_647,
};

describe('project-space-model', () => {
  it.each<{
    readonly moduleId: ProjectSpaceModuleId;
    readonly query: QueryName;
    readonly tabId: ProjectSpaceTabId;
  }>([
    { moduleId: 'story', query: 'getOverview', tabId: 'overview' },
    { moduleId: 'assets', query: 'list', tabId: 'all-assets' },
  ])(
    'routes $moduleId/$tabId to only its local $query query',
    async ({ moduleId, query, tabId }) => {
      const runtime = rejectingBridge();

      await expect(
        loadProjectSpaceView({ bridge: runtime.bridge, moduleId, project, tabId }),
      ).rejects.toThrow(query);

      expect(runtime.queries[query]).toHaveBeenCalledTimes(1);
      expect(
        Object.values(runtime.queries).reduce(
          (total, candidate) => total + candidate.mock.calls.length,
          0,
        ),
      ).toBe(1);
    },
  );

  it('loads formal workflow progress together with the latest autonomous run', async () => {
    const runtime = rejectingBridge();
    const workflow: StoryDevelopmentWorkflow = {
      activeStageId: 'creative_brief',
      definitionReleaseId: 'nos.workflow.story-development:v1',
      progress: { completed: 0, stale: 0, total: 8 },
      projectId: project.projectId,
      stages: [],
      status: 'active',
      updatedAt: null,
      version: 0,
      workflowRunId: null,
    };
    const getStoryWorkflow = vi.fn(async () => workflow);
    const getAutonomousStoryCreation = vi.fn(async () => null);
    const getAutonomousCreation = vi.fn(async () => null);

    await expect(
      loadProjectSpaceView({
        bridge: {
          ...runtime.bridge,
          narrative: {
            ...runtime.bridge.narrative,
            getAutonomousStoryCreation,
            getStoryWorkflow,
          },
          projects: {
            ...runtime.bridge.projects,
            getAutonomousCreation,
          },
        },
        moduleId: 'production',
        project,
        tabId: 'progress',
      }),
    ).resolves.toEqual({ autonomousRun: null, kind: 'workflow', projectRun: null, workflow });
    expect(getStoryWorkflow).toHaveBeenCalledWith(project.projectId);
    expect(getAutonomousStoryCreation).toHaveBeenCalledWith(project.projectId);
    expect(getAutonomousCreation).toHaveBeenCalledWith({
      projectId: project.projectId,
      runId: null,
    });
  });

  it('does not poll the unrelated project run while story creation is active', async () => {
    const runtime = rejectingBridge();
    const workflow: StoryDevelopmentWorkflow = {
      activeStageId: 'creative_brief',
      definitionReleaseId: 'nos.workflow.story-development:v1',
      progress: { completed: 0, stale: 0, total: 8 },
      projectId: project.projectId,
      stages: [],
      status: 'active',
      updatedAt: null,
      version: 0,
      workflowRunId: null,
    };
    const storyRun: AutonomousStoryCreationRun = {
      activeStageId: 'creative_brief',
      authorization: 'user_scoped_auto_adopt',
      blocked: null,
      childRunId: '3954d77b-e88b-4fbb-a28b-bd967cce708a',
      completedAt: null,
      completedStageIds: [],
      createdAt: '2026-09-02T02:45:46.837Z',
      failure: null,
      policy: 'auto_adopt_with_gates',
      progress: { completed: 0, total: 2 },
      projectId: project.projectId,
      resumeCount: 0,
      runId: '74ffae30-8c43-40d5-8b0f-1a3cbba17f53',
      stageAttempt: 1,
      status: 'running',
      target: 'story_core',
      updatedAt: '2026-09-02T02:45:47.124Z',
      version: 3,
    };
    const getAutonomousStoryCreation = vi.fn(async () => storyRun);
    const getAutonomousCreation = vi.fn(async () => null);

    await expect(
      loadProjectSpaceView({
        bridge: {
          ...runtime.bridge,
          narrative: {
            ...runtime.bridge.narrative,
            getAutonomousStoryCreation,
            getStoryWorkflow: async () => workflow,
          },
          projects: {
            ...runtime.bridge.projects,
            getAutonomousCreation,
          },
        },
        moduleId: 'production',
        project,
        tabId: 'progress',
      }),
    ).resolves.toEqual({ autonomousRun: storyRun, kind: 'workflow', projectRun: null, workflow });
    expect(getAutonomousCreation).not.toHaveBeenCalled();
  });

  it.each(['board', 'shots', 'continuity'] as const)(
    'reads canonical production scenes for storyboard/%s without requiring legacy Narrative',
    async (tabId) => {
      const runtime = rejectingBridge();
      const getStructuredScript = vi.fn(async (): Promise<never> => {
        throw new Error('NOT_FOUND: Narrative was not initialized.');
      });
      const getDirectingWorkspace = vi.fn(
        async () =>
          ({
            scenes: [
              {
                scene: {
                  scriptSceneId: STORYBOARD_SCRIPT_SCENE_ID,
                  heading: '修伞铺',
                  episodeNumber: 1,
                  sceneNumber: 1,
                },
              },
            ],
          }) as unknown as DirectingWorkspace,
      );
      const query =
        tabId === 'board'
          ? 'getStoryboardWorkspace'
          : tabId === 'shots'
            ? 'getShotWorkspace'
            : 'getStoryboardReleaseWorkspace';
      await expect(
        loadProjectSpaceView({
          bridge: {
            ...runtime.bridge,
            narrative: { ...runtime.bridge.narrative, getStructuredScript },
            production: { ...runtime.bridge.production, getDirectingWorkspace },
          },
          moduleId: 'storyboard',
          project,
          tabId,
        }),
      ).rejects.toThrow(query);
      expect(getDirectingWorkspace).toHaveBeenCalledWith({
        projectId: project.projectId,
        scriptSceneId: null,
      });
      expect(getStructuredScript).not.toHaveBeenCalled();
      expect(runtime.queries[query]).toHaveBeenCalledWith(
        expect.objectContaining({ scriptSceneId: STORYBOARD_SCRIPT_SCENE_ID }),
      );
    },
  );

  it('propagates canonical production read failures instead of falling back to stale legacy data', async () => {
    const runtime = rejectingBridge();
    const getStructuredScript = vi.fn(async () => storyboardScripts);
    await expect(
      loadProjectSpaceView({
        bridge: {
          ...runtime.bridge,
          narrative: { ...runtime.bridge.narrative, getStructuredScript },
          production: {
            ...runtime.bridge.production,
            getDirectingWorkspace: async () => {
              throw new Error('DEPENDENCY_ERROR: formal source stale');
            },
          },
        },
        moduleId: 'storyboard',
        project,
        tabId: 'board',
      }),
    ).rejects.toThrow('formal source stale');
    expect(getStructuredScript).not.toHaveBeenCalled();
  });

  it('binds generation readiness to the first formal script scene', async () => {
    const runtime = rejectingBridge();
    const getStructuredScript = vi.fn(async () => storyboardScripts);
    const getScenePanelImageGeneration = vi.fn(async (): Promise<never> => {
      throw new Error('NOT_FOUND: no image run');
    });

    await expect(
      loadProjectSpaceView({
        bridge: {
          ...runtime.bridge,
          narrative: { ...runtime.bridge.narrative, getStructuredScript },
          production: {
            ...runtime.bridge.production,
            getAutonomousSceneCreation: async () => null,
            getScenePanelImageGeneration,
          },
        },
        moduleId: 'generation',
        project,
        tabId: 'generation-tasks',
      }),
    ).rejects.toThrow('getSceneMediaGenerationHandoff');

    expect(runtime.queries.getSceneMediaGenerationHandoff).toHaveBeenCalledWith({
      projectId: project.projectId,
      scriptSceneId: STORYBOARD_SCRIPT_SCENE_ID,
    });
    expect(getScenePanelImageGeneration).toHaveBeenCalledWith({
      projectId: project.projectId,
      runId: null,
      scriptSceneId: STORYBOARD_SCRIPT_SCENE_ID,
    });
  });

  it('opens the standalone generation workspace before a legacy Narrative script exists', async () => {
    const runtime = rejectingBridge();
    const getStructuredScript = vi.fn(async (): Promise<never> => {
      throw new Error('NOT_FOUND: Narrative was not initialized.');
    });

    await expect(
      loadProjectSpaceView({
        bridge: {
          ...runtime.bridge,
          narrative: { ...runtime.bridge.narrative, getStructuredScript },
          production: {
            ...runtime.bridge.production,
            getAutonomousSceneCreation: async () => null,
          },
        },
        moduleId: 'generation',
        project,
        tabId: 'generation-workbench',
      }),
    ).rejects.toThrow('getSceneMediaGenerationHandoff');

    expect(runtime.queries.getSceneMediaGenerationHandoff).toHaveBeenCalledWith({
      projectId: project.projectId,
      scriptSceneId: null,
    });
    expect(runtime.queries.getMediaGenerationWorkspace).toHaveBeenCalledWith(project.projectId);
  });

  it.each<{
    readonly query: 'getShotWorkspace' | 'getStoryboardReleaseWorkspace' | 'getStoryboardWorkspace';
    readonly tabId: 'board' | 'continuity' | 'shots';
  }>([
    { query: 'getStoryboardWorkspace', tabId: 'board' },
    { query: 'getShotWorkspace', tabId: 'shots' },
    { query: 'getStoryboardReleaseWorkspace', tabId: 'continuity' },
  ])('binds storyboard/$tabId to the first formal script scene', async ({ query, tabId }) => {
    const runtime = rejectingBridge();
    const getStructuredScript = vi.fn(async () => storyboardScripts);

    await expect(
      loadProjectSpaceView({
        bridge: {
          ...runtime.bridge,
          narrative: { ...runtime.bridge.narrative, getStructuredScript },
        },
        moduleId: 'storyboard',
        project,
        tabId,
      }),
    ).rejects.toThrow(query);

    expect(getStructuredScript).toHaveBeenCalledWith({
      narrativeRealizationId: null,
      projectId: project.projectId,
      structuredScriptVersionId: null,
    });
    expect(runtime.queries[query]).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: project.projectId,
        scriptSceneId: STORYBOARD_SCRIPT_SCENE_ID,
      }),
    );
  });

  it('loads the latest autonomous run with the selected storyboard scene', async () => {
    const base = rejectingBridge().bridge;
    const workspace = {} as StoryboardWorkspace;
    const getAutonomousSceneCreation = vi.fn(async () => autonomousSceneRun);
    const getStoryboardWorkspace = vi.fn(async () => workspace);

    await expect(
      loadProjectSpaceView({
        bridge: {
          ...base,
          narrative: { ...base.narrative, getStructuredScript: async () => storyboardScripts },
          production: {
            ...base.production,
            getAutonomousSceneCreation,
            getStoryboardWorkspace,
          },
        },
        moduleId: 'storyboard',
        project,
        tabId: 'board',
      }),
    ).resolves.toMatchObject({
      autonomousRun: autonomousSceneRun,
      kind: 'storyboard',
      selectedSceneId: STORYBOARD_SCRIPT_SCENE_ID,
      workspace,
    });
    expect(getAutonomousSceneCreation).toHaveBeenCalledWith({
      projectId: project.projectId,
      runId: null,
      scriptSceneId: STORYBOARD_SCRIPT_SCENE_ID,
    });
  });

  it('does not query autonomous production when the script has no scenes', async () => {
    const base = rejectingBridge().bridge;
    const getAutonomousSceneCreation = vi.fn(async () => autonomousSceneRun);

    const view = await loadProjectSpaceView({
      bridge: {
        ...base,
        narrative: {
          ...base.narrative,
          getStructuredScript: async () => ({
            items: [],
            projectId: project.projectId,
            state: 'empty',
          }),
        },
        production: {
          ...base.production,
          getAutonomousSceneCreation,
          getStoryboardWorkspace: async () => ({}) as StoryboardWorkspace,
        },
      },
      moduleId: 'storyboard',
      project,
      tabId: 'board',
    });

    expect(view).toMatchObject({ autonomousRun: null, kind: 'storyboard', selectedSceneId: null });
    expect(getAutonomousSceneCreation).not.toHaveBeenCalled();
  });

  it('shows a formal scene only once when multiple script releases reference it', async () => {
    const base = rejectingBridge().bridge;
    const original = storyboardScripts.items[0]!;
    const collection: StructuredScriptCollection = {
      ...storyboardScripts,
      items: [
        {
          ...original,
          narrativeRealizationId: 'f1c42c98-e183-4e1a-9ded-6cc9669eb897',
          title: '最新制作总剧本',
          version: 3,
        },
        original,
      ],
    };

    const view = await loadProjectSpaceView({
      bridge: {
        ...base,
        narrative: { ...base.narrative, getStructuredScript: async () => collection },
        production: {
          ...base.production,
          getAutonomousSceneCreation: async () => null,
          getStoryboardWorkspace: async () => ({}) as StoryboardWorkspace,
        },
      },
      moduleId: 'storyboard',
      project,
      tabId: 'board',
    });

    expect(view.kind).toBe('storyboard');
    if (view.kind === 'storyboard') {
      expect(view.scenes).toEqual([
        {
          heading: '内景·旧灯塔值班室·夜',
          label: '最新制作总剧本 · 第 1 场',
          scriptSceneId: STORYBOARD_SCRIPT_SCENE_ID,
        },
      ]);
    }
  });

  it('maps the selected API-key model into an autonomous production provider', () => {
    expect(resolveProjectSpaceStoryAgentProvider(apiKeyModelSettings)).toEqual({
      baseUrl: 'https://api.deepseek.com',
      credentialRef: 'nos.credential.ai-provider.deepseek',
      dataOutboundApproved: true,
      modelId: 'deepseek-chat',
      providerId: 'deepseek',
    });
  });

  it('maps unauthenticated loopback profiles to the reserved agent provider id', () => {
    expect(
      resolveProjectSpaceStoryAgentProvider({
        ...apiKeyModelSettings,
        profiles: [
          {
            ...apiKeyModelSettings.profiles[0]!,
            authentication: { kind: 'none' },
            baseUrl: 'http://127.0.0.1:11434/v1',
            id: 'loopback-openai',
            source: 'custom',
          },
        ],
        selection: {
          ...apiKeyModelSettings.selection,
          providerId: 'loopback-openai',
        },
      }),
    ).toEqual({
      baseUrl: 'http://127.0.0.1:11434/v1',
      modelId: 'deepseek-chat',
      providerId: 'loopback_openai',
    });
  });

  it('rejects unauthenticated remote profiles instead of inventing credentials', () => {
    expect(() =>
      resolveProjectSpaceStoryAgentProvider({
        ...apiKeyModelSettings,
        profiles: [
          {
            ...apiKeyModelSettings.profiles[0]!,
            authentication: { kind: 'none' },
            source: 'custom',
          },
        ],
      }),
    ).toThrow('还没有配置 API Key');
  });

  it('loads the plot contract and screenplay state together for the episode workspace', async () => {
    const base = rejectingBridge();
    const getPlotPlan = vi.fn(async () => ({
      currentVersion: null,
      projectId: project.projectId,
      state: 'not_initialized' as const,
    }));
    const getScreenplayAgentWorkspace = vi.fn(async () => emptyScreenplayWorkspace);
    const view = await loadProjectSpaceView({
      bridge: {
        ...base.bridge,
        narrative: { ...base.bridge.narrative, getPlotPlan, getScreenplayAgentWorkspace },
      },
      moduleId: 'script',
      project,
      tabId: 'episodes',
    });

    expect(view.kind).toBe('scriptEpisodes');
    expect(getPlotPlan).toHaveBeenCalledOnce();
    expect(getScreenplayAgentWorkspace).toHaveBeenCalledWith(project.projectId, null);
  });

  it('loads formal scripts, episode bindings and character names for the scene workspace', async () => {
    const base = rejectingBridge().bridge;
    const getOverview = vi.fn(async () => overviewWithDistinctCanons);
    const getStructuredScript = vi.fn(async () => ({
      items: [],
      projectId: project.projectId,
      state: 'empty' as const,
    }));
    const getScreenplayAgentWorkspace = vi.fn(async () => emptyScreenplayWorkspace);
    const getWorldState = vi.fn<ProjectSpaceBridge['narrative']['getWorldState']>(
      async (): Promise<never> => {
        throw new Error('getWorldState');
      },
    );

    await expect(
      loadProjectSpaceView({
        bridge: {
          ...base,
          narrative: {
            ...base.narrative,
            getOverview,
            getScreenplayAgentWorkspace,
            getStructuredScript,
            getWorldState,
          },
        },
        moduleId: 'script',
        project,
        tabId: 'scenes',
      }),
    ).rejects.toThrow('getWorldState');

    expect(getOverview).toHaveBeenCalledWith(project.projectId);
    expect(getStructuredScript).toHaveBeenCalledWith({
      narrativeRealizationId: null,
      projectId: project.projectId,
      structuredScriptVersionId: null,
    });
    expect(getScreenplayAgentWorkspace).toHaveBeenCalledWith(project.projectId, null);
    expect(getWorldState).toHaveBeenCalledWith(
      expect.objectContaining({
        canonScopeId: overviewWithDistinctCanons.currentStoryBaseline.canonScopeId,
        storyBaselineId: overviewWithDistinctCanons.currentStoryBaseline.storyBaselineId,
      }),
    );
  });

  it('initializes the v2 branch and queries its exact Canon Revision for Story tabs', async () => {
    const initializeProject = vi.fn(async () => knowledgeHead);
    const getSnapshot = vi.fn<ProjectSpaceBridge['storyKnowledge']['getSnapshot']>(
      async (): Promise<never> => {
        throw new Error('getKnowledgeSnapshot');
      },
    );
    const bridge = rejectingBridge().bridge;

    await expect(
      loadProjectSpaceView({
        bridge: { ...bridge, storyKnowledge: { getSnapshot, initializeProject } },
        moduleId: 'story',
        project,
        tabId: 'characters',
      }),
    ).rejects.toThrow('getKnowledgeSnapshot');

    expect(initializeProject).toHaveBeenCalledWith(project.projectId);
    expect(getSnapshot).toHaveBeenCalledWith({
      branchId: knowledgeHead.branchId,
      projectId: project.projectId,
      revisionId: knowledgeHead.currentRevision.revisionId,
      worldOrdinal: 2_147_483_647,
    });
  });

  it('loads Storyline from the v2 event graph instead of a future Plot Plan', async () => {
    const getSnapshot = vi.fn<ProjectSpaceBridge['storyKnowledge']['getSnapshot']>(
      async (): Promise<never> => {
        throw new Error('getKnowledgeSnapshot');
      },
    );
    const getPlotPlan = vi.fn(async () => ({
      currentVersion: null,
      projectId: project.projectId,
      state: 'not_initialized' as const,
    }));
    const base = rejectingBridge().bridge;

    await expect(
      loadProjectSpaceView({
        bridge: {
          ...base,
          narrative: {
            ...base.narrative,
            getPlotPlan,
          },
          storyKnowledge: { getSnapshot, initializeProject: async () => knowledgeHead },
        },
        moduleId: 'story',
        project,
        tabId: 'storyline',
      }),
    ).rejects.toThrow('getKnowledgeSnapshot');

    expect(getSnapshot).toHaveBeenCalledOnce();
    expect(getPlotPlan).not.toHaveBeenCalled();
  });

  it('loads v2 character truth without consulting legacy world state or production looks', async () => {
    const getWorldState = vi.fn<ProjectSpaceBridge['narrative']['getWorldState']>();
    const getVisualBible = vi.fn<NonNullable<ProjectSpaceBridge['production']['getVisualBible']>>(
      async (): Promise<never> => {
        throw new Error('legacy visual query');
      },
    );
    const getSnapshot = vi.fn(async () => emptyKnowledgeSnapshot);
    const base = rejectingBridge().bridge;
    const bridge: ProjectSpaceBridge = {
      ...base,
      narrative: {
        ...base.narrative,
        getOverview: async () => overviewWithDistinctCanons,
        getWorldState,
      },
      production: {
        ...base.production,
        getVisualBible,
      },
      storyKnowledge: { getSnapshot, initializeProject: async () => knowledgeHead },
    };

    await expect(
      loadProjectSpaceView({ bridge, moduleId: 'story', project, tabId: 'characters' }),
    ).resolves.toEqual({ kind: 'storyKnowledge', snapshot: emptyKnowledgeSnapshot });

    expect(getSnapshot).toHaveBeenCalledOnce();
    expect(getWorldState).not.toHaveBeenCalled();
    expect(getVisualBible).not.toHaveBeenCalled();
  });

  it('loads only active formal-review workspaces into the user pending view', async () => {
    const base = rejectingBridge().bridge;
    const getOverview = vi.fn(async () => null);
    const getCreativeBriefAgentWorkspace = vi.fn(async () => emptyCreativeBriefWorkspace);
    const getStoryAgentWorkspace = vi.fn(async () => emptyStoryCoreWorkspace);
    const getStoryStageAgentWorkspace = vi.fn(
      async (_projectId: string, stageId: 'storyline' | 'world_building') =>
        stageId === 'world_building' ? emptyWorldBuildingWorkspace : emptyStorylineWorkspace,
    );
    const getStoryPlotStageAgentWorkspace = vi.fn(
      async (_projectId: string, stageId: 'plot_structure' | 'scene_planning') =>
        stageId === 'plot_structure' ? emptyPlotStructureWorkspace : emptyScenePlanningWorkspace,
    );
    const firstEpisodeContractId = '11111111-1111-4111-8111-111111111111';
    const secondEpisodeContractId = '22222222-2222-4222-8222-222222222222';
    const screenplayEpisodes: ScreenplayAgentWorkspace['episodes'] = [
      {
        episodeContractId: firstEpisodeContractId,
        episodeNumber: 1,
        narrativeRealizationId: null,
        sceneContractIds: [],
        seasonNumber: 1,
        state: 'draft',
        structuredScriptVersionId: '33333333-3333-4333-8333-333333333333',
        title: '雾灯',
      },
      {
        episodeContractId: secondEpisodeContractId,
        episodeNumber: 2,
        narrativeRealizationId: null,
        sceneContractIds: [],
        seasonNumber: 1,
        state: 'reviewable',
        structuredScriptVersionId: null,
        title: '回声',
      },
    ];
    const getScreenplayAgentWorkspace = vi.fn<
      ProjectSpaceBridge['narrative']['getScreenplayAgentWorkspace']
    >(async (_projectId, episodeContractId) => ({
      ...emptyScreenplayWorkspace,
      episodeContractId: episodeContractId ?? null,
      episodes: screenplayEpisodes,
    }));
    const getPlotPlan = vi.fn(async () => ({
      currentVersion: null,
      projectId: project.projectId,
      state: 'not_initialized' as const,
    }));
    const getStructuredScript = vi.fn(async () => ({
      items: [],
      projectId: project.projectId,
      state: 'empty' as const,
    }));
    const listSceneDirectingAgentWorkspaces = vi.fn(async () => ({
      items: [],
      projectId: project.projectId,
      truncated: false,
    }));
    const listStoryboardPanelAgentWorkspaces = vi.fn(async () => ({
      items: [],
      projectId: project.projectId,
      truncated: false,
    }));
    const bridge: ProjectSpaceBridge = {
      ...base,
      narrative: {
        ...base.narrative,
        getCreativeBriefAgentWorkspace,
        getOverview,
        getPlotPlan,
        getScreenplayAgentWorkspace,
        getStructuredScript,
        getStoryAgentWorkspace,
        getStoryPlotStageAgentWorkspace,
        getStoryStageAgentWorkspace,
      },
      production: {
        ...base.production,
        listSceneDirectingAgentWorkspaces,
        listStoryboardPanelAgentWorkspaces,
      },
    };

    const view = await loadProjectSpaceView({
      bridge,
      moduleId: 'production',
      project,
      tabId: 'pending',
    });

    expect(view.kind).toBe('pending');
    if (view.kind === 'pending') {
      expect(view.worldSnapshot).toBeNull();
      expect(view.plot.state).toBe('not_initialized');
      expect(view.scripts.state).toBe('empty');
      expect(view.screenplays).toHaveLength(1);
      expect(view.screenplays[0]?.episodeContractId).toBe(secondEpisodeContractId);
    }
    expect(getCreativeBriefAgentWorkspace).toHaveBeenCalledWith(project.projectId);
    expect(getOverview).toHaveBeenCalledWith(project.projectId);
    expect(getPlotPlan).toHaveBeenCalledWith({
      plotPlanVersionId: null,
      projectId: project.projectId,
    });
    expect(getStructuredScript).toHaveBeenCalledWith({
      narrativeRealizationId: null,
      projectId: project.projectId,
      structuredScriptVersionId: null,
    });
    expect(getStoryAgentWorkspace).toHaveBeenCalledWith(project.projectId);
    expect(getStoryStageAgentWorkspace).not.toHaveBeenCalled();
    expect(getStoryPlotStageAgentWorkspace.mock.calls.map((call) => call[1])).toEqual([
      'plot_structure',
      'scene_planning',
    ]);
    expect(getScreenplayAgentWorkspace.mock.calls).toEqual([
      [project.projectId, null],
      [project.projectId, secondEpisodeContractId],
    ]);
    expect(listSceneDirectingAgentWorkspaces).toHaveBeenCalledWith(project.projectId);
    expect(listStoryboardPanelAgentWorkspaces).toHaveBeenCalledWith(project.projectId);
  });
});

type QueryName =
  | 'getKnowledgeSnapshot'
  | 'getMediaGenerationWorkspace'
  | 'getAutonomousSceneCreation'
  | 'getAutonomousProjectCreation'
  | 'getAutonomousStoryCreation'
  | 'getSceneMediaGenerationHandoff'
  | 'getOverview'
  | 'getPlotPlan'
  | 'getScreenplayAgentWorkspace'
  | 'getShotWorkspace'
  | 'getStoryWorkflow'
  | 'getStoryboardReleaseWorkspace'
  | 'getStoryboardWorkspace'
  | 'list';

function rejectingBridge(): {
  readonly bridge: ProjectSpaceBridge;
  readonly queries: Readonly<Record<QueryName, ReturnType<typeof rejectingQuery>>>;
} {
  const queries = {
    getAutonomousSceneCreation: rejectingQuery('getAutonomousSceneCreation'),
    getAutonomousProjectCreation: rejectingQuery('getAutonomousProjectCreation'),
    getAutonomousStoryCreation: rejectingQuery('getAutonomousStoryCreation'),
    getKnowledgeSnapshot: rejectingQuery('getKnowledgeSnapshot'),
    getMediaGenerationWorkspace: rejectingQuery('getMediaGenerationWorkspace'),
    getSceneMediaGenerationHandoff: rejectingQuery('getSceneMediaGenerationHandoff'),
    getOverview: rejectingQuery('getOverview'),
    getPlotPlan: rejectingQuery('getPlotPlan'),
    getScreenplayAgentWorkspace: rejectingQuery('getScreenplayAgentWorkspace'),
    getShotWorkspace: rejectingQuery('getShotWorkspace'),
    getStoryWorkflow: rejectingQuery('getStoryWorkflow'),
    getStoryboardReleaseWorkspace: rejectingQuery('getStoryboardReleaseWorkspace'),
    getStoryboardWorkspace: rejectingQuery('getStoryboardWorkspace'),
    list: rejectingQuery('list'),
  };
  const unsupported = async (): Promise<never> => {
    throw new Error('Unexpected project-space query');
  };
  return {
    bridge: {
      aiProviders: { getTextModelSettings: unsupported },
      artifacts: { list: queries.list },
      mediaGeneration: {
        adoptCandidate: unsupported,
        cancelJob: unsupported,
        createJob: unsupported,
        getWorkspace: queries.getMediaGenerationWorkspace,
        retryJob: unsupported,
        savePreset: unsupported,
        savePromptTemplate: unsupported,
      },
      projects: {
        open: async () => {
          throw new Error('No project details in this fixture');
        },
        setCreativeBrief: async () => {
          throw new Error('Unexpected brief update');
        },
        cancelAutonomousCreation: unsupported,
        getAutonomousCreation: queries.getAutonomousProjectCreation,
        resumeAutonomousCreation: unsupported,
        startAutonomousCreation: unsupported,
      },
      narrative: {
        getAutonomousStoryCreation: queries.getAutonomousStoryCreation,
        getOverview: queries.getOverview,
        getPlotPlan: queries.getPlotPlan,
        getScreenplayAgentWorkspace: queries.getScreenplayAgentWorkspace,
        getStoryWorkflow: queries.getStoryWorkflow,
        getStructuredScript: unsupported,
        getWorldState: unsupported,
      },
      production: {
        cancelAutonomousSceneCreation: unsupported,
        getAutonomousSceneCreation: queries.getAutonomousSceneCreation,
        getSceneMediaGenerationHandoff: queries.getSceneMediaGenerationHandoff,
        getShotWorkspace: queries.getShotWorkspace,
        getStoryboardReleaseWorkspace: queries.getStoryboardReleaseWorkspace,
        getStoryboardWorkspace: queries.getStoryboardWorkspace,
        startAutonomousSceneCreation: unsupported,
      },
      storyKnowledge: {
        getSnapshot: queries.getKnowledgeSnapshot,
        initializeProject: async (): Promise<never> => {
          throw new Error('initializeStoryKnowledge');
        },
      },
    },
    queries,
  };
}

const STORYBOARD_SCRIPT_SCENE_ID = '02f159d2-58d9-4a44-afb1-54fc69326b02';
const storyboardScripts = {
  items: [
    {
      narrativeRealizationId: '51b73894-f421-44b2-9dd1-66ba3743545c',
      scenes: [
        {
          heading: '内景·旧灯塔值班室·夜',
          order: 0,
          scriptSceneId: STORYBOARD_SCRIPT_SCENE_ID,
        },
      ],
      title: '第 1 集：回港',
      version: 2,
    },
  ],
  projectId: project.projectId,
  state: 'ready',
} as StructuredScriptCollection;

const autonomousSceneRun: AutonomousSceneCreationRun = {
  activeStageId: 'shots',
  authorization: 'user_scoped_auto_adopt',
  blocked: null,
  childRunId: null,
  completedAt: null,
  completedStageIds: ['directing'],
  createdAt: '2026-09-01T00:00:00.000Z',
  failure: null,
  policy: 'auto_adopt_with_gates',
  progress: { completed: 1, total: 3 },
  projectId: project.projectId,
  resumeCount: 0,
  runId: '66cb61ea-3304-4dfd-9f57-a8ad6f333e47',
  scriptSceneId: STORYBOARD_SCRIPT_SCENE_ID,
  stageAttempt: 0,
  status: 'running',
  target: 'storyboard_formal',
  updatedAt: '2026-09-01T00:00:01.000Z',
  version: 2,
};

const apiKeyModelSettings: TextModelSettings = {
  profiles: [
    {
      authentication: {
        credentialRef: 'nos.credential.ai-provider.deepseek',
        kind: 'api-key',
      },
      baseUrl: 'https://api.deepseek.com',
      catalogProviderId: 'deepseek',
      displayName: 'DeepSeek',
      id: 'deepseek',
      maxImageBytes: 20 * 1_024 * 1_024,
      models: [
        {
          contextWindow: 64_000,
          description: '创作模型',
          id: 'deepseek-chat',
          input: ['text'],
          maxOutputTokens: 8_192,
          name: 'DeepSeek Chat',
          reasoningEfforts: ['off'],
        },
      ],
      protocol: 'dsh-catalog',
      requestTimeoutMs: 120_000,
      source: 'dsh-catalog',
    },
  ],
  revision: 1,
  selection: {
    modelId: 'deepseek-chat',
    providerId: 'deepseek',
    reasoningEffort: 'off',
  },
  updatedAt: '2026-09-01T00:00:00.000Z',
};

function rejectingQuery(name: QueryName) {
  return vi.fn(async (): Promise<never> => {
    throw new Error(name);
  });
}

const overviewWithDistinctCanons: NarrativeOverview = {
  currentStoryBaseline: {
    canonScopeId: '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f',
    createdAt: '2026-08-29T00:00:00.000Z',
    mainBranchId: '2bfd24c9-7ef8-4865-9a25-41959c614077',
    mainRealityFrameId: '087312ae-50cb-4a91-b9a4-cfa6f60e15a4',
    ontologyVersionKey: 'core:narrative:v1',
    storyBaselineId: '5e513641-4cca-4e5b-baba-865908046714',
    storyDesignVersionId: '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d',
    version: 1,
  },
  currentStoryDesign: {
    completeStory: null,
    createdAt: '2026-08-29T00:00:00.000Z',
    createdBy: 'user',
    logline: '年轻守灯人追查一艘不应存在的船。',
    storyCore: null,
    storyDesignVersionId: '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d',
    themeDirection: null,
    title: '雾灯',
    version: 1,
  },
  initializedAt: '2026-08-29T00:00:00.000Z',
  mode: 'original',
  narrativeProjectId: 'f14806ad-f17d-4384-ae18-312a6b537aa3',
  projectId: project.projectId,
  realizations: [],
  sourceCanons: [],
  sources: [],
  targetCanon: {
    canonScopeId: 'cb969976-ac8f-4ad3-a703-a9ddf94b7469',
    kind: 'target',
    label: '目标正典',
  },
};

const emptyCreativeBriefWorkspace: CreativeBriefAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  decisions: [],
  latestCandidate: null,
  messages: [],
  researchDossier: null,
  reviewReadiness: { state: 'none' },
};

const emptyStoryCoreWorkspace: StoryAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  decisions: [],
  latestCandidate: null,
  messages: [],
  reviewReadiness: { state: 'none' },
};

const emptyWorldBuildingWorkspace: StoryStageAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  decisions: [],
  latestCandidate: null,
  messages: [],
  reviewReadiness: { state: 'none' },
  stageId: 'world_building',
};

const emptyStorylineWorkspace: StoryStageAgentWorkspace = {
  ...emptyWorldBuildingWorkspace,
  stageId: 'storyline',
};

const emptyPlotStructureWorkspace: StoryPlotStageAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  decisions: [],
  latestCandidate: null,
  messages: [],
  reviewReadiness: { state: 'none' },
  stageId: 'plot_structure',
};

const emptyScenePlanningWorkspace: StoryPlotStageAgentWorkspace = {
  ...emptyPlotStructureWorkspace,
  stageId: 'scene_planning',
};

const emptyScreenplayWorkspace: ScreenplayAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  episodeContractId: null,
  episodes: [],
  generationBatch: null,
  latestCandidate: null,
  messages: [],
  projectId: project.projectId,
  reviewReadiness: { state: 'none' },
};
