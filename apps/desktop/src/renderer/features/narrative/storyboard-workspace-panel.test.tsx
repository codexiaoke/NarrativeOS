// @vitest-environment jsdom

import type {
  ArtifactRecord,
  DirectingWorkspace,
  StoryboardDraftContent,
  StoryboardDraftSession,
  StoryboardWorkspace,
} from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StoryboardWorkspacePanel } from './storyboard-workspace-panel';

const projectId = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const sceneId = '80b2c62f-3625-4500-9300-7a05c7b29ee9';
const draftSessionId = 'a2ad3c79-8857-487b-806e-7ae09a1ab2ab';
const panelId = '63315e35-07dc-4634-b03b-2b40c2db50df';
const artifactId = '93546c0d-0bda-4b32-8846-9b463ddc74e7';

afterEach(() => cleanup());

describe('StoryboardWorkspacePanel', () => {
  it('autosaves typed Panel edits with an imported image and explicitly submits', async () => {
    const initialDraft = draftFixture(0, contentFixture());
    const savedDraft = draftFixture(1, {
      ...contentFixture(),
      panels: [
        {
          ...contentFixture().panels[0]!,
          artifact: {
            artifactId,
            expectedSha256: 'a'.repeat(64),
            source: 'imported',
          },
          caption: '确认后的关键动作',
        },
      ],
    });
    const getStoryboardWorkspace = vi
      .fn()
      .mockResolvedValueOnce(workspaceFixture(initialDraft))
      .mockResolvedValueOnce(workspaceFixture(null));
    const saveStoryboardDraft = vi.fn().mockResolvedValue(savedDraft);
    const submitStoryboardDraft = vi.fn().mockResolvedValue({
      draft: { ...savedDraft, state: 'submitted' },
      panelVersions: [{ panelVersionId: crypto.randomUUID() }],
      timingPlanVersion: { version: 1 },
    });
    const artifact = artifactFixture();
    Object.defineProperty(window, 'narrativeOS', {
      configurable: true,
      value: {
        artifacts: {
          import: vi.fn().mockResolvedValue(artifact),
          list: vi.fn().mockResolvedValue([]),
          selectFile: vi.fn().mockResolvedValue({ grantId: crypto.randomUUID() }),
        },
        production: {
          createStoryboardDraft: vi.fn(),
          getDirectingWorkspace: vi.fn().mockResolvedValue(directingFixture()),
          getStoryboardWorkspace,
          saveStoryboardDraft,
          submitStoryboardDraft,
        },
      },
    });

    render(<StoryboardWorkspacePanel projectId={projectId} />);

    const caption = await screen.findByDisplayValue('起始关键帧');
    fireEvent.change(caption, { target: { value: '确认后的关键动作' } });
    fireEvent.click(screen.getByRole('button', { name: '导入图片' }));

    await waitFor(
      () => {
        expect(saveStoryboardDraft).toHaveBeenCalledWith(
          expect.objectContaining({
            content: expect.objectContaining({
              panels: [
                expect.objectContaining({
                  artifact: {
                    artifactId,
                    expectedSha256: 'a'.repeat(64),
                    source: 'imported',
                  },
                  caption: '确认后的关键动作',
                  panelId,
                }),
              ],
            }),
            draftSessionId,
            expectedRevision: 0,
            projectId,
          }),
        );
      },
      { timeout: 2_000 },
    );
    expect(await screen.findByText('draft revision 1', { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '显式提交' }));

    await waitFor(() => {
      expect(submitStoryboardDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          draftSessionId,
          expectedRevision: 1,
          projectId,
        }),
      );
    });
    expect(await screen.findByText('已提交 1 个 Panel，Timing v1。')).toBeTruthy();
  });
});

function contentFixture(): StoryboardDraftContent {
  const shotPlanVersionId = '23bbd926-59ef-4eb2-83d8-a87c014b20f1';
  const sequenceItemId = '4bf4c23d-1f1b-4604-bf25-f98916a8ff82';
  return {
    panels: [
      {
        actionState: '动作开始。',
        anchors: {
          scriptActionBlockIds: ['58085e55-3315-4348-b13f-a5542d90e79f'],
          scriptBeatIds: [],
          scriptDialogueLineIds: [],
          soundIntentOrdinals: [],
        },
        artifact: null,
        caption: '起始关键帧',
        expectedCurrentVersionId: null,
        framing: {
          angleConceptId: null,
          cameraState: '机位保持稳定。',
          compositionConceptIds: [],
          scaleConceptId: 'nos.cinema.concept.master_shot',
        },
        kind: 'start',
        panelId,
        relativeFrame: 0,
        shotId: 'b06346c9-1768-4f95-b5a6-7571467d7da0',
        shotPlanVersionId,
      },
    ],
    timingItems: [
      {
        durationFrames: 72,
        panelIds: [panelId],
        sequenceItemId,
        shotPlanVersionId,
        transitionInFrames: 0,
        transitionOutFrames: 0,
      },
    ],
  };
}

function draftFixture(revision: number, content: StoryboardDraftContent): StoryboardDraftSession {
  return {
    baseShotSequenceVersionId: '32676816-06ef-440f-a022-11564ba31b91',
    createdAt: '2026-08-23T10:00:00.000Z',
    currentCheckpoint: {
      checkpointId: crypto.randomUUID(),
      content,
      contentHash: 'b'.repeat(64),
      createdAt: '2026-08-23T10:00:00.000Z',
      draftRevision: revision,
      draftSessionId,
    },
    draftRevision: revision,
    draftSessionId,
    frameRate: { denominator: 1_001, numerator: 24_000 },
    projectId,
    reason: '手工分镜。',
    scriptSceneRef: { scriptSceneId: sceneId, version: 1 },
    state: 'open',
    submittedAt: null,
    updatedAt: '2026-08-23T10:00:00.000Z',
  };
}

function workspaceFixture(draft: StoryboardDraftSession | null): StoryboardWorkspace {
  return {
    checkpoints: draft === null ? [] : [draft.currentCheckpoint],
    currentDraft: draft,
    currentTimingPlan: null,
    draftSessions: draft === null ? [] : [draft],
    issues: [],
    panelVersions: [],
    projectId,
    scriptSceneRef: { scriptSceneId: sceneId, version: 1 },
    state: 'ready',
    timingPlanVersions: [],
  };
}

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

function artifactFixture(): ArtifactRecord {
  return {
    artifactId,
    byteSize: 128,
    displayName: 'panel.png',
    importedAt: '2026-08-23T10:00:00.000Z',
    mediaType: 'image/png',
    sha256: 'a'.repeat(64),
    state: 'active',
    storeId: crypto.randomUUID(),
    trashedAt: null,
  };
}
