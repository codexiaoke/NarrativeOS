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
type AgentRuntimeOutput = Extract<
  AgentRuntimeExecuteResponse,
  { readonly ok: true }
>['result']['output'];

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
        reasoningEffort: 'medium',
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
    expect(['prepared', 'running']).toContain(started.result.activeRun?.status);
    expect(started.result.latestCandidate).toBeNull();
    const replayed = await service.handle(
      createNarrativeStartStoryAgentRunRequest(randomUUID(), startPayload),
    );
    if (replayed?.ok !== true || replayed.operation !== 'narrative.startStoryAgentRun') {
      throw new Error('Story Agent replay failed.');
    }
    expect(replayed.result.activeRun?.runId).toBe(started.result.activeRun?.runId);
    const changedPolicyReplay = await service.handle(
      createNarrativeStartStoryAgentRunRequest(randomUUID(), {
        ...startPayload,
        provider: { ...startPayload.provider, reasoningEffort: 'off' },
      }),
    );
    expect(changedPolicyReplay).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });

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
    expect(runtime.request?.payload.model.reasoningEffort).toBe('medium');
    runtime.complete(
      storyCoreOutput({
        logline: '守塔人必须在拯救失联船队与保住唯一家人之间作出不可逆的选择。',
        rationale: '把外部风暴和亲情选择绑定为同一个高潮决定，同时不改写既有事实。',
        themeDirection: '责任与亲情冲突时，真正的守护意味着主动承担失去。',
        title: '风暴守望者',
      }),
    );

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
    expect(workspaceResponse.result.reviewReadiness).toEqual({ state: 'actionable' });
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
      storyCore: expect.objectContaining({
        dramaticQuestion: expect.any(String),
        premise: expect.any(String),
      }),
      themeDirection: '责任与亲情冲突时，真正的守护意味着主动承担失去。',
      title: '风暴守望者',
      version: 2,
    });
    expect(adopted.result.narrative.currentStoryBaseline).toMatchObject({ version: 2 });
    expect(adopted.result.narrative.currentStoryBaseline.storyBaselineId).not.toBe(
      originalBaselineId,
    );
    expect(adopted.result.workspace.latestCandidate?.status).toBe('adopted');
    expect(adopted.result.workspace.reviewReadiness).toEqual({ state: 'closed' });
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
    expect(runtime.request?.payload.systemPrompt).toContain(
      'never evade a forbidden device by renaming it',
    );
    expect(runtime.request?.payload.systemPrompt).toContain(
      'entrusted cash, secret savings, windfalls and third-party funds',
    );
    expect(runtime.request?.payload.systemPrompt).toContain(
      'concrete, irreversible external or relational gain, loss and cost',
    );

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
    runtime.complete(
      storyCoreOutput({
        logline: '守塔人必须在亲情和船队之间做出选择。',
        rationale: '强化选择。',
        themeDirection: '责任',
        title: '风暴守望者',
      }),
    );
    await service.close();
  });

  it('persists an arbitrary API-key Profile ID and credential reference end to end', async () => {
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
    const credentialRef = 'nos.credential.ai-provider.openai-main';
    const started = await service.handle(
      createNarrativeStartStoryAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '强化人物选择。',
        projectId,
        provider: {
          baseUrl: 'https://api.openai.com/v1',
          credentialRef,
          dataOutboundApproved: true,
          modelId: 'gpt-test',
          providerId: 'openai-main',
        },
      }),
    );
    expect(started?.ok).toBe(true);
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.request?.payload.model).toEqual({
      authentication: { credentialRef, kind: 'credential_ref' },
      baseUrl: 'https://api.openai.com/v1',
      id: 'gpt-test',
      providerId: 'openai-main',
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
        credentialRef,
        dataOutboundApproved: 1,
        providerKind: 'openai-main',
      });
    } finally {
      database.close();
    }
    runtime.complete(
      storyCoreOutput({
        logline: '守塔人必须在亲情和船队之间做出选择。',
        rationale: '强化选择。',
        themeDirection: '责任',
        title: '风暴守望者',
      }),
    );
    await service.close();
  });

  it('blocks every API-key Provider when the project privacy policy is local-only', async () => {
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
          baseUrl: 'https://api.openai.com/v1',
          credentialRef: 'nos.credential.ai-provider.openai-main',
          dataOutboundApproved: true,
          modelId: 'gpt-test',
          providerId: 'openai-main',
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

  public complete(output: AgentRuntimeOutput): void {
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

function storyCoreOutput(input: {
  readonly logline: string;
  readonly rationale: string;
  readonly themeDirection: string;
  readonly title: string;
}): AgentRuntimeOutput {
  return {
    ...input,
    decisionProposals: [
      {
        allowCustom: true,
        context: '高潮选择会决定故事最终强调哪一种守护。',
        options: [
          {
            description: '主角优先拯救失联船队。',
            impact: '强化公共责任，但亲情代价更沉重。',
            label: '先救船队',
            optionId: 'save_fleet',
          },
          {
            description: '主角优先保护唯一家人。',
            impact: '强化亲情，但主角必须承担更广泛的后果。',
            label: '先救家人',
            optionId: 'save_family',
          },
        ],
        question: '高潮时主角优先拯救谁？',
        recommendationReason: '先救船队最能兑现责任与亲情冲突的主题。',
        recommendedOptionId: 'save_fleet',
      },
    ],
    openQuestions: [],
    storyCore: {
      centralConflict: {
        dilemma: '修复灯塔会错过撤离家人的最后机会。',
        opposition: '风暴、失灵设备与不断逼近的时间共同阻止主角。',
      },
      dramaticQuestion: '一个人能否在守护众人与守护家人之间找到不背叛自己的选择？',
      emotionalPromise: {
        audienceExperience: '持续升级的风暴压力与克制而强烈的亲情拉扯。',
        endingDirection: '以付出真实代价后的主动承担收束，而不是无损两全。',
      },
      premise:
        '末日风暴前夜，孤岛守塔人必须修复最后一盏灯，引导船队避险，同时赶在潮水封路前救出家人。',
      protagonistDrive: {
        externalGoal: '在风暴吞没航道前恢复灯塔并救出家人。',
        innerNeed: '承认守护不是独自承担一切，而是作出选择并接受代价。',
        role: '孤岛灯塔的最后一名守塔人。',
      },
      stakes: {
        personal: '主角可能失去家人并终身背负愧疚。',
        relational: '主角与家人的信任会因一次次延迟撤离而破裂。',
        wider: '失联船队和沿岸居民可能因灯塔熄灭而遇难。',
      },
      storyEngine: {
        escalationPattern: '每次修复都会暴露更严重的损坏，并压缩营救家人的时间窗口。',
        recurringMechanism: '主角在灯塔故障、船队求救和家人险情之间不断作出资源取舍。',
      },
      thematicArgument: {
        counterPosition: '真正的守护者应当牺牲私人关系，永远把多数人放在第一位。',
        position: '责任不是否认亲情，而是在无法两全时诚实选择并承担后果。',
        transformation: '主角从试图独自拯救所有人，转向信任他人并承担不可逆的选择。',
      },
    },
  };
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
