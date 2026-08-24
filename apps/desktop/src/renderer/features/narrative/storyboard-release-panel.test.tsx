// @vitest-environment jsdom

import type { DirectingWorkspace, StoryboardReleaseWorkspace } from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StoryboardReleasePanel } from './storyboard-release-panel';

const projectId = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const sceneId = '80b2c62f-3625-4500-9300-7a05c7b29ee9';
const reportVersionId = '5ebf96c4-7dce-49d0-80d6-868aa2aefaaa';
const obligationVersionId = '02d09b08-e1ae-4a0a-8034-69d0d292b6b4';
const edgeId = '07453ed5-a038-43e6-8120-4ff1f51671c3';
const timingVersionId = '38809495-153f-4b58-beb9-e1be85d3bd71';
const animaticVersionId = 'be3c522c-eb4a-40de-9cee-0272cae947ae';

afterEach(() => cleanup());

describe('StoryboardReleasePanel', () => {
  it('shows A-exit/condition/B-entry and drives governed release commands', async () => {
    const workspace = workspaceFixture();
    const getStoryboardReleaseWorkspace = vi.fn().mockResolvedValue(workspace);
    const recordContinuityDeviation = vi.fn().mockResolvedValue({});
    const evaluateStoryboardContinuity = vi.fn().mockResolvedValue({});
    const createAnimaticTimeline = vi.fn().mockResolvedValue({});
    const publishStoryboardRelease = vi.fn().mockResolvedValue({});
    const revokeStoryboardRelease = vi.fn().mockResolvedValue({});
    Object.defineProperty(window, 'narrativeOS', {
      configurable: true,
      value: {
        artifacts: {
          import: vi.fn(),
          selectFile: vi.fn().mockResolvedValue(undefined),
        },
        production: {
          createAnimaticTimeline,
          evaluateStoryboardContinuity,
          getDirectingWorkspace: vi.fn().mockResolvedValue(directingFixture()),
          getStoryboardReleaseWorkspace,
          publishStoryboardRelease,
          recordContinuityDeviation,
          revokeStoryboardRelease,
        },
      },
    });

    render(<StoryboardReleasePanel projectId={projectId} />);

    expect(await screen.findByText('A exit：人物位于画面左侧。')).toBeTruthy();
    expect(screen.getByText('must_equal')).toBeTruthy();
    expect(screen.getByText('B entry：人物位于画面右侧。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '记录有意偏离并重评' }));

    await waitFor(() => {
      expect(recordContinuityDeviation).toHaveBeenCalledWith(
        expect.objectContaining({
          continuityObligationVersionId: obligationVersionId,
          continuityReportVersionId: reportVersionId,
          evidencePanelVersionIds: [
            'd637853d-4cd4-43f5-ae8c-f63b94a70bce',
            '5064bef6-251f-4985-8907-893026808841',
          ],
          projectId,
        }),
      );
      expect(evaluateStoryboardContinuity).toHaveBeenCalledWith(
        expect.objectContaining({ expectedCurrentReportVersionId: reportVersionId, projectId }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: '建立下一版 Animatic' }));
    await waitFor(() => {
      expect(createAnimaticTimeline).toHaveBeenCalledWith(
        expect.objectContaining({
          draft: expect.objectContaining({
            expectedCurrentVersionId: animaticVersionId,
            timingPlanVersionId: timingVersionId,
          }),
          projectId,
          scriptSceneId: sceneId,
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: '发布 StoryboardRelease' }));
    await waitFor(() => {
      expect(publishStoryboardRelease).toHaveBeenCalledWith(
        expect.objectContaining({
          animaticTimelineVersionId: animaticVersionId,
          continuityReportVersionId: reportVersionId,
          projectId,
        }),
      );
    });
    expect(screen.getByText('0–72')).toBeTruthy();
    expect(screen.getByText('Manifest abcdefabcdefabcd · Release #1')).toBeTruthy();
  });
});

function directingFixture(): DirectingWorkspace {
  return {
    coveragePlanVersions: [],
    directingProfileVersions: [],
    issues: [],
    projectId,
    sceneDramaticAnalysisVersions: [],
    scenes: [
      {
        currentCoveragePlanVersionId: null,
        currentSceneDramaticAnalysisVersionId: null,
        currentStagingPlanVersionId: null,
        scene: {
          actionBlockIds: [],
          dialogueLineIds: [],
          heading: 'INT. 房间 - 夜',
          order: 0,
          propositionIds: [],
          scriptBeatIds: [],
          scriptSceneId: sceneId,
          storyEntityIds: [],
          version: 1,
        },
        state: 'ready',
      },
    ],
    stagingPlanVersions: [],
    state: 'ready',
    upstream: null,
  } as unknown as DirectingWorkspace;
}

function workspaceFixture(): StoryboardReleaseWorkspace {
  return {
    animaticTimelineVersions: [
      {
        animaticTimelineVersionId: animaticVersionId,
        occurrenceTransitions: [
          {
            recordEndFrameExclusive: 72,
            recordStartFrame: 0,
            sequenceItemId: '526dbce1-3592-4d57-9eb5-a13a37583fa8',
            sourceKind: 'storyboard_timing_plan',
            transitionInFrames: 0,
            transitionOutFrames: 0,
          },
        ],
        panelClips: [
          {
            panelVersionId: 'd637853d-4cd4-43f5-ae8c-f63b94a70bce',
            recordEndFrameExclusive: 72,
            recordStartFrame: 0,
            sequenceItemId: '526dbce1-3592-4d57-9eb5-a13a37583fa8',
          },
        ],
        totalDurationFrames: 72,
        version: 1,
      },
    ],
    continuityReports: [
      {
        contentHash: '1'.repeat(64),
        continuityEdges: [
          {
            continuityEdgeId: edgeId,
            fromPanelVersionId: 'd637853d-4cd4-43f5-ae8c-f63b94a70bce',
            toPanelVersionId: '5064bef6-251f-4985-8907-893026808841',
          },
        ],
        continuityObligations: [
          {
            allowIntentionalDeviation: true,
            constraint: 'must_equal',
            continuityEdgeId: edgeId,
            continuityObligationVersionId: obligationVersionId,
          },
        ],
        continuityReportVersionId: reportVersionId,
        continuityStates: [{}, {}],
        items: [
          {
            continuityEdgeId: edgeId,
            continuityObligationVersionId: obligationVersionId,
            dimension: 'screen_direction',
            fromValue: '人物位于画面左侧。',
            message: '相邻屏幕方向需要解释。',
            outcome: 'warning',
            toValue: '人物位于画面右侧。',
          },
        ],
        overallResult: 'pass',
        ruleVersion: 'nos.storyboard.continuity.pre-generation:v1',
        timingPlanVersionId: timingVersionId,
        version: 2,
      },
    ],
    currentAnimaticTimelineVersionId: animaticVersionId,
    currentContinuityReportVersionId: reportVersionId,
    currentReleaseId: '77af95fc-e641-49d2-afc0-46a6319952d1',
    intentionalDeviations: [],
    issues: [],
    projectId,
    releases: [
      {
        manifestHash: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd',
        releaseSequence: 1,
        storyboardReleaseId: '77af95fc-e641-49d2-afc0-46a6319952d1',
      },
    ],
    scriptSceneRef: { scriptSceneId: sceneId, version: 1 },
    state: 'ready',
  } as unknown as StoryboardReleaseWorkspace;
}
