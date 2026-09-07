import { describe, expect, it } from 'vitest';
import { summarizeProjectShotTiming } from './project-shot-timing';

const scenes = [
  { scriptSceneId: 'room', version: 2, episodeNumber: 1 },
  { scriptSceneId: 'awning', version: 2, episodeNumber: 1 },
];
const sequence = (id: string, frames: number, version = 2) => ({
  scriptSceneRef: { scriptSceneId: id, version },
  totalDurationFrames: frames,
  frameRate: { numerator: 24, denominator: 1 },
});

describe('Project shot timing', () => {
  it('reports the actual 90-second target gap across both current scenes and ignores removed scenes', () => {
    expect(
      summarizeProjectShotTiming({
        structure: { kind: 'single', targetDurationSeconds: 90 },
        scenes,
        currentSequences: [
          sequence('room', 600),
          sequence('awning', 702),
          sequence('deleted', 2400),
        ],
      }),
    ).toMatchObject({
      targetSeconds: 90,
      plannedSeconds: 54.25,
      targetMinusPlannedSeconds: 35.75,
      formalSceneCount: 2,
      plannedSceneCount: 2,
      missingSceneCount: 0,
      status: 'below_target',
      basis: 'current_shot_plan_frames_not_measured_media',
    });
  });

  it('does not claim coverage for absent scenes or a plan tied to an old screenplay scene version', () => {
    expect(
      summarizeProjectShotTiming({
        structure: { kind: 'single', targetDurationSeconds: 90 },
        scenes,
        currentSequences: [sequence('room', 2160, 1)],
      }),
    ).toMatchObject({
      plannedSeconds: 90,
      targetMinusPlannedSeconds: 0,
      missingSceneCount: 1,
      changedScriptSceneCount: 1,
      status: 'incomplete_or_stale',
    });
    expect(
      summarizeProjectShotTiming({
        structure: { kind: 'single', targetDurationSeconds: 90 },
        scenes,
        currentSequences: undefined,
      }),
    ).toMatchObject({ plannedSeconds: null, targetMinusPlannedSeconds: null, status: 'unknown' });
  });

  it('compares episodes separately using rational frame rates instead of giving each scene the whole target', () => {
    const result = summarizeProjectShotTiming({
      structure: { kind: 'series', targetEpisodeCount: 3, targetEpisodeDurationSeconds: 90 },
      scenes: [scenes[0]!, { ...scenes[1]!, episodeNumber: 2 }],
      currentSequences: [
        sequence('room', 2160),
        { ...sequence('awning', 1800), frameRate: { numerator: 30000, denominator: 1001 } },
      ],
    });
    expect(result).toMatchObject({
      targetSeconds: 270,
      plannedSeconds: 150.06,
      targetMinusPlannedSeconds: 119.94,
      missingEpisodeCount: 1,
      episodes: [
        { episodeNumber: 1, targetSeconds: 90, plannedSeconds: 90, status: 'matches_target' },
        { episodeNumber: 2, targetSeconds: 90, plannedSeconds: 60.06, status: 'below_target' },
      ],
    });
  });
});
