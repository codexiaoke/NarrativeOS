import { spatialCandidateHash } from './spatial-candidate-review';
import Database from 'better-sqlite3';
import { compileSceneDirectingContext } from './scene-directing-context-compiler';
import {
  compileSceneDirectingModelOutput,
  sceneDirectingModelOutputSchema,
} from './scene-directing-model-output';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResponse,
} from '@narrativeos/contracts/internal';
import type { DeliveryClassificationSelection } from '@narrativeos/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import type { AgentRuntimePort } from '../../../../platform/agent-runtime/agent-runtime-port';
import { createWorkspaceProjectService } from '../../../workspace-project';
import type {
  DirectingPlansService,
  SceneDirectingAgentContextSource,
} from '../application/directing-plans-service';
import type { SceneDirectingModelOutput } from './scene-directing-model-output';
import { SceneDirectingAgentService } from './scene-directing-agent-service';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.film_previsualization',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 90 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('SceneDirectingAgentService', () => {
  it('turns a natural creator request into a durable candidate and rejects it safely', async () => {
    const fixture = await createFixture();
    const runtime = new FakeRuntime(modelOutput());
    const service = createService(fixture, runtime);
    const creatorRequest = '第一场我想拍得再克制一点，先别解释海上的船影，让沈叔的停顿更可疑。';

    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: creatorRequest,
      projectId: fixture.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-scene-director',
        reasoningEffort: 'medium',
        providerId: 'loopback_openai',
      },
      scriptSceneId: fixture.sceneId,
    });
    expect(started.activeRun?.status).toMatch(/prepared|running|reviewable/u);
    const reviewable = await waitForWorkspace(
      service,
      fixture.projectId,
      fixture.sceneId,
      (item) => item.latestCandidate?.status === 'pending',
    );
    expect(reviewable).toMatchObject({
      latestCandidate: {
        content: {
          summary: '用停顿、遮挡和海风把真相压在画外。',
        },
        status: 'pending',
      },
      reviewReadiness: { state: 'actionable' },
      scene: { heading: '内景 灯塔档案室 夜' },
    });
    await expect(service.listProjectWorkspaces(fixture.projectId, 50)).resolves.toMatchObject({
      items: [{ latestCandidate: { status: 'pending' } }],
      projectId: fixture.projectId,
      truncated: false,
    });
    expect(runtime.requests).toHaveLength(1);
    expect(runtime.requests[0]?.payload.maxModelSteps).toBe(6);
    expect(runtime.requests[0]?.payload.model.reasoningEffort).toBe('medium');
    expect(runtime.requests[0]?.payload.userPrompt).toContain(creatorRequest);
    expect(
      schemaTypes(propertySchema(runtime.requests[0]?.payload.outputTool.parameters, 'profile')),
    ).not.toContain('null');
    expect(creatorRequest).not.toMatch(/workflow|必须调用|JSON|UUID|工具/u);
    await service.close();

    const restarted = createService(fixture, new FakeRuntime(modelOutput()));
    const restored = await restarted.getWorkspace(fixture.projectId, fixture.sceneId);
    expect(restored.latestCandidate?.status).toBe('pending');
    fixture.source = {
      ...fixture.source,
      upstream: { ...fixture.source.upstream, scriptReleaseId: randomUUID() },
    };
    const stale = await restarted.getWorkspace(fixture.projectId, fixture.sceneId);
    expect(stale.reviewReadiness).toEqual({ reason: 'upstream_changed', state: 'stale' });
    const rejected = await restarted.reject({
      candidateId: restored.latestCandidate?.candidateId ?? '',
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    expect(rejected).toMatchObject({
      latestCandidate: { status: 'rejected' },
      reviewReadiness: { state: 'closed' },
    });
    await expect(restarted.listProjectWorkspaces(fixture.projectId, 50)).resolves.toMatchObject({
      items: [],
      truncated: false,
    });
    await restarted.close();
    await fixture.projects.close();
  });

  it('fails an invalid model result without creating a candidate', async () => {
    const fixture = await createFixture();
    const service = createService(fixture, new FakeRuntime({ summary: '缺少其余结构' }));
    await service.start({
      idempotencyKey: randomUUID(),
      instruction: '让顾鸣先看那页档案，再抬头问沈叔，别一上来就把秘密说穿。',
      projectId: fixture.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-scene-director',
        providerId: 'loopback_openai',
      },
      scriptSceneId: fixture.sceneId,
    });
    const failed = await waitForWorkspace(
      service,
      fixture.projectId,
      fixture.sceneId,
      (item) => item.activeRun?.status === 'failed',
    );
    expect(failed).toMatchObject({
      activeRun: { errorCode: 'MODEL_OUTPUT_SCHEMA_INVALID', status: 'failed' },
      latestCandidate: null,
      reviewReadiness: { state: 'none' },
    });
    await service.close();
    await fixture.projects.close();
  });

  it('preserves the runtime failure reason for bounded parent retries and the final user error', async () => {
    const fixture = await createFixture();
    const runtime: AgentRuntimePort = {
      cancel: () => Promise.resolve(true),
      execute: (request) =>
        Promise.resolve({
          error: {
            code: 'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
            message: '模型多次提交了错误字段格式，已达到本次内部修补上限。',
          },
          ok: false,
          operation: 'agent-runtime.execute',
          requestId: request.requestId,
        }),
    };
    const service = createService(fixture, runtime);
    await service.start({
      idempotencyKey: randomUUID(),
      instruction: '继续完成这一场的导演设计。',
      projectId: fixture.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-scene-director',
        providerId: 'loopback_openai',
      },
      scriptSceneId: fixture.sceneId,
    });

    const failed = await waitForWorkspace(
      service,
      fixture.projectId,
      fixture.sceneId,
      (item) => item.activeRun?.status === 'failed',
    );
    expect(failed.activeRun).toMatchObject({
      errorCode: 'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
      errorMessage: '模型多次提交了错误字段格式，已达到本次内部修补上限。',
      status: 'failed',
    });
    await service.close();
    await fixture.projects.close();
  });

  it('requires a complete directing profile when no formal profile exists', async () => {
    const fixture = await createFixture();
    const output = modelOutput();
    const service = createService(fixture, new FakeRuntime({ ...output, profile: null }));
    await service.start({
      idempotencyKey: randomUUID(),
      instruction: '给第一场建立完整导演风格并完成场面导演设计。',
      projectId: fixture.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-scene-director',
        providerId: 'loopback_openai',
      },
      scriptSceneId: fixture.sceneId,
    });

    const failed = await waitForWorkspace(
      service,
      fixture.projectId,
      fixture.sceneId,
      (item) => item.activeRun?.status === 'failed',
    );
    expect(failed).toMatchObject({
      activeRun: { errorCode: 'MODEL_OUTPUT_SCHEMA_INVALID', status: 'failed' },
      latestCandidate: null,
      reviewReadiness: { state: 'none' },
    });
    await service.close();
    await fixture.projects.close();
  });

  it('rejects a project-wide profile rewrite when revising one scene', async () => {
    const fixture = await createFixture();
    const compiled = compileSceneDirectingContext({
      instruction: '先建立导演方案。',
      source: fixture.source,
    });
    const initial = compileSceneDirectingModelOutput(
      sceneDirectingModelOutputSchema.parse(modelOutput()),
      compiled.references,
    );
    fixture.source = {
      ...fixture.source,
      currentProfile: { ...initial.profile, upstream: fixture.source.upstream },
      scene: {
        ...fixture.source.scene,
        coveragePlan: initial.coverage,
        dramaticAnalysis: initial.analysis,
        freshness: { freshness: 'fresh' },
        stagingPlan: initial.staging,
      },
    } as unknown as SceneDirectingAgentContextSource;
    const service = createService(fixture, new FakeRuntime(modelOutput()));
    await service.start({
      idempotencyKey: randomUUID(),
      instruction: '把这一场压短一点。',
      projectId: fixture.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-scene-director',
        providerId: 'loopback_openai',
      },
      scriptSceneId: fixture.sceneId,
    });

    const failed = await waitForWorkspace(
      service,
      fixture.projectId,
      fixture.sceneId,
      (item) => item.activeRun?.status === 'failed',
    );
    expect(failed.activeRun).toMatchObject({
      errorCode: 'MODEL_OUTPUT_SCHEMA_INVALID',
      status: 'failed',
    });
    await service.close();
    await fixture.projects.close();
  });

  it('rejects an out-of-range model reference as a grounding failure', async () => {
    const fixture = await createFixture();
    const output = modelOutput();
    const service = createService(
      fixture,
      new FakeRuntime({
        ...output,
        analysis: {
          ...output.analysis,
          prohibitedEarlyDisclosurePropositionIndices: [1],
        },
      }),
    );
    await service.start({
      idempotencyKey: randomUUID(),
      instruction: '隐藏没有被本场正式剧本声明的信息。',
      projectId: fixture.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-scene-director',
        providerId: 'loopback_openai',
      },
      scriptSceneId: fixture.sceneId,
    });

    const failed = await waitForWorkspace(
      service,
      fixture.projectId,
      fixture.sceneId,
      (item) => item.activeRun?.status === 'failed',
    );
    expect(failed).toMatchObject({
      activeRun: { errorCode: 'MODEL_OUTPUT_GROUNDING_INVALID', status: 'failed' },
      latestCandidate: null,
      reviewReadiness: { state: 'none' },
    });
    await service.close();
    await fixture.projects.close();
  });
});

class FakeRuntime implements AgentRuntimePort {
  public readonly requests: AgentRuntimeExecuteRequest[] = [];

  public constructor(private readonly output: RuntimeOutput) {}

  public cancel(): Promise<boolean> {
    return Promise.resolve(true);
  }

  public execute(request: AgentRuntimeExecuteRequest): Promise<AgentRuntimeExecuteResponse> {
    this.requests.push(request);
    return Promise.resolve({
      ok: true,
      operation: 'agent-runtime.execute',
      requestId: request.requestId,
      result: { output: this.output, stopReason: 'completed' },
    });
  }
}

type RuntimeOutput = Extract<
  AgentRuntimeExecuteResponse,
  { readonly ok: true }
>['result']['output'];

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-scene-director-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '自然场面导演测试',
  });
  const scope = await projects.resolveProjectScope(project.projectId);
  const actionId = randomUUID();
  const beatId = randomUUID();
  const characterId = randomUUID();
  const dialogueId = randomUUID();
  const propositionId = randomUUID();
  const sceneId = randomUUID();
  const upstream = {
    cinematicVocabularyReleaseId: 'nos.cinematic:v1',
    deliveryBriefReleaseId: randomUUID(),
    directingKnowledgeBindingVersionId: randomUUID(),
    directingRulePackReleaseId: 'nos.directing-rules:v1',
    scriptReleaseId: randomUUID(),
    visualBibleReleaseId: randomUUID(),
  };
  const source = {
    catalog: {
      rulePackReleases: [{ releaseId: upstream.directingRulePackReleaseId, rules: [] }],
      vocabularyRelease: {
        concepts: [
          {
            conceptId: 'nos.cinema.camera.static_observer',
            definition: '通过稳定机位让观众主动观察人物关系。',
            deprecated: false,
            prefLabels: [{ locale: 'zh-CN', value: '静观机位' }],
            schemeId: 'nos.cinema.scheme.camera',
          },
        ],
      },
    },
    currentProfile: null,
    scene: {
      coveragePlan: null,
      dramaticAnalysis: null,
      freshness: { assessedAt: new Date().toISOString(), freshness: 'unknown', reasons: [] },
      scene: {
        actionBlockIds: [actionId],
        dialogueLineIds: [dialogueId],
        heading: '内景 灯塔档案室 夜',
        order: 0,
        propositionIds: [propositionId],
        scriptBeatIds: [beatId],
        scriptSceneId: sceneId,
        storyEntityIds: [characterId],
        version: 1,
      },
      stagingPlan: null,
    },
    script: {
      actionBlocks: [
        {
          order: 0,
          scriptActionBlockId: actionId,
          scriptBeatId: beatId,
          text: '顾鸣把被改写的档案推到灯下。',
        },
      ],
      dialogueLines: [
        {
          communicatedPropositionIds: [propositionId],
          deliveryIntent: '不把判断说满。',
          dialogueLineId: dialogueId,
          emotionalIntent: '试探沈叔。',
          order: 1,
          scriptBeatId: beatId,
          speakerCharacterId: characterId,
          text: '这一页是谁重新写过？',
        },
      ],
      scenes: [
        {
          entryText: '海风从破窗灌进来。',
          exitText: '沈叔移开了手。',
          heading: '内景 灯塔档案室 夜',
          order: 0,
          productionNotes: '不要解释性闪回。',
          scriptSceneId: sceneId,
          summary: '顾鸣用一页被改写的档案试探沈叔。',
        },
      ],
      scriptBeats: [
        {
          order: 0,
          realizationSummary: '顾鸣拿出证据，沈叔下意识遮挡日期。',
          scriptBeatId: beatId,
          scriptSceneId: sceneId,
        },
      ],
    },
    upstream,
    visualBible: {
      lookBindings: [],
      looks: [
        {
          designIntent: '衣料被海风和盐雾磨旧。',
          kind: 'character',
          label: '顾鸣·调查状态',
          negativeConstraints: ['不要现代潮牌。'],
          silhouette: '瘦长风衣和前倾肩线。',
          storyEntityId: characterId,
        },
      ],
      styleBible: {
        compositionPrinciples: ['人物与档案桌之间保留负空间。'],
        lightingPrinciples: ['旧灯塔暖光与窗外冷光。'],
        negativeConstraints: ['不要高饱和霓虹。'],
        palette: [{ hex: '#263746', name: '海雾蓝', usage: '夜景环境' }],
      },
    },
    world: {
      entities: [
        {
          description: '追查父亲旧事故的年轻灯塔守望员。',
          displayName: '顾鸣',
          entityTypeId: 'nos.core.character',
          narrativeProfile: null,
          storyEntityId: characterId,
        },
      ],
    },
  } as unknown as SceneDirectingAgentContextSource;
  return {
    actionId,
    beatId,
    characterId,
    dialogueId,
    projectId: project.projectId,
    projects,
    propositionId,
    sceneId,
    scope,
    source,
    upstream,
  };
}

function createService(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  runtime: AgentRuntimePort,
): SceneDirectingAgentService {
  const directingPlans = {
    adoptSceneDirectingCandidate: () => Promise.reject(new Error('Not used in this test.')),
    getSceneDirectingAgentContext: () => Promise.resolve(fixture.source),
    getWorkspace: () =>
      Promise.resolve({
        currentProfile: fixture.source.currentProfile,
        scenes: [fixture.source.scene],
        upstream: fixture.source.upstream,
      }),
  } as unknown as DirectingPlansService;
  return new SceneDirectingAgentService({
    directingPlans,
    logger,
    projectPolicy: fixture.projects,
    projectScopes: { resolveProjectScope: () => Promise.resolve(fixture.scope) },
    runtime,
  });
}

async function waitForWorkspace(
  service: SceneDirectingAgentService,
  projectId: string,
  sceneId: string,
  predicate: (
    workspace: Awaited<ReturnType<SceneDirectingAgentService['getWorkspace']>>,
  ) => boolean,
) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const workspace = await service.getWorkspace(projectId, sceneId);
    if (predicate(workspace)) return workspace;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('Scene directing workspace did not reach the expected state.');
}

function modelOutput(): SceneDirectingModelOutput {
  return {
    proposalKind: 'full',
    analysis: {
      audienceInformation: [{ intent: 'hide', note: '只确认有人改过。', propositionIndex: 0 }],
      beatAnalyses: [
        {
          audienceIntent: 'anticipate',
          beatIndex: 0,
          conflict: '顾鸣逼近，沈叔回避。',
          objective: '让遮挡动作暴露沈叔的恐惧。',
          performanceActions: ['看一眼日期再看沈叔'],
          strategy: '先动作，后对白。',
          subtext: '两个人都知道这一页不正常。',
          turningPoint: '沈叔伸手挡住日期。',
        },
      ],
      conflict: '求真与沉默冲突。',
      exitState: '顾鸣确认沈叔知情。',
      mustPreserve: ['先看到遮挡，再听到回答。'],
      objective: '确认档案被改过。',
      pointOfViewEntityIndices: [0],
      prohibitedEarlyDisclosurePropositionIndices: [0],
      requiredDialogueLineIndices: [0],
      valueShift: { from: '怀疑', to: '确认隐瞒' },
    },
    approach: '稳定观察顾鸣的动作，用沈叔迟到的反应制造压力。',
    coverage: {
      coverageUnits: [
        {
          actionBlockIndices: [0],
          alternativeStrategy: null,
          continuityProtections: ['axis', 'eyeline'],
          coverageType: 'master',
          dialogueLineIndices: [0],
          performanceActions: ['保留遮挡前的迟疑'],
          purpose: '保护证据、遮挡和回答的完整顺序。',
          required: true,
          scriptBeatIndices: [0],
        },
      ],
      editorialRiskNotes: ['过早切特写会泄露转折。'],
    },
    openQuestions: ['海风是否在遮挡时停一下？'],
    profile: {
      allowedTechniqueIndices: [0],
      audienceRelationship: 'intimate',
      continuityStrategy: 'classical',
      forbiddenTechniqueIndices: [],
      narrativePov: 'single_character',
      performancePrinciples: ['情绪先从回避动作出现。'],
      pointOfViewEntityIndices: [0],
      rhythmStrategy: '前慢后紧。',
      soundPrinciples: ['海风维持压力。'],
      visualPrinciples: ['保留负空间。'],
    },
    staging: {
      movements: [
        {
          actionBlockIndex: 0,
          beatIndex: 0,
          description: '顾鸣从窗边走到档案桌。',
          fromAnchorKey: 'window',
          interactionEntityIndex: null,
          order: 0,
          storyEntityIndex: 0,
          toAnchorKey: 'archive_table',
        },
      ],
      participants: [
        {
          entryAnchorKey: 'window',
          exitAnchorKey: 'archive_table',
          finalFacing: 'camera_left',
          initialEyelineTargetEntityIndex: null,
          initialFacing: 'scene_front',
          storyEntityIndex: 0,
        },
      ],
      spatialAnchors: [
        { anchorKey: 'window', anchorKind: 'entry', label: '旧窗边', storyEntityIndex: null },
        {
          anchorKey: 'archive_table',
          anchorKind: 'prop_position',
          label: '档案桌',
          storyEntityIndex: null,
        },
      ],
      spatialAxis: '旧窗到档案桌形成主轴。',
    },
    summary: '用停顿、遮挡和海风把真相压在画外。',
  };
}

function propertySchema(value: unknown, propertyName: string): Readonly<Record<string, unknown>> {
  if (value === null || typeof value !== 'object') {
    throw new Error(`Missing JSON Schema property: ${propertyName}`);
  }
  if (!Array.isArray(value)) {
    const record = value as Readonly<Record<string, unknown>>;
    const properties = record.properties;
    if (properties !== null && typeof properties === 'object' && !Array.isArray(properties)) {
      const property = (properties as Readonly<Record<string, unknown>>)[propertyName];
      if (property !== null && typeof property === 'object' && !Array.isArray(property)) {
        return property as Readonly<Record<string, unknown>>;
      }
    }
  }
  for (const nested of Array.isArray(value) ? value : Object.values(value)) {
    try {
      return propertySchema(nested, propertyName);
    } catch {
      // Continue searching the next branch.
    }
  }
  throw new Error(`Missing JSON Schema property: ${propertyName}`);
}

function schemaTypes(value: unknown): readonly string[] {
  if (value === null || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(schemaTypes);
  const record = value as Readonly<Record<string, unknown>>;
  return [
    ...(typeof record.type === 'string' ? [record.type] : []),
    ...Object.values(record).flatMap(schemaTypes),
  ];
}

it.each([
  { cancel: false, structural: false },
  { cancel: true, structural: false },
  { cancel: false, structural: true },
  { cancel: true, structural: true },
])(
  'waits for spatial source review before delivery and cancels child work (%j)',
  async ({ cancel, structural }) => {
    const reviewCallIndex = structural ? 3 : 2;
    const fixture = await createFixture();
    const compiled = compileSceneDirectingContext({
      instruction: '创建导演',
      source: fixture.source,
    });
    const initial = compileSceneDirectingModelOutput(
      sceneDirectingModelOutputSchema.parse(modelOutput()),
      compiled.references,
    );
    fixture.source = {
      ...fixture.source,
      currentProfile: { ...initial.profile, upstream: fixture.source.upstream },
      scene: {
        ...fixture.source.scene,
        dramaticAnalysis: initial.analysis,
        stagingPlan: initial.staging,
        coveragePlan: initial.coverage,
        freshness: { freshness: 'fresh' },
      },
    } as unknown as SceneDirectingAgentContextSource;
    const calls: AgentRuntimeExecuteRequest[] = [];
    const cancelled: string[] = [];
    let finishReview: (() => void) | undefined;
    const runtime: AgentRuntimePort = {
      cancel: async (id) => {
        cancelled.push(id);
        finishReview?.();
        return true;
      },
      execute: async (request) => {
        calls.push(request);
        if (calls.length === reviewCallIndex)
          await new Promise<void>((resolve) => {
            finishReview = resolve;
          });
        return {
          ok: true,
          operation: request.operation,
          requestId: request.requestId,
          result: {
            stopReason: 'completed',
            output:
              calls.length < reviewCallIndex
                ? {
                    proposalKind: 'staging_spatial_revision',
                    approach: '人物在窗边观察。',
                    summary: '人物走向档案桌。',
                    openQuestions: [],
                    anchorChanges: [{ anchorIndex: 0, label: '窗边人物站位' }],
                    addedAnchors:
                      structural && calls.length === 1
                        ? [
                            {
                              anchorKey: 'unused',
                              anchorKind: 'zone',
                              label: '未使用的位置',
                              storyEntityIndex: null,
                            },
                          ]
                        : [],
                    participantChanges: [],
                    movementChanges: [],
                  }
                : { verdict: 'consistent', findings: [] },
          },
        };
      },
    };
    const service = createService(fixture, runtime);
    const input = {
      idempotencyKey: randomUUID(),
      instruction: '仅修复空间',
      directingScope: 'staging_spatial' as const,
      projectId: fixture.projectId,
      scriptSceneId: fixture.sceneId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-scene-director',
        providerId: 'loopback_openai' as const,
      },
    };
    try {
      await service.start(input);
      const running = await waitForWorkspace(
        service,
        fixture.projectId,
        fixture.sceneId,
        (w) => calls.length === reviewCallIndex && w.activeRun?.status === 'running',
      );
      expect(running.latestCandidate).toBeNull();
      if (cancel)
        await service.cancel({ projectId: fixture.projectId, runId: running.activeRun!.runId });
      else {
        finishReview!();
        await waitForWorkspace(
          service,
          fixture.projectId,
          fixture.sceneId,
          (w) => w.latestCandidate?.status === 'pending',
        );
      }
      await service.close();
      const restarted = createService(fixture, runtime);
      const result = await restarted.getWorkspace(fixture.projectId, fixture.sceneId);
      if (cancel) {
        expect(result.latestCandidate).toBeNull();
        expect(result.activeRun?.status).toBe('cancelled');
        expect(cancelled).toContain(calls[reviewCallIndex - 1]!.payload.runId);
      } else {
        expect(result.latestCandidate?.status).toBe('pending');
        await restarted.start(input);
        expect(calls).toHaveLength(reviewCallIndex);
        const db = new Database(path.join(fixture.scope.projectRoot, 'project.sqlite'), {
          readonly: true,
        });
        try {
          const row = db
            .prepare(
              "SELECT payload_json FROM production_scene_directing_agent_audit_log WHERE event_type='SceneDirectingCandidateCreated'",
            )
            .get() as { payload_json: string };
          const proof = JSON.parse(JSON.parse(row.payload_json).spatialReview);
          expect(proof.reviews[0].report.verdict).toBe('consistent');
          expect(proof.structuralRepairUsed === true).toBe(structural);
          expect(proof.candidateHash).toBe(spatialCandidateHash(result.latestCandidate!.content));
        } finally {
          db.close();
        }
      }
      await restarted.close();
    } finally {
      await service.close();
      await fixture.projects.close();
    }
  },
);
