import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { DeliveryClassificationSelection } from '@narrativeos/contracts';
import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResponse,
} from '@narrativeos/contracts/internal';
import { afterEach, describe, expect, it } from 'vitest';

import type { AgentRuntimePort } from '../../../../platform/agent-runtime/agent-runtime-port';
import { createWorkspaceProjectService } from '../../../workspace-project';
import type {
  StoryboardPanelAgentContextSource,
  StoryboardPanelsService,
} from '../application/storyboard-panels-service';
import { StoryboardPanelAgentService } from './storyboard-panel-agent-service';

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

describe('StoryboardPanelAgentService', () => {
  it('turns an ordinary creator request into a durable review candidate', async () => {
    const fixture = await createFixture();
    const runtime = new FakeRuntime(modelOutput());
    const service = createService(fixture, runtime);
    const creatorRequest = '第一场先别切太碎，开门、发现档案被动过、看沈叔反应，各留一张关键画面。';

    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: creatorRequest,
      projectId: fixture.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-panel-designer',
        providerId: 'loopback_openai',
      },
      scriptSceneId: fixture.sceneId,
    });
    expect(started.activeRun?.status).toMatch(/prepared|running|reviewable/u);
    const reviewable = await waitForWorkspace(
      service,
      fixture.projectId,
      fixture.sceneId,
      (workspace) => workspace.latestCandidate?.status === 'pending',
    );
    expect(reviewable).toMatchObject({
      latestCandidate: {
        content: { panels: [{ artifact: null }, { artifact: null }, { artifact: null }] },
        status: 'pending',
        summary: '保留入场、发现线索和人物反应三个关键时刻。',
      },
      reviewReadiness: { state: 'actionable' },
    });
    expect(runtime.requests).toHaveLength(1);
    expect(runtime.requests[0]?.payload.userPrompt).toContain(creatorRequest);
    expect(runtime.requests[0]?.payload.outputTool.name).toBe('submit_storyboard_panel_candidate');
    expect(creatorRequest).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);
    await expect(service.listProjectWorkspaces(fixture.projectId, 50)).resolves.toMatchObject({
      items: [{ latestCandidate: { status: 'pending' } }],
      projectId: fixture.projectId,
      truncated: false,
    });

    const rejected = await service.reject({
      candidateId: reviewable.latestCandidate?.candidateId ?? '',
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    expect(rejected).toMatchObject({
      latestCandidate: { status: 'rejected' },
      reviewReadiness: { state: 'closed' },
    });
    await service.close();
    await fixture.projects.close();
  });

  it('automatically repairs a candidate that cannot be grounded on the first attempt', async () => {
    const fixture = await createFixture();
    const invalid = {
      ...modelOutput(),
      shots: [{ ...modelOutput().shots[0], shotIndex: 1 }],
    };
    const runtime = new FakeRuntime([invalid, modelOutput()]);
    const service = createService(fixture, runtime);

    await service.start({
      idempotencyKey: randomUUID(),
      instruction: '保持正式镜头不变，补齐关键画面。',
      projectId: fixture.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-panel-designer',
        providerId: 'loopback_openai',
      },
      scriptSceneId: fixture.sceneId,
    });
    const reviewable = await waitForWorkspace(
      service,
      fixture.projectId,
      fixture.sceneId,
      (workspace) => workspace.latestCandidate?.status === 'pending',
    );

    expect(reviewable.latestCandidate?.status).toBe('pending');
    expect(runtime.requests).toHaveLength(2);
    expect(runtime.requests[1]?.payload.userPrompt).toContain('expected 0 through 0, received 1');
    await service.close();
    await fixture.projects.close();
  });
});

class FakeRuntime implements AgentRuntimePort {
  public readonly requests: AgentRuntimeExecuteRequest[] = [];

  readonly #outputs: readonly RuntimeOutput[];

  public constructor(output: RuntimeOutput | readonly RuntimeOutput[]) {
    this.#outputs = Array.isArray(output) ? output : [output];
  }

  public cancel(): Promise<boolean> {
    return Promise.resolve(true);
  }

  public execute(request: AgentRuntimeExecuteRequest): Promise<AgentRuntimeExecuteResponse> {
    this.requests.push(request);
    const output = this.#outputs[Math.min(this.requests.length - 1, this.#outputs.length - 1)];
    if (output === undefined) throw new Error('Fake Runtime output is missing.');
    return Promise.resolve({
      ok: true,
      operation: 'agent-runtime.execute',
      requestId: request.requestId,
      result: { output, stopReason: 'completed' },
    });
  }
}

type RuntimeOutput = Extract<
  AgentRuntimeExecuteResponse,
  { readonly ok: true }
>['result']['output'];

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-panel-service-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '自然表达分镜板服务测试',
  });
  const scope = await projects.resolveProjectScope(project.projectId);
  const sceneId = randomUUID();
  const shotPlanVersionId = randomUUID();
  const upstream = {
    cinematicVocabularyReleaseId: 'nos.cinematic:v1',
    coveragePlanVersionId: randomUUID(),
    deliveryBriefReleaseId: randomUUID(),
    directingKnowledgeBindingVersionId: randomUUID(),
    directingProfileVersionId: randomUUID(),
    directingRulePackReleaseId: 'nos.directing-rules:v1',
    sceneDramaticAnalysisVersionId: randomUUID(),
    scriptReleaseId: randomUUID(),
    stagingPlanVersionId: randomUUID(),
    visualBibleReleaseId: randomUUID(),
  };
  const source = {
    currentPanels: [],
    currentTiming: null,
    plans: [
      {
        anchors: {
          scriptActionBlockIds: [randomUUID()],
          scriptBeatIds: [randomUUID()],
          scriptDialogueLineIds: [],
        },
        camera: {
          angleConceptId: null,
          cameraHeight: 'eye_level',
          compositionConceptIds: ['nos.cinema.composition.attention_target'],
          depthOfFieldIntent: '人物和被翻动的档案依次进入清晰范围。',
          lensIntent: '中等焦段跟随人物入场。',
          scaleConceptId: 'nos.cinema.camera.shot_scale.medium',
          screenDirection: 'left_to_right',
        },
        continuityIntents: [],
        emotionalTarget: '从谨慎进入转为确认有人动过档案。',
        performanceActions: ['推门后放慢脚步。', '看见折痕时停住。'],
        purpose: '连续保护人物入场、发现线索和观察沈叔。',
        shotId: randomUUID(),
        shotPlanVersionId,
        sound: {
          ambienceIntent: '门外海风逐渐被室内电流声取代。',
          soundIntents: ['脚步停下时环境声变得突出。'],
        },
        upstream,
      },
    ],
    sequence: {
      frameRate: { denominator: 1_001, numerator: 24_000 },
      items: [
        {
          sequenceItemId: randomUUID(),
          shotPlanVersionId,
          targetDurationFrames: 240,
        },
      ],
      scriptSceneRef: { scriptSceneId: sceneId, version: 1 },
      shotSequenceVersionId: randomUUID(),
    },
  } as unknown as StoryboardPanelAgentContextSource;
  return { projectId: project.projectId, projects, sceneId, scope, source };
}

function createService(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  runtime: AgentRuntimePort,
): StoryboardPanelAgentService {
  const panels = {
    adoptStoryboardPanelAgentCandidate: () =>
      Promise.reject(new Error('Adoption is covered by the SQLite integration test.')),
    getStoryboardPanelAgentContext: () => Promise.resolve(fixture.source),
  } as unknown as StoryboardPanelsService;
  return new StoryboardPanelAgentService({
    logger,
    panels,
    projectPolicy: fixture.projects,
    projectScopes: { resolveProjectScope: () => Promise.resolve(fixture.scope) },
    runtime,
  });
}

async function waitForWorkspace(
  service: StoryboardPanelAgentService,
  projectId: string,
  sceneId: string,
  predicate: (
    workspace: Awaited<ReturnType<StoryboardPanelAgentService['getWorkspace']>>,
  ) => boolean,
) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const workspace = await service.getWorkspace(projectId, sceneId);
    if (predicate(workspace)) return workspace;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('Storyboard Panel workspace did not reach the expected state.');
}

function modelOutput() {
  return {
    openQuestions: ['发现档案被动过时，要不要把海风声完全抽掉？'],
    shots: [
      {
        panels: [
          {
            actionState: '顾鸣刚推开档案室门，身体仍在门框内。',
            cameraState: '中景跟拍，门框压住画面左侧。',
            caption: '顾鸣进入档案室。',
            kind: 'start',
            relativeFrame: 0,
          },
          {
            actionState: '顾鸣看见档案页角的新折痕，手停在半空。',
            cameraState: '保持轴线，焦点从手移到折痕。',
            caption: '他发现档案被人动过。',
            kind: 'key_action',
            relativeFrame: 96,
          },
          {
            actionState: '顾鸣抬眼看沈叔，沈叔迟了一拍才回望。',
            cameraState: '同一机位收紧景别，让两人的视线落在同一画面。',
            caption: '沈叔的迟疑暴露出来。',
            kind: 'end',
            relativeFrame: 192,
          },
        ],
        shotIndex: 0,
      },
    ],
    summary: '保留入场、发现线索和人物反应三个关键时刻。',
  } satisfies RuntimeOutput;
}
