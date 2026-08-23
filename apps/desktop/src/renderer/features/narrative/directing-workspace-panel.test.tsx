// @vitest-environment jsdom

import type { DirectingKnowledgeCatalog, DirectingWorkspace } from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DirectingWorkspacePanel } from './directing-workspace-panel';

const projectId = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const sceneId = '80b2c62f-3625-4500-9300-7a05c7b29ee9';
const characterId = '697869a8-eb4c-4ce4-ac83-f90511170607';
const conceptId = 'nos.cinema.concept.master_shot';
const catalog = {
  vocabularyRelease: {
    concepts: [
      {
        conceptId,
        prefLabels: [{ locale: 'zh-CN', value: '主镜头' }],
      },
    ],
  },
} as unknown as DirectingKnowledgeCatalog;

afterEach(() => cleanup());

describe('DirectingWorkspacePanel', () => {
  it('shows the exact upstream gate instead of inventing a plan', async () => {
    expose({
      coveragePlanVersions: [],
      currentProfile: null,
      dramaticAnalysisVersions: [],
      freshness: {
        assessedAt: '2026-08-23T10:00:00.000Z',
        freshness: 'blocked',
        reasons: ['导演计划上游未就绪。'],
      },
      profileVersions: [],
      projectId,
      scenes: [],
      stagingPlanVersions: [],
      state: 'blocked',
      upstream: null,
    });

    render(<DirectingWorkspacePanel projectId={projectId} />);

    expect(await screen.findByText('上游 Release 尚未锁定')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '保存 Profile 版本' })).toBeNull();
  });

  it('submits a typed profile draft locked to the displayed upstream snapshot', async () => {
    const upstream = {
      cinematicVocabularyReleaseId: 'nos.library.cinematic-vocabulary:core:v1',
      deliveryBriefReleaseId: '02f01f84-0e56-47cf-adbf-e579b81fe935',
      directingKnowledgeBindingVersionId: '1a0bd96f-734e-49d0-a935-3f4f1f377b86',
      directingRulePackReleaseId: 'nos.library.directing-rule-pack.foundation:v2',
      scriptReleaseId: '0e47afde-667d-488c-b22a-ef9007ca66fe',
      visualBibleReleaseId: '55c8b712-3158-48eb-a0a3-c55e214b3697',
    };
    const createDirectingProfile = vi.fn().mockResolvedValue({});
    expose(
      {
        coveragePlanVersions: [],
        currentProfile: null,
        dramaticAnalysisVersions: [],
        freshness: {
          assessedAt: '2026-08-23T10:00:00.000Z',
          freshness: 'unknown',
          reasons: ['尚未创建导演档案。'],
        },
        profileVersions: [],
        projectId,
        scenes: [
          {
            coveragePlan: null,
            dramaticAnalysis: null,
            freshness: {
              assessedAt: '2026-08-23T10:00:00.000Z',
              freshness: 'stale',
              reasons: ['需要先建立当前上游对应的导演档案。'],
            },
            scene: {
              actionBlockIds: [],
              dialogueLineIds: [],
              heading: '内景 灯塔 夜',
              order: 0,
              propositionIds: [],
              scriptBeatIds: ['878f8c25-003e-4261-a9a8-116072d941d5'],
              scriptSceneId: sceneId,
              storyEntityIds: [characterId],
              version: 1,
            },
            stagingPlan: null,
          },
        ],
        stagingPlanVersions: [],
        state: 'empty',
        upstream,
      },
      createDirectingProfile,
    );

    render(<DirectingWorkspacePanel projectId={projectId} />);
    fireEvent.click(await screen.findByRole('button', { name: '保存 Profile 版本' }));

    await waitFor(() => {
      expect(createDirectingProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          draft: expect.objectContaining({
            allowedTechniqueConceptIds: [conceptId],
            expectedCurrentVersionId: null,
            narrativePov: 'single_character',
            pointOfViewCharacterIds: [characterId],
          }),
          projectId,
          upstream,
        }),
      );
    });
  });
});

function expose(workspace: DirectingWorkspace, createDirectingProfile = vi.fn()): void {
  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: {
      directingKnowledge: { getCatalog: vi.fn().mockResolvedValue(catalog) },
      production: {
        createCoveragePlan: vi.fn(),
        createDirectingProfile,
        createSceneDramaticAnalysis: vi.fn(),
        createStagingPlan: vi.fn(),
        getDirectingWorkspace: vi.fn().mockResolvedValue(workspace),
      },
    },
  });
}
