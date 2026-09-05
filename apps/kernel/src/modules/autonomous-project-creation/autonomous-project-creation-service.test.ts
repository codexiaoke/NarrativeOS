import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type {
  AutonomousProjectCreationRun,
  AutonomousSceneCreationRun,
  AutonomousStoryCreationRun,
  DeliveryClassificationSelection,
  ScreenplayAgentWorkspace,
  StructuredScriptCollection,
  StructuredScriptVersion,
  StoryboardWorkspace,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StructuredScriptService } from '../narrative/application/structured-script-service';
import type { AutonomousStoryCreationService } from '../narrative/autonomous-creation/autonomous-story-creation-service';
import type { ScreenplayAgentService } from '../narrative/screenplay-agent/screenplay-agent-service';
import type { AutonomousSceneCreationService } from '../production/autonomous-creation/autonomous-scene-creation-service';
import type { StoryboardPanelsService } from '../production/storyboard/application/storyboard-panels-service';
import { createWorkspaceProjectService } from '../workspace-project';
import { NarrativeError } from '../narrative/domain/narrative';
import {
  AutonomousProjectCreationService,
  buildAutonomousProjectStoryInstruction,
} from './autonomous-project-creation-service';
import { SqliteAutonomousProjectCreationRepository } from './sqlite-autonomous-project-creation-repository';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.short_drama',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 2,
    targetEpisodeDurationSeconds: 90,
  },
};
const provider = {
  baseUrl: 'http://127.0.0.1:11434/v1',
  modelId: 'qwen3',
  providerId: 'loopback_openai' as const,
};
const storyStages = [
  'creative_brief',
  'story_core',
  'world_building',
  'storyline',
  'plot_structure',
  'scene_planning',
  'validation',
  'script_handoff',
] as const;

afterEach(async () => {
  await Promise.all(
    cleanupPaths.splice(0).map((cleanupPath) => rm(cleanupPath, { force: true, recursive: true })),
  );
});

describe('AutonomousProjectCreationService', () => {
  it('gives every story run the fixed cross-stage structure rules', () => {
    const instruction = buildAutonomousProjectStoryInstruction('完成三集家庭故事。');

    expect(instruction).toContain('数组不能序列化成 JSON 字符串');
    expect(instruction).toContain('每个正式人物都必须进入该事件 participants');
    expect(instruction).toContain('同一个 sceneContractId 只能出现在一个 Episode Contract');
  });

  it('runs story, every episode screenplay, and every scene storyboard under one authorization', async () => {
    const fixture = await createFixture();
    const fakes = createPipelineFakes(fixture.projectId);
    const service = createService(fixture, fakes);

    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '制作两集家庭悬疑短剧并完成所有正式分镜。',
      projectId: fixture.projectId,
      provider,
      target: 'formal_storyboards',
    });
    const completed = await waitForStatus(service, fixture.projectId, started.runId, 'completed');

    expect(completed).toMatchObject({
      completedStageIds: ['story', 'screenplays', 'storyboards'],
      progress: {
        episodes: { completed: 2, total: 2 },
        scenes: { completed: 2, total: 2 },
        stages: { completed: 3, total: 3 },
      },
      status: 'completed',
    });
    expect(fakes.calls.storyStarts).toBe(1);
    expect(fakes.calls.screenplayBatchStarts).toBe(1);
    expect(fakes.calls.screenplayAdoptions).toBe(2);
    expect(fakes.calls.sceneStarts).toEqual(fakes.sceneIds);
    expect(fakes.calls.instructions.every((instruction) => instruction.includes('一条龙'))).toBe(
      true,
    );

    await service.close();
    await fixture.projects.close();
  }, 15_000);

  it('stops after story, Characters and every formal Screenplay for the screenplay target', async () => {
    const fixture = await createFixture();
    const fakes = createPipelineFakes(fixture.projectId);
    const service = createService(fixture, fakes);

    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '完成故事、人物关系和全部正式剧本，暂不制作镜头与分镜。',
      projectId: fixture.projectId,
      provider,
      target: 'formal_screenplays',
    });
    const completed = await waitForStatus(service, fixture.projectId, started.runId, 'completed');

    expect(completed).toMatchObject({
      completedStageIds: ['story', 'screenplays'],
      progress: {
        episodes: { completed: 2, total: 2 },
        scenes: { completed: 0, total: 0 },
        stages: { completed: 2, total: 2 },
      },
      status: 'completed',
      target: 'formal_screenplays',
    });
    expect(fakes.calls.storyStarts).toBe(1);
    expect(fakes.calls.screenplayAdoptions).toBe(2);
    expect(fakes.calls.sceneStarts).toEqual([]);
    expect(fakes.calls.foundationEnsures).toBe(0);

    await service.close();
    await fixture.projects.close();
  }, 15_000);

  it('persists a child blocker and resumes the same parent without losing its scope', async () => {
    const fixture = await createFixture();
    const fakes = createPipelineFakes(fixture.projectId);
    fakes.storyMode.value = 'blocked';
    const service = createService(fixture, fakes);
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '完成故事到正式分镜。',
      projectId: fixture.projectId,
      provider,
      target: 'formal_storyboards',
    });
    const blocked = await waitForStatus(service, fixture.projectId, started.runId, 'blocked');
    expect(blocked.blocked).toMatchObject({ code: 'MODEL_UNAVAILABLE', stageId: 'story' });

    fakes.storyMode.value = 'completed';
    await service.resume({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      runId: started.runId,
    });
    const completed = await waitForStatus(service, fixture.projectId, started.runId, 'completed');
    expect(completed).toMatchObject({ resumeCount: 1, status: 'completed' });
    expect(fakes.calls.storyStarts).toBe(2);

    await service.close();
    await fixture.projects.close();
  }, 15_000);

  it('keeps a blocked run unchanged until its old drive loop has released the repository', async () => {
    const fixture = await createFixture();
    const fakes = createPipelineFakes(fixture.projectId);
    fakes.storyMode.value = 'blocked';
    const service = createService(fixture, fakes);
    const prototype = SqliteAutonomousProjectCreationRepository.prototype;
    const originalBlock = prototype.block;
    const originalClose = prototype.close;
    const originalGet = prototype.getExecution;
    const blockedRepositories = new WeakSet<SqliteAutonomousProjectCreationRepository>();
    let releaseTail!: () => void;
    let tailStarted!: () => void;
    let resumeRead!: () => void;
    const tailGate = new Promise<void>((resolve) => {
      releaseTail = resolve;
    });
    const tailEntered = new Promise<void>((resolve) => {
      tailStarted = resolve;
    });
    const resumeInspected = new Promise<void>((resolve) => {
      resumeRead = resolve;
    });
    let watchingResume = false;
    const blockSpy = vi.spyOn(prototype, 'block').mockImplementation(function (
      this: SqliteAutonomousProjectCreationRepository,
      input,
    ) {
      blockedRepositories.add(this);
      return originalBlock.call(this, input);
    });
    const closeSpy = vi.spyOn(prototype, 'close').mockImplementation(async function (
      this: SqliteAutonomousProjectCreationRepository,
    ) {
      if (blockedRepositories.has(this)) {
        tailStarted();
        await tailGate;
      }
      await originalClose.call(this);
    });
    const getSpy = vi.spyOn(prototype, 'getExecution').mockImplementation(function (
      this: SqliteAutonomousProjectCreationRepository,
      runId,
    ) {
      const result = originalGet.call(this, runId);
      if (watchingResume) {
        watchingResume = false;
        resumeRead();
      }
      return result;
    });
    try {
      const started = await service.start({
        idempotencyKey: randomUUID(),
        instruction: '完成故事和剧本。',
        projectId: fixture.projectId,
        provider,
        target: 'formal_screenplays',
      });
      await tailEntered;
      fakes.storyMode.value = 'completed';
      watchingResume = true;
      const resuming = service.resume({
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
        runId: started.runId,
      });
      await resumeInspected;
      expect(
        (await service.get({ projectId: fixture.projectId, runId: started.runId })).status,
      ).toBe('blocked');
      expect(fakes.calls.storyStarts).toBe(1);
      releaseTail();
      await resuming;
      const completed = await waitForStatus(service, fixture.projectId, started.runId, 'completed');
      expect(completed.resumeCount).toBe(1);
      expect(fakes.calls.storyStarts).toBe(2);
    } finally {
      releaseTail();
      await service.close();
      blockSpy.mockRestore();
      closeSpy.mockRestore();
      getSpy.mockRestore();
      await fixture.projects.close();
    }
  }, 15_000);

  it('returns to story planning when screenplay adoption exposes a missing scene participant', async () => {
    const fixture = await createFixture();
    const fakes = createPipelineFakes(fixture.projectId);
    fakes.sceneContractFailureOnce.value = true;
    const service = createService(fixture, fakes);

    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '完成故事、剧本与全部正式分镜。',
      projectId: fixture.projectId,
      provider,
      target: 'formal_storyboards',
    });
    const completed = await waitForStatus(service, fixture.projectId, started.runId, 'completed');

    expect(completed.status).toBe('completed');
    expect(fakes.calls.storyRepairs).toBe(1);
    expect(fakes.calls.screenplayAdoptions).toBe(3);
    expect(fakes.calls.screenplayBatchStarts).toBe(2);
    await service.close();
    await fixture.projects.close();
  }, 15_000);

  it('blocks a storyboard foundation conflict instead of retrying without progress', async () => {
    const fixture = await createFixture();
    const fakes = createPipelineFakes(fixture.projectId);
    fakes.foundationConflict.value = true;
    const service = createService(fixture, fakes);

    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '完成故事、剧本与全部正式分镜。',
      projectId: fixture.projectId,
      provider,
      target: 'formal_storyboards',
    });
    const blocked = await waitForStatus(service, fixture.projectId, started.runId, 'blocked');

    expect(blocked.blocked).toMatchObject({
      code: 'CONFLICT',
      message: 'Visual Bible is incomplete and cannot be released.',
      stageId: 'storyboards',
    });
    expect(fakes.calls.foundationEnsures).toBe(1);
    await service.close();
    await fixture.projects.close();
  }, 15_000);
});

function createPipelineFakes(projectId: string) {
  const episodeIds: readonly [string, string] = [randomUUID(), randomUUID()];
  const scriptIds: readonly [string, string] = [randomUUID(), randomUUID()];
  const sceneIds: readonly [string, string] = [randomUUID(), randomUUID()];
  const candidateByEpisode = new Map<string, string>(
    episodeIds.map((episodeId) => [episodeId, randomUUID()]),
  );
  const formalScripts = new Map<string, string>();
  const formalSceneIds = new Set<string>();
  let batchId: string | null = null;
  let batchEpisodeIds: string[] = [];
  let storyRunId = randomUUID();
  const storyMode: { value: 'blocked' | 'completed' } = { value: 'completed' };
  const sceneContractFailureOnce = { value: false };
  const foundationConflict = { value: false };
  const calls = {
    foundationEnsures: 0,
    instructions: [] as string[],
    sceneStarts: [] as string[],
    screenplayAdoptions: 0,
    screenplayBatchStarts: 0,
    storyRepairs: 0,
    storyStarts: 0,
  };

  const workspace = (): ScreenplayAgentWorkspace => ({
    activeRun: null,
    candidateHistory: [],
    episodeContractId: null,
    episodes: episodeIds.map((episodeContractId, index) => ({
      episodeContractId,
      episodeNumber: index + 1,
      narrativeRealizationId: formalScripts.has(episodeContractId) ? randomUUID() : null,
      sceneContractIds: [randomUUID()],
      seasonNumber: 1,
      state: formalScripts.has(episodeContractId) ? 'draft' : 'planned',
      structuredScriptVersionId: formalScripts.get(episodeContractId) ?? null,
      title: `第 ${String(index + 1)} 集`,
    })),
    generationBatch:
      batchId === null
        ? null
        : {
            batchId,
            completedAt: batchEpisodeIds.length === 0 ? timestamp() : null,
            createdAt: timestamp(),
            entries: batchEpisodeIds.map((episodeContractId) => ({
              attemptCount: 1,
              candidateId: candidateByEpisode.get(episodeContractId) ?? null,
              entryId: randomUUID(),
              episodeContractId,
              errorCode: null,
              runId: randomUUID(),
              status: 'reviewable' as const,
            })),
            status: batchEpisodeIds.length === 0 ? 'completed' : 'running',
          },
    latestCandidate: null,
    messages: [],
    projectId,
    reviewReadiness: {
      state: batchEpisodeIds.length > 0 ? ('actionable' as const) : ('none' as const),
    },
  });

  const stories: Pick<
    AutonomousStoryCreationService,
    'cancel' | 'get' | 'repairFromDownstream' | 'start'
  > = {
    cancel: async (input) => storyRun('cancelled', input.runId, projectId),
    get: async (input) =>
      storyMode.value === 'blocked'
        ? storyRun('blocked', input.runId ?? storyRunId, projectId)
        : storyRun('completed', input.runId ?? storyRunId, projectId),
    repairFromDownstream: async (input) => {
      calls.storyRepairs += 1;
      calls.instructions.push(input.instruction);
      storyRunId = randomUUID();
      return storyRun('running', storyRunId, projectId);
    },
    start: async (input) => {
      calls.storyStarts += 1;
      calls.instructions.push(input.instruction);
      storyRunId = randomUUID();
      return storyRun('running', storyRunId, projectId);
    },
  };

  const screenplays: Pick<
    ScreenplayAgentService,
    | 'adopt'
    | 'cancelGenerationBatch'
    | 'getWorkspace'
    | 'retryGenerationEntry'
    | 'startGenerationBatch'
  > = {
    adopt: async (input) => {
      calls.screenplayAdoptions += 1;
      if (sceneContractFailureOnce.value) {
        sceneContractFailureOnce.value = false;
        throw new NarrativeError(
          'VALIDATION_ERROR',
          'Dialogue speaker must be present in the mapped Scene Contract.',
        );
      }
      const episodeIndex = episodeIds.findIndex(
        (episodeId) => candidateByEpisode.get(episodeId) === input.candidateId,
      );
      const episodeId = episodeIds[episodeIndex];
      const scriptId = scriptIds[episodeIndex];
      if (episodeId === undefined || scriptId === undefined) throw new Error('Unknown candidate.');
      formalScripts.set(episodeId, scriptId);
      batchEpisodeIds = batchEpisodeIds.filter((candidate) => candidate !== episodeId);
      return {
        script: scriptVersion(projectId, scriptId, sceneIds[episodeIndex] ?? sceneIds[0]),
        workspace: workspace(),
      };
    },
    cancelGenerationBatch: async () => {
      batchId = null;
      batchEpisodeIds = [];
      return workspace();
    },
    getWorkspace: async () => workspace(),
    retryGenerationEntry: async () => workspace(),
    startGenerationBatch: async (input) => {
      calls.screenplayBatchStarts += 1;
      calls.instructions.push(input.instruction);
      batchId = randomUUID();
      batchEpisodeIds = [...input.episodeContractIds];
      return workspace();
    },
  };

  const scripts: Pick<StructuredScriptService, 'get'> = {
    get: async (input) => {
      const index = scriptIds.indexOf(input.structuredScriptVersionId ?? '');
      const scriptId = scriptIds[index];
      const sceneId = sceneIds[index];
      return {
        items:
          scriptId === undefined || sceneId === undefined
            ? []
            : [scriptVersion(projectId, scriptId, sceneId)],
        projectId,
        state: scriptId === undefined ? 'empty' : 'ready',
      } as StructuredScriptCollection;
    },
  };

  const scenes: Pick<AutonomousSceneCreationService, 'cancel' | 'get' | 'start'> = {
    cancel: async (input) => sceneRun('cancelled', projectId, input.runId, sceneIds[0]),
    get: async (input) => {
      formalSceneIds.add(input.scriptSceneId);
      return sceneRun('completed', projectId, input.runId ?? randomUUID(), input.scriptSceneId);
    },
    start: async (input) => {
      calls.sceneStarts.push(input.scriptSceneId);
      calls.instructions.push(input.instruction);
      return sceneRun('running', projectId, randomUUID(), input.scriptSceneId);
    },
  };

  const productionFoundation = {
    ensure: async () => {
      calls.foundationEnsures += 1;
      if (foundationConflict.value) {
        throw new NarrativeError('CONFLICT', 'Visual Bible is incomplete and cannot be released.');
      }
      return {
        deliveryBriefReleaseId: randomUUID(),
        directingKnowledgeBindingVersionId: randomUUID(),
        scriptReleaseId: randomUUID(),
        visualBibleReleaseId: randomUUID(),
        visualClassificationVersionId: randomUUID(),
      };
    },
  };

  const storyboards: Pick<StoryboardPanelsService, 'getWorkspace'> = {
    getWorkspace: async (input) => {
      const formal = input.scriptSceneId !== null && formalSceneIds.has(input.scriptSceneId);
      return {
        checkpoints: [],
        currentDraft: null,
        currentTimingPlan: formal ? { timingPlanVersionId: randomUUID() } : null,
        draftSessions: [],
        issues: [],
        panelVersions: formal ? [{ panelVersionId: randomUUID() }] : [],
        projectId,
        scriptSceneRef: { scriptSceneId: input.scriptSceneId },
        state: formal ? 'ready' : 'empty',
        timingPlanVersions: [],
      } as unknown as StoryboardWorkspace;
    },
  };

  return {
    calls,
    foundationConflict,
    sceneContractFailureOnce,
    sceneIds,
    scenes,
    productionFoundation,
    screenplays,
    scripts,
    stories,
    storyboards,
    storyMode,
  };
}

function createService(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  fakes: ReturnType<typeof createPipelineFakes>,
) {
  return new AutonomousProjectCreationService({
    logger,
    pause: () => Promise.resolve(),
    productionFoundation: fakes.productionFoundation,
    projectScopes: fixture.projects,
    scenes: fakes.scenes,
    screenplays: fakes.screenplays,
    scripts: fakes.scripts,
    stories: fakes.stories,
    storyboards: fakes.storyboards,
  });
}

async function waitForStatus(
  service: AutonomousProjectCreationService,
  projectId: string,
  runId: string,
  status: AutonomousProjectCreationRun['status'],
): Promise<AutonomousProjectCreationRun> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const run = await service.get({ projectId, runId });
    if (run.status === status) return run;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(
    `Timed out waiting for autonomous project status ${status}: ${JSON.stringify(
      await service.get({ projectId, runId }),
    )}`,
  );
}

function storyRun(
  status: AutonomousStoryCreationRun['status'],
  runId: string,
  projectId: string,
): AutonomousStoryCreationRun {
  const completed = status === 'completed';
  const terminal = completed || status === 'cancelled' || status === 'failed';
  return {
    activeStageId: terminal ? null : 'creative_brief',
    authorization: 'user_scoped_auto_adopt',
    blocked:
      status === 'blocked'
        ? {
            code: 'MODEL_UNAVAILABLE',
            message: '文本模型暂时不可用。',
            remediationStageId: 'creative_brief',
          }
        : null,
    childRunId: null,
    completedAt: terminal ? timestamp() : null,
    completedStageIds: completed ? [...storyStages] : [],
    createdAt: timestamp(),
    failure: status === 'failed' ? { code: 'STORY_FAILED', message: '故事生成失败。' } : null,
    policy: 'auto_adopt_with_gates',
    progress: { completed: completed ? 8 : 0, total: 8 },
    projectId,
    resumeCount: 0,
    runId,
    stageAttempt: 0,
    status,
    target: 'story_handoff',
    updatedAt: timestamp(),
    version: 1,
  };
}

function sceneRun(
  status: AutonomousSceneCreationRun['status'],
  projectId: string,
  runId: string,
  scriptSceneId: string,
): AutonomousSceneCreationRun {
  const completed = status === 'completed';
  const terminal = completed || status === 'cancelled' || status === 'failed';
  return {
    activeStageId: terminal ? null : 'directing',
    authorization: 'user_scoped_auto_adopt',
    blocked: null,
    childRunId: null,
    completedAt: terminal ? timestamp() : null,
    completedStageIds: completed ? ['directing', 'shots', 'storyboard_panels'] : [],
    createdAt: timestamp(),
    failure: status === 'failed' ? { code: 'SCENE_FAILED', message: '场景失败。' } : null,
    policy: 'auto_adopt_with_gates',
    progress: { completed: completed ? 3 : 0, total: 3 },
    projectId,
    resumeCount: 0,
    runId,
    scriptSceneId,
    stageAttempt: 0,
    status,
    target: 'storyboard_formal',
    updatedAt: timestamp(),
    version: 1,
  };
}

function scriptVersion(
  projectId: string,
  structuredScriptVersionId: string,
  scriptSceneId: string,
): StructuredScriptVersion {
  return {
    projectId,
    scenes: [{ order: 0, scriptSceneId }],
    structuredScriptVersionId,
  } as StructuredScriptVersion;
}

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-project-flow-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '项目级一条龙编排测试',
  });
  return { projectId: project.projectId, projects };
}

function timestamp(): string {
  return '2026-09-01T03:00:00.000Z';
}
