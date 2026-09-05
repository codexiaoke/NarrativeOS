import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  projectCreativeBriefSchema,
  createProjectSetCreativeBriefRequest,
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  createCreativeDocumentCheckStoryContinuityRequest,
  createCreativeDocumentGetSeriesContextRequest,
  createCreativeDocumentWriteStorylineRequest,
  createNarrativeCancelAutonomousStoryCreationRequest,
  createNarrativeGetAutonomousStoryCreationRequest,
  createNarrativeGetOverviewRequest,
  createNarrativeStartAutonomousStoryCreationRequest,
  createNarrativeStartCurrentStoryStageAgentRunRequest,
  createProjectCreateRequest,
  createProjectCancelAutonomousCreationRequest,
  createProjectGetAutonomousCreationRequest,
  createProjectStartAutonomousCreationRequest,
  createProjectListRequest,
  createProjectOpenRequest,
  createProductionGetSceneDirectingAgentWorkspaceRequest,
  createProductionGetSceneShotAgentWorkspaceRequest,
  createProductionStartAutonomousSceneCreationRequest,
  createProductionGetAutonomousSceneCreationRequest,
  createProductionCancelAutonomousSceneCreationRequest,
  createSystemHealthRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService } from './kernel-service';

const cleanupPaths: string[] = [];
const logger = {
  error: () => undefined,
  info: () => undefined,
  warn: () => undefined,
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

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('KernelService', () => {
  it('routes creative brief updates and exposes the latest revision to writing context', async () => {
    const service = await createService();
    try {
      const initialBrief = projectCreativeBriefSchema.parse({
        synopsis: '一座每夜忘记过去的城市',
        exclusions: '不使用失忆作为万能解释',
      });
      const created = await service.handle(
        createProjectCreateRequest(randomUUID(), {
          creationSource: 'blank',
          creativeBrief: initialBrief,
          deliveryClassification,
          name: '简报协议',
          idempotencyKey: randomUUID(),
        }),
      );
      if (!created?.ok || created.operation !== 'project.create')
        throw new Error('Project creation failed');
      const payload = {
        projectId: created.result.projectId,
        content: { ...initialBrief, tone: '克制、悬疑' },
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
      };
      const saved = await service.handle(
        createProjectSetCreativeBriefRequest(randomUUID(), payload),
      );
      expect(saved).toMatchObject({
        ok: true,
        operation: 'project.setCreativeBrief',
        result: { content: payload.content, revision: 2 },
      });
      expect(
        await service.handle(createProjectSetCreativeBriefRequest(randomUUID(), payload)),
      ).toMatchObject({ ok: true, result: { revision: 2 } });
      expect(
        await service.handle(
          createProjectSetCreativeBriefRequest(randomUUID(), {
            ...payload,
            idempotencyKey: randomUUID(),
          }),
        ),
      ).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
      expect(
        await service.handle(createProjectOpenRequest(randomUUID(), payload.projectId)),
      ).toMatchObject({
        ok: true,
        result: { creativeBrief: { revision: 2, content: payload.content } },
      });
      expect(
        await service.handle(
          createCreativeDocumentGetSeriesContextRequest(randomUUID(), {
            projectId: payload.projectId,
          }),
        ),
      ).toMatchObject({
        ok: true,
        result: { project: { creativeBrief: { revision: 2, content: payload.content } } },
      });
    } finally {
      await service.close();
    }
  });

  it('routes health and project commands through the typed protocol', async () => {
    const service = await createService();
    const health = await service.handle(createSystemHealthRequest(randomUUID()));
    expect(health).toMatchObject({ ok: true, operation: 'system.getHealth' });

    const createResponse = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name: '长夜项目',
      }),
    );
    expect(createResponse).toMatchObject({ ok: true, operation: 'project.create' });
    const projectId =
      createResponse?.ok === true && createResponse.operation === 'project.create'
        ? createResponse.result.projectId
        : undefined;
    expect(projectId).toBeDefined();

    const seriesContext = await service.handle(
      createCreativeDocumentGetSeriesContextRequest(randomUUID(), {
        projectId: projectId ?? randomUUID(),
      }),
    );
    expect(seriesContext).toMatchObject({
      ok: true,
      operation: 'creativeDocument.getSeriesContext',
      result: {
        project: { name: '长夜项目', projectId, structure: deliveryClassification.structure },
        story: null,
      },
    });
    const continuity = await service.handle(
      createCreativeDocumentCheckStoryContinuityRequest(randomUUID(), {
        projectId: projectId ?? randomUUID(),
      }),
    );
    expect(continuity).toMatchObject({
      ok: true,
      operation: 'creativeDocument.checkStoryContinuity',
      result: { issues: [{ code: 'STORY_DOCUMENT_MISSING' }], valid: false },
    });
    const storyline = await service.handle(
      createCreativeDocumentWriteStorylineRequest(randomUUID(), {
        changeSummary: '建立第一集故事线。',
        content: {
          events: [
            storylineEvent('opening', 1, null, []),
            storylineEvent('choice', 2, '主角做出选择。', ['opening']),
          ],
          summary: '主角从发现线索到做出选择。',
        },
        episodeNumbers: [1],
        expectedEpisodes: [{ episodeNumber: 1, versionId: null }],
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        mode: 'replace_all',
        projectId: projectId ?? randomUUID(),
        providerId: 'xiaomi',
        skillName: 'episode-storyline',
        skillVersion: '1',
      }),
    );
    expect(storyline).toMatchObject({
      error: { code: 'DEPENDENCY_ERROR' },
      ok: false,
      operation: 'creativeDocument.writeStoryline',
    });

    const listResponse = await service.handle(createProjectListRequest(randomUUID()));
    expect(listResponse).toMatchObject({
      ok: true,
      operation: 'project.list',
      result: { items: [{ name: '长夜项目', projectId }] },
    });

    const openResponse = await service.handle(
      createProjectOpenRequest(randomUUID(), projectId ?? randomUUID()),
    );
    expect(openResponse).toMatchObject({
      ok: true,
      operation: 'project.open',
      result: {
        creationSource: 'blank',
        deliveryClassification: { ...deliveryClassification, version: 1 },
        projectId,
      },
    });
    const directingWorkspace = await service.handle(
      createProductionGetSceneDirectingAgentWorkspaceRequest(randomUUID(), {
        projectId: projectId ?? randomUUID(),
        scriptSceneId: randomUUID(),
      }),
    );
    expect(directingWorkspace).toMatchObject({
      ok: true,
      operation: 'production.getSceneDirectingAgentWorkspace',
      result: { latestCandidate: null, reviewReadiness: { state: 'none' }, scene: null },
    });
    const shotWorkspace = await service.handle(
      createProductionGetSceneShotAgentWorkspaceRequest(randomUUID(), {
        projectId: projectId ?? randomUUID(),
        scriptSceneId: randomUUID(),
      }),
    );
    expect(shotWorkspace).toMatchObject({
      ok: true,
      operation: 'production.getSceneShotAgentWorkspace',
      result: { latestCandidate: null, reviewReadiness: { state: 'none' }, scene: null },
    });
    await service.close();
  });

  it('maps domain failures to stable errors without storage paths', async () => {
    const service = await createService();
    const response = await service.handle(createProjectOpenRequest(randomUUID(), randomUUID()));

    expect(response).toMatchObject({
      error: { code: 'NOT_FOUND', message: 'Project was not found.', retryable: false },
      ok: false,
      operation: 'project.open',
    });
    expect(JSON.stringify(response)).not.toContain(os.tmpdir());
    await service.close();
  });

  it('routes the current-stage Agent command in Kernel and rejects local-only before initialization', async () => {
    const service = await createService();
    const created = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name: '本地故事',
      }),
    );
    const projectId =
      created?.ok === true && created.operation === 'project.create'
        ? created.result.projectId
        : randomUUID();

    const response = await service.handle(
      createNarrativeStartCurrentStoryStageAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '把片段发展成完整故事。',
        projectId,
        provider: {
          baseUrl: DEEPSEEK_API_BASE_URL,
          credentialRef: DEEPSEEK_CREDENTIAL_REF,
          dataOutboundApproved: true,
          modelId: 'deepseek-v4-pro',
          providerId: 'deepseek',
        },
      }),
    );

    expect(response).toMatchObject({
      error: { code: 'DEPENDENCY_ERROR' },
      ok: false,
      operation: 'narrative.startCurrentStoryStageAgentRun',
    });
    await expect(
      service.handle(createNarrativeGetOverviewRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({ ok: true, result: null });
    await service.close();
  });

  it('routes the durable autonomous story lifecycle through Kernel', async () => {
    const service = await createService();
    const created = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification: { ...deliveryClassification, privacy: 'cloud-allowed' },
        idempotencyKey: randomUUID(),
        name: '一条龙故事',
      }),
    );
    const projectId =
      created?.ok === true && created.operation === 'project.create'
        ? created.result.projectId
        : randomUUID();
    const provider = {
      baseUrl: DEEPSEEK_API_BASE_URL,
      credentialRef: DEEPSEEK_CREDENTIAL_REF,
      dataOutboundApproved: true,
      modelId: 'deepseek-v4-pro',
      providerId: 'deepseek',
    } as const;

    const started = await service.handle(
      createNarrativeStartAutonomousStoryCreationRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '自动完成故事并交接给剧本阶段。',
        projectId,
        provider,
        target: 'story_handoff',
      }),
    );
    expect(started).toMatchObject({
      ok: true,
      operation: 'narrative.startAutonomousStoryCreation',
      result: { authorization: 'user_scoped_auto_adopt', projectId, status: 'running' },
    });
    const runId =
      started?.ok === true && started.operation === 'narrative.startAutonomousStoryCreation'
        ? started.result.runId
        : randomUUID();

    await expect(
      service.handle(
        createNarrativeGetAutonomousStoryCreationRequest(randomUUID(), { projectId, runId }),
      ),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'narrative.getAutonomousStoryCreation',
      result: { projectId, runId },
    });
    await expect(
      service.handle(
        createNarrativeCancelAutonomousStoryCreationRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          projectId,
          runId,
        }),
      ),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'narrative.cancelAutonomousStoryCreation',
      result: { projectId, runId, status: 'cancelled' },
    });
    await service.close();
  });

  it('routes the project-level story-to-storyboard lifecycle through Kernel', async () => {
    const service = await createService();
    const created = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification: { ...deliveryClassification, privacy: 'cloud-allowed' },
        idempotencyKey: randomUUID(),
        name: '项目级一条龙',
      }),
    );
    const projectId =
      created?.ok === true && created.operation === 'project.create'
        ? created.result.projectId
        : randomUUID();
    const started = await service.handle(
      createProjectStartAutonomousCreationRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '一次完成故事、正式剧本和全部正式分镜。',
        projectId,
        provider: {
          baseUrl: DEEPSEEK_API_BASE_URL,
          credentialRef: DEEPSEEK_CREDENTIAL_REF,
          dataOutboundApproved: true,
          modelId: 'deepseek-v4-pro',
          providerId: 'deepseek',
        },
        target: 'formal_storyboards',
      }),
    );
    expect(started).toMatchObject({
      ok: true,
      operation: 'project.startAutonomousCreation',
      result: {
        authorization: 'user_scoped_auto_adopt',
        projectId,
        status: 'running',
        target: 'formal_storyboards',
      },
    });
    const runId =
      started?.ok === true && started.operation === 'project.startAutonomousCreation'
        ? started.result.runId
        : randomUUID();
    await expect(
      service.handle(createProjectGetAutonomousCreationRequest(randomUUID(), { projectId, runId })),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'project.getAutonomousCreation',
      result: { projectId, runId },
    });
    await expect(
      service.handle(
        createProjectCancelAutonomousCreationRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          projectId,
          runId,
        }),
      ),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'project.cancelAutonomousCreation',
      result: { projectId, runId, status: 'cancelled' },
    });
    await service.close();
  });

  it('routes the durable autonomous scene production lifecycle through Kernel', async () => {
    const service = await createService();
    const created = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification: { ...deliveryClassification, privacy: 'cloud-allowed' },
        idempotencyKey: randomUUID(),
        name: '一键制作场景',
      }),
    );
    const projectId =
      created?.ok === true && created.operation === 'project.create'
        ? created.result.projectId
        : randomUUID();
    const scriptSceneId = randomUUID();
    const started = await service.handle(
      createProductionStartAutonomousSceneCreationRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '保持故事事实，一次完成导演、镜头与完整分镜板。',
        projectId,
        provider: {
          baseUrl: DEEPSEEK_API_BASE_URL,
          credentialRef: DEEPSEEK_CREDENTIAL_REF,
          dataOutboundApproved: true,
          modelId: 'deepseek-v4-pro',
          providerId: 'deepseek',
        },
        scriptSceneId,
        target: 'storyboard_formal',
      }),
    );
    expect(started).toMatchObject({
      ok: true,
      operation: 'production.startAutonomousSceneCreation',
      result: { authorization: 'user_scoped_auto_adopt', projectId, status: 'running' },
    });
    const runId =
      started?.ok === true && started.operation === 'production.startAutonomousSceneCreation'
        ? started.result.runId
        : randomUUID();

    await expect(
      service.handle(
        createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
          projectId,
          runId,
          scriptSceneId,
        }),
      ),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'production.getAutonomousSceneCreation',
      result: { projectId, runId, scriptSceneId },
    });
    await expect(
      service.handle(
        createProductionCancelAutonomousSceneCreationRequest(randomUUID(), {
          idempotencyKey: randomUUID(),
          projectId,
          runId,
        }),
      ),
    ).resolves.toMatchObject({
      ok: true,
      operation: 'production.cancelAutonomousSceneCreation',
      result: { projectId, runId, status: 'cancelled' },
    });
    await service.close();
  });

  it('silently rejects messages outside the versioned protocol', async () => {
    const service = await createService();
    await expect(
      service.handle({ operation: 'project.open', payload: { projectId: '../../escape' } }),
    ).resolves.toBeUndefined();
    await service.close();
  });
});

function storylineEvent(
  eventKey: string,
  sequenceInEpisode: number,
  episodeEndHook: string | null,
  predecessorEventKeys: readonly string[],
) {
  return {
    action: '主角采取行动。',
    episodeEndHook,
    episodeNumber: 1,
    eventKey,
    eventType: 'decision' as const,
    knowledgeChange: { audienceLearns: [], characterUpdates: [], withheld: [] },
    objective: '主角解决眼前问题。',
    outcome: '局面因此发生变化。',
    participants: [{ characterKey: 'hero', role: 'actor' as const }],
    predecessorEventKeys: [...predecessorEventKeys],
    sequenceInEpisode,
    stakes: '失败会失去重要机会。',
    stateChanges: [{ after: '主动面对问题。', before: '回避问题。', kind: 'decision' as const }],
    title: eventKey === 'opening' ? '发现线索' : '做出选择',
    trigger: '新的线索出现。',
    turn: '主角理解了线索的意义。',
  };
}

async function createService() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-kernel-'));
  cleanupPaths.push(workspaceRoot);
  return createKernelService({
    logger,
    startedAt: '2026-08-23T10:00:00.000Z',
    workspaceRoot,
  });
}
