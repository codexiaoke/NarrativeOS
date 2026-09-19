import { randomUUID } from 'node:crypto';
import {
  PROTOCOL_VERSION,
  productionCreativeSourceSchema,
  PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION,
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { expect, it, vi } from 'vitest';
import { ProjectDirectingToolService } from './project-directing-tool-service';

it.each([false, true])(
  'resolves canonical scene locators and reads or waits for the same durable task (wait=%s)',
  async (wait) => {
    const projectId = randomUUID();
    const documentId = randomUUID();
    const versionId = randomUUID();
    const sources = [1, 2].map((episodeNumber, index) => ({
      documentId,
      versionId,
      episodeNumber,
      episodeTitle: `第 ${episodeNumber} 集`,
      sceneNumber: 1,
      sceneKey: `scene_${episodeNumber}`,
      scriptSceneId: randomUUID(),
      revision: 1,
      contentHash: String(index).repeat(64),
    }));
    const creativeSource = productionCreativeSourceSchema.parse({
      kind: 'creative_documents',
      documents: [{ documentId, versionId, documentType: 'episode_screenplay' }],
      deliveryClassificationVersionId: randomUUID(),
      designFingerprint: 'a'.repeat(64),
      fingerprint: 'b'.repeat(64),
      scenes: sources,
    });
    const scenes = sources.map((source, order) => ({
      scene: {
        scriptSceneId: source.scriptSceneId,
        version: 1,
        order,
        heading: '外景 渡口 黄昏',
        actionBlockIds: [],
        dialogueLineIds: [],
        propositionIds: [],
        scriptBeatIds: [],
        storyEntityIds: [],
        episodeNumber: source.episodeNumber,
        sceneNumber: 1,
        sceneKey: source.sceneKey,
        episodeTitle: source.episodeTitle,
      },
      dramaticAnalysis: null,
      stagingPlan: null,
      coveragePlan: null,
      freshness: { assessedAt: '2026-09-07T00:00:00.000Z', freshness: 'unknown', reasons: [] },
    }));
    const taskId = randomUUID();
    let taskReads = 0;
    const request = vi.fn(
      async (message: {
        operation: string;
        requestId: string;
        payload: { scriptSceneId?: string; runId?: string | null };
      }) => {
        let result: unknown;
        if (message.operation === PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION)
          result = {
            projectId,
            state: 'empty',
            currentProfile: null,
            profileVersions: [],
            dramaticAnalysisVersions: [],
            stagingPlanVersions: [],
            coveragePlanVersions: [],
            scenes,
            freshness: {
              assessedAt: '2026-09-07T00:00:00.000Z',
              freshness: 'unknown',
              reasons: [],
            },
            upstream: {
              creativeSource,
              scriptReleaseId: null,
              visualBibleReleaseId: null,
              deliveryBriefReleaseId: null,
              directingKnowledgeBindingVersionId: null,
              cinematicVocabularyReleaseId: 'cinema-v1',
              directingRulePackReleaseId: 'rules-v1',
            },
          };
        else if (message.operation === PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_OPERATION)
          result = {
            projectId,
            activeRun: null,
            latestCandidate: null,
            candidateHistory: [],
            reviewReadiness: { state: 'none' },
            scene: scenes.find(
              (scene) => scene.scene.scriptSceneId === message.payload.scriptSceneId,
            )!.scene,
          };
        else if (message.operation === PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION) {
          const completed = ++taskReads > 1;
          expect(message.payload.runId).toBe(completed ? taskId : null);
          result = {
            runId: taskId,
            projectId,
            scriptSceneId: sources[1]!.scriptSceneId,
            activeStageId: completed ? null : 'shots',
            authorization: 'user_scoped_auto_adopt',
            policy: 'auto_adopt_with_gates',
            blocked: null,
            failure: null,
            childRunId: completed ? null : randomUUID(),
            createdAt: '2026-09-07T00:00:00.000Z',
            updatedAt: '2026-09-07T00:00:00.000Z',
            completedAt: completed ? '2026-09-07T00:00:00.000Z' : null,
            completedStageIds: completed
              ? ['directing', 'shots', 'storyboard_panels']
              : ['directing'],
            progress: { completed: completed ? 3 : 1, total: 3 },
            resumeCount: 0,
            stageAttempt: completed ? 0 : 1,
            status: completed ? 'completed' : 'running',
            target: 'storyboard_formal',
            version: taskReads,
          };
        } else throw new Error(`Unexpected legacy operation: ${message.operation}`);
        return {
          ok: true,
          operation: message.operation,
          requestId: message.requestId,
          protocolVersion: PROTOCOL_VERSION,
          result,
        };
      },
    );
    const service = new ProjectDirectingToolService(
      { request } as unknown as KernelClient,
      projectId,
    );
    const result = await service.getScene({ episodeNumber: 2, sceneNumber: 1 });
    expect(result.scene).toMatchObject({ episodeNumber: 2, sceneNumber: 1 });
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({ payload: { projectId, scriptSceneId: sources[1]!.scriptSceneId } }),
    );
    await expect(service.getScene({ episodeNumber: 2, sceneNumber: 2 })).rejects.toMatchObject({
      code: 'SCRIPT_SCENE_NOT_FOUND',
    });
    const repeated = await service.autonomouslyRemakeScene(
      { episodeNumber: 2, sceneNumber: 1 },
      '继续做下一场。',
      { baseUrl: 'http://127.0.0.1:11434/v1', modelId: 'qwen3', providerId: 'loopback_openai' },
      null,
      new AbortController().signal,
      'auto',
      () => 'repeat',
    );
    expect(repeated).toMatchObject({
      status: 'completed',
      repeatedDispatch: true,
      message: expect.stringContaining('未新增生成'),
    });
    taskReads = 0;
    const task = await service.getSceneTask(
      { episodeNumber: 2, sceneNumber: 1 },
      wait ? new AbortController().signal : undefined,
    );
    expect(task).toMatchObject({ status: wait ? 'completed' : 'running', waitExpired: false });
    expect(taskReads).toBe(wait ? 2 : 1);
    taskReads = 0;
    const continued = await service.autonomouslyRemakeScene(
      { episodeNumber: 2, sceneNumber: 1 },
      '继续完成已委托的这场文字制作。',
      { baseUrl: 'http://127.0.0.1:11434/v1', modelId: 'qwen3', providerId: 'loopback_openai' },
      null,
      new AbortController().signal,
    );
    expect(continued).toMatchObject({
      status: 'completed',
      waitExpired: false,
      remainingStages: [],
      completedOrReusedStages: ['场面导演', '镜头设计', '文字分镜、连续性与文字时间轴'],
      issue: null,
      issueCode: null,
    });
    // The fake rejects any start operation; continuing must only read this exact run.
    expect(taskReads).toBe(2);
  },
);

it('reads the most recently updated scene task without asking the model for a scene number', async () => {
  const projectId = randomUUID();
  const documentId = randomUUID();
  const versionId = randomUUID();
  const sceneIds = [randomUUID(), randomUUID()];
  const creativeSource = productionCreativeSourceSchema.parse({
    kind: 'creative_documents',
    documents: [{ documentId, versionId, documentType: 'episode_screenplay' }],
    deliveryClassificationVersionId: randomUUID(),
    designFingerprint: 'a'.repeat(64),
    fingerprint: 'b'.repeat(64),
    scenes: sceneIds.map((scriptSceneId, index) => ({
      documentId,
      versionId,
      episodeNumber: 1,
      episodeTitle: '第一集',
      sceneNumber: index + 1,
      sceneKey: `scene_${String(index + 1)}`,
      scriptSceneId,
      revision: 1,
      contentHash: String(index + 1).repeat(64),
    })),
  });
  const scenes = sceneIds.map((scriptSceneId, order) => ({
    scene: {
      scriptSceneId,
      version: 1,
      order,
      heading: order === 0 ? '报馆 门口 夜' : '报馆 内 夜',
      actionBlockIds: [],
      dialogueLineIds: [],
      propositionIds: [],
      scriptBeatIds: [],
      storyEntityIds: [],
      episodeNumber: 1,
      sceneNumber: order + 1,
      sceneKey: `scene_${String(order + 1)}`,
      episodeTitle: '第一集',
    },
    dramaticAnalysis: null,
    stagingPlan: null,
    coveragePlan: null,
    freshness: { assessedAt: '2026-09-07T00:00:00.000Z', freshness: 'unknown', reasons: [] },
  }));
  const request = vi.fn(
    async (message: {
      operation: string;
      requestId: string;
      payload: { scriptSceneId?: string };
    }) => {
      if (message.operation === PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION) {
        return {
          ok: true,
          operation: message.operation,
          requestId: message.requestId,
          protocolVersion: PROTOCOL_VERSION,
          result: {
            projectId,
            state: 'empty',
            currentProfile: null,
            profileVersions: [],
            dramaticAnalysisVersions: [],
            stagingPlanVersions: [],
            coveragePlanVersions: [],
            scenes,
            freshness: {
              assessedAt: '2026-09-07T00:00:00.000Z',
              freshness: 'unknown',
              reasons: [],
            },
            upstream: {
              creativeSource,
              scriptReleaseId: null,
              visualBibleReleaseId: null,
              deliveryBriefReleaseId: null,
              directingKnowledgeBindingVersionId: null,
              cinematicVocabularyReleaseId: 'cinema-v1',
              directingRulePackReleaseId: 'rules-v1',
            },
          },
        };
      }
      if (message.operation !== PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_OPERATION) {
        throw new Error(`Unexpected operation: ${message.operation}`);
      }
      if (message.payload.scriptSceneId === sceneIds[0]) {
        return {
          ok: false,
          operation: message.operation,
          requestId: message.requestId,
          protocolVersion: PROTOCOL_VERSION,
          error: {
            code: 'NOT_FOUND',
            message: 'No scene task.',
            retryable: false,
            traceId: randomUUID(),
          },
        };
      }
      return {
        ok: true,
        operation: message.operation,
        requestId: message.requestId,
        protocolVersion: PROTOCOL_VERSION,
        result: {
          runId: randomUUID(),
          projectId,
          scriptSceneId: sceneIds[1],
          activeStageId: 'shots',
          authorization: 'user_scoped_auto_adopt',
          policy: 'auto_adopt_with_gates',
          blocked: {
            code: 'STAGE_RETRY_LIMIT',
            message: '镜头机位要求连续三次未通过校验。',
            stageId: 'shots',
          },
          failure: null,
          childRunId: null,
          createdAt: '2026-09-07T00:00:00.000Z',
          updatedAt: '2026-09-07T00:05:00.000Z',
          completedAt: null,
          completedStageIds: ['directing'],
          progress: { completed: 1, total: 3 },
          resumeCount: 0,
          stageAttempt: 3,
          status: 'blocked',
          target: 'storyboard_formal',
          version: 4,
        },
      };
    },
  );
  const service = new ProjectDirectingToolService(
    { request } as unknown as KernelClient,
    projectId,
  );

  await expect(service.getLatestSceneTask()).resolves.toMatchObject({
    status: 'blocked',
    currentStage: '镜头设计',
    issueCode: 'STAGE_RETRY_LIMIT',
    scene: { episodeNumber: 1, sceneNumber: 2, heading: '报馆 内 夜' },
  });
});
