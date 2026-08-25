import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  createNarrativeAdoptStoryAgentCandidateRequest,
  createNarrativeActivateStoryWorkflowStageRequest,
  createNarrativeCompleteStoryWorkflowStageRequest,
  createNarrativeGetStoryAgentWorkspaceRequest,
  createNarrativeInitializeRequest,
  createNarrativeStartStoryAgentRunRequest,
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

describe('Story Architect Agent lifecycle', () => {
  it('persists a review candidate and only advances StoryDesign/Baseline after adoption', async () => {
    const runtime = new DeferredAgentRuntime();
    const { projectId, service, workspaceRoot } = await createProjectService(runtime);
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '守塔人必须在风暴前修复最后一盏灯。',
        mode: 'original',
        projectId,
        title: '最后的灯塔',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization failed.');
    }
    const originalBaselineId = initialized.result.currentStoryBaseline.storyBaselineId;
    await enterStoryCore(service, projectId);
    const startIdempotencyKey = randomUUID();
    const startPayload = {
      idempotencyKey: startIdempotencyKey,
      instruction: '让核心冲突更具道德两难，并保持灯塔和风暴设定。',
      projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-story-model',
        providerId: 'loopback_openai',
      },
    } as const;
    const started = await service.handle(
      createNarrativeStartStoryAgentRunRequest(randomUUID(), {
        ...startPayload,
      }),
    );
    if (started?.ok !== true || started.operation !== 'narrative.startStoryAgentRun') {
      throw new Error('Story Agent start failed.');
    }
    expect(started.result.activeRun?.status).toBe('prepared');
    expect(started.result.latestCandidate).toBeNull();
    const replayed = await service.handle(
      createNarrativeStartStoryAgentRunRequest(randomUUID(), startPayload),
    );
    if (replayed?.ok !== true || replayed.operation !== 'narrative.startStoryAgentRun') {
      throw new Error('Story Agent replay failed.');
    }
    expect(replayed.result.activeRun?.runId).toBe(started.result.activeRun?.runId);

    const database = new Database(
      path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite'),
      { readonly: true },
    );
    try {
      const prompt = database
        .prepare(
          `SELECT p.layers_json AS layersJson, p.content_hash AS promptHash,
            c.story_baseline_id AS storyBaselineId, c.content_hash AS contextHash
          FROM agent_compiled_prompts p JOIN agent_context_snapshots c
            ON c.context_snapshot_id = p.context_snapshot_id`,
        )
        .get() as {
        readonly contextHash: string;
        readonly layersJson: string;
        readonly promptHash: string;
        readonly storyBaselineId: string;
      };
      expect(JSON.parse(prompt.layersJson)).toEqual([
        expect.objectContaining({ id: 'P0' }),
        expect.objectContaining({ id: 'P1' }),
        expect.objectContaining({ id: 'P2' }),
        expect.objectContaining({ id: 'P3' }),
        expect.objectContaining({ id: 'P4' }),
        expect.objectContaining({ id: 'P5' }),
        expect.objectContaining({ id: 'P6' }),
      ]);
      expect(prompt).toMatchObject({ storyBaselineId: originalBaselineId });
      expect(prompt.contextHash).toHaveLength(64);
      expect(prompt.promptHash).toHaveLength(64);
    } finally {
      database.close();
    }

    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    runtime.complete({
      logline: '守塔人必须在拯救失联船队与保住唯一家人之间作出不可逆的选择。',
      rationale: '把外部风暴和亲情选择绑定为同一个高潮决定，同时不改写既有事实。',
      themeDirection: '责任与亲情冲突时，真正的守护意味着主动承担失去。',
      title: '风暴守望者',
    });

    let workspaceResponse: Awaited<ReturnType<KernelService['handle']>>;
    await vi.waitFor(async () => {
      workspaceResponse = await service.handle(
        createNarrativeGetStoryAgentWorkspaceRequest(randomUUID(), projectId),
      );
      expect(workspaceResponse?.ok).toBe(true);
      if (
        workspaceResponse?.ok === true &&
        workspaceResponse.operation === 'narrative.getStoryAgentWorkspace'
      ) {
        expect(workspaceResponse.result.activeRun?.status).toBe('reviewable');
      }
    });
    workspaceResponse = await service.handle(
      createNarrativeGetStoryAgentWorkspaceRequest(randomUUID(), projectId),
    );
    if (
      workspaceResponse?.ok !== true ||
      workspaceResponse.operation !== 'narrative.getStoryAgentWorkspace' ||
      workspaceResponse.result.latestCandidate === null
    ) {
      throw new Error('Story Agent candidate was not persisted.');
    }
    const candidateId = workspaceResponse.result.latestCandidate.candidateId;
    expect(workspaceResponse.result.latestCandidate.content.title).toBe('风暴守望者');

    const adopted = await service.handle(
      createNarrativeAdoptStoryAgentCandidateRequest(randomUUID(), {
        candidateId,
        idempotencyKey: randomUUID(),
        projectId,
      }),
    );
    if (adopted?.ok !== true || adopted.operation !== 'narrative.adoptStoryAgentCandidate') {
      throw new Error(`Story Agent adoption failed: ${JSON.stringify(adopted)}`);
    }
    expect(adopted.result.narrative.currentStoryDesign).toMatchObject({
      themeDirection: '责任与亲情冲突时，真正的守护意味着主动承担失去。',
      title: '风暴守望者',
      version: 2,
    });
    expect(adopted.result.narrative.currentStoryBaseline).toMatchObject({ version: 2 });
    expect(adopted.result.narrative.currentStoryBaseline.storyBaselineId).not.toBe(
      originalBaselineId,
    );
    expect(adopted.result.workspace.latestCandidate?.status).toBe('adopted');
    await service.close();
  });

  it('rejects non-loopback providers at the public contract boundary', () => {
    expect(() =>
      createNarrativeStartStoryAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '改进故事。',
        projectId: randomUUID(),
        provider: {
          baseUrl: 'https://api.example.com/v1',
          modelId: 'remote',
          providerId: 'loopback_openai',
        },
      }),
    ).toThrow();
  });

  it('persists DeepSeek provenance and sends only a CredentialRef to the runtime port', async () => {
    const runtime = new DeferredAgentRuntime();
    const { projectId, service, workspaceRoot } = await createProjectService(runtime);
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '守塔人必须在风暴前修复最后一盏灯。',
        mode: 'original',
        projectId,
        title: '最后的灯塔',
      }),
    );
    expect(initialized?.ok).toBe(true);
    await enterStoryCore(service, projectId);
    const started = await service.handle(
      createNarrativeStartStoryAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '强化人物选择。',
        projectId,
        provider: {
          baseUrl: DEEPSEEK_API_BASE_URL,
          credentialRef: DEEPSEEK_CREDENTIAL_REF,
          dataOutboundApproved: true,
          modelId: 'deepseek-v4-flash',
          providerId: 'deepseek',
        },
      }),
    );
    expect(started?.ok).toBe(true);
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.request?.payload.model).toEqual({
      authentication: { credentialRef: DEEPSEEK_CREDENTIAL_REF, kind: 'credential_ref' },
      baseUrl: DEEPSEEK_API_BASE_URL,
      id: 'deepseek-v4-flash',
      providerId: 'deepseek',
    });

    const database = new Database(
      path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite'),
      { readonly: true },
    );
    try {
      expect(
        database
          .prepare(
            `SELECT provider_kind AS providerKind, credential_ref AS credentialRef,
              data_outbound_approved AS dataOutboundApproved FROM agent_runs`,
          )
          .get(),
      ).toEqual({
        credentialRef: DEEPSEEK_CREDENTIAL_REF,
        dataOutboundApproved: 1,
        providerKind: 'deepseek',
      });
    } finally {
      database.close();
    }
    runtime.complete({
      logline: '守塔人必须在亲情和船队之间做出选择。',
      rationale: '强化选择。',
      themeDirection: '责任',
      title: '风暴守望者',
    });
    await service.close();
  });

  it('blocks DeepSeek when the project privacy policy is local-only', async () => {
    const runtime = new DeferredAgentRuntime();
    const { projectId, service } = await createProjectService(runtime, 'local-only');
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '守塔人必须在风暴前修复最后一盏灯。',
        mode: 'original',
        projectId,
        title: '最后的灯塔',
      }),
    );
    await enterStoryCore(service, projectId);
    const response = await service.handle(
      createNarrativeStartStoryAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '强化人物选择。',
        projectId,
        provider: {
          baseUrl: DEEPSEEK_API_BASE_URL,
          credentialRef: DEEPSEEK_CREDENTIAL_REF,
          dataOutboundApproved: true,
          modelId: 'deepseek-v4-flash',
          providerId: 'deepseek',
        },
      }),
    );
    expect(response).toMatchObject({ error: { code: 'DEPENDENCY_ERROR' }, ok: false });
    expect(runtime.ready).toBe(false);
    await service.close();
  });
});

class DeferredAgentRuntime implements AgentRuntimePort {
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

  public complete(output: Readonly<Record<string, string>>): void {
    const resolve = this.#resolve;
    if (resolve === undefined) throw new Error('Agent Runtime request has not started.');
    resolve({
      ok: true,
      operation: 'agent-runtime.execute',
      requestId: this.#requestId,
      result: { output, stopReason: 'completed' },
    });
  }

  #requestId = '';
  #request: AgentRuntimeExecuteRequest | undefined;
}

async function createProjectService(
  runtime: AgentRuntimePort,
  privacy: DeliveryClassificationSelection['privacy'] = deliveryClassification.privacy,
): Promise<{
  readonly projectId: string;
  readonly service: KernelService;
  readonly workspaceRoot: string;
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-story-agent-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createKernelService({ agentRuntime: runtime, logger, workspaceRoot });
  const created = await service.handle(
    createProjectCreateRequest(randomUUID(), {
      creationSource: 'blank',
      deliveryClassification: { ...deliveryClassification, privacy },
      idempotencyKey: randomUUID(),
      name: 'Story Agent 测试项目',
    }),
  );
  if (created?.ok !== true || created.operation !== 'project.create') {
    throw new Error('Project creation failed.');
  }
  return { projectId: created.result.projectId, service, workspaceRoot };
}

async function enterStoryCore(service: KernelService, projectId: string): Promise<void> {
  await confirmTargetNarrativeClassification(service, projectId);
  const completed = await service.handle(
    createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
      expectedWorkflowVersion: 0,
      idempotencyKey: randomUUID(),
      projectId,
      reason: 'Story Agent 测试确认创作设定。',
      stageId: 'creative_brief',
    }),
  );
  if (completed?.ok !== true || completed.operation !== 'narrative.completeStoryDevelopmentStage') {
    throw new Error(`Creative Brief setup failed: ${JSON.stringify(completed)}`);
  }
  const activated = await service.handle(
    createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
      expectedWorkflowVersion: completed.result.version,
      idempotencyKey: randomUUID(),
      projectId,
      stageId: 'story_core',
    }),
  );
  if (activated?.ok !== true || activated.operation !== 'narrative.activateStoryDevelopmentStage') {
    throw new Error(`Story Core setup failed: ${JSON.stringify(activated)}`);
  }
}
