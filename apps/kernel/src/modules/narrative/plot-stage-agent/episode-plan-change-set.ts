import {
  plotPlanDraftSchema,
  type PlotPlanDraft,
  type PlotPlanVersion,
  type StoryPlotStageProposal,
} from '@narrativeos/contracts';

import { NarrativeError } from '../domain/narrative';

type EpisodeExpansionProposal = Extract<
  StoryPlotStageProposal,
  { readonly proposalKind: 'episode_expansion' }
>;

export function applyEpisodeExpansionChangeSet(
  current: PlotPlanVersion,
  proposal: EpisodeExpansionProposal,
  targetEpisodeDurationSeconds: number,
): PlotPlanDraft {
  const draft = plotPlanDraftFromVersion(current);
  const existingEpisodes = [...draft.episodeContracts].sort(compareEpisodes);
  const additions = [...proposal.changeSet.episodeContractUpserts].sort(compareEpisodes);
  const existingCount = existingEpisodes.length;
  const targetCount = proposal.changeSet.targetEpisodeCount;
  const expectedAdditionCount = Math.min(4, targetCount - existingCount);
  const lastEpisode = existingEpisodes.at(-1);

  if (lastEpisode === undefined || targetCount <= existingCount) {
    throw validationError(
      'Episode expansion target must be greater than the current episode count.',
    );
  }
  if (additions.length !== expectedAdditionCount) {
    throw validationError('Episode expansion must fill exactly the next bounded batch.');
  }

  const existingIds = new Set(existingEpisodes.map((episode) => episode.episodeContractId));
  const expectedStart = lastEpisode.episodeNumber + 1;
  additions.forEach((episode, index) => {
    if (existingIds.has(episode.episodeContractId)) {
      throw validationError('Episode expansion cannot overwrite an existing Episode.');
    }
    if (
      episode.seasonNumber !== lastEpisode.seasonNumber ||
      episode.episodeNumber !== expectedStart + index
    ) {
      throw validationError(
        'Episode expansion numbers must continue the current season without gaps.',
      );
    }
    if (episode.sceneContractIds.length > 0) {
      throw validationError(
        'Episode expansion cannot attach Scene Contracts before scene planning.',
      );
    }
    if (episode.targetDurationSeconds !== targetEpisodeDurationSeconds) {
      throw validationError('Episode expansion must match the project delivery episode duration.');
    }
  });

  const throughEpisodeNumber = expectedStart + additions.length - 1;
  const isComplete = existingCount + additions.length === targetCount;
  if (
    proposal.coverage.fromEpisodeNumber !== expectedStart ||
    proposal.coverage.throughEpisodeNumber !== throughEpisodeNumber ||
    proposal.coverage.status !== (isComplete ? 'complete' : 'in_progress') ||
    proposal.coverage.nextEpisodeNumber !== (isComplete ? null : throughEpisodeNumber + 1)
  ) {
    throw validationError('Episode expansion coverage does not match the submitted batch.');
  }

  const result = plotPlanDraftSchema.safeParse({
    ...draft,
    episodeContracts: [...existingEpisodes, ...additions],
  });
  if (!result.success) {
    throw validationError(
      `Episode expansion does not form a complete Plot Plan: ${result.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; ')
        .slice(0, 1_200)}`,
    );
  }
  return result.data;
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

function compareEpisodes(
  left: PlotPlanDraft['episodeContracts'][number],
  right: PlotPlanDraft['episodeContracts'][number],
): number {
  return (
    left.seasonNumber - right.seasonNumber ||
    left.episodeNumber - right.episodeNumber ||
    left.episodeContractId.localeCompare(right.episodeContractId)
  );
}

function validationError(message: string): NarrativeError {
  return new NarrativeError('VALIDATION_ERROR', message);
}
