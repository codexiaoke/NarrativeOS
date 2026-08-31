import { describe, expect, it, vi } from 'vitest';

import type {
  CreativeBriefAgentWorkspace,
  NarrativeOverview,
  ProjectSummary,
  ScreenplayAgentWorkspace,
  StoryAgentWorkspace,
  StoryPlotStageAgentWorkspace,
  StoryStageAgentWorkspace,
  StructuredScriptCollection,
} from '@narrativeos/contracts';

import {
  loadProjectSpaceView,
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

describe('project-space-model', () => {
  it.each<{
    readonly moduleId: ProjectSpaceModuleId;
    readonly query: QueryName;
    readonly tabId: ProjectSpaceTabId;
  }>([
    { moduleId: 'story', query: 'getOverview', tabId: 'overview' },
    { moduleId: 'assets', query: 'list', tabId: 'all-assets' },
    { moduleId: 'production', query: 'getStoryWorkflow', tabId: 'progress' },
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

  it('binds generation readiness to the first formal script scene', async () => {
    const runtime = rejectingBridge();
    const getStructuredScript = vi.fn(async () => storyboardScripts);

    await expect(
      loadProjectSpaceView({
        bridge: {
          ...runtime.bridge,
          narrative: { ...runtime.bridge.narrative, getStructuredScript },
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

  it('queries world state with the Story Baseline canon instead of the target canon', async () => {
    const getWorldState = vi.fn<ProjectSpaceBridge['narrative']['getWorldState']>(
      async (): Promise<never> => {
        throw new Error('getWorldState');
      },
    );
    const bridge = rejectingBridge().bridge;
    const narrative: ProjectSpaceBridge['narrative'] = {
      ...bridge.narrative,
      getOverview: async () => overviewWithDistinctCanons,
      getWorldState,
    };

    await expect(
      loadProjectSpaceView({
        bridge: { ...bridge, narrative },
        moduleId: 'story',
        project,
        tabId: 'characters',
      }),
    ).rejects.toThrow('getWorldState');

    expect(getWorldState).toHaveBeenCalledWith(
      expect.objectContaining({
        canonScopeId: overviewWithDistinctCanons.currentStoryBaseline.canonScopeId,
      }),
    );
    expect(getWorldState.mock.calls[0]?.[0].canonScopeId).not.toBe(
      overviewWithDistinctCanons.targetCanon.canonScopeId,
    );
  });

  it('loads accepted Story Events instead of a future Plot Plan for the Storyline tab', async () => {
    const getWorldState = vi.fn<ProjectSpaceBridge['narrative']['getWorldState']>(
      async (): Promise<never> => {
        throw new Error('getWorldState');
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
            getOverview: async () => overviewWithDistinctCanons,
            getPlotPlan,
            getWorldState,
          },
        },
        moduleId: 'story',
        project,
        tabId: 'storyline',
      }),
    ).rejects.toThrow('getWorldState');

    expect(getWorldState).toHaveBeenCalledWith(
      expect.objectContaining({
        storyBaselineId: overviewWithDistinctCanons.currentStoryBaseline.storyBaselineId,
      }),
    );
    expect(getPlotPlan).not.toHaveBeenCalled();
  });

  it('loads narrative character truth and the current production look workspace together', async () => {
    const getWorldState = vi.fn<ProjectSpaceBridge['narrative']['getWorldState']>(
      async (): Promise<never> => {
        throw new Error('character sources unavailable');
      },
    );
    const getVisualBible = vi.fn<NonNullable<ProjectSpaceBridge['production']['getVisualBible']>>(
      async (): Promise<never> => {
        throw new Error('character sources unavailable');
      },
    );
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
    };

    await expect(
      loadProjectSpaceView({ bridge, moduleId: 'story', project, tabId: 'characters' }),
    ).rejects.toThrow('character sources unavailable');

    expect(getWorldState).toHaveBeenCalledOnce();
    expect(getVisualBible).toHaveBeenCalledWith({
      projectId: project.projectId,
      visualBibleReleaseId: null,
      visualBibleVersionId: null,
    });
  });

  it('loads every reviewable story workspace into the user pending view', async () => {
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
    expect(getStoryStageAgentWorkspace.mock.calls.map((call) => call[1])).toEqual([
      'world_building',
      'storyline',
    ]);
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
      artifacts: { list: queries.list },
      narrative: {
        getOverview: queries.getOverview,
        getPlotPlan: queries.getPlotPlan,
        getScreenplayAgentWorkspace: queries.getScreenplayAgentWorkspace,
        getStoryWorkflow: queries.getStoryWorkflow,
        getStructuredScript: unsupported,
        getWorldState: unsupported,
      },
      production: {
        getSceneMediaGenerationHandoff: queries.getSceneMediaGenerationHandoff,
        getShotWorkspace: queries.getShotWorkspace,
        getStoryboardReleaseWorkspace: queries.getStoryboardReleaseWorkspace,
        getStoryboardWorkspace: queries.getStoryboardWorkspace,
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
