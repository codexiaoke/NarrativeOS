import type { AutonomousSceneCreationStageId } from '@narrativeos/contracts';
import type { DirectingPlansService } from '../directing/application/directing-plans-service';
import type { ShotContractsService } from '../storyboard/application/shot-contracts-service';
import type { StoryboardReleaseService } from '../storyboard/application/storyboard-release-service';

export interface SceneCreationFormalReaders {
  readonly formalDirecting: Pick<DirectingPlansService, 'getWorkspace'>;
  readonly formalShots: Pick<ShotContractsService, 'getWorkspace'>;
  readonly releases: Pick<StoryboardReleaseService, 'getWorkspace' | 'hasCurrentFormalStoryboard'>;
}

/** Existence in SQLite is insufficient: reuse only current formal upstream versions. */
export async function resolveSceneCreationRestartStage(
  readers: SceneCreationFormalReaders,
  scene: { readonly projectId: string; readonly scriptSceneId: string },
  requested: AutonomousSceneCreationStageId | null,
): Promise<AutonomousSceneCreationStageId | null> {
  if (requested === 'directing') return 'directing';
  const directing = await readers.formalDirecting.getWorkspace(scene);
  const current = directing.scenes.find((item) => item.scene.scriptSceneId === scene.scriptSceneId);
  if (current?.freshness.freshness !== 'fresh') return 'directing';
  if (requested === 'shots') return 'shots';
  const shots = await readers.formalShots.getWorkspace(scene);
  if (shots.state !== 'ready' || shots.currentSequence?.validationReport.readiness !== 'ready')
    return 'shots';
  if (requested === 'storyboard_panels') return 'storyboard_panels';
  if (!(await readers.releases.hasCurrentFormalStoryboard(scene.projectId, scene.scriptSceneId)))
    return 'storyboard_panels';
  const release = await readers.releases.getWorkspace({ ...scene, storyboardReleaseId: null });
  return release.state === 'released' ? null : 'storyboard_panels';
}
