import { describe, expect, it, vi } from 'vitest';
import {
  resolveSceneCreationRestartStage,
  type SceneCreationFormalReaders,
} from './scene-creation-checkpoint';

const scene = { projectId: 'project', scriptSceneId: 'scene' };
function readers(
  options: {
    directing?: 'fresh' | 'stale' | 'blocked' | 'missing';
    shots?: 'ready' | 'stale' | 'empty';
    sequence?: 'ready' | 'missing';
    formalBoard?: boolean;
    released?: boolean;
    totalDurationFrames?: number;
  } = {},
) {
  const directing = options.directing ?? 'fresh';
  return {
    formalDirecting: {
      getWorkspace: vi.fn(async () => ({
        scenes:
          directing === 'missing'
            ? []
            : [{ scene: { ...scene, order: 0 }, freshness: { freshness: directing } }],
      })),
    },
    formalShots: {
      getWorkspace: vi.fn(async () => ({
        state: options.shots ?? 'ready',
        currentSequence:
          options.sequence === 'missing'
            ? null
            : {
                frameRate: { denominator: 1, numerator: 24 },
                totalDurationFrames: options.totalDurationFrames ?? 960,
                validationReport: { readiness: 'ready' },
              },
      })),
    },
    releases: {
      hasCurrentFormalStoryboard: vi.fn(async () => options.formalBoard ?? true),
      getWorkspace: vi.fn(async () => ({
        state: options.released === false ? 'stale' : 'released',
      })),
    },
  };
}

describe('current formal scene checkpoints', () => {
  it('restarts shots when consumer wording changes the current scene duration', async () => {
    const deps = readers({ totalDurationFrames: 2_490 });
    expect(
      await resolveSceneCreationRestartStage(
        deps as unknown as SceneCreationFormalReaders,
        { ...scene, instruction: '继续把第一场做好，整理成40秒。' },
        null,
      ),
    ).toBe('shots');
    expect(deps.releases.hasCurrentFormalStoryboard).not.toHaveBeenCalled();
  });

  it.each(['stale', 'blocked', 'missing'] as const)(
    'stops before model work when explicitly requested downstream depends on %s directing',
    async (directing) => {
      const deps = readers({ directing });
      for (const stage of ['shots', 'storyboard_panels'] as const)
        await expect(
          resolveSceneCreationRestartStage(
            deps as unknown as SceneCreationFormalReaders,
            scene,
            stage,
          ),
        ).rejects.toMatchObject({
          code: 'DEPENDENCY_ERROR',
          message: expect.stringContaining('不会自动重做导演'),
        });
      expect(deps.formalShots.getWorkspace).not.toHaveBeenCalled();
      expect(deps.releases.getWorkspace).not.toHaveBeenCalled();
    },
  );
  it.each([
    { shots: 'stale' as const },
    { shots: 'empty' as const },
    { sequence: 'missing' as const },
  ])('preserves shots when only panels were requested: %j', async (state) => {
    const deps = readers(state);
    await expect(
      resolveSceneCreationRestartStage(
        deps as unknown as SceneCreationFormalReaders,
        scene,
        'storyboard_panels',
      ),
    ).rejects.toMatchObject({
      code: 'DEPENDENCY_ERROR',
      message: expect.stringContaining('不会自动重做镜头'),
    });
    expect(deps.releases.getWorkspace).not.toHaveBeenCalled();
  });
  it.each(['stale', 'blocked', 'missing'] as const)(
    'restarts %s directing only for automatic continuation',
    async (directing) => {
      const deps = readers({ directing });
      expect(
        await resolveSceneCreationRestartStage(
          deps as unknown as SceneCreationFormalReaders,
          scene,
          null,
        ),
      ).toBe('directing');
      expect(deps.formalShots.getWorkspace).not.toHaveBeenCalled();
    },
  );
  it.each([
    { shots: 'stale' as const },
    { shots: 'empty' as const },
    { sequence: 'missing' as const },
  ])('keeps current directing and repairs missing or stale shots: %j', async (state) => {
    const deps = readers(state);
    expect(
      await resolveSceneCreationRestartStage(
        deps as unknown as SceneCreationFormalReaders,
        scene,
        null,
      ),
    ).toBe('shots');
    expect(deps.formalDirecting.getWorkspace).toHaveBeenCalledWith(scene);
    expect(deps.releases.hasCurrentFormalStoryboard).not.toHaveBeenCalled();
  });
  it.each([{ formalBoard: false }, { released: false }])(
    'keeps current shots and repairs stale panels, timing or release: %j',
    async (state) => {
      const deps = readers(state);
      expect(
        await resolveSceneCreationRestartStage(
          deps as unknown as SceneCreationFormalReaders,
          scene,
          null,
        ),
      ).toBe('storyboard_panels');
    },
  );
  it.each([null, 'directing', 'shots', 'storyboard_panels'] as const)(
    'reuses a complete current scene unless the creator explicitly requests %s',
    async (stage) => {
      const deps = readers();
      expect(
        await resolveSceneCreationRestartStage(
          deps as unknown as SceneCreationFormalReaders,
          scene,
          stage,
        ),
      ).toBe(stage);
    },
  );
});
