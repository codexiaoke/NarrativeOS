import type {
  DirectingSceneOption,
  ProjectStructure,
  ShotSequenceVersion,
} from '@narrativeos/contracts';

type Scene = Pick<DirectingSceneOption, 'scriptSceneId' | 'version' | 'episodeNumber'>;

/** Compare targets with current formal scene heads, never sum immutable version history. */
export function summarizeProjectShotTiming(input: {
  readonly structure: ProjectStructure;
  readonly scenes: readonly Scene[];
  readonly currentSequences:
    | readonly Pick<ShotSequenceVersion, 'scriptSceneRef' | 'totalDurationFrames' | 'frameRate'>[]
    | undefined;
}) {
  const structure = input.structure;
  const planned = new Map(
    input.currentSequences?.map((sequence) => [sequence.scriptSceneRef.scriptSceneId, sequence]),
  );
  const targetSeconds =
    structure.kind === 'single'
      ? structure.targetDurationSeconds
      : structure.targetEpisodeCount * structure.targetEpisodeDurationSeconds;
  const scenes = input.scenes.map((scene) => {
    const sequence = planned.get(scene.scriptSceneId);
    return {
      episodeNumber: scene.episodeNumber ?? null,
      sourceMatches: sequence !== undefined && sequence.scriptSceneRef.version === scene.version,
      hasPlan: sequence !== undefined,
      plannedSeconds:
        sequence === undefined
          ? 0
          : (sequence.totalDurationFrames * sequence.frameRate.denominator) /
            sequence.frameRate.numerator,
    };
  });
  const summarize = (items: typeof scenes, target: number) => {
    const plannedSeconds =
      input.currentSequences === undefined
        ? null
        : round(items.reduce((sum, scene) => sum + scene.plannedSeconds, 0));
    return {
      targetSeconds: target,
      plannedSeconds,
      targetMinusPlannedSeconds: plannedSeconds === null ? null : round(target - plannedSeconds),
      formalSceneCount: items.length,
      plannedSceneCount: items.filter((scene) => scene.hasPlan).length,
      missingSceneCount: items.filter((scene) => !scene.hasPlan).length,
      changedScriptSceneCount: items.filter((scene) => scene.hasPlan && !scene.sourceMatches)
        .length,
      status:
        input.currentSequences === undefined
          ? 'unknown'
          : items.length === 0
            ? 'no_formal_scenes'
            : items.some((scene) => !scene.hasPlan || !scene.sourceMatches)
              ? 'incomplete_or_stale'
              : plannedSeconds! < target
                ? 'below_target'
                : plannedSeconds! > target
                  ? 'above_target'
                  : 'matches_target',
    };
  };
  const episodeNumbers = [
    ...new Set(
      scenes.flatMap((scene) => (scene.episodeNumber === null ? [] : [scene.episodeNumber])),
    ),
  ].sort((a, b) => a - b);
  const missingEpisodeCount =
    structure.kind === 'single'
      ? scenes.length === 0
        ? 1
        : 0
      : Math.max(0, structure.targetEpisodeCount - episodeNumbers.length);
  const total = summarize(scenes, targetSeconds);
  return {
    ...total,
    status:
      input.currentSequences !== undefined && scenes.length > 0 && missingEpisodeCount > 0
        ? 'incomplete_or_stale'
        : total.status,
    basis: 'current_shot_plan_frames_not_measured_media',
    targetEpisodeCount: structure.kind === 'single' ? 1 : structure.targetEpisodeCount,
    missingEpisodeCount,
    episodes:
      structure.kind === 'single'
        ? []
        : episodeNumbers.slice(0, 40).map((episodeNumber) => ({
            episodeNumber,
            ...summarize(
              scenes.filter((scene) => scene.episodeNumber === episodeNumber),
              structure.targetEpisodeDurationSeconds,
            ),
          })),
    episodesTruncated: structure.kind === 'series' && episodeNumbers.length > 40,
    note: '这是当前已保存镜头计划与目标的比较，不是实测片长或质量通过。未覆盖场次、来源变化、表演可行性与剪辑须继续核对；差额不能靠字数换算、比例拉伸或空停顿填满。',
  };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
