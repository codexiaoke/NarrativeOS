import {
  PROJECT_GET_SETTINGS_CHANNEL,
  PROJECT_UPDATE_SETTINGS_CHANNEL,
} from '@narrativeos/contracts';
import {
  PROJECT_SET_CREATIVE_BRIEF_CHANNEL,
  projectCreativeBriefSchema,
} from '@narrativeos/contracts';
import {
  ARTIFACT_IMPORT_CHANNEL,
  ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL,
  ARTIFACT_SELECT_FILE_CHANNEL,
  CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL,
  NARRATIVE_GET_ONTOLOGY_CHANNEL,
  NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL,
  NARRATIVE_GET_OVERVIEW_CHANNEL,
  NARRATIVE_CREATE_STORY_ENTITY_CHANNEL,
  NARRATIVE_PUBLISH_PLOT_PLAN_CHANNEL,
  NARRATIVE_SAVE_STRUCTURED_SCRIPT_CHANNEL,
  NARRATIVE_SET_CLASSIFICATION_CHANNEL,
  NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_CHANNEL,
  NARRATIVE_START_STORY_AGENT_RUN_CHANNEL,
  NARRATIVE_START_STORY_STAGE_AGENT_RUN_CHANNEL,
  NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL,
  NARRATIVE_RUN_STORY_VALIDATION_CHANNEL,
  PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL,
  PRODUCTION_SAVE_VISUAL_BIBLE_CHANNEL,
  PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL,
  PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL,
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL,
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL,
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL,
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL,
  PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL,
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL,
  PROTOCOL_VERSION,
  PROJECT_CREATE_CHANNEL,
  PROJECT_START_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_GET_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_RESUME_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_CANCEL_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL,
  PROJECT_PUBLISH_DELIVERY_BRIEF_CHANNEL,
  PROJECT_LIST_CHANNEL,
  STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL,
  type ArtifactRecord,
  type DeliveryClassificationSelection,
  type ProjectSummary,
} from '@narrativeos/contracts';
import { randomUUID } from 'node:crypto';
import type {
  InternalKernelRequest,
  InternalKernelResponse,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { registerDesktopIpc } from './ipc';

type IpcHandler = (event: unknown, payload: unknown) => Promise<unknown>;

const electron = vi.hoisted(() => ({
  dialogResult: { canceled: true, filePaths: [] as string[] },
  handlers: new Map<string, IpcHandler>(),
}));

vi.mock('electron', () => ({
  dialog: {
    showOpenDialog: vi.fn(async () => electron.dialogResult),
  },
  ipcMain: {
    handle: (channel: string, handler: IpcHandler) => electron.handlers.set(channel, handler),
    removeHandler: (channel: string) => electron.handlers.delete(channel),
  },
}));

const project: ProjectSummary = {
  createdAt: '2026-08-23T10:00:00.000Z',
  formatVersion: 1,
  name: '星海计划',
  projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
  status: 'active',
};
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.dynamic_comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 24,
    targetEpisodeDurationSeconds: 90,
  },
};
const logger: Logger = {
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
};

beforeEach(() => {
  electron.handlers.clear();
  electron.dialogResult = { canceled: true, filePaths: [] };
  vi.clearAllMocks();
});

describe('desktop project IPC', () => {
  it('forwards the autonomous project creation lifecycle through typed IPC', async () => {
    const runId = randomUUID();
    const baseRun = {
      activeChild: null,
      activeStageId: 'story' as const,
      authorization: 'user_scoped_auto_adopt' as const,
      blocked: null,
      completedAt: null,
      completedStageIds: [],
      createdAt: '2026-09-01T01:00:00.000Z',
      failure: null,
      policy: 'auto_adopt_with_gates' as const,
      progress: {
        episodes: { completed: 0, total: 0 },
        scenes: { completed: 0, total: 0 },
        stages: { completed: 0, total: 3 as const },
      },
      projectId: project.projectId,
      resumeCount: 0,
      runId,
      status: 'running' as const,
      target: 'formal_storyboards' as const,
      updatedAt: '2026-09-01T01:00:01.000Z',
      version: 2,
    };
    const request = vi.fn(async (kernelRequest: InternalKernelRequest) => {
      const cancelled = kernelRequest.operation === 'project.cancelAutonomousCreation';
      const resumed = kernelRequest.operation === 'project.resumeAutonomousCreation';
      return {
        ok: true as const,
        operation: kernelRequest.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: kernelRequest.requestId,
        result: cancelled
          ? {
              ...baseRun,
              activeStageId: null,
              completedAt: '2026-09-01T01:00:02.000Z',
              status: 'cancelled' as const,
              version: 4,
            }
          : resumed
            ? { ...baseRun, resumeCount: 1, version: 3 }
            : baseRun,
      } as InternalKernelResponse;
    });
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const provider = {
      baseUrl: 'http://127.0.0.1:11434/v1',
      modelId: 'local-writer',
      providerId: 'loopback_openai' as const,
    };

    await expect(
      getHandler(PROJECT_START_AUTONOMOUS_CREATION_CHANNEL)(undefined, {
        idempotencyKey: randomUUID(),
        instruction: '一条龙完成故事、逐集正式剧本和全部正式分镜。',
        projectId: project.projectId,
        provider,
        target: 'formal_storyboards',
      }),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'project.startAutonomousCreation',
      result: { runId, status: 'running' },
    });
    await expect(
      getHandler(PROJECT_GET_AUTONOMOUS_CREATION_CHANNEL)(undefined, {
        projectId: project.projectId,
        runId: null,
      }),
    ).resolves.toMatchObject({ ok: true, result: { runId } });
    await expect(
      getHandler(PROJECT_RESUME_AUTONOMOUS_CREATION_CHANNEL)(undefined, {
        idempotencyKey: randomUUID(),
        projectId: project.projectId,
        runId,
      }),
    ).resolves.toMatchObject({ ok: true, result: { resumeCount: 1, runId } });
    await expect(
      getHandler(PROJECT_CANCEL_AUTONOMOUS_CREATION_CHANNEL)(undefined, {
        idempotencyKey: randomUUID(),
        projectId: project.projectId,
        runId,
      }),
    ).resolves.toMatchObject({ ok: true, result: { runId, status: 'cancelled' } });
    expect(request.mock.calls.map(([kernelRequest]) => kernelRequest.operation)).toEqual([
      'project.startAutonomousCreation',
      'project.getAutonomousCreation',
      'project.resumeAutonomousCreation',
      'project.cancelAutonomousCreation',
    ]);

    await expect(
      getHandler(PROJECT_START_AUTONOMOUS_CREATION_CHANNEL)(undefined, {
        databasePath: '/private/project.sqlite',
        idempotencyKey: randomUUID(),
        instruction: '伪造路径。',
        projectId: project.projectId,
        provider,
        target: 'formal_storyboards',
      }),
    ).resolves.toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(request).toHaveBeenCalledTimes(4);
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('forwards the autonomous scene production lifecycle through typed IPC', async () => {
    const scriptSceneId = randomUUID();
    const runId = randomUUID();
    const baseRun = {
      activeStageId: 'directing' as const,
      authorization: 'user_scoped_auto_adopt' as const,
      blocked: null,
      childRunId: null,
      completedAt: null,
      completedStageIds: [],
      createdAt: '2026-09-01T00:00:00.000Z',
      failure: null,
      policy: 'auto_adopt_with_gates' as const,
      progress: { completed: 0, total: 3 as const },
      projectId: project.projectId,
      resumeCount: 0,
      runId,
      scriptSceneId,
      stageAttempt: 0,
      status: 'running' as const,
      target: 'storyboard_formal' as const,
      updatedAt: '2026-09-01T00:00:01.000Z',
      version: 2,
    };
    const request = vi.fn(async (kernelRequest: InternalKernelRequest) => {
      const cancelled = kernelRequest.operation === 'production.cancelAutonomousSceneCreation';
      return {
        ok: true as const,
        operation: kernelRequest.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: kernelRequest.requestId,
        result: cancelled
          ? {
              ...baseRun,
              activeStageId: null,
              completedAt: '2026-09-01T00:00:02.000Z',
              status: 'cancelled' as const,
              version: 3,
            }
          : baseRun,
      } as InternalKernelResponse;
    });
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const provider = {
      baseUrl: 'http://127.0.0.1:11434/v1',
      modelId: 'local-director',
      providerId: 'loopback_openai' as const,
    };

    await expect(
      getHandler(PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL)(undefined, {
        idempotencyKey: randomUUID(),
        instruction: '一次完成当前场的导演、镜头和分镜板。',
        projectId: project.projectId,
        provider,
        scriptSceneId,
        target: 'storyboard_formal',
      }),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'production.startAutonomousSceneCreation',
      result: { runId, status: 'running' },
    });
    await expect(
      getHandler(PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL)(undefined, {
        projectId: project.projectId,
        runId,
        scriptSceneId,
      }),
    ).resolves.toMatchObject({ ok: true, result: { runId } });
    await expect(
      getHandler(PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL)(undefined, {
        idempotencyKey: randomUUID(),
        projectId: project.projectId,
        runId,
      }),
    ).resolves.toMatchObject({ ok: true, result: { runId, status: 'cancelled' } });
    expect(request).toHaveBeenCalledTimes(3);

    await expect(
      getHandler(PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL)(undefined, {
        databasePath: '/private/project.sqlite',
        idempotencyKey: randomUUID(),
        instruction: '伪造路径。',
        projectId: project.projectId,
        provider,
        scriptSceneId,
        target: 'storyboard_formal',
      }),
    ).resolves.toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(request).toHaveBeenCalledTimes(3);
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('forwards the storyboard image generation lifecycle through typed IPC', async () => {
    const runId = randomUUID();
    const scriptSceneId = randomUUID();
    const unitId = randomUUID();
    const baseUnit = {
      artifactId: null,
      boundPanelVersionId: null,
      boundTimingPlanVersionId: null,
      completedAt: null,
      executionRequestId: randomUUID(),
      failure: null,
      originalPanelVersionId: randomUUID(),
      promptHash: 'a'.repeat(64),
      status: 'running' as const,
      unitId,
      updatedAt: '2026-09-01T00:00:01.000Z',
    };
    const baseRun = {
      activeUnitId: unitId,
      blocked: null,
      completedAt: null,
      createdAt: '2026-09-01T00:00:00.000Z',
      currentTimingPlanVersionId: randomUUID(),
      failure: null,
      generationHandoffContentHash: 'b'.repeat(64),
      generationHandoffVersionId: randomUUID(),
      progress: { completed: 0, total: 1 },
      projectId: project.projectId,
      resumeCount: 0,
      runId,
      scriptSceneId,
      status: 'running' as const,
      units: [baseUnit],
      updatedAt: '2026-09-01T00:00:01.000Z',
      version: 2,
    };
    const request = vi.fn(async (kernelRequest: InternalKernelRequest) => {
      const cancelled = kernelRequest.operation === 'production.cancelScenePanelImageGeneration';
      return {
        ok: true as const,
        operation: kernelRequest.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: kernelRequest.requestId,
        result: cancelled
          ? {
              ...baseRun,
              activeUnitId: null,
              completedAt: '2026-09-01T00:00:02.000Z',
              status: 'cancelled' as const,
              units: [
                {
                  ...baseUnit,
                  completedAt: '2026-09-01T00:00:02.000Z',
                  status: 'cancelled' as const,
                },
              ],
              version: 3,
            }
          : baseRun,
      } as InternalKernelResponse;
    });
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const generationHandoffVersionId = baseRun.generationHandoffVersionId;

    await expect(
      getHandler(PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL)(undefined, {
        generationHandoffContentHash: baseRun.generationHandoffContentHash,
        generationHandoffVersionId,
        idempotencyKey: randomUUID(),
        projectId: project.projectId,
        scriptSceneId,
      }),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'production.startScenePanelImageGeneration',
      result: { runId },
    });
    await expect(
      getHandler(PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL)(undefined, {
        projectId: project.projectId,
        runId,
        scriptSceneId,
      }),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'production.getScenePanelImageGeneration',
      result: { runId },
    });
    await expect(
      getHandler(PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL)(undefined, {
        idempotencyKey: randomUUID(),
        projectId: project.projectId,
        runId,
      }),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'production.retryScenePanelImageGeneration',
      result: { runId },
    });
    await expect(
      getHandler(PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL)(undefined, {
        idempotencyKey: randomUUID(),
        projectId: project.projectId,
        runId,
      }),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'production.cancelScenePanelImageGeneration',
      result: { runId, status: 'cancelled' },
    });
    expect(request.mock.calls.map(([kernelRequest]) => kernelRequest.operation)).toEqual([
      'production.startScenePanelImageGeneration',
      'production.getScenePanelImageGeneration',
      'production.retryScenePanelImageGeneration',
      'production.cancelScenePanelImageGeneration',
    ]);

    await expect(
      getHandler(PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL)(undefined, {
        databasePath: '/private/project.sqlite',
        generationHandoffContentHash: baseRun.generationHandoffContentHash,
        generationHandoffVersionId,
        idempotencyKey: randomUUID(),
        projectId: project.projectId,
        scriptSceneId,
      }),
    ).resolves.toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(request).toHaveBeenCalledTimes(4);
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('forwards the latest autonomous story run through a pathless query', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    request.mockImplementation(
      async (kernelRequest) =>
        ({
          ok: true,
          operation: 'narrative.getAutonomousStoryCreation',
          protocolVersion: PROTOCOL_VERSION,
          requestId: kernelRequest.requestId,
          result: {
            activeStageId: 'story_core',
            authorization: 'user_scoped_auto_adopt',
            blocked: null,
            childRunId: null,
            completedAt: null,
            completedStageIds: ['creative_brief'],
            createdAt: '2026-08-31T15:00:00.000Z',
            failure: null,
            policy: 'auto_adopt_with_gates',
            progress: { completed: 1, total: 8 },
            projectId: project.projectId,
            resumeCount: 0,
            runId: '55555555-5555-4555-8555-555555555555',
            stageAttempt: 0,
            status: 'running',
            target: 'story_handoff',
            updatedAt: '2026-08-31T15:01:00.000Z',
            version: 3,
          },
        }) as InternalKernelResponse,
    );
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL)(undefined, {
      projectId: project.projectId,
      runId: null,
    });
    expect(response).toMatchObject({
      ok: true,
      operation: 'narrative.getAutonomousStoryCreation',
      result: { activeStageId: 'story_core', status: 'running' },
    });
    expect(request).toHaveBeenCalledWith({
      operation: 'narrative.getAutonomousStoryCreation',
      payload: { projectId: project.projectId, runId: null },
      protocolVersion: PROTOCOL_VERSION,
      requestId: expect.any(String),
    });

    request.mockClear();
    const rejected = await getHandler(NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL)(undefined, {
      databasePath: '/private/project.sqlite',
      projectId: project.projectId,
      runId: null,
    });
    expect(rejected).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(request).not.toHaveBeenCalled();
    dispose();
  });

  it('rejects arbitrary directing-rule payloads before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL)(undefined, {
      cinematicVocabularyReleaseId: 'nos.cinematic.core:v1',
      directingRulePackReleaseId: 'nos.directing.foundation:v2',
      expectedCurrentBindingVersionId: null,
      idempotencyKey: randomUUID(),
      projectId: project.projectId,
      reason: '伪造自定义执行逻辑。',
      script: 'process.exit(1)',
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'project.bindDirectingKnowledgeRelease',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
  });

  it('rejects untyped Visual Bible payloads before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PRODUCTION_SAVE_VISUAL_BIBLE_CHANNEL)(undefined, {
      draft: { providerPrompt: 'forbidden' },
      idempotencyKey: randomUUID(),
      projectId: project.projectId,
      reason: '伪造请求。',
      scriptReleaseId: randomUUID(),
      visualClassificationVersionId: randomUUID(),
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'production.saveVisualBibleVersion',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('rejects arbitrary directing-plan fields before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL)(undefined, {
      projectId: project.projectId,
      scriptSceneId: null,
      sql: 'SELECT * FROM production_directing_plan_versions',
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'production.getDirectingWorkspace',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('forwards a natural scene-directing request through the typed Kernel protocol', async () => {
    const scriptSceneId = '892c18d4-6055-48c9-8b9c-30b8dad10852';
    const request = vi.fn(async (kernelRequest: InternalKernelRequest) => ({
      ok: true as const,
      operation: 'production.startSceneDirectingAgentRun' as const,
      protocolVersion: PROTOCOL_VERSION,
      requestId: kernelRequest.requestId,
      result: {
        activeRun: null,
        candidateHistory: [],
        latestCandidate: null,
        projectId: project.projectId,
        reviewReadiness: { state: 'none' as const },
        scene: null,
      },
    }));
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const payload = {
      idempotencyKey: randomUUID(),
      instruction: '这一场我想拍得再克制一点，先别解释海上的船影。',
      projectId: project.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-director',
        providerId: 'loopback_openai' as const,
      },
      scriptSceneId,
    };

    const response = await getHandler(PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL)(
      undefined,
      payload,
    );

    expect(response).toMatchObject({
      ok: true,
      operation: 'production.startSceneDirectingAgentRun',
      result: { projectId: project.projectId, reviewReadiness: { state: 'none' } },
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'production.startSceneDirectingAgentRun',
        payload,
        protocolVersion: PROTOCOL_VERSION,
      }),
      { timeoutMilliseconds: 30_000 },
    );
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('rejects untyped scene-directing agent input before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL)(
      undefined,
      {
        idempotencyKey: randomUUID(),
        instruction: '这一场想更安静一点。',
        projectId: project.projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-director',
          providerId: 'loopback_openai',
        },
        scriptSceneId: randomUUID(),
        shell: 'open -a Calculator',
      },
    );

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'production.startSceneDirectingAgentRun',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('lists the current project scene-directing activity through a bounded query', async () => {
    const request = vi.fn(async (kernelRequest: InternalKernelRequest) => ({
      ok: true as const,
      operation: 'production.listSceneDirectingAgentWorkspaces' as const,
      protocolVersion: PROTOCOL_VERSION,
      requestId: kernelRequest.requestId,
      result: {
        items: [],
        projectId: project.projectId,
        truncated: false,
      },
    }));
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL)(
      undefined,
      { limit: 50, projectId: project.projectId },
    );

    expect(response).toMatchObject({
      ok: true,
      operation: 'production.listSceneDirectingAgentWorkspaces',
      result: { items: [], projectId: project.projectId, truncated: false },
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'production.listSceneDirectingAgentWorkspaces',
        payload: { limit: 50, projectId: project.projectId },
        protocolVersion: PROTOCOL_VERSION,
      }),
      { timeoutMilliseconds: 30_000 },
    );
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('forwards an ordinary scene-shot request through the typed Kernel protocol', async () => {
    const scriptSceneId = '892c18d4-6055-48c9-8b9c-30b8dad10852';
    const request = vi.fn(async (kernelRequest: InternalKernelRequest) => ({
      ok: true as const,
      operation: 'production.startSceneShotAgentRun' as const,
      protocolVersion: PROTOCOL_VERSION,
      requestId: kernelRequest.requestId,
      result: {
        activeRun: null,
        candidateHistory: [],
        latestCandidate: null,
        projectId: project.projectId,
        reviewReadiness: { state: 'none' as const },
        scene: null,
      },
    }));
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const payload = {
      idempotencyKey: randomUUID(),
      instruction: '第一集第一场别切太碎，先用一个长镜头跟着他进档案室。',
      projectId: project.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-shot-designer',
        providerId: 'loopback_openai' as const,
      },
      scriptSceneId,
    };
    expect(payload.instruction).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);

    const response = await getHandler(PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL)(
      undefined,
      payload,
    );

    expect(response).toMatchObject({
      ok: true,
      operation: 'production.startSceneShotAgentRun',
      result: { projectId: project.projectId, reviewReadiness: { state: 'none' } },
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'production.startSceneShotAgentRun',
        payload,
        protocolVersion: PROTOCOL_VERSION,
      }),
      { timeoutMilliseconds: 30_000 },
    );
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('forwards an ordinary storyboard-panel request through the typed Kernel protocol', async () => {
    const scriptSceneId = '892c18d4-6055-48c9-8b9c-30b8dad10852';
    const request = vi.fn(async (kernelRequest: InternalKernelRequest) => ({
      ok: true as const,
      operation: 'production.startStoryboardPanelAgentRun' as const,
      protocolVersion: PROTOCOL_VERSION,
      requestId: kernelRequest.requestId,
      result: {
        activeRun: null,
        candidateHistory: [],
        latestCandidate: null,
        projectId: project.projectId,
        reviewReadiness: { state: 'none' as const },
        scene: null,
      },
    }));
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const payload = {
      idempotencyKey: randomUUID(),
      instruction: '第一场先别切太碎，开门和发现档案被动过，各留一张关键画面。',
      projectId: project.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-panel-designer',
        providerId: 'loopback_openai' as const,
      },
      scriptSceneId,
    };
    expect(payload.instruction).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);

    const response = await getHandler(PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL)(
      undefined,
      payload,
    );

    expect(response).toMatchObject({
      ok: true,
      operation: 'production.startStoryboardPanelAgentRun',
      result: { projectId: project.projectId, reviewReadiness: { state: 'none' } },
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'production.startStoryboardPanelAgentRun',
        payload,
        protocolVersion: PROTOCOL_VERSION,
      }),
      { timeoutMilliseconds: 30_000 },
    );
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('rejects arbitrary Storyboard workspace fields before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL)(undefined, {
      projectId: project.projectId,
      scriptSceneId: null,
      sql: 'SELECT * FROM production_storyboard_panel_versions',
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'production.getStoryboardWorkspace',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });
  it('rejects arbitrary Storyboard Release fields before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL)(
      undefined,
      {
        projectId: project.projectId,
        scriptSceneId: null,
        storyboardReleaseId: null,
        sql: 'SELECT * FROM production_storyboard_releases',
      },
    );

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'production.getStoryboardReleaseWorkspace',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });
  it('rejects arbitrary media generation handoff fields before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL)(undefined, {
      projectId: project.projectId,
      scriptSceneId: null,
      sql: 'SELECT * FROM production_scene_media_generation_handoff_versions',
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'production.getSceneMediaGenerationHandoff',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });
  it('rejects forged Delivery Brief classification before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PROJECT_PUBLISH_DELIVERY_BRIEF_CHANNEL)(undefined, {
      deliveryClassification: deliveryClassification,
      projectId: project.projectId,
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'project.publishDeliveryBriefRelease',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('rejects untyped Plot Plan payloads before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_PUBLISH_PLOT_PLAN_CHANNEL)(undefined, {
      projectId: project.projectId,
      sql: 'DROP TABLE narrative_plot_plans',
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'narrative.publishPlotPlanVersion',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('rejects untyped Structured Script payloads before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_SAVE_STRUCTURED_SCRIPT_CHANNEL)(undefined, {
      projectId: project.projectId,
      sql: 'DROP TABLE narrative_structured_scripts',
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'narrative.saveStructuredScriptVersion',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('validates and forwards project settings reads and updates', async () => {
    const project = {
      createdAt: '2026-09-05T00:00:00.000Z',
      formatVersion: 1 as const,
      status: 'active' as const,
      name: '测试项目',
      projectId: randomUUID(),
      creationSource: 'blank' as const,
      deliveryClassification: {
        ...deliveryClassification,
        createdAt: '2026-09-05T00:00:00.000Z',
        createdBy: 'user' as const,
        deliveryClassificationVersionId: randomUUID(),
        projectId: randomUUID(),
        provenance: 'user-confirmed' as const,
        reason: '用户创建',
        reviewStatus: 'accepted' as const,
        version: 1,
        vocabularyReleaseId: 'nos.core.creative:v1' as const,
      },
    };
    const payload = {
      projectId: project.projectId,
      expectedRevision: 0,
      expectedCreativeBriefRevision: 0,
      expectedDeliveryClassificationVersionId:
        project.deliveryClassification.deliveryClassificationVersionId,
      idempotencyKey: randomUUID(),
      patch: { name: '新项目名称' },
    };
    const result = {
      project: { ...project, name: '新项目名称' },
      revision: 1,
      notice: '已有内容保留',
    };
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>(
      async (input) =>
        input.operation === 'project.getSettings'
          ? {
              operation: input.operation,
              protocolVersion: PROTOCOL_VERSION,
              requestId: input.requestId,
              ok: true,
              result: { project, revision: 0 },
            }
          : {
              operation: 'project.updateSettings',
              protocolVersion: PROTOCOL_VERSION,
              requestId: input.requestId,
              ok: true,
              result,
            },
    );
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    try {
      expect(
        await getHandler(PROJECT_GET_SETTINGS_CHANNEL)(undefined, { projectId: project.projectId }),
      ).toMatchObject({ ok: true, result: { project, revision: 0 } });
      expect(
        await getHandler(PROJECT_UPDATE_SETTINGS_CHANNEL)(undefined, {
          ...payload,
          path: '/tmp/forbidden',
        }),
      ).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
      expect(request).toHaveBeenCalledOnce();
      expect(await getHandler(PROJECT_UPDATE_SETTINGS_CHANNEL)(undefined, payload)).toMatchObject({
        ok: true,
        result,
      });
      expect(request).toHaveBeenLastCalledWith(
        expect.objectContaining({ operation: 'project.updateSettings', payload }),
      );
    } finally {
      dispose();
    }
    expect(electron.handlers.size).toBe(0);
  });

  it('validates and forwards creative brief saves through the project command channel', async () => {
    const payload = {
      projectId: randomUUID(),
      idempotencyKey: randomUUID(),
      expectedRevision: 0,
      content: projectCreativeBriefSchema.parse({ synopsis: '一封来自未来的信' }),
    };
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>(
      async (input) => ({
        operation: 'project.setCreativeBrief',
        protocolVersion: PROTOCOL_VERSION,
        requestId: input.requestId,
        ok: true,
        result: { content: payload.content, revision: 1, updatedAt: '2026-09-05T00:00:00.000Z' },
      }),
    );
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const handler = getHandler(PROJECT_SET_CREATIVE_BRIEF_CHANNEL);
    expect(await handler(undefined, { ...payload, unexpected: true })).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(request).not.toHaveBeenCalled();
    expect(await handler(undefined, payload)).toMatchObject({
      ok: true,
      operation: 'project.setCreativeBrief',
      result: { revision: 1, content: payload.content },
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ operation: 'project.setCreativeBrief', payload }),
    );
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('rejects unknown renderer fields before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const handler = getHandler(PROJECT_CREATE_CHANNEL);

    const response = await handler(undefined, {
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef',
      name: '星海计划',
      path: '/private/forged',
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'project.create',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('rejects remote Story Agent providers before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_START_STORY_AGENT_RUN_CHANNEL)(undefined, {
      idempotencyKey: randomUUID(),
      instruction: '改进故事核心。',
      projectId: project.projectId,
      provider: { baseUrl: 'https://api.example.com/v1', modelId: 'remote' },
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'narrative.startStoryAgentRun',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
  });

  it('rejects remote Creative Brief Agent providers before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_CHANNEL)(undefined, {
      idempotencyKey: randomUUID(),
      instruction: '分析创作设定。',
      projectId: project.projectId,
      provider: { baseUrl: 'https://api.example.com/v1', modelId: 'remote' },
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'narrative.startCreativeBriefAgentRun',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
  });

  it('rejects mixed stage-agent payloads before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_START_STORY_STAGE_AGENT_RUN_CHANNEL)(undefined, {
      idempotencyKey: randomUUID(),
      instruction: '创建人物与世界。',
      projectId: project.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-story-model',
        providerId: 'loopback_openai',
      },
      stageId: 'story_core',
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'narrative.startStoryStageAgentRun',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
  });

  it('rejects non-plot stages before forwarding plot-agent requests to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL)(
      undefined,
      {
        idempotencyKey: randomUUID(),
        instruction: '设计剧情结构。',
        projectId: project.projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-story-model',
          providerId: 'loopback_openai',
        },
        stageId: 'storyline',
      },
    );

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'narrative.startStoryPlotStageAgentRun',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
  });

  it('rejects validation requests with mismatched project inputs before Kernel forwarding', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const response = await getHandler(NARRATIVE_RUN_STORY_VALIDATION_CHANNEL)(undefined, {
      expectedCurrentValidationReportVersionId: null,
      expectedPlotPlanVersionId: randomUUID(),
      expectedStoryBaselineId: randomUUID(),
      idempotencyKey: randomUUID(),
      projectId: '../../escape',
      reason: '验证。',
    });
    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'narrative.runStoryValidation',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
  });

  it('builds a versioned request and validates the Kernel response', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    request.mockImplementation(async (kernelRequest) => {
      if (kernelRequest.operation !== 'project.list') {
        throw new Error('Unexpected operation');
      }

      return {
        ok: true,
        operation: kernelRequest.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: kernelRequest.requestId,
        result: { items: [project] },
      };
    });
    registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PROJECT_LIST_CHANNEL)(undefined, { limit: 20 });

    expect(response).toMatchObject({
      ok: true,
      operation: 'project.list',
      result: { items: [project] },
    });
    expect(request).toHaveBeenCalledWith({
      operation: 'project.list',
      payload: { limit: 20 },
      protocolVersion: PROTOCOL_VERSION,
      requestId: expect.any(String),
    });
  });

  it('forwards only the named Narrative overview query', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    request.mockImplementation(async (kernelRequest) => ({
      ok: true,
      operation: 'narrative.getOverview',
      protocolVersion: PROTOCOL_VERSION,
      requestId: kernelRequest.requestId,
      result: null,
    }));
    registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_GET_OVERVIEW_CHANNEL)(undefined, {
      projectId: project.projectId,
    });

    expect(response).toMatchObject({ ok: true, operation: 'narrative.getOverview', result: null });
    expect(request).toHaveBeenCalledWith({
      operation: 'narrative.getOverview',
      payload: { projectId: project.projectId },
      protocolVersion: PROTOCOL_VERSION,
      requestId: expect.any(String),
    });
  });

  it('forwards the versioned creative-document story query', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    request.mockImplementation(async (kernelRequest) => ({
      ok: true,
      operation: 'creativeDocument.getSeriesContext',
      protocolVersion: PROTOCOL_VERSION,
      requestId: kernelRequest.requestId,
      result: {
        characterRelationships: null,
        characters: null,
        project: {
          aspectRatio: deliveryClassification.aspectRatio,
          contentFormTermId: deliveryClassification.contentFormTermId,
          language: deliveryClassification.language,
          name: project.name,
          projectId: project.projectId,
          quality: deliveryClassification.quality,
          structure: deliveryClassification.structure,
        },
        screenplayQuality: {
          coverage: { completedEpisodes: 0, targetEpisodes: 1 },
          episodeReports: [],
          findingCounts: { P0: 0, P1: 0, P2: 0 },
          findings: [],
          ledgers: [],
          status: 'empty',
        },
        screenplayVersions: [],
        screenplays: [],
        story: null,
        storylines: [],
      },
    }));
    registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL)(undefined, {
      projectId: project.projectId,
    });

    expect(response).toMatchObject({
      ok: true,
      operation: 'creativeDocument.getSeriesContext',
      result: { story: null },
    });
    expect(request).toHaveBeenCalledWith({
      operation: 'creativeDocument.getSeriesContext',
      payload: { projectId: project.projectId },
      protocolVersion: PROTOCOL_VERSION,
      requestId: expect.any(String),
    });
  });

  it('forwards only the named Narrative Ontology query', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    request.mockImplementation(async (kernelRequest) => ({
      ok: true,
      operation: 'narrative.getOntology',
      protocolVersion: PROTOCOL_VERSION,
      requestId: kernelRequest.requestId,
      result: { projectId: project.projectId, state: 'not_initialized' },
    }));
    registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_GET_ONTOLOGY_CHANNEL)(undefined, {
      projectId: project.projectId,
    });

    expect(response).toMatchObject({
      ok: true,
      operation: 'narrative.getOntology',
      result: { state: 'not_initialized' },
    });
    expect(request).toHaveBeenCalledWith({
      operation: 'narrative.getOntology',
      payload: { projectId: project.projectId },
      protocolVersion: PROTOCOL_VERSION,
      requestId: expect.any(String),
    });
  });

  it('validates and forwards the named Story Entity command', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    request.mockImplementation(async (kernelRequest) => ({
      error: {
        code: 'CONFLICT',
        message: 'Story Baseline changed or Canon is not writable.',
        retryable: false,
        traceId: kernelRequest.requestId,
      },
      ok: false,
      operation: 'narrative.createStoryEntity',
      protocolVersion: PROTOCOL_VERSION,
      requestId: kernelRequest.requestId,
    }));
    registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const payload = {
      aliases: [],
      canonScopeId: '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f',
      description: '失忆的航海家。',
      displayName: '林舟',
      entityTypeId: 'nos.core.character',
      expectedStoryBaselineId: '5e513641-4cca-4e5b-baba-865908046714',
      idempotencyKey: 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef',
      projectId: project.projectId,
      reason: '创建主角。',
    } as const;

    const response = await getHandler(NARRATIVE_CREATE_STORY_ENTITY_CHANNEL)(undefined, payload);

    expect(response).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });
    expect(request).toHaveBeenCalledWith({
      operation: 'narrative.createStoryEntity',
      payload,
      protocolVersion: PROTOCOL_VERSION,
      requestId: expect.any(String),
    });
  });

  it('validates and forwards only a typed Story Knowledge ChangeSet', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    request.mockImplementation(async (kernelRequest) => ({
      error: {
        code: 'CONFLICT',
        message: 'Canon Revision changed during commit.',
        retryable: false,
        traceId: kernelRequest.requestId,
      },
      ok: false,
      operation: 'storyKnowledge.commitChangeSet',
      protocolVersion: PROTOCOL_VERSION,
      requestId: kernelRequest.requestId,
    }));
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const payload = {
      baseRevisionId: randomUUID(),
      branchId: randomUUID(),
      changeSetId: randomUUID(),
      editIntentId: randomUUID(),
      effects: [],
      events: [],
      evidence: [],
      facts: [],
      idempotencyKey: randomUUID(),
      intent: '新增人物。',
      nodes: [
        {
          description: '守着旧房间的父亲。',
          displayName: '父亲',
          nodeId: randomUUID(),
          nodeRevisionId: randomUUID(),
          nodeTypeKey: 'nos.core.character',
        },
      ],
      origin: 'ai',
      projectId: project.projectId,
      reason: '建立人物。',
      relationships: [],
    } as const;

    const response = await getHandler(STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL)(
      undefined,
      payload,
    );

    expect(response).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });
    expect(request).toHaveBeenCalledWith({
      operation: 'storyKnowledge.commitChangeSet',
      payload,
      protocolVersion: PROTOCOL_VERSION,
      requestId: expect.any(String),
    });

    request.mockClear();
    const rejected = await getHandler(STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL)(undefined, {
      ...payload,
      databasePath: '/private/project.sqlite',
    });
    expect(rejected).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('rejects unknown Story Graph fields before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_CREATE_STORY_ENTITY_CHANNEL)(undefined, {
      aliases: [],
      canonScopeId: '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f',
      databasePath: '/private/workspace.sqlite',
      description: '',
      displayName: '林舟',
      entityTypeId: 'nos.core.character',
      expectedStoryBaselineId: '5e513641-4cca-4e5b-baba-865908046714',
      idempotencyKey: 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef',
      projectId: project.projectId,
      reason: '创建主角。',
    });

    expect(response).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects mixed classification fields before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(NARRATIVE_SET_CLASSIFICATION_CHANNEL)(undefined, {
      canonScopeId: '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f',
      expectedCurrentVersionId: null,
      idempotencyKey: 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef',
      projectId: project.projectId,
      reason: '确认故事分类。',
      selection: {
        primaryGenreTermId: null,
        secondaryGenreTermIds: [],
        settingTermIds: [],
        storyEraTermId: 'nos.narrative.era.unspecified',
        toneTermIds: [],
        worldModeTermId: 'nos.narrative.world.unspecified',
      },
      visualMediumTermId: 'nos.visual.medium.two_d_animation',
      vocabularyReleaseId: 'nos.core.creative:v1',
    });

    expect(response).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects Visual Bible fields before forwarding a Visual Classification command', async () => {
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL)(undefined, {
      deliveryBriefReleaseId: '02f01f84-0e56-47cf-adbf-e579b81fe935',
      expectedCurrentVersionId: null,
      idempotencyKey: 'cce7841d-1b77-4e25-9590-0663d7691040',
      projectId: project.projectId,
      reason: '确认视觉分类。',
      scriptReleaseId: '80b2c62f-3625-4500-9300-7a05c7b29ee9',
      selection: {
        motionStyleTermIds: [],
        paletteMoodTermIds: [],
        realismLevelTermId: 'nos.visual.realism.unspecified',
        renderTechniqueTermIds: [],
        styleFamilyTermIds: [],
        visualMediumTermId: 'nos.visual.medium.unspecified',
      },
      styleBible: { exactColor: '#123456' },
      vocabularyReleaseId: 'nos.core.visual:v1',
    });

    expect(response).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(request).not.toHaveBeenCalled();
  });

  it('keeps selected paths in Main and resolves only a page-bound FileGrant for the Kernel', async () => {
    const { mkdtemp, rm, writeFile } = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-ipc-grant-'));
    const sourcePath = path.join(temporaryRoot, 'reference.txt');
    await writeFile(sourcePath, 'reference', 'utf8');
    electron.dialogResult = { canceled: false, filePaths: [sourcePath] };
    const artifact: ArtifactRecord = {
      artifactId: '184893c1-81b6-4c46-8357-f4a1b70cfdca',
      byteSize: 9,
      displayName: 'reference.txt',
      importedAt: '2026-08-23T10:00:00.000Z',
      mediaType: 'text/plain',
      sha256: 'a'.repeat(64),
      state: 'active',
      storeId: `project:${project.projectId}`,
      trashedAt: null,
    };
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    request.mockImplementation(async (kernelRequest) => ({
      ok: true,
      operation: 'artifact.import',
      protocolVersion: PROTOCOL_VERSION,
      requestId: kernelRequest.requestId,
      result: artifact,
    }));
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    try {
      const selected = (await getHandler(ARTIFACT_SELECT_FILE_CHANNEL)(
        { sender: { id: 41 } },
        undefined,
      )) as { readonly result: { readonly grant: { readonly grantId: string } } };
      expect(JSON.stringify(selected)).not.toContain(sourcePath);
      const imported = await getHandler(ARTIFACT_IMPORT_CHANNEL)(
        { sender: { id: 41 } },
        {
          fileGrantId: selected.result.grant.grantId,
          idempotencyKey: 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef',
          projectId: project.projectId,
        },
      );
      expect(imported).toMatchObject({ ok: true, result: artifact });
      expect(request).toHaveBeenCalledWith(
        expect.objectContaining({
          operation: 'artifact.import',
          payload: expect.objectContaining({
            grant: expect.objectContaining({ sourcePath }),
          }),
        }),
        { timeoutMilliseconds: 30_000 },
      );

      const forged = await getHandler(ARTIFACT_IMPORT_CHANNEL)(
        { sender: { id: 99 } },
        {
          fileGrantId: selected.result.grant.grantId,
          idempotencyKey: 'c4c9813c-1cd3-40d3-a4d9-acb8634d445a',
          projectId: project.projectId,
        },
      );
      expect(forged).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    } finally {
      dispose();
      await rm(temporaryRoot, { force: true, recursive: true });
    }
  });

  it('returns verified image preview bytes without accepting renderer paths', async () => {
    const artifactId = '184893c1-81b6-4c46-8357-f4a1b70cfdca';
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const request = vi.fn<(request: InternalKernelRequest) => Promise<InternalKernelResponse>>();
    request.mockImplementation(
      async (kernelRequest) =>
        ({
          ok: true,
          operation: 'artifact.readImagePreview',
          protocolVersion: PROTOCOL_VERSION,
          requestId: kernelRequest.requestId,
          result: { bytes, mediaType: 'image/png', sha256: 'a'.repeat(64) },
        }) as InternalKernelResponse,
    );
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);

    await expect(
      getHandler(ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL)(undefined, {
        artifactId,
        projectId: project.projectId,
      }),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'artifact.readImagePreview',
      result: { bytes, mediaType: 'image/png' },
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'artifact.readImagePreview',
        payload: { artifactId, projectId: project.projectId },
      }),
      { timeoutMilliseconds: 30_000 },
    );

    await expect(
      getHandler(ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL)(undefined, {
        artifactId,
        projectId: project.projectId,
        relativePath: '/private/generated.png',
      }),
    ).resolves.toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(request).toHaveBeenCalledTimes(1);
    dispose();
    expect(electron.handlers.size).toBe(0);
  });
});

function getHandler(channel: string): IpcHandler {
  const handler = electron.handlers.get(channel);

  if (handler === undefined) {
    throw new Error(`IPC handler is not registered for ${channel}.`);
  }

  return handler;
}
