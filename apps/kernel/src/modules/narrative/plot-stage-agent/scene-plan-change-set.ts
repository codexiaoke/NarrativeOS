import {
  plotPlanDraftSchema,
  type PlotPlanDraft,
  type PlotPlanVersion,
  type StoryPlotStageProposal,
} from '@narrativeos/contracts';

import { NarrativeError } from '../domain/narrative';
import { validatePlotPlanDraft } from '../domain/plot-plan';

type ScenePlanningProposal = Extract<
  StoryPlotStageProposal,
  { readonly stageId: 'scene_planning' }
>;

const MAX_SCENE_ORDINAL = 2_147_483_647;

export interface NextScenePlanningOrdinals {
  readonly nextDiscourseStartOrdinal: number | null;
  readonly nextWorldStartOrdinal: number | null;
}

export function nextScenePlanningOrdinals(
  current: Pick<PlotPlanVersion, 'sceneContracts'>,
): NextScenePlanningOrdinals {
  return {
    nextDiscourseStartOrdinal: nextStartOrdinal(
      current.sceneContracts.map((scene) => scene.discourseRange.startOrdinal),
    ),
    nextWorldStartOrdinal: nextStartOrdinal(
      current.sceneContracts.map((scene) => scene.worldRange.startOrdinal),
    ),
  };
}

export function normalizeScenePlanningProposalOrdinals(
  current: PlotPlanVersion,
  proposal: ScenePlanningProposal,
): ScenePlanningProposal {
  const currentScenes = new Map(
    current.sceneContracts.map((scene) => [scene.sceneContractId, scene]),
  );
  let { nextDiscourseStartOrdinal, nextWorldStartOrdinal } = nextScenePlanningOrdinals(current);

  return {
    ...proposal,
    changeSet: {
      ...proposal.changeSet,
      sceneContractUpserts: proposal.changeSet.sceneContractUpserts.map((scene) => {
        const previous = currentScenes.get(scene.sceneContractId);
        if (previous !== undefined) {
          return {
            ...scene,
            discourseStartOrdinal: previous.discourseRange.startOrdinal,
            worldStartOrdinal: previous.worldRange.startOrdinal,
          };
        }
        const discourseAllocation = allocateNextOrdinal(nextDiscourseStartOrdinal, 'discourse');
        const worldAllocation = allocateNextOrdinal(nextWorldStartOrdinal, 'world');
        nextDiscourseStartOrdinal = discourseAllocation.next;
        nextWorldStartOrdinal = worldAllocation.next;
        return {
          ...scene,
          discourseStartOrdinal: discourseAllocation.value,
          worldStartOrdinal: worldAllocation.value,
        };
      }),
    },
  };
}

export function applyScenePlanningChangeSet(
  current: PlotPlanVersion,
  proposal: ScenePlanningProposal,
): PlotPlanDraft {
  const normalizedProposal = normalizeScenePlanningProposalOrdinals(current, proposal);
  const draft = plotPlanDraftFromVersion(current);
  const removedSceneIds = new Set(normalizedProposal.changeSet.removedSceneContractIds);
  const removedBeatIds = new Set(normalizedProposal.changeSet.removedBeatContractIds);
  const removedTreatmentIds = new Set(normalizedProposal.changeSet.removedSceneTreatmentIds);
  const episodes = new Map(
    draft.episodeContracts.map((episode) => [episode.episodeContractId, episode]),
  );
  const scenes = new Map(
    draft.sceneContracts
      .filter((scene) => !removedSceneIds.has(scene.sceneContractId))
      .map((scene) => [scene.sceneContractId, scene]),
  );
  const beats = new Map(
    draft.beatContracts
      .filter(
        (beat) =>
          !removedBeatIds.has(beat.beatContractId) && !removedSceneIds.has(beat.sceneContractId),
      )
      .map((beat) => [beat.beatContractId, beat]),
  );
  const treatments = new Map(
    draft.sceneTreatments
      .filter(
        (treatment) =>
          !removedTreatmentIds.has(treatment.sceneTreatmentId) &&
          !removedSceneIds.has(treatment.sceneContractId),
      )
      .map((treatment) => [treatment.sceneContractId, treatment]),
  );
  normalizedProposal.changeSet.sceneContractUpserts.forEach((scene) => {
    const targetEpisode = episodes.get(scene.episodeContractId);
    if (targetEpisode === undefined) {
      throw new NarrativeError('VALIDATION_ERROR', 'Scene planning Episode is not in Plot Plan.');
    }
    episodes.forEach((episode, episodeId) => {
      const withoutScene = episode.sceneContractIds.filter(
        (sceneContractId) => sceneContractId !== scene.sceneContractId,
      );
      episodes.set(
        episodeId,
        episodeId === scene.episodeContractId
          ? { ...episode, sceneContractIds: [...withoutScene, scene.sceneContractId] }
          : { ...episode, sceneContractIds: withoutScene },
      );
    });
    const previous = scenes.get(scene.sceneContractId);
    scenes.set(scene.sceneContractId, {
      advancesObligationIds: scene.advancesObligationIds,
      closesObligationIds: scene.closesObligationIds,
      disclosureContract: previous?.disclosureContract ?? {
        allowedReveals: [],
        mustNotRevealPropositionIds: [],
      },
      discourseRange: previous?.discourseRange ?? unitRange(scene.discourseStartOrdinal),
      exitState: scene.exitState,
      forbiddenStoryEventIds: previous?.forbiddenStoryEventIds ?? [],
      goal: scene.goal,
      hook: scene.hook,
      locationStoryEntityId: scene.locationStoryEntityId,
      nextPreconditions: previous?.nextPreconditions ?? [],
      obstacle: scene.obstacle,
      plotThreadIds: scene.plotThreadIds,
      povCharacterId: scene.povCharacterId,
      preconditions: previous?.preconditions ?? [],
      presentCharacterIds: scene.presentCharacterIds,
      productionNotes: previous?.productionNotes ?? '',
      realizationConstraints: previous?.realizationConstraints ?? [],
      requiredActions: scene.requiredActions,
      requiredChoices: previous?.requiredChoices ?? [],
      requiredStoryEventIds: previous?.requiredStoryEventIds ?? [],
      sceneContractId: scene.sceneContractId,
      stateDeltaRequirements: previous?.stateDeltaRequirements ?? [],
      title: scene.title,
      turn: scene.turn,
      worldRange: previous?.worldRange ?? unitRange(scene.worldStartOrdinal),
    });
  });
  normalizedProposal.changeSet.beatContractUpserts.forEach((beat) => {
    const previous = beats.get(beat.beatContractId);
    beats.set(beat.beatContractId, {
      ...beat,
      nextBeatContractId: previous?.nextBeatContractId ?? null,
      previousBeatContractId: previous?.previousBeatContractId ?? null,
      referencedStoryEventIds: previous?.referencedStoryEventIds ?? [],
      stateDeltaRequirements: previous?.stateDeltaRequirements ?? [],
    });
  });
  normalizedProposal.changeSet.sceneTreatmentUpserts.forEach((treatment) => {
    treatments.set(treatment.sceneContractId, treatment);
  });
  const normalizedBeats = normalizeBeatAnchors([...beats.values()]);

  const result = plotPlanDraftSchema.safeParse({
    ...draft,
    beatContracts: normalizedBeats,
    episodeContracts: [...episodes.values()].map((episode) => ({
      ...episode,
      sceneContractIds: episode.sceneContractIds.filter((sceneId) => !removedSceneIds.has(sceneId)),
    })),
    sceneContracts: [...scenes.values()].sort(compareScenes),
    sceneTreatments: [...treatments.values()].sort((left, right) =>
      left.sceneContractId.localeCompare(right.sceneContractId),
    ),
  });
  if (!result.success) {
    const diagnostic = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ')
      .slice(0, 1_500);
    throw new NarrativeError(
      'VALIDATION_ERROR',
      `Scene planning changes do not form a complete Plot Plan: ${diagnostic}`,
    );
  }
  return result.data;
}

export function applyValidatedScenePlanningChangeSet(
  current: PlotPlanVersion,
  proposal: ScenePlanningProposal,
): PlotPlanDraft {
  const draft = applyScenePlanningChangeSet(current, proposal);
  validatePlotPlanDraft(draft, current);
  return draft;
}

function normalizeBeatAnchors(
  beats: readonly PlotPlanDraft['beatContracts'][number][],
): readonly PlotPlanDraft['beatContracts'][number][] {
  const byScene = new Map<string, PlotPlanDraft['beatContracts'][number][]>();
  beats.forEach((beat) =>
    byScene.set(beat.sceneContractId, [...(byScene.get(beat.sceneContractId) ?? []), beat]),
  );
  return [...byScene.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .flatMap(([, sceneBeats]) => {
      const ordered = [...sceneBeats].sort(
        (left, right) =>
          left.order - right.order || left.beatContractId.localeCompare(right.beatContractId),
      );
      return ordered.map((beat, index) => ({
        ...beat,
        nextBeatContractId: ordered[index + 1]?.beatContractId ?? null,
        previousBeatContractId: ordered[index - 1]?.beatContractId ?? null,
      }));
    });
}

function unitRange(startOrdinal: number): {
  readonly endOrdinal: number | null;
  readonly startOrdinal: number;
} {
  return {
    endOrdinal: startOrdinal === 2_147_483_647 ? null : startOrdinal + 1,
    startOrdinal,
  };
}

function nextStartOrdinal(ordinals: readonly number[]): number | null {
  const maximum = ordinals.reduce((current, ordinal) => Math.max(current, ordinal), -1);
  return maximum >= MAX_SCENE_ORDINAL ? null : maximum + 1;
}

function allocateNextOrdinal(
  next: number | null,
  axis: 'discourse' | 'world',
): { readonly next: number | null; readonly value: number } {
  if (next === null) {
    throw new NarrativeError(
      'VALIDATION_ERROR',
      `Scene planning cannot allocate another ${axis} ordinal.`,
    );
  }
  return {
    next: next === MAX_SCENE_ORDINAL ? null : next + 1,
    value: next,
  };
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

function compareScenes(
  left: PlotPlanDraft['sceneContracts'][number],
  right: PlotPlanDraft['sceneContracts'][number],
): number {
  return (
    left.discourseRange.startOrdinal - right.discourseRange.startOrdinal ||
    left.sceneContractId.localeCompare(right.sceneContractId)
  );
}
