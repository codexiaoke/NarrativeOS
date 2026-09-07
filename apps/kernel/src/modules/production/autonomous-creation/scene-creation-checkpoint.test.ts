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
  } = {},
) {
  const directing = options.directing ?? 'fresh';
  return {
    formalDirecting: {
      getWorkspace: vi.fn(async () => ({
        scenes: directing === 'missing' ? [] : [{ scene, freshness: { freshness: directing } }],
      })),
    },
    formalShots: {
      getWorkspace: vi.fn(async () => ({
        state: options.shots ?? 'ready',
        currentSequence:
          options.sequence === 'missing' ? null : { validationReport: { readiness: 'ready' } },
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
  it.each(['stale', 'blocked', 'missing'] as const)(
    'restarts %s directing before using later saved work',
    async (directing) => {
      const deps = readers({ directing });
      expect(
        await resolveSceneCreationRestartStage(
          deps as unknown as SceneCreationFormalReaders,
          scene,
          'storyboard_panels',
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
