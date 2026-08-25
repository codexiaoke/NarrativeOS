import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createCreativeClassificationGetSnapshotRequest,
  createNarrativeAdoptCreativeBriefAgentCandidateRequest,
  createNarrativeCancelCreativeBriefAgentRunRequest,
  createNarrativeCompleteStoryWorkflowStageRequest,
  createNarrativeGetCreativeBriefAgentWorkspaceRequest,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeInitializeRequest,
  createNarrativeStartCreativeBriefAgentRunRequest,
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

describe('Creative Brief Agent lifecycle', () => {
  it('creates a review candidate and adopts it through Narrative Classification', async () => {
    const runtime = new DeferredAgentRuntime();
    const { projectId, service } = await createProjectService(runtime);
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '一名城市档案员发现所有人的记忆正在被同一家公司改写。',
        mode: 'original',
        projectId,
        title: '记忆档案',
      }),
    );
    expect(initialized?.ok).toBe(true);

    const before = await service.handle(
      createNarrativeGetStoryWorkflowRequest(randomUUID(), projectId),
    );
    if (before?.ok !== true || before.operation !== 'narrative.getStoryDevelopmentWorkflow') {
      throw new Error('Story workflow query failed.');
    }
    expect(before.result.stages[0]?.readiness).toBe('blocked');

    const started = await service.handle(
      createNarrativeStartCreativeBriefAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '这是发生在近未来都市的写实悬疑故事，整体压抑克制。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-brief-model',
          providerId: 'loopback_openai',
        },
      }),
    );
    if (started?.ok !== true || started.operation !== 'narrative.startCreativeBriefAgentRun') {
      throw new Error(`Creative Brief Agent start failed: ${JSON.stringify(started)}`);
    }
    expect(started.result.activeRun?.status).toBe('prepared');
    expect(started.result.messages).toMatchObject([
      { content: '这是发生在近未来都市的写实悬疑故事，整体压抑克制。', role: 'user' },
    ]);
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.request?.payload.outputTool.name).toBe('submit_creative_brief_candidate');
    expect(runtime.request?.payload.outputTool.parameters.required).toContain('briefAnalysis');
    expect(runtime.request?.payload.systemPrompt).toContain('Research questions are a plan');
    runtime.complete({
      briefAnalysis: {
        audienceDescription: '偏好克制悬疑与科技伦理主题的成年观众',
        avoid: ['把技术设定解释成超自然能力'],
        creativePriorities: ['人物选择', '设定可信度'],
        desiredExperience: '让观众持续怀疑记忆的真实性，并感到克制的压迫感。',
        mustKeep: ['城市档案员主角', '公司系统性改写记忆'],
        productionConstraints: ['以城市室内场景为主'],
        researchQuestions: [
          {
            purpose: '为档案修改的权限和追踪机制建立可信参照。',
            question: '现实档案系统如何记录内容修改和访问权限？',
          },
        ],
      },
      openQuestions: ['科技改写记忆的规则是否需要在故事核心阶段明确？'],
      rationale: '用户明确指定近未来、都市、写实悬疑和压抑克制。',
      selection: {
        primaryGenreTermId: 'nos.narrative.genre.suspense',
        secondaryGenreTermIds: ['nos.narrative.genre.drama'],
        settingTermIds: ['nos.narrative.setting.urban'],
        storyEraTermId: 'nos.narrative.era.near_future',
        toneTermIds: ['nos.narrative.tone.oppressive', 'nos.narrative.tone.restrained'],
        worldModeTermId: 'nos.narrative.world.real_world',
      },
      summary: '近未来都市现实世界中的压抑克制悬疑剧情。',
    });

    let workspace: Awaited<ReturnType<KernelService['handle']>>;
    await vi.waitFor(async () => {
      workspace = await service.handle(
        createNarrativeGetCreativeBriefAgentWorkspaceRequest(randomUUID(), projectId),
      );
      expect(workspace?.ok).toBe(true);
      if (
        workspace?.ok === true &&
        workspace.operation === 'narrative.getCreativeBriefAgentWorkspace'
      ) {
        expect(workspace.result.activeRun?.status).toBe('reviewable');
      }
    });
    workspace = await service.handle(
      createNarrativeGetCreativeBriefAgentWorkspaceRequest(randomUUID(), projectId),
    );
    if (
      workspace?.ok !== true ||
      workspace.operation !== 'narrative.getCreativeBriefAgentWorkspace' ||
      workspace.result.latestCandidate === null
    ) {
      throw new Error('Creative Brief candidate was not persisted.');
    }
    const candidateId = workspace.result.latestCandidate.candidateId;
    expect(workspace.result.messages).toHaveLength(2);
    expect(workspace.result.messages[1]).toMatchObject({
      candidateId,
      role: 'assistant',
    });
    expect(workspace.result.messages[1]?.content).toContain('我还想确认');
    expect(workspace.result.messages[1]?.content).toContain('放在中间画布');
    expect(workspace.result.messages[1]?.content).toContain('1 个待调研问题');
    expect(workspace.result.latestCandidate.content.briefAnalysis?.desiredExperience).toContain(
      '怀疑记忆',
    );

    const followUp = await service.handle(
      createNarrativeStartCreativeBriefAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '科技规则留到故事核心，这里先保持现实世界。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-brief-model',
          providerId: 'loopback_openai',
        },
      }),
    );
    if (followUp?.ok !== true || followUp.operation !== 'narrative.startCreativeBriefAgentRun') {
      throw new Error('Creative Brief follow-up failed.');
    }
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.request?.payload.userPrompt).toContain(
      '这是发生在近未来都市的写实悬疑故事，整体压抑克制。',
    );
    expect(runtime.request?.payload.userPrompt).toContain('我还想确认');
    const followUpRunId = followUp.result.activeRun?.runId;
    if (followUpRunId === undefined) throw new Error('Follow-up run was not created.');
    const cancelled = await service.handle(
      createNarrativeCancelCreativeBriefAgentRunRequest(randomUUID(), {
        projectId,
        runId: followUpRunId,
      }),
    );
    expect(cancelled?.ok).toBe(true);

    const snapshotBeforeAdoption = await service.handle(
      createCreativeClassificationGetSnapshotRequest(randomUUID(), projectId),
    );
    if (
      snapshotBeforeAdoption?.ok !== true ||
      snapshotBeforeAdoption.operation !== 'creativeClassification.getSnapshot' ||
      snapshotBeforeAdoption.result.narrative.state !== 'ready'
    ) {
      throw new Error('Classification snapshot query failed.');
    }
    expect(
      snapshotBeforeAdoption.result.narrative.scopes.find(
        ({ canonScope }) => canonScope.kind === 'target',
      )?.currentClassification,
    ).toBeNull();

    const adopted = await service.handle(
      createNarrativeAdoptCreativeBriefAgentCandidateRequest(randomUUID(), {
        candidateId,
        idempotencyKey: randomUUID(),
        projectId,
      }),
    );
    if (
      adopted?.ok !== true ||
      adopted.operation !== 'narrative.adoptCreativeBriefAgentCandidate'
    ) {
      throw new Error(`Creative Brief adoption failed: ${JSON.stringify(adopted)}`);
    }
    expect(adopted.result.workspace.latestCandidate?.status).toBe('adopted');

    const snapshot = await service.handle(
      createCreativeClassificationGetSnapshotRequest(randomUUID(), projectId),
    );
    if (
      snapshot?.ok !== true ||
      snapshot.operation !== 'creativeClassification.getSnapshot' ||
      snapshot.result.narrative.state !== 'ready'
    ) {
      throw new Error('Classification snapshot query failed after adoption.');
    }
    const target = snapshot.result.narrative.scopes.find(
      ({ canonScope }) => canonScope.kind === 'target',
    );
    expect(target?.currentClassification).toMatchObject({
      selection: { storyEraTermId: 'nos.narrative.era.near_future' },
      version: 1,
    });
    expect(target?.currentClassification?.impactAssessment.items.length).toBeGreaterThan(0);

    const ready = await service.handle(
      createNarrativeGetStoryWorkflowRequest(randomUUID(), projectId),
    );
    if (ready?.ok !== true || ready.operation !== 'narrative.getStoryDevelopmentWorkflow') {
      throw new Error('Story workflow query failed after adoption.');
    }
    expect(ready.result.stages[0]?.readiness).toBe('ready');
    const completed = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: ready.result.version,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '确认 AI 候选采用后的创作设定。',
        stageId: 'creative_brief',
      }),
    );
    expect(completed?.ok).toBe(true);
    await service.close();
  });
});

class DeferredAgentRuntime implements AgentRuntimePort {
  #request: AgentRuntimeExecuteRequest | undefined;
  #requestId = '';
  #resolve: ((response: AgentRuntimeExecuteResponse) => void) | undefined;

  public cancel(): Promise<boolean> {
    const resolve = this.#resolve;
    if (resolve === undefined) return Promise.resolve(false);
    this.#resolve = undefined;
    resolve({
      ok: true,
      operation: 'agent-runtime.execute',
      requestId: this.#requestId,
      result: { output: {}, stopReason: 'aborted' },
    } as AgentRuntimeExecuteResponse);
    return Promise.resolve(true);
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

  public complete(output: Readonly<Record<string, unknown>>): void {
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
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-brief-agent-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createKernelService({ agentRuntime: runtime, logger, workspaceRoot });
  const created = await service.handle(
    createProjectCreateRequest(randomUUID(), {
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name: 'Creative Brief Agent 测试项目',
    }),
  );
  if (created?.ok !== true || created.operation !== 'project.create') {
    throw new Error('Project creation failed.');
  }
  return { projectId: created.result.projectId, service };
}
