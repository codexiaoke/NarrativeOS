// @vitest-environment jsdom

import type {
  DirectingKnowledgeCatalog,
  DirectingWorkspace,
  ShotWorkspace,
  VisualBibleWorkspace,
} from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ShotWorkspacePanel } from './shot-workspace-panel';

const projectId = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const sceneId = '80b2c62f-3625-4500-9300-7a05c7b29ee9';
const planVersionId = '23bbd926-59ef-4eb2-83d8-a87c014b20f1';
const sequenceId = 'c045be18-2bb9-478e-b970-caf7cac71a70';
const sequenceVersionId = '32676816-06ef-440f-a022-11564ba31b91';
const itemId = '4bf4c23d-1f1b-4604-bf25-f98916a8ff82';

afterEach(() => cleanup());

describe('ShotWorkspacePanel', () => {
  it('renders occurrence identity and submits a typed Sequence version', async () => {
    const createShotSequence = vi.fn().mockResolvedValue({});
    const shotWorkspace = workspaceFixture();
    Object.defineProperty(window, 'narrativeOS', {
      configurable: true,
      value: {
        directingKnowledge: {
          getCatalog: vi.fn().mockResolvedValue({
            vocabularyRelease: { concepts: [{ conceptId: 'nos.cinema.concept.master_shot' }] },
          } as unknown as DirectingKnowledgeCatalog),
        },
        production: {
          createShotPlan: vi.fn(),
          createShotSequence,
          getDirectingWorkspace: vi.fn().mockResolvedValue(directingFixture()),
          getShotWorkspace: vi.fn().mockResolvedValue(shotWorkspace),
          getVisualBible: vi.fn().mockResolvedValue({
            currentReleaseId: null,
            currentVersionId: null,
            releases: [],
            versions: [],
          } as unknown as VisualBibleWorkspace),
          mergeShots: vi.fn(),
          reorderShotSequence: vi.fn(),
          splitShot: vi.fn(),
        },
        projects: {
          getDeliveryBriefs: vi.fn().mockResolvedValue({ currentReleaseId: null, items: [] }),
        },
      },
    });

    render(<ShotWorkspacePanel projectId={projectId} />);

    expect(await screen.findByText('SH001')).toBeTruthy();
    expect(screen.getByText('72 帧 · Plan v1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '同步 current Plans' }));

    await waitFor(() => {
      expect(createShotSequence).toHaveBeenCalledWith(
        expect.objectContaining({
          draft: expect.objectContaining({
            expectedCurrentVersionId: sequenceVersionId,
            items: [
              expect.objectContaining({
                existingSequenceItemId: itemId,
                shotPlanVersionId: planVersionId,
              }),
            ],
            scriptSceneRef: { scriptSceneId: sceneId, version: 1 },
            shotSequenceId: sequenceId,
          }),
          projectId,
        }),
      );
    });
  });
});

function directingFixture(): DirectingWorkspace {
  return {
    projectId,
    scenes: [
      {
        scene: {
          heading: '内景 灯塔 夜',
          order: 0,
          scriptSceneId: sceneId,
          version: 1,
        },
      },
    ],
  } as DirectingWorkspace;
}

function workspaceFixture(): ShotWorkspace {
  return {
    currentSequence: {
      frameRate: { denominator: 1_001, numerator: 24_000 },
      items: [
        {
          ordinal: 0,
          productionCode: 'SH001',
          sequenceItemId: itemId,
          shotPlanVersionId: planVersionId,
          targetDurationFrames: 72,
          transitionIn: 'cut',
          transitionOut: 'cut',
        },
      ],
      scriptSceneRef: { scriptSceneId: sceneId, version: 1 },
      shotSequenceId: sequenceId,
      shotSequenceVersionId: sequenceVersionId,
      totalDurationFrames: 72,
      version: 1,
    },
    freshness: { readiness: 'ready' },
    planVersions: [
      {
        createdAt: '2026-08-23T10:00:00.000Z',
        editorial: { transitionIn: 'cut', transitionOut: 'cut' },
        purpose: '保护关键表演转折。',
        shotId: 'b06346c9-1768-4f95-b5a6-7571467d7da0',
        shotPlanVersionId: planVersionId,
        timing: { targetDurationFrames: 72 },
        version: 1,
      },
    ],
    projectId,
    sceneRef: { scriptSceneId: sceneId, version: 1 },
    sequenceVersions: [],
    state: 'ready',
    upstream: {
      coveragePlanVersionId: 'f8d9289c-d95f-44eb-8955-97f6b55d85d1',
    },
  } as unknown as ShotWorkspace;
}
