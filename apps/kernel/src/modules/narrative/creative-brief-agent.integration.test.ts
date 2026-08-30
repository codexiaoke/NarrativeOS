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
  createNarrativeGetStoryAgentWorkspaceRequest,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeInitializeRequest,
  createNarrativeStartCreativeBriefAgentRunRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResponse,
  ResearchRuntimeSearchRequest,
  ResearchRuntimeSearchResponse,
} from '@narrativeos/contracts/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import type { AgentRuntimePort } from '../../platform/agent-runtime/agent-runtime-port';
import type { ResearchRuntimePort } from '../../platform/research-runtime/research-runtime-port';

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
  it('keeps a running Creative Brief Agent isolated from Story Agent startup reconciliation', async () => {
    const runtime = new DeferredAgentRuntime();
    const { projectId, service } = await createProjectService(runtime);
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '灯塔值守员在台风前收到一段失真的旧广播。',
        mode: 'original',
        projectId,
        title: '旧广播',
      }),
    );
    expect(initialized?.ok).toBe(true);

    const started = await service.handle(
      createNarrativeStartCreativeBriefAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '先生成一份可审阅的创作设定。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-brief-model',
          providerId: 'loopback_openai',
        },
      }),
    );
    expect(started?.ok).toBe(true);
    await vi.waitFor(() => expect(runtime.ready).toBe(true));

    const storyWorkspace = await service.handle(
      createNarrativeGetStoryAgentWorkspaceRequest(randomUUID(), projectId),
    );
    if (
      storyWorkspace?.ok !== true ||
      storyWorkspace.operation !== 'narrative.getStoryAgentWorkspace'
    ) {
      throw new Error('Story Agent workspace query failed.');
    }
    expect(storyWorkspace.result.activeRun).toBeNull();

    const creativeWorkspace = await service.handle(
      createNarrativeGetCreativeBriefAgentWorkspaceRequest(randomUUID(), projectId),
    );
    if (
      creativeWorkspace?.ok !== true ||
      creativeWorkspace.operation !== 'narrative.getCreativeBriefAgentWorkspace'
    ) {
      throw new Error('Creative Brief Agent workspace query failed.');
    }
    expect(creativeWorkspace.result.activeRun?.status).toBe('running');
    await service.close();
  });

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
    expect(['prepared', 'running']).toContain(started.result.activeRun?.status);
    expect(started.result.messages).toMatchObject([
      { content: '这是发生在近未来都市的写实悬疑故事，整体压抑克制。', role: 'user' },
    ]);
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.request?.payload.outputTool.name).toBe('submit_creative_setting_candidate');
    expect(runtime.request?.payload.outputTool.parameters.required).toContain('creativeSetting');
    expect(runtime.request?.payload.outputTool.parameters.required).toContain('briefAnalysis');
    expect(runtime.request?.payload.systemPrompt).toContain('automatic background tasks');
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
      creativeSetting: {
        backgroundAndWorld: {
          governingRules: [
            '记忆修改由企业系统执行，但每次操作都会在权限链上留下可追踪痕迹。',
            '所有异常都以现实技术和制度漏洞解释，不引入超自然力量。',
          ],
          timeAndPlace: '近未来的高密度沿海都市，主要活动范围是城市档案中心及周边街区。',
          worldPremise:
            '个人记忆可以被企业合规地校订，城市公共记录因此成为少数可对抗私有记忆的证据。',
        },
        creativeExpression: {
          pacing: '调查逐层推进，前半段克制积累异常，后半段让制度压力与私人选择同步升级。',
          pointOfView: '紧贴城市档案员的限制视角，让观众与主角同时辨认记忆和记录的矛盾。',
          toneAndStyle: '写实、压抑、克制，以日常行政空间制造持续的不安。',
        },
        logline:
          '一名城市档案员发现自己的记忆与公共记录互相冲突，必须在真相被永久校订前证明自己仍是自己。',
        storyEngine: {
          centralConflict:
            '主角依靠公共档案追查记忆异常，却发现每一次取证都在暴露自己，并触发企业更深一层的修正。',
          direction:
            '从一处不起眼的档案改动出发，逐步追到系统性记忆控制，最终迫使主角在公开真相和保住自我之间选择。',
          protagonistFocus: '一名擅长追踪版本差异、却开始不再相信自身记忆的城市档案员。',
          stakes: '失败不仅会让证据消失，主角对亲密关系和自我身份的判断也会被重新定义。',
        },
        storyOverview:
          '主角在例行归档中发现同一事故存在两套互斥记录，并意识到自己正是缺失版本的当事人。调查把他带入企业记忆校订与城市档案制度的缝隙。',
        thematicDesign: {
          centralTheme: '当记忆可以被修改，身份究竟来自内心确信还是可被共同验证的关系与记录。',
          dramaticQuestion: '一个无法信任自己记忆的人，能否承担揭露真相所需要的选择。',
          emotionalExperience: '让观众持续怀疑证据与记忆，在压迫感中仍保留人与人互相作证的希望。',
        },
        workingTitle: '记忆校订局',
      },
      decisionProposals: [
        {
          allowCustom: true,
          context: '规则披露的时间会决定悬念来自未知机制还是制度滥用。',
          options: [
            {
              description: '在作品设定阶段明确技术边界，故事核心只设计人物如何利用规则。',
              impact: '世界可信度更早稳定，后续冲突设计更确定。',
              label: '现在明确规则',
              optionId: 'define_rules_now',
            },
            {
              description: '这里只锁定现实技术方向，到故事核心再确定具体边界。',
              impact: '保留调整空间，但进入故事核心时必须先完成规则决策。',
              label: '故事核心再明确',
              optionId: 'defer_rules',
            },
          ],
          question: '科技改写记忆的规则是否需要在作品设定阶段明确？',
          recommendationReason: '先锁定技术边界能减少后续人物与剧情返工。',
          recommendedOptionId: 'define_rules_now',
        },
      ],
      openQuestions: [],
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
      throw new Error(`Creative Brief candidate was not persisted: ${JSON.stringify(workspace)}`);
    }
    const candidateId = workspace.result.latestCandidate.candidateId;
    expect(workspace.result.reviewReadiness).toEqual({ state: 'actionable' });
    expect(workspace.result.messages).toHaveLength(2);
    expect(workspace.result.messages[1]).toMatchObject({
      candidateId,
      role: 'assistant',
    });
    expect(workspace.result.messages[1]?.content).toContain('《记忆校订局》');
    expect(workspace.result.messages[1]?.content).toContain('更新了中间的完整作品设定稿');
    expect(workspace.result.messages[1]?.content).toContain('1 个调研任务');
    expect(workspace.result.latestCandidate.content.briefAnalysis?.desiredExperience).toContain(
      '怀疑记忆',
    );
    expect(workspace.result.latestCandidate.content.creativeSetting?.workingTitle).toBe(
      '记忆校订局',
    );
    await vi.waitFor(async () => {
      const researched = await service.handle(
        createNarrativeGetCreativeBriefAgentWorkspaceRequest(randomUUID(), projectId),
      );
      if (
        researched?.ok !== true ||
        researched.operation !== 'narrative.getCreativeBriefAgentWorkspace'
      ) {
        throw new Error('Creative research workspace query failed.');
      }
      expect(researched.result.researchDossier?.status).toBe('succeeded');
      expect(researched.result.researchDossier?.tasks[0]?.sources[0]).toMatchObject({
        providerId: 'bing_web',
        title: '档案管理',
      });
      expect(researched.result.candidateHistory).toHaveLength(1);
      expect(researched.result.decisions[0]).toMatchObject({
        kind: 'choice',
        recommendedOptionId: 'define_rules_now',
        status: 'pending',
      });
    });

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
    expect(runtime.request?.payload.userPrompt).toContain('记忆校订局');
    expect(runtime.request?.payload.userPrompt).toContain('currentCreativeSettingDraft');
    expect(runtime.request?.payload.userPrompt).toContain('档案管理');
    expect(runtime.request?.payload.userPrompt).toContain('revisionHistory');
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
    expect(adopted.result.workspace.reviewReadiness).toEqual({ state: 'closed' });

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

class StaticResearchRuntime implements ResearchRuntimePort {
  public search(request: ResearchRuntimeSearchRequest): Promise<ResearchRuntimeSearchResponse> {
    return Promise.resolve({
      ok: true,
      operation: request.operation,
      requestId: request.requestId,
      result: {
        sources: [
          {
            excerpt: '档案系统通常通过版本、权限与审计记录追踪内容变更。',
            language: request.payload.language,
            retrievedAt: '2026-08-25T01:00:00.000Z',
            title: '档案管理',
            url: 'https://baike.baidu.com/item/archive',
          },
        ],
      },
    });
  }
}

async function createProjectService(runtime: AgentRuntimePort): Promise<{
  readonly projectId: string;
  readonly service: KernelService;
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-brief-agent-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createKernelService({
    agentRuntime: runtime,
    logger,
    researchRuntime: new StaticResearchRuntime(),
    workspaceRoot,
  });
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
