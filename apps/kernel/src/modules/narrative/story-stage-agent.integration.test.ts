import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  createNarrativeActivateStoryWorkflowStageRequest,
  createNarrativeAdoptStoryStageAgentCandidateRequest,
  createNarrativeCompleteStoryWorkflowStageRequest,
  createNarrativeGetStoryStageAgentWorkspaceRequest,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeInitializeRequest,
  createNarrativeStartStoryStageAgentRunRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResponse,
} from '@narrativeos/contracts/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import type { AgentRuntimePort } from '../../platform/agent-runtime/agent-runtime-port';
import { confirmTargetNarrativeClassification } from '../../test-support/narrative-classification';
import { seedCompleteStoryCore } from '../../test-support/story-core';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.story_video',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'hybrid',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 120 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('World and storyline stage agents', () => {
  it('adopts ontology-aware world and storyline proposals without completing workflow stages', async () => {
    const runtime = new QueueAgentRuntime();
    const { projectId, service, workspaceRoot } = await createProjectService(runtime);
    await initializeAndEnterWorld(service, projectId, workspaceRoot);

    const startedWorld = await service.handle(
      createNarrativeStartStoryStageAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '创建守塔人和灯塔，并建立所在关系。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-story-model',
          providerId: 'loopback_openai',
        },
        stageId: 'world_building',
      }),
    );
    expect(startedWorld).toMatchObject({ ok: true, result: { stageId: 'world_building' } });
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.request?.payload.outputTool.name).toBe('submit_world_building_proposal');
    runtime.complete({
      assertions: [
        {
          discourseRange: null,
          object: { kind: 'proposed', proposedEntityKey: 'lighthouse' },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
          subject: { kind: 'proposed', proposedEntityKey: 'keeper' },
          worldRange: { endOrdinal: null, startOrdinal: 0 },
        },
      ],
      decisionProposals: [
        {
          allowCustom: true,
          context: '守塔人的代价会决定人物弧光。',
          options: [
            {
              description: '每次点灯都会失去一段记忆。',
              impact: '主角必须在守护他人与保留自我之间选择。',
              label: '记忆代价',
              optionId: 'memory_price',
            },
            {
              description: '点灯会缩短守塔人的寿命。',
              impact: '冲突更直接，但人物关系的谜团较弱。',
              label: '寿命代价',
              optionId: 'life_price',
            },
          ],
          question: '守塔人点灯需要付出什么代价？',
          recommendationReason: '记忆代价更贴合真相与身份主题。',
          recommendedOptionId: 'memory_price',
        },
      ],
      entities: [
        {
          aliases: [],
          description: '风暴中的守塔人。',
          displayName: '林舟',
          entityTypeId: 'nos.core.character',
          proposedEntityKey: 'keeper',
        },
        {
          aliases: [],
          description: '海岸最后一座灯塔。',
          displayName: '旧灯塔',
          entityTypeId: 'nos.core.location',
          proposedEntityKey: 'lighthouse',
        },
      ],
      rationale: '建立核心角色、地点和空间关系。',
      openQuestions: [],
      stageId: 'world_building',
      summary: '守塔人与旧灯塔',
    });
    const worldWorkspace = await waitForCandidate(service, projectId, 'world_building');
    expect(worldWorkspace.messages).toHaveLength(2);
    expect(worldWorkspace.messages.map(({ role }) => role)).toEqual(['user', 'assistant']);
    expect(worldWorkspace.candidateHistory).toHaveLength(1);
    expect(worldWorkspace.decisions).toMatchObject([
      {
        question: '守塔人点灯需要付出什么代价？',
        recommendedOptionId: 'memory_price',
        status: 'pending',
      },
    ]);
    const worldCandidateId = worldWorkspace.latestCandidate?.candidateId;
    if (worldCandidateId === undefined) throw new Error('World candidate missing.');
    const adoptedWorld = await service.handle(
      createNarrativeAdoptStoryStageAgentCandidateRequest(randomUUID(), {
        candidateId: worldCandidateId,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'world_building',
      }),
    );
    if (
      adoptedWorld?.ok !== true ||
      adoptedWorld.operation !== 'narrative.adoptStoryStageAgentCandidate'
    ) {
      throw new Error(`World adoption failed: ${JSON.stringify(adoptedWorld)}`);
    }
    expect(adoptedWorld.result.changedRecordIds).toHaveLength(3);
    expect(adoptedWorld.result.workspace.latestCandidate?.status).toBe('adopted');

    const afterWorld = await service.handle(
      createNarrativeGetStoryWorkflowRequest(randomUUID(), projectId),
    );
    if (
      afterWorld?.ok !== true ||
      afterWorld.operation !== 'narrative.getStoryDevelopmentWorkflow'
    ) {
      throw new Error('Workflow query failed.');
    }
    const worldStage = afterWorld.result.stages.find(({ stageId }) => stageId === 'world_building');
    expect(worldStage).toMatchObject({ isActive: true, readiness: 'ready' });
    expect(
      worldStage?.requirements.find(({ requirementId }) => requirementId.endsWith('.character')),
    ).toMatchObject({ satisfied: true });

    const completedWorld = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: afterWorld.result.version,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '确认人物与世界。',
        stageId: 'world_building',
      }),
    );
    if (
      completedWorld?.ok !== true ||
      completedWorld.operation !== 'narrative.completeStoryDevelopmentStage'
    ) {
      throw new Error('World stage completion failed.');
    }
    const activatedStoryline = await service.handle(
      createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: completedWorld.result.version,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'storyline',
      }),
    );
    if (activatedStoryline?.ok !== true) throw new Error('Storyline activation failed.');

    const [characterId, locationId] = adoptedWorld.result.changedRecordIds;
    if (characterId === undefined || locationId === undefined)
      throw new Error('Entity ids missing.');
    await service.handle(
      createNarrativeStartStoryStageAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '创建风暴来临时守塔人点灯的起始事件。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-story-model',
          providerId: 'loopback_openai',
        },
        stageId: 'storyline',
      }),
    );
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.request?.payload.outputTool.name).toBe('submit_storyline_proposal');
    runtime.complete({
      events: [
        {
          discourseRange: { endOrdinal: 2, startOrdinal: 1 },
          eventType: 'action',
          evidenceNote: '用户要求的故事开端。',
          location: { storyEntityId: locationId },
          participants: [{ role: 'actor', storyEntityId: characterId }],
          title: '风暴前点亮灯塔',
          worldRange: { endOrdinal: 2, startOrdinal: 1 },
        },
      ],
      rationale: '用明确行动开启因果链。',
      stageId: 'storyline',
      summary: '风暴来临前的点灯行动',
    });
    const storylineWorkspace = await waitForCandidate(service, projectId, 'storyline');
    const storylineCandidateId = storylineWorkspace.latestCandidate?.candidateId;
    if (storylineCandidateId === undefined) throw new Error('Storyline candidate missing.');
    const adoptionKey = randomUUID();
    const adoptedStoryline = await service.handle(
      createNarrativeAdoptStoryStageAgentCandidateRequest(randomUUID(), {
        candidateId: storylineCandidateId,
        idempotencyKey: adoptionKey,
        projectId,
        stageId: 'storyline',
      }),
    );
    if (
      adoptedStoryline?.ok !== true ||
      adoptedStoryline.operation !== 'narrative.adoptStoryStageAgentCandidate'
    ) {
      throw new Error(`Storyline adoption failed: ${JSON.stringify(adoptedStoryline)}`);
    }
    expect(adoptedStoryline.result.changedRecordIds).toEqual([expect.any(String)]);
    const replayedAdoption = await service.handle(
      createNarrativeAdoptStoryStageAgentCandidateRequest(randomUUID(), {
        candidateId: storylineCandidateId,
        idempotencyKey: adoptionKey,
        projectId,
        stageId: 'storyline',
      }),
    );
    expect(replayedAdoption).toEqual(
      expect.objectContaining({
        ok: true,
        result: expect.objectContaining({
          changedRecordIds: adoptedStoryline.result.changedRecordIds,
        }),
      }),
    );

    const database = new Database(
      path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite'),
      { readonly: true },
    );
    try {
      expect(database.prepare(`SELECT COUNT(*) AS count FROM story_entities`).get()).toEqual({
        count: 2,
      });
      expect(database.prepare(`SELECT COUNT(*) AS count FROM story_events`).get()).toEqual({
        count: 1,
      });
      expect(
        database
          .prepare(
            `SELECT COUNT(*) AS count FROM narrative_stage_agent_adoption_steps WHERE status = 'completed'`,
          )
          .get(),
      ).toEqual({ count: 4 });
    } finally {
      database.close();
    }
    await service.close();
  });

  it('rejects a stage agent when its stage is not active', async () => {
    const runtime = new QueueAgentRuntime();
    const { projectId, service } = await createProjectService(runtime);
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '测试故事。',
        mode: 'original',
        projectId,
        title: '测试',
      }),
    );
    const response = await service.handle(
      createNarrativeStartStoryStageAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '提前创建世界。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-story-model',
          providerId: 'loopback_openai',
        },
        stageId: 'world_building',
      }),
    );
    expect(response).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    await service.close();
  });
});

class QueueAgentRuntime implements AgentRuntimePort {
  #request: AgentRuntimeExecuteRequest | undefined;
  #requestId = '';
  #resolve: ((response: AgentRuntimeExecuteResponse) => void) | undefined;

  public cancel(): Promise<boolean> {
    return Promise.resolve(false);
  }

  public execute(request: AgentRuntimeExecuteRequest): Promise<AgentRuntimeExecuteResponse> {
    this.#request = request;
    this.#requestId = request.requestId;
    return new Promise((resolve) => {
      this.#resolve = resolve;
    });
  }

  public get ready(): boolean {
    return this.#resolve !== undefined;
  }

  public get request(): AgentRuntimeExecuteRequest | undefined {
    return this.#request;
  }

  public complete(output: Record<string, unknown>): void {
    const resolve = this.#resolve;
    if (resolve === undefined) throw new Error('Agent Runtime request has not started.');
    this.#resolve = undefined;
    resolve({
      ok: true,
      operation: 'agent-runtime.execute',
      requestId: this.#requestId,
      result: { output, stopReason: 'completed' },
    } as AgentRuntimeExecuteResponse);
  }
}

async function createProjectService(runtime: AgentRuntimePort): Promise<{
  readonly projectId: string;
  readonly service: KernelService;
  readonly workspaceRoot: string;
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-stage-agent-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createKernelService({ agentRuntime: runtime, logger, workspaceRoot });
  const created = await service.handle(
    createProjectCreateRequest(randomUUID(), {
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name: 'Stage Agent 测试项目',
    }),
  );
  if (created?.ok !== true || created.operation !== 'project.create') {
    throw new Error('Project creation failed.');
  }
  return { projectId: created.result.projectId, service, workspaceRoot };
}

async function initializeAndEnterWorld(
  service: KernelService,
  projectId: string,
  workspaceRoot: string,
): Promise<void> {
  const initialized = await service.handle(
    createNarrativeInitializeRequest(randomUUID(), {
      idempotencyKey: randomUUID(),
      logline: '守塔人必须在风暴前修复最后一盏灯。',
      mode: 'original',
      projectId,
      title: '最后的灯塔',
    }),
  );
  if (initialized?.ok !== true) throw new Error('Narrative initialization failed.');
  await confirmTargetNarrativeClassification(service, projectId);
  seedCompleteStoryCore(workspaceRoot, projectId);
  let version = 0;
  for (const action of [
    { kind: 'complete', stageId: 'creative_brief' },
    { kind: 'activate', stageId: 'story_core' },
    { kind: 'complete', stageId: 'story_core' },
    { kind: 'activate', stageId: 'world_building' },
  ] as const) {
    if (action.kind === 'complete') {
      const response = await service.handle(
        createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
          expectedWorkflowVersion: version,
          idempotencyKey: randomUUID(),
          projectId,
          reason: '测试确认。',
          stageId: action.stageId,
        }),
      );
      if (
        response?.ok !== true ||
        response.operation !== 'narrative.completeStoryDevelopmentStage'
      ) {
        throw new Error(`Workflow completion failed: ${JSON.stringify(response)}`);
      }
      version = response.result.version;
    } else {
      const response = await service.handle(
        createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
          expectedWorkflowVersion: version,
          idempotencyKey: randomUUID(),
          projectId,
          stageId: action.stageId,
        }),
      );
      if (
        response?.ok !== true ||
        response.operation !== 'narrative.activateStoryDevelopmentStage'
      ) {
        throw new Error(`Workflow activation failed: ${JSON.stringify(response)}`);
      }
      version = response.result.version;
    }
  }
}

async function waitForCandidate(
  service: KernelService,
  projectId: string,
  stageId: 'storyline' | 'world_building',
) {
  let workspace:
    | Extract<
        NonNullable<Awaited<ReturnType<KernelService['handle']>>>,
        { ok: true; operation: 'narrative.getStoryStageAgentWorkspace' }
      >['result']
    | undefined;
  await vi.waitFor(async () => {
    const response = await service.handle(
      createNarrativeGetStoryStageAgentWorkspaceRequest(randomUUID(), { projectId, stageId }),
    );
    if (response?.ok === true && response.operation === 'narrative.getStoryStageAgentWorkspace') {
      workspace = response.result;
    }
    expect(workspace?.latestCandidate).not.toBeNull();
  });
  if (workspace === undefined) throw new Error('Stage workspace missing.');
  return workspace;
}
