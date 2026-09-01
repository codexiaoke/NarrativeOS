import { randomUUID } from 'node:crypto';

import type {
  NarrativeCreateScriptHandoffRequest,
  NarrativeRunStoryValidationRequest,
  PlotPlanDraft,
  PlotPlanVersion,
  ScriptHandoffVersion,
  StoryFinalizationWorkspace,
  StoryValidationFinding,
  StoryValidationReportVersion,
  WorldStateSnapshot,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { NarrativePlotService } from '../application/narrative-plot-service';
import type { NarrativeService } from '../application/narrative-service';
import type { ProjectScopeResolver } from '../application/ports';
import type { TemporalNarrativeGraphService } from '../application/temporal-graph-service';
import { NarrativeError } from '../domain/narrative';
import { missingMentionedCharacterParticipants } from '../domain/event-participant-consistency';
import { currentPlotPlanDiscourseOrdinal } from '../domain/plot-plan';
import type { StoryWorkflowService } from '../workflow/story-workflow-service';
import {
  SqliteStoryFinalizationRepository,
  type FinalizationMutationIds,
} from './sqlite-story-finalization-repository';
import { withStoryValidationRemediation } from './story-validation-remediation';

export class StoryFinalizationService {
  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly narrative: NarrativeService;
      readonly plots: NarrativePlotService;
      readonly projectScopes: ProjectScopeResolver;
      readonly workflows: StoryWorkflowService;
      readonly worldState: TemporalNarrativeGraphService;
    },
  ) {}

  public getWorkspace(projectId: string): Promise<StoryFinalizationWorkspace> {
    return this.#withRepository(projectId, (repository) => repository.getWorkspace());
  }

  public async runValidation(
    input: NarrativeRunStoryValidationRequest['payload'],
  ): Promise<StoryValidationReportVersion> {
    await this.options.workflows.assertAgentStage(input.projectId, 'validation');
    const overview = await this.options.narrative.getOverview(input.projectId);
    const plot = await this.options.plots.get({
      plotPlanVersionId: null,
      projectId: input.projectId,
    });
    if (overview === null || plot.currentVersion === null) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Story and Plot Plan must exist before validation.',
      );
    }
    if (
      overview.currentStoryBaseline.storyBaselineId !== input.expectedStoryBaselineId ||
      plot.currentVersion.plotPlanVersionId !== input.expectedPlotPlanVersionId
    ) {
      throw new NarrativeError('CONFLICT', 'Story inputs changed. Refresh and retry.');
    }

    const [world, analysis] = await Promise.all([
      this.options.worldState.getWorldState({
        branchId: plot.currentVersion.branchId,
        canonScopeId: plot.currentVersion.canonScopeId,
        entityIds: [],
        projectId: input.projectId,
        realityFrameId: plot.currentVersion.realityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: input.expectedStoryBaselineId,
        worldOrdinal: 2_147_483_647,
      }),
      this.options.plots.analyze({
        discourseOrdinal: currentPlotPlanDiscourseOrdinal(plot.currentVersion),
        plotPlanVersionId: input.expectedPlotPlanVersionId,
        projectId: input.projectId,
      }),
    ]);

    const findings: StoryValidationFinding[] = [
      ...blockingStoryGraphConflicts(world.conflicts).map((conflict) => ({
        code: 'STORY_GRAPH_CONFLICT' as const,
        message: `故事图存在未消解冲突：${conflict.predicateDefinitionId}。`,
        ownerId: conflict.assertionIds[0] ?? null,
        ownerKind: 'story_graph' as const,
        severity: 'hard' as const,
      })),
      ...missingEventParticipantFindings(world),
      ...missingSceneEventParticipantFindings(plot.currentVersion, world),
      ...analysis.diagnostics.map((diagnostic) => ({
        code: 'PLOT_DIAGNOSTIC' as const,
        message: diagnostic.message,
        ownerId: diagnostic.ownerId,
        ownerKind:
          diagnostic.ownerKind === 'scene_contract'
            ? ('scene_contract' as const)
            : ('plot_plan' as const),
        severity: 'soft' as const,
      })),
    ].map(withStoryValidationRemediation);
    if (plot.currentVersion.sceneContracts.length === 0) {
      findings.push(
        withStoryValidationRemediation({
          code: 'PLOT_MISSING_SCENES',
          message: '剧情规划缺少完整场景。',
          ownerId: plot.currentVersion.plotPlanVersionId,
          ownerKind: 'plot_plan',
          severity: 'hard',
        }),
      );
    }
    if (plot.currentVersion.beatContracts.length === 0) {
      findings.push(
        withStoryValidationRemediation({
          code: 'PLOT_MISSING_BEATS',
          message: '剧情规划缺少场内节拍。',
          ownerId: plot.currentVersion.plotPlanVersionId,
          ownerKind: 'plot_plan',
          severity: 'hard',
        }),
      );
    }
    if (plot.currentVersion.storyBaseline.storyBaselineId !== input.expectedStoryBaselineId) {
      findings.push(
        withStoryValidationRemediation({
          code: 'PLOT_BASELINE_MISMATCH',
          message: 'Plot Plan 未锁定当前 Story Baseline。',
          ownerId: plot.currentVersion.plotPlanVersionId,
          ownerKind: 'plot_plan',
          severity: 'hard',
        }),
      );
    }

    const result = await this.#withRepository(input.projectId, (repository) =>
      repository.publishReport(input, findings, mutationIds()),
    );
    this.options.logger.info('narrative.story-validation-published', {
      findingCount: result.findings.length,
      projectId: input.projectId,
      status: result.status,
      validationReportVersionId: result.validationReportVersionId,
    });
    return result;
  }

  public async repairSceneEventParticipants(input: {
    readonly idempotencyKey: string;
    readonly projectId: string;
    readonly reason: string;
  }): Promise<{ readonly plotPlanVersionId: string; readonly repaired: boolean }> {
    await this.options.workflows.assertAgentStage(input.projectId, 'scene_planning');
    const overview = await this.options.narrative.getOverview(input.projectId);
    const plot = await this.options.plots.get({
      plotPlanVersionId: null,
      projectId: input.projectId,
    });
    if (overview === null || plot.currentVersion === null) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Story and Plot Plan must exist before deterministic scene repair.',
      );
    }
    const current = plot.currentVersion;
    const world = await this.options.worldState.getWorldState({
      branchId: current.branchId,
      canonScopeId: current.canonScopeId,
      entityIds: [],
      projectId: input.projectId,
      realityFrameId: current.realityFrameId,
      reviewScope: 'accepted',
      storyBaselineId: current.storyBaseline.storyBaselineId,
      worldOrdinal: 2_147_483_647,
    });
    const gaps = missingSceneEventParticipants(current, world);
    if (gaps.length === 0) {
      return { plotPlanVersionId: current.plotPlanVersionId, repaired: false };
    }
    const additions = new Map<string, Set<string>>();
    for (const gap of gaps) {
      const characterIds = additions.get(gap.sceneContractId) ?? new Set<string>();
      characterIds.add(gap.characterId);
      additions.set(gap.sceneContractId, characterIds);
    }
    const draft = plotPlanDraftFromVersion(current);
    const plan: PlotPlanDraft = {
      ...draft,
      sceneContracts: draft.sceneContracts.map((scene) => ({
        ...scene,
        presentCharacterIds: [
          ...scene.presentCharacterIds,
          ...[...(additions.get(scene.sceneContractId) ?? [])]
            .filter((characterId) => !scene.presentCharacterIds.includes(characterId))
            .sort(),
        ],
      })),
    };
    const published = await this.options.plots.publish({
      branchId: current.branchId,
      canonScopeId: current.canonScopeId,
      expectedCurrentPlotPlanVersionId: current.plotPlanVersionId,
      idempotencyKey: input.idempotencyKey,
      plan,
      projectId: input.projectId,
      realityFrameId: current.realityFrameId,
      reason: input.reason,
      storyBaselineId: overview.currentStoryBaseline.storyBaselineId,
    });
    this.options.logger.info('narrative.scene-event-participants-repaired', {
      participantCount: gaps.length,
      plotPlanVersionId: published.plotPlanVersionId,
      projectId: input.projectId,
      sceneCount: additions.size,
    });
    return { plotPlanVersionId: published.plotPlanVersionId, repaired: true };
  }

  public async createHandoff(
    input: NarrativeCreateScriptHandoffRequest['payload'],
  ): Promise<ScriptHandoffVersion> {
    await this.options.workflows.assertAgentStage(input.projectId, 'script_handoff');
    const result = await this.#withRepository(input.projectId, (repository) =>
      repository.createHandoff(input, mutationIds()),
    );
    this.options.logger.info('narrative.script-handoff-created', {
      projectId: input.projectId,
      scriptHandoffVersionId: result.scriptHandoffVersionId,
    });
    return result;
  }

  async #withRepository<T>(
    projectId: string,
    action: (repository: SqliteStoryFinalizationRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteStoryFinalizationRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

export function blockingStoryGraphConflicts(
  conflicts: WorldStateSnapshot['conflicts'],
): WorldStateSnapshot['conflicts'] {
  return conflicts.filter(({ conflictStrategy }) => conflictStrategy !== 'allow_conflict_set');
}

export function missingEventParticipantFindings(
  world: WorldStateSnapshot,
): readonly Omit<StoryValidationFinding, 'remediation'>[] {
  const characters = world.entities.filter(
    (entity) => entity.entityTypeId === 'nos.core.character',
  );
  return world.events.flatMap((event) =>
    missingMentionedCharacterParticipants(event, characters).map((character) => ({
      code: 'EVENT_PARTICIPANT_MISSING' as const,
      message: `故事事件“${event.title}”明确提到人物“${character.displayName}”，但参与者未包含该人物。`,
      ownerId: event.storyEventId,
      ownerKind: 'story_graph' as const,
      severity: 'hard' as const,
    })),
  );
}

export function missingSceneEventParticipantFindings(
  plot: PlotPlanVersion,
  world: WorldStateSnapshot,
): readonly Omit<StoryValidationFinding, 'remediation'>[] {
  return missingSceneEventParticipants(plot, world).map(
    ({ characterId, characterName, eventTitles, sceneContractId, sceneTitle }) => ({
      code: 'PLOT_DIAGNOSTIC' as const,
      message: `场景“${sceneTitle}”的剧情节拍引用事件“${eventTitles.join('、')}”，但事件参与人物“${characterName ?? characterId}”不在场景在场人物中。`,
      ownerId: sceneContractId,
      ownerKind: 'scene_contract' as const,
      severity: 'hard' as const,
    }),
  );
}

export function missingSceneEventParticipants(
  plot: PlotPlanVersion,
  world: WorldStateSnapshot,
): readonly {
  readonly characterId: string;
  readonly characterName: string | null;
  readonly eventTitles: readonly string[];
  readonly sceneContractId: string;
  readonly sceneTitle: string;
}[] {
  const characterNames = new Map(
    world.entities
      .filter((entity) => entity.entityTypeId === 'nos.core.character')
      .map((entity) => [entity.storyEntityId, entity.displayName] as const),
  );
  const events = new Map(world.events.map((event) => [event.storyEventId, event] as const));
  return plot.sceneContracts.flatMap((scene) => {
    const referencedEventIds = new Set([
      ...scene.requiredStoryEventIds,
      ...plot.beatContracts
        .filter((beat) => beat.sceneContractId === scene.sceneContractId)
        .flatMap((beat) => beat.referencedStoryEventIds),
    ]);
    const presentCharacterIds = new Set(scene.presentCharacterIds);
    const missingEventsByCharacter = new Map<string, string[]>();
    for (const eventId of referencedEventIds) {
      const event = events.get(eventId);
      if (event === undefined) continue;
      for (const participant of event.participants) {
        if (
          !characterNames.has(participant.storyEntityId) ||
          presentCharacterIds.has(participant.storyEntityId)
        ) {
          continue;
        }
        missingEventsByCharacter.set(participant.storyEntityId, [
          ...(missingEventsByCharacter.get(participant.storyEntityId) ?? []),
          event.title,
        ]);
      }
    }
    return [...missingEventsByCharacter.entries()].map(([characterId, eventTitles]) => ({
      characterId,
      characterName: characterNames.get(characterId) ?? null,
      eventTitles,
      sceneContractId: scene.sceneContractId,
      sceneTitle: scene.title,
    }));
  });
}

function plotPlanDraftFromVersion(current: PlotPlanVersion): PlotPlanDraft {
  return {
    arcContracts: current.arcContracts.map(stripVersionMetadata),
    beatContracts: current.beatContracts.map(stripVersionMetadata),
    climaxContract: stripVersionMetadata(current.climaxContract),
    dramaticObligations: current.dramaticObligations.map(stripVersionMetadata),
    episodeContracts: current.episodeContracts.map(stripVersionMetadata),
    plotThreads: current.plotThreads.map(stripVersionMetadata),
    sceneContracts: current.sceneContracts.map(stripVersionMetadata),
    sceneTreatments: current.sceneTreatments.map(stripVersionMetadata),
    themeStatement: current.themeStatement,
  };
}

function stripVersionMetadata<
  T extends { readonly createdAt: string; readonly createdBy: 'user'; readonly version: number },
>(value: T): Omit<T, 'createdAt' | 'createdBy' | 'version'> {
  const content: { -readonly [Key in keyof T]?: T[Key] } = { ...value };
  delete content.createdAt;
  delete content.createdBy;
  delete content.version;
  return content as Omit<T, 'createdAt' | 'createdBy' | 'version'>;
}

function mutationIds(): FinalizationMutationIds {
  return {
    auditId: randomUUID(),
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
    stableId: randomUUID(),
    versionId: randomUUID(),
  };
}
