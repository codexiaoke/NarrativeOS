// @vitest-environment jsdom

import type { VisualBibleWorkspace } from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VisualBibleEditor } from './visual-bible-editor';

const projectId = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const sceneId = '80b2c62f-3625-4500-9300-7a05c7b29ee9';
const characterId = '697869a8-eb4c-4ce4-ac83-f90511170607';
const locationId = 'f6218864-b666-42bc-89b0-44a1c847a79e';

afterEach(() => cleanup());

describe('VisualBibleEditor', () => {
  it('shows the upstream gate when the workspace is blocked', async () => {
    exposeWorkspace({
      currentReleaseId: null,
      currentVersionId: null,
      projectId,
      referenceArtifacts: [],
      releases: [],
      scenes: [],
      state: 'blocked',
      subjects: [],
      upstream: null,
      versions: [],
    });

    render(<VisualBibleEditor projectId={projectId} />);
    expect(
      await screen.findByText('请先发布 Script Release，并确认当前 Visual Classification。'),
    ).toBeTruthy();
  });

  it('adds typed Character and Location Look editors from locked story subjects', async () => {
    exposeWorkspace({
      currentReleaseId: null,
      currentVersionId: null,
      projectId,
      referenceArtifacts: [],
      releases: [],
      scenes: [{ heading: '内景 灯塔 夜', order: 0, scriptSceneId: sceneId, version: 1 }],
      state: 'empty',
      subjects: [
        {
          displayName: '沈砚',
          storyEntityId: characterId,
          storyEntityVersionId: '3bd95b99-a923-49f6-bb25-6449c9a11cc1',
          subjectKind: 'character',
        },
        {
          displayName: '旧灯塔',
          storyEntityId: locationId,
          storyEntityVersionId: '381a5a29-b30d-4369-a716-43addbb8e51e',
          subjectKind: 'location',
        },
      ],
      upstream: {
        deliveryBriefReleaseId: '02f01f84-0e56-47cf-adbf-e579b81fe935',
        scriptReleaseId: '0e47afde-667d-488c-b22a-ef9007ca66fe',
        visualClassificationVersionId: '55c8b712-3158-48eb-a0a3-c55e214b3697',
      },
      versions: [],
    });

    render(<VisualBibleEditor projectId={projectId} />);
    const characterButton = await screen.findByRole('button', { name: /添加角色 Look/u });
    const locationButton = screen.getByRole('button', { name: /添加地点 Look/u });
    fireEvent.click(characterButton);
    fireEvent.click(locationButton);

    await waitFor(() => {
      expect(screen.getByDisplayValue('沈砚 基础 Look')).toBeTruthy();
      expect(screen.getByDisplayValue('旧灯塔 基础 Look')).toBeTruthy();
    });
    expect(screen.getByText('最小连续性与精确场景绑定')).toBeTruthy();
    expect(screen.getByRole('option', { name: /内景 灯塔 夜/u })).toBeTruthy();
  });
});

function exposeWorkspace(workspace: VisualBibleWorkspace): void {
  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: {
      production: {
        getVisualBible: vi.fn().mockResolvedValue(workspace),
        publishVisualBible: vi.fn(),
        revokeVisualBible: vi.fn(),
        saveVisualBible: vi.fn(),
      },
    },
  });
}
