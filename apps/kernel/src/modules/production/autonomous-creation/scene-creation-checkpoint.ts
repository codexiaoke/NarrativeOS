import type { AutonomousSceneCreationStageId } from '@narrativeos/contracts';
import type { DirectingPlansService } from '../directing/application/directing-plans-service';
import type { ShotContractsService } from '../storyboard/application/shot-contracts-service';
import type { StoryboardReleaseService } from '../storyboard/application/storyboard-release-service';
import { extractRequestedTotalDurationFrames } from '../storyboard/agent/scene-shot-context-compiler';
import { ProductionStoryboardError } from '../storyboard/domain/storyboard-panels';

export interface SceneCreationFormalReaders {
  readonly formalDirecting: Pick<DirectingPlansService, 'getWorkspace'>;
  readonly formalShots: Pick<ShotContractsService, 'getWorkspace'>;
  readonly releases: Pick<StoryboardReleaseService, 'getWorkspace' | 'hasCurrentFormalStoryboard'>;
}

/** Existence in SQLite is insufficient: reuse only current formal upstream versions. */
export async function resolveSceneCreationRestartStage(
  readers: SceneCreationFormalReaders,
  scene: {
    readonly instruction?: string;
    readonly projectId: string;
    readonly scriptSceneId: string;
  },
  requested: AutonomousSceneCreationStageId | null,
): Promise<AutonomousSceneCreationStageId | null> {
  if (requested === 'directing') return 'directing';
  const directing = await readers.formalDirecting.getWorkspace(scene);
  const current = directing.scenes.find((item) => item.scene.scriptSceneId === scene.scriptSceneId);
  if (current?.freshness.freshness !== 'fresh') {
    if (requested !== null)
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        '当前正式导演调度缺失、过期或存在阻塞，无法沿用来制作下游。此次明确从下游阶段开始，尚未启动任何创作，也不会自动重做导演；请先核对上游来源，按原始委托允许的范围处理。',
      );
    return 'directing';
  }
  if (requested === 'shots') return 'shots';
  const shots = await readers.formalShots.getWorkspace(scene);
  if (shots.state !== 'ready' || shots.currentSequence?.validationReport.readiness !== 'ready') {
    if (requested === 'storyboard_panels')
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        '当前正式镜头缺失、过期或未通过校验，无法沿用来制作分镜板。此次明确从分镜板开始，尚未启动任何创作，也不会自动重做镜头；请先核对上游来源，按原始委托允许的范围处理。',
      );
    return 'shots';
  }
  if (requested === null && scene.instruction !== undefined) {
    const requestedFrames = extractRequestedTotalDurationFrames(
      scene.instruction,
      shots.currentSequence.frameRate,
      current.scene.order,
    );
    if (
      requestedFrames !== null &&
      requestedFrames !== shots.currentSequence.totalDurationFrames
    )
      return 'shots';
  }
  if (requested === 'storyboard_panels') return 'storyboard_panels';
  if (!(await readers.releases.hasCurrentFormalStoryboard(scene.projectId, scene.scriptSceneId)))
    return 'storyboard_panels';
  const release = await readers.releases.getWorkspace({ ...scene, storyboardReleaseId: null });
  return release.state === 'released' ? null : 'storyboard_panels';
}
