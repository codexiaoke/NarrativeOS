import { randomUUID } from 'node:crypto';

import type {
  NarrativeCreateScriptHandoffRequest,
  NarrativeRunStoryValidationRequest,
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
      code: 'PLOT_DIAGNOSTIC' as const,
      message: `场景“${scene.title}”的剧情节拍引用事件“${eventTitles.join('、')}”，但事件参与人物“${characterNames.get(characterId) ?? characterId}”不在场景在场人物中。`,
      ownerId: scene.sceneContractId,
      ownerKind: 'scene_contract' as const,
      severity: 'hard' as const,
    }));
  });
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
