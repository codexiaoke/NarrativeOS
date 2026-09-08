import { randomUUID } from 'node:crypto';
import { summarizeProjectShotTiming } from './project-shot-timing';

import {
  artifactListResponseSchema,
  createArtifactListRequest,
  createNarrativeGetOverviewRequest,
  createNarrativeGetPlotPlanRequest,
  createNarrativeGetScreenplayAgentWorkspaceRequest,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeGetStructuredScriptRequest,
  createNarrativeGetWorldStateRequest,
  createProductionGetShotWorkspaceRequest,
  createProductionGetDirectingWorkspaceRequest,
  createProductionGetStoryboardReleaseWorkspaceRequest,
  createProductionGetStoryboardWorkspaceRequest,
  createProjectOpenRequest,
  narrativeGetOverviewResponseSchema,
  narrativeGetPlotPlanResponseSchema,
  narrativeGetScreenplayAgentWorkspaceResponseSchema,
  narrativeGetStoryWorkflowResponseSchema,
  narrativeGetStructuredScriptResponseSchema,
  narrativeGetWorldStateResponseSchema,
  productionGetShotWorkspaceResponseSchema,
  productionGetDirectingWorkspaceResponseSchema,
  productionGetStoryboardReleaseWorkspaceResponseSchema,
  productionGetStoryboardWorkspaceResponseSchema,
  projectOpenResponseSchema,
  type CharacterNarrativeProfile,
  type NarrativeOverview,
  type PlotPlanSnapshot,
  type ProjectDetails,
  type ShotWorkspace,
  type StoryDevelopmentWorkflow,
  type StoryEntityVersion,
  type StoryEventVersion,
  type StoryboardReleaseWorkspace,
  type StoryboardWorkspace,
  type StructuredScriptCollection,
  type StructuredScriptVersion,
  type WorldStateSnapshot,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

const MAX_CHARACTER_RESULTS = 50;
const LATEST_WORLD_ORDINAL = 2_147_483_647;
const MAX_BEATS_PER_SCENE = 8;
const MAX_EPISODE_SUMMARIES = 30;
const MAX_OBLIGATION_SUMMARIES = 30;
const MAX_PLOT_SCENES = 12;
const MAX_SCRIPT_BEATS_PER_SCENE = 60;
const MAX_SCRIPT_DIALOGUE_INTERACTIONS_PER_SCENE = 60;
const MAX_SCENE_ELEMENTS = 60;
const MAX_SCRIPT_SCENE_SUMMARIES = 24;
const MAX_STORYBOARD_ISSUES = 20;
const MAX_STORYBOARD_PANELS = 120;
const MAX_STORYBOARD_REPORT_ITEMS = 40;
const MAX_STORYBOARD_SHOTS = 40;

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

export interface StoryboardSceneArguments {
  readonly episodeNumber?: number | undefined;
  readonly sceneNumber: number;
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
        completeStory: context.overview.currentStoryDesign.completeStory,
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

  public async getCurrentStoryDesign() {
    const context = await this.#loadProjectContext();
    return context.overview?.currentStoryDesign ?? null;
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
        characterDesign: null,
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
      characterDesign: world.characterDesign ?? null,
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
      const obligations = version.dramaticObligations
        .slice(0, MAX_OBLIGATION_SUMMARIES)
        .map((obligation) => ({
          actualPayoffSceneContractId: obligation.actualPayoffSceneContractId,
          advancingSceneContractIds: version.sceneContracts
            .filter((scene) =>
              scene.advancesObligationIds.includes(obligation.dramaticObligationId),
            )
            .map((scene) => scene.sceneContractId),
          closingSceneContractIds: version.sceneContracts
            .filter((scene) => scene.closesObligationIds.includes(obligation.dramaticObligationId))
            .map((scene) => scene.sceneContractId),
          dramaticObligationId: obligation.dramaticObligationId,
          expectedPayoff: obligation.expectedPayoff,
          importance: obligation.importance,
          kind: obligation.kind,
          lifecycleState: obligation.lifecycleState,
          payoffDiscourseRange: obligation.payoffDiscourseRange,
          setupSceneContractId: obligation.setupSceneContractId,
          title: obligation.title,
        }));
      return {
        contractVersion: 1,
        dramaticObligations: obligations,
        dramaticObligationsTruncated: version.dramaticObligations.length > MAX_OBLIGATION_SUMMARIES,
        episodes,
        latestDiscourseOrdinal: version.sceneContracts.reduce(
          (latest, scene) =>
            Math.max(latest, scene.discourseRange.endOrdinal ?? scene.discourseRange.startOrdinal),
          0,
        ),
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
      message: `第 ${episodeNumber} 集已由创作者采用并写入项目正式内容。`,
      projectName: context.project.name,
      script: {
        adoptionStatus: 'adopted',
        language: script.language,
        scenes: script.scenes
          .toSorted((left, right) => left.order - right.order)
          .slice(0, MAX_SCRIPT_SCENE_SUMMARIES)
          .map((scene) => expandScriptScene(script, scene.scriptSceneId, names)),
        scenesTruncated: script.scenes.length > MAX_SCRIPT_SCENE_SUMMARIES,
        status: 'formal_draft',
        structuredScriptVersionId: script.structuredScriptVersionId,
        title: script.title,
        totalScenes: script.scenes.length,
        version: script.version,
      },
      state: 'ready',
    };
  }

  public async getFormalScriptEpisodeVersion(
    episodeNumber: number,
  ): Promise<StructuredScriptVersion | null> {
    const context = await this.#loadProjectContext();
    if (context.overview === null) {
      throw new ProjectAgentToolError('NARRATIVE_NOT_INITIALIZED', '当前项目还没有建立故事内容。');
    }
    const plot = await this.#loadPlotPlan();
    const episode = plot.currentVersion?.episodeContracts.find(
      (candidate) => candidate.episodeNumber === episodeNumber,
    );
    if (episode === undefined) {
      throw new ProjectAgentToolError(
        'EPISODE_NOT_FOUND',
        `当前剧情规划中没有第 ${String(episodeNumber)} 集。`,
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
    if (episodeState === undefined || episodeState.structuredScriptVersionId === null) return null;
    const scripts = await this.#loadStructuredScripts(episodeState.structuredScriptVersionId);
    const script = scripts.items.find(
      (candidate) => candidate.structuredScriptVersionId === episodeState.structuredScriptVersionId,
    );
    if (script === undefined) {
      throw new ProjectAgentToolError('SCRIPT_VERSION_NOT_FOUND', '分集记录指向的剧本版本不存在。');
    }
    return script;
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

  public async getStoryboardStatus() {
    const project = await this.#loadProject();
    const [shots, panels, release, directingResponse] = await Promise.all([
      this.#loadShotWorkspace(null),
      this.#loadStoryboardWorkspace(null),
      this.#loadStoryboardReleaseWorkspace(null),
      this.#kernel.request(
        createProductionGetDirectingWorkspaceRequest(randomUUID(), {
          projectId: project.projectId,
          scriptSceneId: null,
        }),
      ),
    ]);
    const directing = productionGetDirectingWorkspaceResponseSchema.parse(directingResponse);
    if (!directing.ok) throw kernelFailure(directing.error);
    const issues = compactStoryboardIssues([
      ...shots.freshness.issues.map((issue) => issue.message),
      ...panels.issues,
      ...release.issues,
    ]);
    return {
      contractVersion: 1,
      counts: {
        animatics: release.animaticTimelineVersions.length,
        continuityReports: release.continuityReports.length,
        openDrafts: panels.draftSessions.filter((draft) => draft.state === 'open').length,
        panels: panels.panelVersions.length,
        releases: release.releases.length,
        shotPlans: shots.planVersions.length,
        shotSequences: shots.sequenceVersions.length,
        timingPlans: panels.timingPlanVersions.length,
      },
      issues,
      issuesTruncated:
        shots.freshness.issues.length + panels.issues.length + release.issues.length >
        MAX_STORYBOARD_ISSUES,
      nextStep: storyboardNextStep(shots, panels, release),
      timing: summarizeProjectShotTiming({
        structure: project.deliveryClassification.structure,
        scenes: directing.result.scenes.map((entry) => entry.scene),
        currentSequences:
          shots.currentSequences ?? (shots.sequenceVersions.length === 0 ? [] : undefined),
      }),
      projectName: project.name,
      stages: {
        continuity: storyboardReleaseStateLabel(release.state),
        panels: storyboardWorkspaceStateLabel(panels.state),
        shots: shotWorkspaceStateLabel(shots.state),
      },
      state: storyboardOverallState(shots, panels, release),
    };
  }

  public async getStoryboardScene(arguments_: StoryboardSceneArguments, summaryOnly = false) {
    const project = await this.#loadProject();
    const scene = await this.#resolveScriptScene(arguments_);
    const [shots, panels, release] = await Promise.all([
      this.#loadShotWorkspace(scene.scriptSceneId),
      this.#loadStoryboardWorkspace(scene.scriptSceneId),
      this.#loadStoryboardReleaseWorkspace(scene.scriptSceneId),
    ]);
    const shotView = compactShots(shots);
    const panelView = compactPanels(panels);
    return {
      contractVersion: 1,
      ...(summaryOnly
        ? {
            contextMode: 'orchestration_summary',
            detailAvailable: true,
            nextAction:
              '创作与修改直接交给当前业务工具，由内部读取完整正式资料；本回执仅用于状态汇报，不代表已审查全部画面。需要精确制作检查时先 tool.load(domains=[production], detail=true)，再读取本场。',
          }
        : {}),
      continuity: compactContinuity(release),
      episode: {
        episodeNumber: scene.episodeNumber,
        sceneNumber: scene.sceneNumber,
        title: scene.episodeTitle,
      },
      issues: compactStoryboardIssues([
        ...shots.freshness.issues.map((issue) => issue.message),
        ...panels.issues,
        ...release.issues,
      ]),
      panels: summaryOnly
        ? {
            openDraft: panelView.openDraft,
            state: panelView.state,
            totalPanels: panelView.totalPanels,
            totalSeconds: panelView.totalSeconds,
          }
        : panelView,
      projectName: project.name,
      scene: {
        heading: scene.heading,
        summary: clipText(scene.summary, 800),
      },
      shots: summaryOnly
        ? {
            count: shotView.count,
            frameRate: shotView.frameRate,
            state: shotView.state,
            totalDurationSeconds: shotView.totalDurationSeconds,
          }
        : shotView,
      state: storyboardOverallState(shots, panels, release),
    };
  }

  async #loadProjectContext(): Promise<ProjectContext> {
    const project = await this.#loadProject();
    const overviewResponse = narrativeGetOverviewResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetOverviewRequest(randomUUID(), project.projectId),
      ),
    );
    if (!overviewResponse.ok) throw kernelFailure(overviewResponse.error);
    return { overview: overviewResponse.result, project };
  }

  async #loadProject(): Promise<ProjectDetails> {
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
    return projectResponse.result;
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

  async #loadShotWorkspace(scriptSceneId: string | null): Promise<ShotWorkspace> {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const response = productionGetShotWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetShotWorkspaceRequest(randomUUID(), {
          projectId: this.#projectId,
          scriptSceneId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadStoryboardWorkspace(scriptSceneId: string | null): Promise<StoryboardWorkspace> {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const response = productionGetStoryboardWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetStoryboardWorkspaceRequest(randomUUID(), {
          projectId: this.#projectId,
          scriptSceneId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadStoryboardReleaseWorkspace(
    scriptSceneId: string | null,
  ): Promise<StoryboardReleaseWorkspace> {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const response = productionGetStoryboardReleaseWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetStoryboardReleaseWorkspaceRequest(randomUUID(), {
          projectId: this.#projectId,
          scriptSceneId,
          storyboardReleaseId: null,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #resolveScriptScene(arguments_: StoryboardSceneArguments) {
    if (this.#projectId === null)
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先选择一个项目。');
    const directing = productionGetDirectingWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetDirectingWorkspaceRequest(randomUUID(), {
          projectId: this.#projectId,
          scriptSceneId: null,
        }),
      ),
    );
    if (!directing.ok) throw kernelFailure(directing.error);
    if (directing.result.upstream?.creativeSource !== undefined) {
      const scene = directing.result.scenes
        .map((item) => item.scene)
        .filter(
          (item) =>
            arguments_.episodeNumber === undefined ||
            item.episodeNumber === arguments_.episodeNumber,
        )
        .sort((left, right) => left.order - right.order)[arguments_.sceneNumber - 1];
      if (
        scene?.episodeNumber === undefined ||
        scene.sceneNumber === undefined ||
        scene.episodeTitle === undefined
      )
        throw new ProjectAgentToolError(
          'SCRIPT_SCENE_NOT_FOUND',
          '当前正式剧本没有所指定的集、场。',
        );
      return {
        episodeNumber: scene.episodeNumber,
        episodeTitle: scene.episodeTitle,
        heading: scene.heading,
        sceneNumber: scene.sceneNumber,
        scriptSceneId: scene.scriptSceneId,
        summary: scene.summary ?? '',
      };
    }
    const [plot, scripts] = await Promise.all([
      this.#loadPlotPlan(),
      this.#loadStructuredScripts(),
    ]);
    const currentPlot = plot.currentVersion;
    if (currentPlot === null || scripts.items.length === 0) {
      throw new ProjectAgentToolError(
        'SCRIPT_NOT_READY',
        '当前项目还没有可用于分镜的正式剧本，请先完成并采用分集剧本。',
      );
    }
    const scriptScenes = scripts.items
      .toSorted((left, right) => right.version - left.version)
      .flatMap((script) => script.scenes.map((scene) => ({ scene, script })))
      .filter(
        (candidate, index, items) =>
          items.findIndex(
            (other) => other.scene.sceneContractId === candidate.scene.sceneContractId,
          ) === index,
      );
    const episodes = currentPlot.episodeContracts.toSorted(
      (left, right) => left.episodeNumber - right.episodeNumber,
    );
    const selectedEpisodes =
      arguments_.episodeNumber === undefined
        ? episodes
        : episodes.filter((episode) => episode.episodeNumber === arguments_.episodeNumber);
    if (selectedEpisodes.length === 0) {
      throw new ProjectAgentToolError(
        'EPISODE_NOT_FOUND',
        `当前剧情规划中没有第 ${String(arguments_.episodeNumber)} 集。`,
      );
    }
    const ordered = selectedEpisodes.flatMap((episode) =>
      episode.sceneContractIds.flatMap((sceneContractId, index) => {
        const match = scriptScenes.find(
          (candidate) => candidate.scene.sceneContractId === sceneContractId,
        );
        return match === undefined
          ? []
          : [
              {
                episodeNumber: episode.episodeNumber,
                episodeTitle: episode.title,
                heading: match.scene.heading,
                sceneNumber: index + 1,
                scriptSceneId: match.scene.scriptSceneId,
                summary: match.scene.summary,
              },
            ];
      }),
    );
    const selected = ordered[arguments_.sceneNumber - 1];
    if (selected === undefined) {
      const scope =
        arguments_.episodeNumber === undefined
          ? '当前正式剧本'
          : `第 ${String(arguments_.episodeNumber)} 集`;
      throw new ProjectAgentToolError(
        'SCRIPT_SCENE_NOT_FOUND',
        `${scope}没有第 ${String(arguments_.sceneNumber)} 场。`,
      );
    }
    return selected;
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
  const includedBeats = beats.slice(0, MAX_SCRIPT_BEATS_PER_SCENE);
  const elements = includedBeats.flatMap((beat) => {
    const actions = script.actionBlocks
      .filter((action) => action.scriptBeatId === beat.scriptBeatId)
      .map((action) => ({
        id: action.scriptActionBlockId,
        kind: 'action' as const,
        order: action.order,
        referencedStoryEventIds: action.referencedStoryEventIds,
        text: clipText(action.text, 800),
      }));
    const dialogue = script.dialogueLines
      .filter((line) => line.scriptBeatId === beat.scriptBeatId)
      .map((line) => ({
        communicatedPropositionIds: line.communicatedPropositionIds,
        continuationOfDialogueLineId: line.continuationOfDialogueLineId,
        deliveryIntent: line.deliveryIntent,
        emotionalIntent: line.emotionalIntent,
        id: line.dialogueLineId,
        isVoiceOver: line.isVoiceOver,
        kind: 'dialogue' as const,
        order: line.order,
        referencedStoryEventIds: line.referencedStoryEventIds,
        speaker: resolveEntityRef(line.speakerCharacterId, names),
        speechPresentationIntent: line.speechPresentationIntent,
        targetDurationMilliseconds: line.targetDurationMilliseconds,
        text: clipText(line.text, 800),
      }));
    const performance = script.performanceBeats
      .filter((item) => item.scriptBeatId === beat.scriptBeatId)
      .map((item) => ({
        actionBlockId: item.actionBlockId,
        audibility: item.audibility,
        characters: item.characterIds.map((id) => resolveEntityRef(id, names)),
        durationIntent: item.durationIntent,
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
  const sceneBeatIds = new Set(beats.map((beat) => beat.scriptBeatId));
  const dialogueById = new Map(
    script.dialogueLines
      .filter((line) => sceneBeatIds.has(line.scriptBeatId))
      .map((line) => [line.dialogueLineId, line]),
  );
  const dialogueInteractions = script.dialogueInteractions
    .filter(
      (interaction) =>
        dialogueById.has(interaction.anchorDialogueLineId) &&
        dialogueById.has(interaction.entrantDialogueLineId),
    )
    .slice(0, MAX_SCRIPT_DIALOGUE_INTERACTIONS_PER_SCENE)
    .map((interaction) => {
      const anchor = dialogueById.get(interaction.anchorDialogueLineId);
      const entrant = dialogueById.get(interaction.entrantDialogueLineId);
      if (anchor === undefined || entrant === undefined) {
        throw new ProjectAgentToolError('SCRIPT_SCENE_NOT_FOUND', '剧本对白互动索引不一致。');
      }
      return {
        anchor: {
          dialogueLineId: anchor.dialogueLineId,
          speaker: resolveEntityRef(anchor.speakerCharacterId, names),
          text: clipText(anchor.text, 500),
        },
        dialogueInteractionId: interaction.dialogueInteractionId,
        entrant: {
          dialogueLineId: entrant.dialogueLineId,
          speaker: resolveEntityRef(entrant.speakerCharacterId, names),
          text: clipText(entrant.text, 500),
        },
        interactionIntent: interaction.interactionIntent,
        overlapIntent: interaction.overlapIntent,
        reason: clipText(interaction.reason, 500),
        timingRelation: interaction.timingRelation,
      };
    });
  return {
    actionBlockCount: script.actionBlocks.filter((action) => sceneBeatIds.has(action.scriptBeatId))
      .length,
    beats: includedBeats.map((beat) => ({
      beatContractId: beat.beatContractId,
      elementCount:
        script.actionBlocks.filter((item) => item.scriptBeatId === beat.scriptBeatId).length +
        script.dialogueLines.filter((item) => item.scriptBeatId === beat.scriptBeatId).length +
        script.performanceBeats.filter((item) => item.scriptBeatId === beat.scriptBeatId).length,
      order: beat.order,
      realizationSummary: beat.realizationSummary,
      scriptBeatId: beat.scriptBeatId,
    })),
    beatsTruncated: beats.length > MAX_SCRIPT_BEATS_PER_SCENE,
    dialogueCount: script.dialogueLines.filter((line) => sceneBeatIds.has(line.scriptBeatId))
      .length,
    dialogueInteractions,
    dialogueInteractionsTruncated:
      script.dialogueInteractions.filter(
        (interaction) =>
          dialogueById.has(interaction.anchorDialogueLineId) &&
          dialogueById.has(interaction.entrantDialogueLineId),
      ).length > MAX_SCRIPT_DIALOGUE_INTERACTIONS_PER_SCENE,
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

function compactStoryboardIssues(issues: readonly string[]) {
  return [...new Set(issues.map((issue) => clipText(creatorStoryboardIssue(issue), 500)))].slice(
    0,
    MAX_STORYBOARD_ISSUES,
  );
}

function creatorStoryboardIssue(issue: string): string {
  const labels: Readonly<Record<string, string>> = {
    'A fresh and ready current Shot Sequence is required.':
      '当前场景还没有可用且与最新剧本一致的镜头顺序。',
    'Animatic preview Artifact is invalid or has changed.': '动态预演的预览文件不可用或已经变化。',
    'Animatic requires the current formal Timing Plan.':
      '请先确认并提交当前场景最新的节奏计划，再建立动态预演。',
    'Current directing, delivery and visual releases are required.':
      '当前场景还缺少已确认的导演方案、交付规格或人物与场景视觉设定。',
    'Current formal Storyboard and Shot Sequence are required.':
      '当前场景还缺少已确认的分镜面板或镜头顺序。',
    'Formal Storyboard Panels are incomplete.': '当前场景的正式分镜面板还不完整。',
    'Select a released Script Scene.': '请选择一个已经发布剧本的场景。',
    'Select one Scene to assess freshness.': '请选择一个场景来检查分镜是否需要更新。',
    'Storyboard Draft is based on a stale Shot Sequence.':
      '当前分镜草稿基于旧的镜头顺序，需要更新后再继续。',
    'Storyboard Release does not belong to the selected Scene.': '这份分镜发布记录不属于当前场景。',
    'Storyboard Release requires current passing Continuity and Animatic versions.':
      '请先完成并通过最新的连续性检查和动态预演，再发布分镜。',
    'Animatic 缺失或已过期。': '动态预演缺失或已过期。',
    '当前 Timing 基于旧的镜头顺序。': '当前节奏计划基于旧的镜头顺序。',
    '请先提交正式 Storyboard Panel/Timing。': '请先确认并提交这一场的分镜面板和节奏计划。',
    '请选择一个已提交正式 Panel/Timing 的场景。':
      '请选择一个已经提交正式分镜面板和节奏计划的场景。',
  };
  if (/^Panel .+ 的规划图摘要不匹配。$/u.test(issue)) {
    return '有一张分镜面板的规划图已经变化，请重新确认。';
  }
  if (/^Panel .+ 的规划图当前不可用。$/u.test(issue)) {
    return '有一张分镜面板的规划图当前不可用。';
  }
  return labels[issue] ?? issue;
}

function storyboardOverallState(
  shots: ShotWorkspace,
  panels: StoryboardWorkspace,
  release: StoryboardReleaseWorkspace,
) {
  if (release.state === 'released') return 'released';
  if (shots.state === 'stale' || panels.state === 'stale' || release.state === 'stale') {
    return 'stale';
  }
  if (shots.state === 'blocked' || panels.state === 'blocked' || release.state === 'blocked') {
    return 'blocked';
  }
  if (release.state === 'ready') return 'ready_to_release';
  if (panels.state === 'ready') return 'panels_ready';
  if (shots.state === 'ready') return 'shots_ready';
  return 'empty';
}

function storyboardNextStep(
  shots: ShotWorkspace,
  panels: StoryboardWorkspace,
  release: StoryboardReleaseWorkspace,
) {
  const state = storyboardOverallState(shots, panels, release);
  return {
    blocked: '先处理上游剧本、视觉设定或导演方案中的阻塞项。',
    empty: '先完成并发布剧本，再为第一场建立镜头方案。',
    panels_ready: '分镜面板已经提交，可以检查连续性并建立预演。',
    ready_to_release: '连续性和预演已就绪，可以确认发布分镜。',
    released: '正式分镜已经发布，可以交给图片与视频生成。',
    shots_ready: '镜头顺序已经就绪，下一步补充分镜面板和节奏。',
    stale: '上游内容已经变化，请先复核并更新受影响的分镜。',
  }[state];
}

function shotWorkspaceStateLabel(state: ShotWorkspace['state']) {
  return {
    blocked: '镜头规划受阻',
    empty: '尚未拆镜头',
    ready: '镜头顺序已就绪',
    stale: '镜头需要复核',
  }[state];
}

function storyboardWorkspaceStateLabel(state: StoryboardWorkspace['state']) {
  return {
    blocked: '分镜面板受阻',
    empty: '尚未建立面板',
    ready: '分镜面板已提交',
    stale: '分镜面板需要复核',
  }[state];
}

function storyboardReleaseStateLabel(state: StoryboardReleaseWorkspace['state']) {
  return {
    blocked: '连续性检查受阻',
    empty: '尚未检查连续性',
    ready: '可以发布',
    released: '正式分镜已发布',
    stale: '连续性结果需要复核',
  }[state];
}

function compactShots(workspace: ShotWorkspace) {
  const sequence = workspace.currentSequence;
  const planById = new Map(
    workspace.planVersions.map((plan) => [plan.shotPlanVersionId, plan] as const),
  );
  const items = sequence?.items ?? [];
  const shots = items.slice(0, MAX_STORYBOARD_SHOTS).flatMap((item) => {
    const plan = planById.get(item.shotPlanVersionId);
    if (plan === undefined) return [];
    return [
      {
        camera: {
          angle: cinematicConceptLabel(plan.camera.angleConceptId),
          axis: axisStrategyLabel(plan.camera.axisStrategy),
          composition: plan.camera.compositionConceptIds.map(cinematicConceptLabel),
          focus: attentionKindLabel(plan.camera.focusTarget.targetKind),
          height: cameraHeightLabel(plan.camera.cameraHeight),
          lensIntent: clipText(plan.camera.lensIntent, 300),
          movement: plan.camera.movementConceptIds.map(cinematicConceptLabel),
          scale: cinematicConceptLabel(plan.camera.scaleConceptId),
          screenDirection: screenDirectionLabel(plan.camera.screenDirection),
        },
        continuity: plan.continuityIntents.slice(0, 12).map((intent) => ({
          dimension: continuityDimensionLabel(intent.dimension),
          entry: intent.entryState,
          exit: intent.exitState,
          note: clipText(intent.note, 300),
          transition: continuityTransitionLabel(intent.transition),
        })),
        dialogueLineCount: plan.sound.dialogueLineIds.length,
        editorial: {
          cutIn: clipText(plan.editorial.cutInMotivation, 300),
          cutOut: clipText(plan.editorial.cutOutMotivation, 300),
          rhythm: rhythmRoleLabel(plan.editorial.rhythmRole),
          transitionIn: transitionLabel(plan.editorial.transitionIn),
          transitionOut: transitionLabel(plan.editorial.transitionOut),
        },
        emotionalTarget: clipText(plan.emotionalTarget, 500),
        generation: {
          controls: plan.capabilityRequirement.controlCapabilities.map(controlCapabilityLabel),
          media: targetMediaLabel(plan.capabilityRequirement.targetMedia),
          referenceLimit: plan.capabilityRequirement.maximumReferenceCount,
          resolution: `${String(plan.capabilityRequirement.widthPixels)} × ${String(plan.capabilityRequirement.heightPixels)}`,
        },
        performanceActions: plan.performanceActions
          .slice(0, 10)
          .map((action) => clipText(action, 300)),
        productionCode: item.productionCode,
        purpose: clipText(plan.purpose, 600),
        review: shotReviewLabel(plan.reviewState),
        sound: {
          ambience: clipText(plan.sound.ambienceIntent, 300),
          perspective: audiblePerspectiveLabel(plan.sound.audiblePerspective),
          silenceRequired: plan.sound.silenceRequired,
          soundIntents: plan.sound.soundIntents.slice(0, 8).map((intent) => clipText(intent, 300)),
        },
        timing: {
          maximumSeconds: framesToSeconds(plan.timing.maximumDurationFrames, plan.timing.frameRate),
          minimumSeconds: framesToSeconds(plan.timing.minimumDurationFrames, plan.timing.frameRate),
          targetSeconds: framesToSeconds(
            item.targetDurationFrames,
            sequence?.frameRate ?? plan.timing.frameRate,
          ),
        },
      },
    ];
  });
  return {
    count: items.length,
    frameRate:
      sequence === null
        ? null
        : `${String(sequence.frameRate.numerator)}/${String(sequence.frameRate.denominator)} fps`,
    items: shots,
    state: shotWorkspaceStateLabel(workspace.state),
    totalDurationSeconds:
      sequence === null ? null : framesToSeconds(sequence.totalDurationFrames, sequence.frameRate),
    truncated: items.length > MAX_STORYBOARD_SHOTS,
  };
}

function compactPanels(workspace: StoryboardWorkspace) {
  const timing = workspace.currentTimingPlan;
  const panelById = new Map(
    workspace.panelVersions.map((panel) => [panel.panelVersionId, panel] as const),
  );
  let returned = 0;
  const shots = (timing?.items ?? []).flatMap((item, index) => {
    const remaining = MAX_STORYBOARD_PANELS - returned;
    if (remaining <= 0) return [];
    const selected = item.panelVersionIds.slice(0, remaining).flatMap((panelVersionId) => {
      const panel = panelById.get(panelVersionId);
      if (panel === undefined) return [];
      return [
        {
          action: clipText(panel.actionState, 500),
          camera: clipText(panel.framing.cameraState, 400),
          caption: clipText(panel.caption, 400),
          composition: panel.framing.compositionConceptIds.map(cinematicConceptLabel),
          frame: panel.relativeFrame,
          hasPlanningImage: panel.artifact !== null,
          imageSource: panel.artifact?.source ?? null,
          kind: panelKindLabel(panel.kind),
          scale: cinematicConceptLabel(panel.framing.scaleConceptId),
          seconds: framesToSeconds(
            panel.relativeFrame,
            timing?.frameRate ?? { denominator: 1, numerator: 24 },
          ),
        },
      ];
    });
    returned += selected.length;
    return [
      {
        durationSeconds: framesToSeconds(
          item.durationFrames,
          timing?.frameRate ?? { denominator: 1, numerator: 24 },
        ),
        panelCount: item.panelVersionIds.length,
        panels: selected,
        shotNumber: index + 1,
        transitionInSeconds: framesToSeconds(
          item.transitionInFrames,
          timing?.frameRate ?? { denominator: 1, numerator: 24 },
        ),
        transitionOutSeconds: framesToSeconds(
          item.transitionOutFrames,
          timing?.frameRate ?? { denominator: 1, numerator: 24 },
        ),
      },
    ];
  });
  const totalPanels =
    timing?.items.reduce((total, item) => total + item.panelVersionIds.length, 0) ?? 0;
  return {
    openDraft: workspace.currentDraft?.state === 'open',
    shots,
    state: storyboardWorkspaceStateLabel(workspace.state),
    totalPanels,
    totalSeconds:
      timing === null ? null : framesToSeconds(timing.totalDurationFrames, timing.frameRate),
    truncated: totalPanels > returned,
  };
}

function compactContinuity(workspace: StoryboardReleaseWorkspace) {
  const report = workspace.continuityReports.find(
    (candidate) =>
      candidate.continuityReportVersionId === workspace.currentContinuityReportVersionId,
  );
  const animatic = workspace.animaticTimelineVersions.find(
    (candidate) =>
      candidate.animaticTimelineVersionId === workspace.currentAnimaticTimelineVersionId,
  );
  const release = workspace.releases.find(
    (candidate) => candidate.storyboardReleaseId === workspace.currentReleaseId,
  );
  const items = report?.items ?? [];
  return {
    animatic:
      animatic === undefined
        ? null
        : {
            clipCount: animatic.panelClips.length,
            cueCount: animatic.scratchCues.length,
            durationSeconds: framesToSeconds(animatic.totalDurationFrames, animatic.frameRate),
            hasPreview: animatic.previewArtifact !== null,
            version: animatic.version,
          },
    items: items.slice(0, MAX_STORYBOARD_REPORT_ITEMS).map((item) => ({
      dimension: continuityDimensionLabel(item.dimension),
      from: item.fromValue,
      message: clipText(item.message, 500),
      outcome: continuityOutcomeLabel(item.outcome),
      suggestion: item.suggestion === null ? null : clipText(item.suggestion, 500),
      to: item.toValue,
    })),
    release:
      release === undefined
        ? null
        : {
            changeSummary: clipText(release.changeSummary, 500),
            lifecycle: storyboardLifecycleLabel(release.lifecycle),
            releaseSequence: release.releaseSequence,
          },
    result: report === undefined ? null : continuityOverallLabel(report.overallResult),
    state: storyboardReleaseStateLabel(workspace.state),
    truncated: items.length > MAX_STORYBOARD_REPORT_ITEMS,
  };
}

function framesToSeconds(
  frames: number,
  frameRate: { readonly denominator: number; readonly numerator: number },
) {
  return Number(((frames * frameRate.denominator) / frameRate.numerator).toFixed(2));
}

function cinematicConceptLabel(value: string | null) {
  if (value === null) return null;
  const key = value.split('.').at(-1) ?? value;
  return (
    (
      {
        close_up: '特写',
        dutch_angle: '倾斜角',
        eye_level: '平视',
        extreme_close_up: '大特写',
        full_shot: '全身镜头',
        handheld: '手持',
        high_angle: '俯拍',
        insert: '插入镜头',
        long_shot: '远景',
        low_angle: '仰拍',
        medium_close_up: '中近景',
        medium_shot: '中景',
        over_the_shoulder: '过肩',
        pan: '摇镜',
        push_in: '推进',
        static: '固定机位',
        symmetrical: '对称构图',
        tracking: '跟拍',
        two_shot: '双人镜头',
        wide_shot: '大全景',
      } as Record<string, string>
    )[key] ?? key.replaceAll('_', ' ')
  );
}

function panelKindLabel(value: StoryboardWorkspace['panelVersions'][number]['kind']) {
  return {
    camera_key: '摄影机关键帧',
    end: '结束画面',
    key_action: '关键动作',
    start: '起始画面',
    transition: '转场画面',
  }[value];
}

function shotReviewLabel(value: ShotWorkspace['planVersions'][number]['reviewState']) {
  return { approved: '已确认', draft: '草稿', in_review: '待确认' }[value];
}

function continuityDimensionLabel(
  value: ShotWorkspace['planVersions'][number]['continuityIntents'][number]['dimension'],
) {
  return {
    action: '动作',
    camera: '摄影机',
    eyeline: '视线',
    lighting: '光线',
    look: '人物装造',
    prop: '道具',
    screen_direction: '画面方向',
    sound: '声音',
    spatial: '空间',
    story_state: '故事状态',
  }[value];
}

function continuityTransitionLabel(
  value: ShotWorkspace['planVersions'][number]['continuityIntents'][number]['transition'],
) {
  return {
    maintain: '保持',
    must_change: '必须变化',
    unconstrained: '不限制',
    unknown: '待确认',
  }[value];
}

function continuityOutcomeLabel(
  value: StoryboardReleaseWorkspace['continuityReports'][number]['items'][number]['outcome'],
) {
  return {
    fail: '不通过',
    intentional_deviation: '有意偏离',
    pass: '通过',
    unknown: '待确认',
    warning: '需注意',
  }[value];
}

function continuityOverallLabel(
  value: StoryboardReleaseWorkspace['continuityReports'][number]['overallResult'],
) {
  return { fail: '不通过', pass: '通过', unknown: '待确认', warning: '需注意' }[value];
}

function storyboardLifecycleLabel(
  value: StoryboardReleaseWorkspace['releases'][number]['lifecycle'],
) {
  return { released: '已发布', revoked: '已撤回', superseded: '已被新版替代' }[value];
}

function axisStrategyLabel(value: ShotWorkspace['planVersions'][number]['camera']['axisStrategy']) {
  return { cross_with_deviation: '有意越轴', neutral: '中性', preserve: '保持轴线' }[value];
}

function attentionKindLabel(
  value: ShotWorkspace['planVersions'][number]['camera']['focusTarget']['targetKind'],
) {
  return { proposition: '叙事信息', spatial_anchor: '空间位置', story_entity: '人物或物件' }[value];
}

function cameraHeightLabel(value: ShotWorkspace['planVersions'][number]['camera']['cameraHeight']) {
  return {
    aerial: '航拍高度',
    eye_level: '平视',
    high: '高机位',
    low: '低机位',
    overhead: '顶视',
    unknown: '待确认',
  }[value];
}

function screenDirectionLabel(
  value: ShotWorkspace['planVersions'][number]['camera']['screenDirection'],
) {
  return {
    left_to_right: '从左向右',
    neutral: '中性',
    right_to_left: '从右向左',
    unknown: '待确认',
  }[value];
}

function rhythmRoleLabel(value: ShotWorkspace['planVersions'][number]['editorial']['rhythmRole']) {
  return {
    acceleration: '加速',
    breath: '留白',
    emphasis: '强调',
    establish: '建立',
    transition: '过渡',
  }[value];
}

function transitionLabel(
  value: ShotWorkspace['planVersions'][number]['editorial']['transitionIn'],
) {
  return {
    cut: '切',
    dissolve: '叠化',
    fade: '淡入淡出',
    match_cut: '匹配剪辑',
    none: '无',
    wipe: '划变',
  }[value];
}

function controlCapabilityLabel(
  value: ShotWorkspace['planVersions'][number]['capabilityRequirement']['controlCapabilities'][number],
) {
  return {
    camera_path: '摄影机路径',
    character_reference: '人物参考',
    depth: '深度控制',
    end_frame: '结束帧',
    layout: '构图布局',
    location_reference: '场景参考',
    pose: '姿势控制',
    start_frame: '起始帧',
  }[value];
}

function targetMediaLabel(
  value: ShotWorkspace['planVersions'][number]['capabilityRequirement']['targetMedia'],
) {
  return { still_image: '静帧图片', storyboard_image: '分镜图', video: '视频镜头' }[value];
}

function audiblePerspectiveLabel(
  value: ShotWorkspace['planVersions'][number]['sound']['audiblePerspective'],
) {
  return { objective: '客观听觉', subjective: '主观听觉', transitioning: '听觉过渡' }[value];
}
