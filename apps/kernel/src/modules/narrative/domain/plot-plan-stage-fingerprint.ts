import { createHash } from 'node:crypto';

import type { PlotPlanDraft, PlotPlanVersion } from '@narrativeos/contracts';

type PlotPlanLike = PlotPlanDraft | PlotPlanVersion;

export function plotPlanStageFingerprints(plan: PlotPlanLike): {
  readonly scene: string;
  readonly structure: string;
} {
  return {
    scene: hash({
      beatContracts: plan.beatContracts,
      episodeSceneAssignments: plan.episodeContracts.map((episode) => ({
        episodeContractId: episode.episodeContractId,
        sceneContractIds: episode.sceneContractIds,
      })),
      sceneContracts: plan.sceneContracts,
      sceneTreatments: plan.sceneTreatments,
    }),
    structure: hash({
      arcContracts: plan.arcContracts,
      climaxContract: plan.climaxContract,
      dramaticObligations: plan.dramaticObligations,
      episodeContracts: plan.episodeContracts.map((episode) => ({
        endingHook: episode.endingHook,
        episodeContractId: episode.episodeContractId,
        episodeNumber: episode.episodeNumber,
        logline: episode.logline,
        openingHook: episode.openingHook,
        seasonNumber: episode.seasonNumber,
        targetDurationSeconds: episode.targetDurationSeconds,
        title: episode.title,
      })),
      plotThreads: plan.plotThreads,
      themeStatement: plan.themeStatement,
    }),
  };
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value, omitVersionMetadata)).digest('hex');
}

function omitVersionMetadata(key: string, value: unknown): unknown {
  return key === 'createdAt' || key === 'createdBy' || key === 'version' ? undefined : value;
}
