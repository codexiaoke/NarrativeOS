import { randomUUID } from 'node:crypto';

import {
  artifactListResponseSchema,
  createArtifactListRequest,
  createNarrativeGetOverviewRequest,
  createNarrativeGetPlotPlanRequest,
  createNarrativeGetScreenplayAgentWorkspaceRequest,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeGetStructuredScriptRequest,
  createNarrativeGetWorldStateRequest,
  createProjectOpenRequest,
  narrativeGetOverviewResponseSchema,
  narrativeGetPlotPlanResponseSchema,
  narrativeGetScreenplayAgentWorkspaceResponseSchema,
  narrativeGetStoryWorkflowResponseSchema,
  narrativeGetStructuredScriptResponseSchema,
  narrativeGetWorldStateResponseSchema,
  projectOpenResponseSchema,
  type CharacterNarrativeProfile,
  type NarrativeOverview,
  type PlotPlanSnapshot,
  type ProjectDetails,
  type StoryDevelopmentWorkflow,
  type StoryEntityVersion,
  type StoryEventVersion,
  type StructuredScriptCollection,
  type StructuredScriptVersion,
  type WorldStateSnapshot,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

const MAX_CHARACTER_RESULTS = 50;
const LATEST_WORLD_ORDINAL = 2_147_483_647;
const MAX_BEATS_PER_SCENE = 8;
const MAX_EPISODE_SUMMARIES = 30;
const MAX_PLOT_SCENES = 12;
const MAX_SCENE_ELEMENTS = 60;
const MAX_SCRIPT_SCENE_SUMMARIES = 24;

export type NarrativeSearchKind =
  'character' | 'concept' | 'event' | 'location' | 'organization' | 'prop' | 'world_rule';

export interface NarrativeSearchArguments {
  readonly kinds?: readonly NarrativeSearchKind[] | undefined;
  readonly limit: number;
  readonly query: string;
}

export interface ProjectListSourcesArguments {
  readonly limit: number;
  readonly state: 'active' | 'all' | 'trashed';
}

interface CharacterListItem {
  readonly aliases: readonly string[];
  readonly appearance: {
    readonly everydayStyle: string;
    readonly hairAndMakeup: string;
    readonly identityMarkers: readonly string[];
    readonly stablePhysicalTraits: readonly string[];
    readonly stateCount: number;
  } | null;
  readonly arcDirection: string | null;
  readonly characterId: string;
  readonly description: string;
  readonly externalGoal: string | null;
  readonly internalNeed: string | null;
  readonly name: string;
  readonly speechStyle: string | null;
  readonly storyFunction: string | null;
}

interface ProjectContext {
  readonly overview: NarrativeOverview | null;
  readonly project: ProjectDetails;
}

interface RankedSearchItem {
  readonly item: Record<string, unknown>;
  readonly name: string;
  readonly rank: number;
  readonly stableId: string;
}

export class ProjectAgentQueryService {
  readonly #kernel: KernelClient;
  readonly #projectId: string | null;

  public constructor(kernel: KernelClient, projectId: string | null) {
    this.#kernel = kernel;
    this.#projectId = projectId;
  }

  public async getProjectOverview() {
    const context = await this.#loadProjectContext();
    if (context.overview === null) {
      return {
        contractVersion: 1,
        initialized: false,
        narrative: null,
        project: projectSummary(context.project),
      };
    }

    const [world, plot, scripts, workflow] = await Promise.all([
      this.#loadWorldState(context.overview),
      this.#loadPlotPlan(),
      this.#loadStructuredScripts(),
      this.#loadWorkflow(),
    ]);
    const classification = context.project.deliveryClassification;
    return {
      content: {
        entities: world.entities.length,
        entityKinds: countEntityKinds(world.entities),
        events: world.events.length,
        plotEpisodes: plot.currentVersion?.episodeContracts.length ?? 0,
        plotScenes: plot.currentVersion?.sceneContracts.length ?? 0,
        registeredSources: context.overview.sources.length,
        scriptScenes: scripts.items.reduce((total, script) => total + script.scenes.length, 0),
        scriptVersions: scripts.items.length,
      },
      contractVersion: 1,
      initialized: true,
      narrative: {
        baselineVersion: context.overview.currentStoryBaseline.version,
        logline: context.overview.currentStoryDesign.logline,
        mode: context.overview.mode,
        storyCore: context.overview.currentStoryDesign.storyCore,
        themeDirection: context.overview.currentStoryDesign.themeDirection,
        title: context.overview.currentStoryDesign.title,
      },
      project: {
        ...projectSummary(context.project),
        delivery: {
          aspectRatio: classification.aspectRatio,
          contentFormTermId: classification.contentFormTermId,
          language: classification.language,
          primaryPlatform: classification.primaryPlatform,
          quality: classification.quality,
          rights: classification.rights,
          structure: classification.structure,
        },
      },
      workflow: compactWorkflow(workflow),
    };
  }

  public async listSources(arguments_: ProjectListSourcesArguments) {
    const context = await this.#loadProjectContext();
    const response = artifactListResponseSchema.parse(
      await this.#kernel.request(
        createArtifactListRequest(
          randomUUID(),
          context.project.projectId,
          arguments_.state,
          arguments_.limit,
        ),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    const sources = context.overview?.sources ?? [];
    return {
      artifacts: response.result.items.map((artifact) => ({
        artifactId: artifact.artifactId,
        byteSize: artifact.byteSize,
        displayName: artifact.displayName,
        importedAt: artifact.importedAt,
        mediaType: artifact.mediaType,
        state: artifact.state,
      })),
      artifactsMayBeTruncated: response.result.items.length === arguments_.limit,
      contractVersion: 1,
      documents: sources.slice(0, arguments_.limit).map((source) => ({
        artifactId: source.artifact.artifactId,
        documentType: source.sourceDocumentType,
        sourceDocumentVersionId: source.sourceDocumentVersionId,
        sourceWorkId: source.sourceWorkId,
        title: source.title,
        version: source.version,
      })),
      projectName: context.project.name,
      returnedArtifacts: response.result.items.length,
      totalDocuments: sources.length,
      truncatedDocuments: sources.length > arguments_.limit,
    };
  }

  public async listCharacters() {
    const context = await this.#loadProjectContext();
    if (context.overview === null) {
      return {
        contractVersion: 1,
        initialized: false,
        items: [] as CharacterListItem[],
        narrativeTitle: null,
        projectName: context.project.name,
        total: 0,
        truncated: false,
      };
    }

    const world = await this.#loadWorldState(context.overview);
    const characters = world.entities
      .filter((entity) => entity.entityTypeId === 'nos.core.character')
      .toSorted(compareEntities);
    return {
      contractVersion: 1,
      initialized: true,
      items: characters.slice(0, MAX_CHARACTER_RESULTS).map(toCharacterListItem),
      narrativeTitle: context.overview.currentStoryDesign.title,
      projectName: context.project.name,
      total: characters.length,
      truncated: characters.length > MAX_CHARACTER_RESULTS,
    };
  }

  public async searchNarrative(arguments_: NarrativeSearchArguments) {
    const context = await this.#loadProjectContext();
    if (context.overview === null) {
      return emptySearchResult(context.project.name, arguments_.query, false);
    }
    const world = await this.#loadWorldState(context.overview);
    const normalizedQuery = normalizeSearchText(arguments_.query);
    const requestedKinds = new Set<NarrativeSearchKind>(
      arguments_.kinds ?? [
        'character',
        'concept',
        'event',
        'location',
        'organization',
        'prop',
        'world_rule',
      ],
    );
    const ranked: RankedSearchItem[] = [];
    for (const entity of world.entities) {
      const kind = entityKind(entity);
      if (!requestedKinds.has(kind)) continue;
      const rank = searchRank(normalizedQuery, entity.displayName, [
        ...entity.aliases,
        entity.description,
      ]);
      if (rank === null) continue;
      ranked.push({
        item: {
          aliases: entity.aliases,
          description: clipText(entity.description, 500),
          entityId: entity.storyEntityId,
          kind,
          name: entity.displayName,
        },
        name: entity.displayName,
        rank,
        stableId: entity.storyEntityId,
      });
    }
    if (requestedKinds.has('event')) {
      for (const event of world.events) {
        const rank = searchRank(normalizedQuery, event.title, [
          event.action ?? '',
          event.objective ?? '',
          event.outcome ?? '',
          event.trigger ?? '',
          event.turn ?? '',
        ]);
        if (rank === null) continue;
        ranked.push({
          item: {
            eventId: event.storyEventId,
            eventType: event.eventType,
            kind: 'event',
            summary: clipText(event.outcome ?? event.action ?? event.objective ?? '', 500),
            title: event.title,
            worldRange: event.worldRange,
          },
          name: event.title,
          rank,
          stableId: event.storyEventId,
        });
      }
    }
    const sorted = ranked.toSorted(compareRankedSearchItems);
    return {
      contractVersion: 1,
      initialized: true,
      items: sorted.slice(0, arguments_.limit).map(({ item }) => item),
      projectName: context.project.name,
      query: arguments_.query,
      total: sorted.length,
      truncated: sorted.length > arguments_.limit,
    };
  }

  public async getEntity(entityId: string) {
    const context = await this.#loadProjectContext();
    const overview = requireNarrative(context.overview);
    const world = await this.#loadWorldState(overview, [entityId]);
    const entity = world.entities.find((candidate) => candidate.storyEntityId === entityId);
    if (entity === undefined) {
      throw new ProjectAgentToolError('ENTITY_NOT_FOUND', '当前项目中不存在这个故事实体。');
    }
    const relatedEvents = world.events
      .filter(
        (event) =>
          event.locationEntityId === entityId ||
          event.participants.some((participant) => participant.storyEntityId === entityId),
      )
      .toSorted(compareEvents);
    return {
      contractVersion: 1,
      entity: {
        aliases: entity.aliases,
        description: entity.description,
        entityId: entity.storyEntityId,
        kind: entityKind(entity),
        name: entity.displayName,
        profile: entity.narrativeProfile,
        version: entity.version,
      },
      projectName: context.project.name,
      relatedEvents: relatedEvents.slice(0, 20).map(toEventSummary),
      relatedEventsTruncated: relatedEvents.length > 20,
    };
  }

  public async getPlotPlan(episodeNumber?: number) {
    const context = await this.#loadProjectContext();
    if (context.overview === null) {
      return {
        contractVersion: 1,
        episode: null,
        initialized: false,
        projectName: context.project.name,
        state: 'narrative_not_initialized',
      };
    }
    const plot = await this.#loadPlotPlan();
    if (plot.currentVersion === null) {
      return {
        contractVersion: 1,
        episode: null,
        initialized: true,
        projectName: context.project.name,
        state: 'plot_not_initialized',
      };
    }
    const version = plot.currentVersion;
    if (episodeNumber === undefined) {
      const episodes = version.episodeContracts
        .toSorted((left, right) => left.episodeNumber - right.episodeNumber)
        .slice(0, MAX_EPISODE_SUMMARIES)
        .map(toEpisodeSummary);
      return {
        contractVersion: 1,
        episodes,
        plotPlanVersionId: version.plotPlanVersionId,
        projectName: context.project.name,
        state: 'ready',
        themeStatement: version.themeStatement,
        totalEpisodes: version.episodeContracts.length,
        totalScenes: version.sceneContracts.length,
        truncated: version.episodeContracts.length > MAX_EPISODE_SUMMARIES,
      };
    }
    const episode = version.episodeContracts.find(
      (candidate) => candidate.episodeNumber === episodeNumber,
    );
    if (episode === undefined) {
      throw new ProjectAgentToolError(
        'EPISODE_NOT_FOUND',
        `当前剧情规划中没有第 ${episodeNumber} 集。`,
      );
    }
    const names = await this.#loadEntityNames(context.overview);
    const sceneById = new Map(
      version.sceneContracts.map((scene) => [scene.sceneContractId, scene]),
    );
    const treatmentBySceneId = new Map(
      version.sceneTreatments.map((treatment) => [treatment.sceneContractId, treatment]),
    );
    const beatsBySceneId = new Map<string, (typeof version.beatContracts)[number][]>();
    for (const beat of version.beatContracts) {
      const existing = beatsBySceneId.get(beat.sceneContractId) ?? [];
      existing.push(beat);
      beatsBySceneId.set(beat.sceneContractId, existing);
    }
    const scenes = episode.sceneContractIds
      .slice(0, MAX_PLOT_SCENES)
      .flatMap((sceneContractId, index) => {
        const scene = sceneById.get(sceneContractId);
        if (scene === undefined) return [];
        const treatment = treatmentBySceneId.get(sceneContractId);
        const beats = (beatsBySceneId.get(sceneContractId) ?? []).toSorted(
          (left, right) => left.order - right.order,
        );
        return [
          {
            beats: beats.slice(0, MAX_BEATS_PER_SCENE).map((beat) => ({
              action: clipText(beat.action, 400),
              beatContractId: beat.beatContractId,
              goal: clipText(beat.goal, 300),
              informationChange: clipText(beat.informationChange, 300),
              order: beat.order,
              reaction: clipText(beat.reaction, 400),
            })),
            beatsTruncated: beats.length > MAX_BEATS_PER_SCENE,
            goal: clipText(scene.goal, 500),
            hook: clipText(scene.hook, 500),
            location: resolveEntityRef(scene.locationStoryEntityId, names),
            obstacle: clipText(scene.obstacle, 500),
            order: index + 1,
            povCharacter: resolveEntityRef(scene.povCharacterId, names),
            presentCharacters: scene.presentCharacterIds.map((id) => resolveEntityRef(id, names)),
            requiredActions: scene.requiredActions
              .slice(0, 8)
              .map((action) => clipText(action, 500)),
            requiredActionsTruncated: scene.requiredActions.length > 8,
            sceneContractId,
            title: scene.title,
            treatment:
              treatment === undefined
                ? null
                : {
                    atmosphere: clipText(treatment.atmosphere, 300),
                    dramaticAction: clipText(treatment.dramaticAction, 800),
                    exitHook: clipText(treatment.exitHook, 500),
                    heading: treatment.heading,
                    turn: clipText(treatment.turn, 500),
                  },
            turn: clipText(scene.turn, 500),
            totalBeats: beats.length,
          },
        ];
      });
    return {
      contractVersion: 1,
      episode: toEpisodeSummary(episode),
      plotPlanVersionId: version.plotPlanVersionId,
      projectName: context.project.name,
      scenes,
      scenesTruncated: episode.sceneContractIds.length > MAX_PLOT_SCENES,
      state: 'ready',
      themeStatement: version.themeStatement,
      totalScenes: episode.sceneContractIds.length,
    };
  }

  public async getScriptEpisode(episodeNumber: number) {
    const context = await this.#loadProjectContext();
    if (context.overview === null) {
      return scriptUnavailable(context.project.name, episodeNumber, 'narrative_not_initialized');
    }
    const plot = await this.#loadPlotPlan();
    const episode = plot.currentVersion?.episodeContracts.find(
      (candidate) => candidate.episodeNumber === episodeNumber,
    );
    if (episode === undefined) {
      throw new ProjectAgentToolError(
        'EPISODE_NOT_FOUND',
        `当前剧情规划中没有第 ${episodeNumber} 集。`,
      );
    }
    const workspaceResponse = narrativeGetScreenplayAgentWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetScreenplayAgentWorkspaceRequest(randomUUID(), {
          episodeContractId: episode.episodeContractId,
          projectId: context.project.projectId,
        }),
      ),
    );
    if (!workspaceResponse.ok) throw kernelFailure(workspaceResponse.error);
    const episodeState = workspaceResponse.result.episodes.find(
      (candidate) => candidate.episodeContractId === episode.episodeContractId,
    );
    if (episodeState === undefined || episodeState.structuredScriptVersionId === null) {
      return {
        ...scriptUnavailable(context.project.name, episodeNumber, episodeState?.state ?? 'planned'),
        episode: toEpisodeSummary(episode),
      };
    }
    const scripts = await this.#loadStructuredScripts(episodeState.structuredScriptVersionId);
    const script = scripts.items.find(
      (candidate) => candidate.structuredScriptVersionId === episodeState.structuredScriptVersionId,
    );
    if (script === undefined) {
      throw new ProjectAgentToolError('SCRIPT_VERSION_NOT_FOUND', '分集记录指向的剧本版本不存在。');
    }
    const names = await this.#loadEntityNames(context.overview);
    return {
      contractVersion: 1,
      episode: toEpisodeSummary(episode),
      projectName: context.project.name,
      script: {
        language: script.language,
        scenes: script.scenes
          .toSorted((left, right) => left.order - right.order)
          .slice(0, MAX_SCRIPT_SCENE_SUMMARIES)
          .map((scene) => toScriptSceneSummary(script, scene.scriptSceneId, names)),
        scenesTruncated: script.scenes.length > MAX_SCRIPT_SCENE_SUMMARIES,
        structuredScriptVersionId: script.structuredScriptVersionId,
        title: script.title,
        totalScenes: script.scenes.length,
        version: script.version,
      },
      state: episodeState.state,
    };
  }

  public async getScriptScene(sceneId: string) {
    const context = await this.#loadProjectContext();
    const overview = requireNarrative(context.overview);
    const scripts = await this.#loadStructuredScripts();
    const match = findScriptScene(scripts, sceneId);
    if (match === null) {
      throw new ProjectAgentToolError(
        'SCRIPT_SCENE_NOT_FOUND',
        '当前项目的正式剧本中不存在这个场景。',
      );
    }
    const names = await this.#loadEntityNames(overview);
    return {
      contractVersion: 1,
      projectName: context.project.name,
      scene: expandScriptScene(match.script, match.scriptSceneId, names),
      script: {
        structuredScriptVersionId: match.script.structuredScriptVersionId,
        title: match.script.title,
        version: match.script.version,
      },
    };
  }

  public async getWorkflowStatus() {
    const context = await this.#loadProjectContext();
    const workflow = await this.#loadWorkflow();
    return {
      contractVersion: 1,
      projectName: context.project.name,
      workflow: compactWorkflow(workflow),
    };
  }

  async #loadProjectContext(): Promise<ProjectContext> {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const projectResponse = projectOpenResponseSchema.parse(
      await this.#kernel.request(createProjectOpenRequest(randomUUID(), this.#projectId)),
    );
    if (!projectResponse.ok) throw kernelFailure(projectResponse.error);
    if (projectResponse.result.deliveryClassification.privacy === 'local-only') {
      throw new ProjectAgentToolError(
        'PROJECT_DATA_CLOUD_RESTRICTED',
        '当前项目是仅本地模式，不能把项目内容发送给云端模型。',
      );
    }
    const overviewResponse = narrativeGetOverviewResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetOverviewRequest(randomUUID(), projectResponse.result.projectId),
      ),
    );
    if (!overviewResponse.ok) throw kernelFailure(overviewResponse.error);
    return { overview: overviewResponse.result, project: projectResponse.result };
  }

  async #loadWorldState(
    overview: NarrativeOverview,
    entityIds: readonly string[] = [],
  ): Promise<WorldStateSnapshot> {
    const baseline = overview.currentStoryBaseline;
    const response = narrativeGetWorldStateResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetWorldStateRequest(randomUUID(), {
          branchId: baseline.mainBranchId,
          canonScopeId: overview.targetCanon.canonScopeId,
          entityIds: [...entityIds],
          projectId: overview.projectId,
          realityFrameId: baseline.mainRealityFrameId,
          reviewScope: 'accepted',
          storyBaselineId: baseline.storyBaselineId,
          worldOrdinal: LATEST_WORLD_ORDINAL,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadPlotPlan(): Promise<PlotPlanSnapshot> {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const response = narrativeGetPlotPlanResponseSchema.parse(
      await this.#kernel.request(createNarrativeGetPlotPlanRequest(randomUUID(), this.#projectId)),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadStructuredScripts(
    structuredScriptVersionId: string | null = null,
  ): Promise<StructuredScriptCollection> {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const response = narrativeGetStructuredScriptResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetStructuredScriptRequest(randomUUID(), {
          narrativeRealizationId: null,
          projectId: this.#projectId,
          structuredScriptVersionId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadWorkflow(): Promise<StoryDevelopmentWorkflow> {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const response = narrativeGetStoryWorkflowResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetStoryWorkflowRequest(randomUUID(), this.#projectId),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadEntityNames(overview: NarrativeOverview): Promise<ReadonlyMap<string, string>> {
    const world = await this.#loadWorldState(overview);
    return new Map(world.entities.map((entity) => [entity.storyEntityId, entity.displayName]));
  }
}

export class ProjectAgentToolError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ProjectAgentToolError';
  }
}

function kernelFailure(error: { readonly code: string; readonly message: string }) {
  return new ProjectAgentToolError(error.code, error.message);
}

function requireNarrative(overview: NarrativeOverview | null): NarrativeOverview {
  if (overview === null) {
    throw new ProjectAgentToolError('NARRATIVE_NOT_INITIALIZED', '当前项目还没有建立故事内容。');
  }
  return overview;
}

function projectSummary(project: ProjectDetails) {
  return {
    createdAt: project.createdAt,
    name: project.name,
    privacy: project.deliveryClassification.privacy,
    projectId: project.projectId,
    status: project.status,
  };
}

function compactWorkflow(workflow: StoryDevelopmentWorkflow) {
  const activeStage = workflow.stages.find((stage) => stage.stageId === workflow.activeStageId);
  const nextReadyStage = workflow.stages.find(
    (stage) => stage.readiness === 'ready' && !stage.isActive,
  );
  return {
    activeStageId: workflow.activeStageId,
    activeStageLabel: activeStage?.label ?? null,
    nextReadyStage:
      nextReadyStage === undefined
        ? null
        : { label: nextReadyStage.label, stageId: nextReadyStage.stageId },
    progress: workflow.progress,
    stages: workflow.stages.map((stage) => ({
      blockingRequirements: stage.requirements
        .filter((requirement) => !requirement.satisfied)
        .map((requirement) => ({
          kind: requirement.kind,
          label: requirement.label,
          message: requirement.message,
        })),
      isActive: stage.isActive,
      label: stage.label,
      readiness: stage.readiness,
      stageId: stage.stageId,
      staleReason: stage.staleReason,
    })),
    status: workflow.status,
    version: workflow.version,
  };
}

function countEntityKinds(entities: readonly StoryEntityVersion[]) {
  return {
    characters: countEntities(entities, 'nos.core.character'),
    concepts: countEntities(entities, 'nos.core.concept'),
    locations: countEntities(entities, 'nos.core.location'),
    organizations: countEntities(entities, 'nos.core.organization'),
    props: countEntities(entities, 'nos.core.prop'),
    worldRules: countEntities(entities, 'nos.core.world_rule'),
  };
}

function countEntities(
  entities: readonly StoryEntityVersion[],
  entityTypeId: StoryEntityVersion['entityTypeId'],
) {
  return entities.filter((entity) => entity.entityTypeId === entityTypeId).length;
}

function compareEntities(left: StoryEntityVersion, right: StoryEntityVersion) {
  const byName = left.displayName.localeCompare(right.displayName, 'zh-CN');
  return byName === 0 ? left.storyEntityId.localeCompare(right.storyEntityId) : byName;
}

function compareEvents(left: StoryEventVersion, right: StoryEventVersion) {
  const byOrdinal = left.worldRange.startOrdinal - right.worldRange.startOrdinal;
  return byOrdinal === 0 ? left.storyEventId.localeCompare(right.storyEventId) : byOrdinal;
}

function toCharacterListItem(entity: StoryEntityVersion): CharacterListItem {
  const profile = characterProfile(entity);
  return {
    aliases: entity.aliases,
    appearance:
      profile === null
        ? null
        : {
            everydayStyle: profile.appearance.everydayStyle,
            hairAndMakeup: profile.appearance.hairAndMakeup,
            identityMarkers: profile.appearance.identityMarkers,
            stablePhysicalTraits: profile.appearance.stablePhysicalTraits,
            stateCount: profile.appearance.states.length,
          },
    arcDirection: profile?.arcDirection ?? null,
    characterId: entity.storyEntityId,
    description: entity.description,
    externalGoal: profile?.externalGoal ?? null,
    internalNeed: profile?.internalNeed ?? null,
    name: entity.displayName,
    speechStyle: profile?.speechStyle ?? null,
    storyFunction: profile?.storyFunction ?? null,
  };
}

function characterProfile(entity: StoryEntityVersion): CharacterNarrativeProfile | null {
  return entity.narrativeProfile?.profileKind === 'character' ? entity.narrativeProfile : null;
}

function entityKind(entity: StoryEntityVersion): Exclude<NarrativeSearchKind, 'event'> {
  const kind = entity.entityTypeId.slice('nos.core.'.length);
  switch (kind) {
    case 'character':
    case 'concept':
    case 'location':
    case 'organization':
    case 'prop':
    case 'world_rule':
      return kind;
  }
  throw new ProjectAgentToolError('UNSUPPORTED_ENTITY_KIND', '项目包含不支持的实体类型。');
}

function normalizeSearchText(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase('zh-CN');
}

function searchRank(query: string, primary: string, secondary: readonly string[]) {
  const normalizedPrimary = normalizeSearchText(primary);
  if (normalizedPrimary === query) return 0;
  if (normalizedPrimary.startsWith(query)) return 1;
  if (normalizedPrimary.includes(query)) return 2;
  const secondaryIndex = secondary.findIndex((text) => normalizeSearchText(text).includes(query));
  return secondaryIndex === -1 ? null : 3 + secondaryIndex;
}

function compareRankedSearchItems(left: RankedSearchItem, right: RankedSearchItem) {
  if (left.rank !== right.rank) return left.rank - right.rank;
  const byName = left.name.localeCompare(right.name, 'zh-CN');
  return byName === 0 ? left.stableId.localeCompare(right.stableId) : byName;
}

function emptySearchResult(projectName: string, query: string, initialized: boolean) {
  return {
    contractVersion: 1,
    initialized,
    items: [] as Record<string, unknown>[],
    projectName,
    query,
    total: 0,
    truncated: false,
  };
}

function toEventSummary(event: StoryEventVersion) {
  return {
    action: event.action,
    eventId: event.storyEventId,
    eventType: event.eventType,
    objective: event.objective,
    outcome: event.outcome,
    title: event.title,
    worldRange: event.worldRange,
  };
}

function toEpisodeSummary(episode: {
  readonly endingHook: string;
  readonly episodeContractId: string;
  readonly episodeNumber: number;
  readonly logline: string;
  readonly openingHook: string;
  readonly sceneContractIds: readonly string[];
  readonly seasonNumber: number;
  readonly targetDurationSeconds: number;
  readonly title: string;
}) {
  return {
    endingHook: clipText(episode.endingHook, 300),
    episodeContractId: episode.episodeContractId,
    episodeNumber: episode.episodeNumber,
    logline: clipText(episode.logline, 500),
    openingHook: clipText(episode.openingHook, 300),
    sceneCount: episode.sceneContractIds.length,
    seasonNumber: episode.seasonNumber,
    targetDurationSeconds: episode.targetDurationSeconds,
    title: episode.title,
  };
}

function resolveEntityRef(id: string | null, names: ReadonlyMap<string, string>) {
  return id === null ? null : { entityId: id, name: names.get(id) ?? null };
}

function scriptUnavailable(projectName: string, episodeNumber: number, state: string) {
  return { contractVersion: 1, episodeNumber, projectName, script: null, state };
}

function toScriptSceneSummary(
  script: StructuredScriptVersion,
  scriptSceneId: string,
  names: ReadonlyMap<string, string>,
) {
  const scene = script.scenes.find((candidate) => candidate.scriptSceneId === scriptSceneId);
  if (scene === undefined) {
    throw new ProjectAgentToolError('SCRIPT_SCENE_NOT_FOUND', '剧本场景索引不一致。');
  }
  const beatIds = new Set(
    script.scriptBeats
      .filter((beat) => beat.scriptSceneId === scriptSceneId)
      .map((beat) => beat.scriptBeatId),
  );
  const dialogue = script.dialogueLines.filter((line) => beatIds.has(line.scriptBeatId));
  return {
    actionBlockCount: script.actionBlocks.filter((action) => beatIds.has(action.scriptBeatId))
      .length,
    dialogueCount: dialogue.length,
    dialogueSample: dialogue
      .toSorted((left, right) => left.order - right.order)
      .slice(0, 4)
      .map((line) => ({
        speaker: resolveEntityRef(line.speakerCharacterId, names),
        text: clipText(line.text, 300),
      })),
    entryText: clipText(scene.entryText, 500),
    exitText: clipText(scene.exitText, 500),
    heading: scene.heading,
    order: scene.order,
    sceneContractId: scene.sceneContractId,
    scriptSceneId: scene.scriptSceneId,
    summary: clipText(scene.summary, 500),
  };
}

function findScriptScene(scripts: StructuredScriptCollection, sceneId: string) {
  for (const script of scripts.items.toSorted((left, right) => right.version - left.version)) {
    const scene = script.scenes.find(
      (candidate) => candidate.scriptSceneId === sceneId || candidate.sceneContractId === sceneId,
    );
    if (scene !== undefined) return { script, scriptSceneId: scene.scriptSceneId };
  }
  return null;
}

function expandScriptScene(
  script: StructuredScriptVersion,
  scriptSceneId: string,
  names: ReadonlyMap<string, string>,
) {
  const scene = script.scenes.find((candidate) => candidate.scriptSceneId === scriptSceneId);
  if (scene === undefined) {
    throw new ProjectAgentToolError('SCRIPT_SCENE_NOT_FOUND', '剧本场景索引不一致。');
  }
  const beats = script.scriptBeats
    .filter((beat) => beat.scriptSceneId === scriptSceneId)
    .toSorted((left, right) => left.order - right.order);
  const elements = beats.flatMap((beat) => {
    const actions = script.actionBlocks
      .filter((action) => action.scriptBeatId === beat.scriptBeatId)
      .map((action) => ({
        id: action.scriptActionBlockId,
        kind: 'action' as const,
        order: action.order,
        text: clipText(action.text, 800),
      }));
    const dialogue = script.dialogueLines
      .filter((line) => line.scriptBeatId === beat.scriptBeatId)
      .map((line) => ({
        deliveryIntent: line.deliveryIntent,
        emotionalIntent: line.emotionalIntent,
        id: line.dialogueLineId,
        kind: 'dialogue' as const,
        order: line.order,
        speaker: resolveEntityRef(line.speakerCharacterId, names),
        speechPresentationIntent: line.speechPresentationIntent,
        text: clipText(line.text, 800),
      }));
    const performance = script.performanceBeats
      .filter((item) => item.scriptBeatId === beat.scriptBeatId)
      .map((item) => ({
        audibility: item.audibility,
        characters: item.characterIds.map((id) => resolveEntityRef(id, names)),
        id: item.scriptPerformanceBeatId,
        kind: 'performance' as const,
        note: clipText(item.note, 500),
        order: item.order,
        performanceKind: item.kind,
      }));
    return [...actions, ...dialogue, ...performance]
      .toSorted((left, right) => left.order - right.order)
      .map((item) => ({ ...item, beatOrder: beat.order }));
  });
  return {
    elements: elements.slice(0, MAX_SCENE_ELEMENTS),
    elementsTruncated: elements.length > MAX_SCENE_ELEMENTS,
    entryText: scene.entryText,
    exitText: scene.exitText,
    heading: scene.heading,
    order: scene.order,
    productionNotes: scene.productionNotes,
    sceneContractId: scene.sceneContractId,
    scriptSceneId: scene.scriptSceneId,
    summary: scene.summary,
  };
}

function clipText(text: string, maximum: number) {
  return text.length <= maximum ? text : `${text.slice(0, maximum - 1)}…`;
}
