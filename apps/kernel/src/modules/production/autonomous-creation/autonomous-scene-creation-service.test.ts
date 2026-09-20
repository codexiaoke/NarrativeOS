import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  productionStartSceneDirectingAgentRunRequestSchema,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWorkspaceProjectService } from '../../workspace-project';
import type { SceneDirectingAgentService } from '../directing/agent/scene-directing-agent-service';
import type { SceneShotAgentService } from '../storyboard/agent/scene-shot-agent-service';
import type { StoryboardPanelAgentService } from '../storyboard/agent/storyboard-panel-agent-service';
import type { StoryboardReleaseService } from '../storyboard/application/storyboard-release-service';
import { ProductionStoryboardError } from '../storyboard/domain/storyboard-panels';
import { AutonomousSceneCreationService } from './autonomous-scene-creation-service';
import type { SceneCreationFormalReaders } from './scene-creation-checkpoint';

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
  structure: { kind: 'single', targetDurationSeconds: 75 },
};
const provider = {
  baseUrl: 'http://127.0.0.1:11434/v1',
  modelId: 'qwen3',
  providerId: 'loopback_openai' as const,
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('AutonomousSceneCreationService', () => {
  it('keeps cumulative source findings while using a durable four-repair limit', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    const shots = new FakeStageAgent(fixture.projectId);
    const panels = new FakeStageAgent(fixture.projectId);
    let service = createService(fixture, { directing, shots, panels });
    const sceneId = randomUUID();
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '把第一场分镜做好给我看。',
      projectId: fixture.projectId,
      provider,
      scriptSceneId: sceneId,
      target: 'storyboard_formal',
    });
    const details = [
      '陈晓带来的箱子与租客的旧箱子必须区分。',
      '父亲仍须留在水壶旁，不能提前离场。',
      '门锁声不在本场正式剧本中。',
      '女儿的场末位置仍在玄关内。',
      '最终复核仍发现新增的离场动作。',
    ];
    for (let attempt = 1; attempt <= 5; attempt++) {
      await waitFor(() => directing.startCount === attempt);
      for (const priorDetail of details.slice(0, attempt - 1)) {
        expect(directing.latestInstruction).toContain(priorDetail);
      }
      directing.makeReviewable();
      await waitFor(() => shots.startCount === attempt);
      if (attempt === 3) {
        await expect
          .poll(
            async () =>
              (
                await service.get({
                  projectId: fixture.projectId,
                  runId: started.runId,
                  scriptSceneId: sceneId,
                })
              ).childRunId,
            { interval: 5, timeout: 2000 },
          )
          .not.toBeNull();
        await service.close();
        service = createService(fixture, { directing, shots, panels });
        await service.recover([fixture.projectId]);
      }
      shots.makeFailed(details[attempt - 1]!, 'SHOT_STAGING_SOURCE_CONFLICT');
    }
    const blocked = await waitForRun(service, fixture.projectId, sceneId, started.runId, 'blocked');
    expect(blocked.blocked?.code).toBe('SHOT_STAGING_SOURCE_CONFLICT');
    expect(blocked.blocked?.message).toContain('自动修正4次');
    expect(directing.startCount).toBe(5);
    expect(panels.startCount).toBe(0);
    await service.close();
    await fixture.projects.close();
  });

  it('continues to formal storyboard after the source repair passes', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    const shots = new FakeStageAgent(fixture.projectId);
    const panels = new FakeStageAgent(fixture.projectId);
    const service = createService(fixture, { directing, shots, panels });
    const sceneId = randomUUID();
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '把第一场分镜做好给我看。',
      projectId: fixture.projectId,
      provider,
      scriptSceneId: sceneId,
      target: 'storyboard_formal',
    });
    await waitFor(() => directing.startCount === 1);
    directing.makeReviewable();
    await waitFor(() => shots.startCount === 1);
    shots.makeFailed('父亲放回水壶的终点需要按原文核对。', 'SHOT_STAGING_SOURCE_CONFLICT');
    await waitFor(() => directing.startCount === 2);
    directing.makeReviewable();
    await waitFor(() => shots.startCount === 2);
    shots.makeReviewable();
    await waitFor(() => panels.startCount === 1);
    panels.makeReviewable();
    await waitForRun(service, fixture.projectId, sceneId, started.runId, 'completed');
    expect(directing.adoptCount).toBe(2);
    await service.close();
    await fixture.projects.close();
  });

  it('repairs adopted directing data when shot preparation rejects formal staging', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    const shots = new FakeStageAgent(fixture.projectId);
    const panels = new FakeStageAgent(fixture.projectId);
    const detail = 'Formal staging movement must bind an action in its stated beat.';
    shots.startError = new ProductionStoryboardError('DEPENDENCY_ERROR', detail);
    const service = createService(fixture, { directing, shots, panels });
    const sceneId = randomUUID();
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '把第一场的导演和镜头设计做好。',
      projectId: fixture.projectId,
      provider,
      scriptSceneId: sceneId,
      target: 'storyboard_formal',
    });

    await waitFor(() => directing.startCount === 1);
    directing.makeReviewable();
    await waitFor(() => directing.startCount === 2);
    expect(directing.latestInstruction).toContain(detail);

    shots.startError = null;
    directing.makeReviewable();
    await waitFor(() => shots.startCount === 1);
    shots.makeReviewable();
    await waitFor(() => panels.startCount === 1);
    panels.makeReviewable();

    await waitForRun(service, fixture.projectId, sceneId, started.runId, 'completed');
    expect(directing.adoptCount).toBe(2);
    await service.close();
    await fixture.projects.close();
  });

  it('retains a child start conflict without cancelling or adopting the independent active task', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    const shots = new FakeStageAgent(fixture.projectId);
    const panels = new FakeStageAgent(fixture.projectId);
    const childRunId = randomUUID();
    const message = `已有导演任务 ${childRunId} 执行中，请等待该任务。`;
    const start = vi
      .spyOn(directing, 'start')
      .mockRejectedValue(new ProductionStoryboardError('CONFLICT', message, true));
    const service = createService(fixture, { directing, shots, panels });
    const sceneId = randomUUID();
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '继续完成本场文字制作。',
      projectId: fixture.projectId,
      provider,
      scriptSceneId: sceneId,
      target: 'storyboard_formal',
    });
    const stopped = await waitForRun(service, fixture.projectId, sceneId, started.runId, 'blocked');
    expect(stopped.blocked).toMatchObject({ code: 'CONFLICT', message, stageId: 'directing' });
    expect(start).toHaveBeenCalledTimes(1);
    expect(directing.cancelCount).toBe(0);
    expect(directing.adoptCount).toBe(0);
    expect(shots.startCount).toBe(0);
    expect(panels.startCount).toBe(0);
    await service.close();
    await fixture.projects.close();
  });

  it('retries an invalid child with its saved diagnostic and stops at the durable stage limit', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    const service = createService(fixture, {
      directing,
      shots: new FakeStageAgent(fixture.projectId),
      panels: new FakeStageAgent(fixture.projectId),
    });
    const sceneId = randomUUID();
    const instruction = '保留剧情。'.repeat(780) + '最后一条：只改走位描述，保留全部身份。';
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction,
      projectId: fixture.projectId,
      provider,
      scriptSceneId: sceneId,
      target: 'storyboard_formal',
    });
    const detail = '切点 2 和 6 缺少 action 与 prop，须一次补全。';
    for (let attempt = 1; attempt <= 3; attempt++) {
      await waitFor(() => directing.startCount === attempt);
      expect(directing.latestInstruction).toContain(instruction);
      expect(directing.latestInstruction).toContain('staging_revision');
      expect(
        productionStartSceneDirectingAgentRunRequestSchema.shape.payload.shape.instruction.safeParse(
          directing.latestInstruction,
        ).success,
      ).toBe(true);
      if (attempt > 1) expect(directing.latestInstruction).toContain(detail);
      directing.makeFailed(detail);
    }
    const stopped = await waitForRun(service, fixture.projectId, sceneId, started.runId, 'blocked');
    expect(stopped.blocked).toMatchObject({
      code: 'STAGE_RETRY_LIMIT',
      message: detail,
      stageId: 'directing',
    });
    expect(directing.startCount).toBe(3);
    await service.close();
    await fixture.projects.close();
  });
  it.each([
    ['shots', 'MODEL_OUTPUT_GROUNDING_INVALID'],
    ['shots', 'MODEL_OUTPUT_SCHEMA_INVALID'],
    ['shots', 'SHOT_SEMANTIC_REVIEW_FAILED'],
    ['storyboard_panels', 'MODEL_OUTPUT_GROUNDING_INVALID'],
    ['storyboard_panels', 'MODEL_OUTPUT_SCHEMA_INVALID'],
  ] as const)(
    'retries %s three times after the child exhausts %s repair',
    async (stageId, code) => {
      const fixture = await createFixture();
      const directing = new FakeStageAgent(fixture.projectId);
      const shots = new FakeStageAgent(fixture.projectId);
      const panels = new FakeStageAgent(fixture.projectId);
      const children = { directing, shots, panels };
      const releases = new FakeReleaseWorkflow(() => panels.adoptCount > 0);
      const service = createService(fixture, children, releases);
      const sceneId = randomUUID();
      const started = await service.start({
        idempotencyKey: randomUUID(),
        instruction: '按正式剧本自动完成本场文字制作。',
        projectId: fixture.projectId,
        provider,
        scriptSceneId: sceneId,
        target: 'storyboard_formal',
      });
      await waitFor(() => directing.startCount === 1);
      directing.makeReviewable();
      await waitFor(() => shots.startCount === 1);
      if (stageId === 'storyboard_panels') {
        shots.makeReviewable();
        await waitFor(() => panels.startCount === 1);
      }
      const child = stageId === 'shots' ? shots : panels;
      const detail = '内部一次纠错后仍未满足正式镜头的引用与完整覆盖要求。';
      for (let attempt = 1; attempt <= 3; attempt++) {
        expect(child.startCount).toBe(attempt);
        if (attempt > 1) expect(child.latestInstruction).toContain(detail);
        child.makeFailed(detail, code);
        if (attempt < 3) await waitFor(() => child.startCount === attempt + 1);
      }
      const stopped = await waitForRun(
        service,
        fixture.projectId,
        sceneId,
        started.runId,
        'blocked',
      );
      expect(stopped.blocked).toMatchObject({
        code: 'STAGE_RETRY_LIMIT',
        message: detail,
        stageId,
      });
      expect(child.startCount).toBe(3);
      expect(child.adoptCount).toBe(0);
      expect(panels.startCount).toBe(stageId === 'storyboard_panels' ? 3 : 0);
      expect(releases.publishCount).toBe(0);
      await service.close();

      // A new service instance must preserve this durable stop when queried or
      // recovered; neither operation is a new user request to retry generation.
      const resumed = createService(fixture, children, releases);
      await resumed.recover([fixture.projectId]);
      expect(
        await resumed.get({
          projectId: fixture.projectId,
          runId: started.runId,
          scriptSceneId: sceneId,
        }),
      ).toMatchObject({
        status: 'blocked',
        blocked: { code: 'STAGE_RETRY_LIMIT', message: detail, stageId },
      });
      expect(child.startCount).toBe(3);
      await resumed.close();
      await fixture.projects.close();
    },
  );

  it.each(['directing', 'shots', 'storyboard_panels'] as const)(
    'retries a transient %s child failure three times before explaining why it stopped',
    async (stageId) => {
      const fixture = await createFixture();
      const directing = new FakeStageAgent(fixture.projectId);
      const shots = new FakeStageAgent(fixture.projectId);
      const panels = new FakeStageAgent(fixture.projectId);
      const children = { directing, shots, panels };
      const releases = new FakeReleaseWorkflow(() => panels.adoptCount > 0);
      const service = createService(fixture, children, releases);
      const sceneId = randomUUID();
      const started = await service.start({
        idempotencyKey: randomUUID(),
        instruction: '把这一场从导演设计做到分镜板。',
        projectId: fixture.projectId,
        provider,
        scriptSceneId: sceneId,
        target: 'storyboard_formal',
      });
      await waitFor(() => directing.startCount === 1);
      if (stageId !== 'directing') {
        directing.makeReviewable();
        await waitFor(() => shots.startCount === 1);
      }
      if (stageId === 'storyboard_panels') {
        shots.makeReviewable();
        await waitFor(() => panels.startCount === 1);
      }
      const child = stageId === 'directing' ? directing : stageId === 'shots' ? shots : panels;
      const detail = '模型服务在返回结果时中断。';
      for (let attempt = 1; attempt <= 3; attempt++) {
        await waitFor(() => child.startCount === attempt);
        child.makeFailed(detail, 'AGENT_RUN_FAILED');
      }

      const stopped = await waitForRun(
        service,
        fixture.projectId,
        sceneId,
        started.runId,
        'blocked',
      );
      expect(stopped.blocked).toMatchObject({
        code: 'STAGE_RETRY_LIMIT',
        message: detail,
        stageId,
      });
      expect(child.startCount).toBe(3);
      expect(child.adoptCount).toBe(0);
      expect(releases.publishCount).toBe(0);
      await service.close();
      await fixture.projects.close();
    },
  );

  it('runs directing, shots and complete storyboard Panels with gated auto-adoption', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    const shots = new FakeStageAgent(fixture.projectId);
    const panels = new FakeStageAgent(fixture.projectId);
    const releases = new FakeReleaseWorkflow(() => panels.adoptCount > 0);
    releases.hasStaleReference = true;
    const service = createService(fixture, { directing, panels, shots }, releases);
    const sceneId = randomUUID();
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '保持故事事实，一条龙完成这场的可拍分镜。',
      projectId: fixture.projectId,
      provider,
      scriptSceneId: sceneId,
      target: 'storyboard_formal',
    });
    expect(started).toMatchObject({ activeStageId: 'directing', status: 'running' });

    await waitFor(() => directing.startCount === 1);
    directing.makeReviewable();
    await waitFor(() => shots.startCount === 1);
    shots.makeReviewable();
    await waitFor(() => panels.startCount === 1);
    panels.makeReviewable();
    const completed = await waitForRun(
      service,
      fixture.projectId,
      sceneId,
      started.runId,
      'completed',
    );

    expect(completed).toMatchObject({
      activeStageId: null,
      completedStageIds: ['directing', 'shots', 'storyboard_panels'],
      progress: { completed: 3, total: 3 },
      status: 'completed',
    });
    expect([directing, shots, panels].map((agent) => agent.adoptCount)).toEqual([1, 1, 1]);
    expect([releases.evaluateCount, releases.animaticCount, releases.publishCount]).toEqual([
      1, 1, 1,
    ]);
    expect(panels.latestInstruction).toContain('requiredPanelCount');
    await service.close();
    await fixture.projects.close();
  });

  it('rejects a stale candidate and retries the same stage before advancing', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    const shots = new FakeStageAgent(fixture.projectId);
    const panels = new FakeStageAgent(fixture.projectId);
    const service = createService(fixture, { directing, panels, shots });
    const sceneId = randomUUID();
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '自动制作当前场。',
      projectId: fixture.projectId,
      provider,
      scriptSceneId: sceneId,
      target: 'storyboard_formal',
    });
    await waitFor(() => directing.startCount === 1);
    directing.makeReviewable('stale');
    await waitFor(() => directing.startCount === 2);
    expect(directing.rejectCount).toBe(1);
    directing.makeReviewable();
    await waitFor(() => shots.startCount === 1);

    const running = await service.get({
      projectId: fixture.projectId,
      runId: started.runId,
      scriptSceneId: sceneId,
    });
    expect(running).toMatchObject({
      activeStageId: 'shots',
      completedStageIds: ['directing'],
    });
    await service.cancel({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      runId: started.runId,
    });
    await service.close();
    await fixture.projects.close();
  });

  it('gives the next candidate its actual adoption rejection without leaking feedback into another stage', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    const shots = new FakeStageAgent(fixture.projectId);
    const service = createService(fixture, {
      directing,
      shots,
      panels: new FakeStageAgent(fixture.projectId),
    });
    const reason = 'Coverage Unit 3 has no formal screenplay evidence in Shot 5.';
    directing.adoptError = new ProductionStoryboardError('VALIDATION_ERROR', reason);
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '保持原剧情，完成本场。',
      projectId: fixture.projectId,
      provider,
      scriptSceneId: randomUUID(),
      target: 'storyboard_formal',
    });
    await waitFor(() => directing.startCount === 1);
    directing.makeReviewable();
    await waitFor(() => directing.startCount === 2);
    expect(directing.latestInstruction).toContain(reason);
    expect(directing.latestInstruction).toContain('保持原剧情');
    directing.adoptError = null;
    directing.makeReviewable();
    await waitFor(() => shots.startCount === 1);
    expect(shots.latestInstruction).not.toContain(reason);
    await service.cancel({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      runId: started.runId,
    });
    await service.close();
    await fixture.projects.close();
  });

  it('persists a readable blocker when production prerequisites are missing', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    directing.startError = new ProductionStoryboardError(
      'DEPENDENCY_ERROR',
      '当前场景缺少已发布剧本或视觉圣经。',
    );
    const service = createService(fixture, {
      directing,
      panels: new FakeStageAgent(fixture.projectId),
      shots: new FakeStageAgent(fixture.projectId),
    });
    const sceneId = randomUUID();
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '自动制作当前场。',
      projectId: fixture.projectId,
      provider,
      scriptSceneId: sceneId,
      target: 'storyboard_formal',
    });
    const blocked = await waitForRun(service, fixture.projectId, sceneId, started.runId, 'blocked');

    expect(blocked.blocked).toEqual({
      code: 'DEPENDENCY_ERROR',
      message: '当前场景缺少已发布剧本或视觉圣经。',
      stageId: 'directing',
    });
    await service.close();
    await fixture.projects.close();
  });

  it('compensates a child that finishes starting after cancellation', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    const releaseStart = directing.holdNextStart();
    const service = createService(fixture, {
      directing,
      panels: new FakeStageAgent(fixture.projectId),
      shots: new FakeStageAgent(fixture.projectId),
    });
    const sceneId = randomUUID();
    const started = await service.start({
      idempotencyKey: randomUUID(),
      instruction: '自动制作当前场。',
      projectId: fixture.projectId,
      provider,
      scriptSceneId: sceneId,
      target: 'storyboard_formal',
    });
    await waitFor(() => directing.startCount === 1);

    const cancellation = service.cancel({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      runId: started.runId,
    });
    releaseStart();
    const cancelled = await cancellation;

    expect(cancelled).toMatchObject({ activeStageId: null, childRunId: null, status: 'cancelled' });
    expect(directing.cancelCount).toBe(1);
    expect(directing.activeRunStatus).toBe('cancelled');
    await service.close();
    await fixture.projects.close();
  });

  it('recovers an attached child after the production service restarts', async () => {
    const fixture = await createFixture();
    const directing = new FakeStageAgent(fixture.projectId);
    const shots = new FakeStageAgent(fixture.projectId);
    const panels = new FakeStageAgent(fixture.projectId);
    const firstService = createService(fixture, { directing, panels, shots });
    const sceneId = randomUUID();
    const started = await firstService.start({
      idempotencyKey: randomUUID(),
      instruction: '自动制作当前场。',
      projectId: fixture.projectId,
      provider,
      scriptSceneId: sceneId,
      target: 'storyboard_formal',
    });
    await waitFor(() => directing.startCount === 1);
    await expect
      .poll(
        async () =>
          (
            await firstService.get({
              projectId: fixture.projectId,
              runId: started.runId,
              scriptSceneId: sceneId,
            })
          ).childRunId,
        { interval: 5, timeout: 2_000 },
      )
      .not.toBeNull();
    await firstService.close();

    const recoveredService = createService(fixture, { directing, panels, shots });
    await recoveredService.recover([fixture.projectId]);
    directing.makeReviewable();
    await waitFor(() => shots.startCount === 1);
    shots.makeReviewable();
    await waitFor(() => panels.startCount === 1);
    panels.makeReviewable();

    const completed = await waitForRun(
      recoveredService,
      fixture.projectId,
      sceneId,
      started.runId,
      'completed',
    );
    expect(completed.resumeCount).toBeGreaterThanOrEqual(1);
    await recoveredService.close();
    await fixture.projects.close();
  });
});

class FakeStageAgent {
  public adoptCount = 0;
  public adoptError: Error | null = null;
  public cancelCount = 0;
  public latestInstruction = '';
  public rejectCount = 0;
  public startCount = 0;
  public startError: Error | null = null;

  #candidate: {
    candidateId: string;
    runId: string;
    status: 'adopted' | 'pending' | 'rejected';
  } | null = null;
  #readiness: 'actionable' | 'closed' | 'none' | 'stale' = 'none';
  #run: { errorCode: string | null; errorMessage?: string; runId: string; status: string } | null =
    null;
  #startGate: Promise<void> | null = null;

  public constructor(private readonly projectId: string) {}

  public async start(input: { readonly instruction: string }): Promise<unknown> {
    if (this.startError !== null) throw this.startError;
    this.startCount += 1;
    this.latestInstruction = input.instruction;
    this.#candidate = null;
    this.#readiness = 'none';
    this.#run = { errorCode: null, runId: randomUUID(), status: 'running' };
    const gate = this.#startGate;
    if (gate !== null) await gate;
    return this.workspace();
  }

  public getWorkspace(): Promise<unknown> {
    return Promise.resolve(this.workspace());
  }

  public adopt(): Promise<unknown> {
    if (this.#candidate === null) throw new Error('Candidate is missing.');
    if (this.adoptError !== null) throw this.adoptError;
    this.adoptCount += 1;
    this.#candidate.status = 'adopted';
    this.#readiness = 'closed';
    return Promise.resolve({ workspace: this.workspace() });
  }

  public reject(): Promise<unknown> {
    if (this.#candidate === null) throw new Error('Candidate is missing.');
    this.rejectCount += 1;
    this.#candidate.status = 'rejected';
    this.#readiness = 'none';
    return Promise.resolve(this.workspace());
  }

  public cancel(): Promise<unknown> {
    this.cancelCount += 1;
    if (this.#run !== null) this.#run.status = 'cancelled';
    return Promise.resolve(this.workspace());
  }

  public get activeRunStatus(): string | null {
    return this.#run?.status ?? null;
  }

  public holdNextStart(): () => void {
    let release: (() => void) | undefined;
    this.#startGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return () => {
      this.#startGate = null;
      release?.();
    };
  }

  public makeReviewable(readiness: 'actionable' | 'stale' = 'actionable'): void {
    if (this.#run === null) throw new Error('Run is missing.');
    this.#run.status = 'reviewable';
    this.#candidate = {
      candidateId: randomUUID(),
      runId: this.#run.runId,
      status: 'pending',
    };
    this.#readiness = readiness;
  }

  public makeFailed(errorMessage: string, errorCode = 'MODEL_OUTPUT_GROUNDING_INVALID') {
    if (!this.#run) throw new Error('Run is missing.');
    this.#run.status = 'failed';
    this.#run.errorCode = errorCode;
    this.#run.errorMessage = errorMessage;
  }

  private workspace() {
    return {
      activeRun: this.#run,
      candidateHistory: this.#candidate === null ? [] : [this.#candidate],
      latestCandidate: this.#candidate,
      projectId: this.projectId,
      reviewReadiness:
        this.#readiness === 'stale'
          ? { reason: 'upstream_changed', state: 'stale' }
          : { state: this.#readiness },
      scene: null,
    };
  }
}

class FakeReleaseWorkflow {
  public animaticCount = 0;
  public hasStaleReference = false;
  public evaluateCount = 0;
  public publishCount = 0;

  #animatic: { animaticTimelineVersionId: string; timingPlanVersionId: string } | null = null;
  #report: {
    continuityReportVersionId: string;
    overallResult: 'pass';
    timingPlanVersionId: string;
  } | null = null;
  #releaseId: string | null = null;
  #sceneId: string = randomUUID();

  public constructor(private readonly isFormal: () => boolean) {}

  public hasCurrentFormalStoryboard(): Promise<boolean> {
    return Promise.resolve(this.isFormal());
  }

  public getWorkspace(input: { readonly scriptSceneId: string }): Promise<unknown> {
    this.#sceneId = input.scriptSceneId;
    const formal = this.isFormal();
    const issues = !formal
      ? ['请先提交正式 Storyboard Panel/Timing。']
      : [
          ...(this.#report === null ? ['连续性报告缺失或已过期。'] : []),
          ...(this.#animatic === null ? ['Animatic 缺失或已过期。'] : []),
        ];
    return Promise.resolve({
      animaticTimelineVersions: this.#animatic === null ? [] : [this.#animatic],
      continuityReports: this.#report === null ? [] : [this.#report],
      currentAnimaticTimelineVersionId: this.#animatic?.animaticTimelineVersionId ?? null,
      currentContinuityReportVersionId: this.#report?.continuityReportVersionId ?? null,
      currentReleaseId: this.#releaseId,
      intentionalDeviations: [],
      issues,
      projectId: randomUUID(),
      releases: [],
      scriptSceneRef:
        formal || this.hasStaleReference ? { scriptSceneId: this.#sceneId, version: 1 } : null,
      state: !formal
        ? this.hasStaleReference
          ? 'stale'
          : 'empty'
        : this.#releaseId === null
          ? 'blocked'
          : 'released',
    });
  }

  public evaluate(): Promise<unknown> {
    this.evaluateCount += 1;
    this.#report = {
      continuityReportVersionId: randomUUID(),
      overallResult: 'pass',
      timingPlanVersionId: randomUUID(),
    };
    return Promise.resolve(this.#report);
  }

  public createAnimatic(input: {
    readonly draft: { readonly timingPlanVersionId: string };
  }): Promise<unknown> {
    this.animaticCount += 1;
    this.#animatic = {
      animaticTimelineVersionId: randomUUID(),
      timingPlanVersionId: input.draft.timingPlanVersionId,
    };
    return Promise.resolve(this.#animatic);
  }

  public publish(): Promise<unknown> {
    this.publishCount += 1;
    this.#releaseId = randomUUID();
    return Promise.resolve({ storyboardReleaseId: this.#releaseId });
  }
}

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-auto-scene-service-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '单场景自动制作服务测试',
  });
  return { projectId: project.projectId, projects };
}

function createService(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  agents: {
    readonly directing: FakeStageAgent;
    readonly panels: FakeStageAgent;
    readonly shots: FakeStageAgent;
  },
  releases = new FakeReleaseWorkflow(() => agents.panels.adoptCount > 0),
) {
  return new AutonomousSceneCreationService({
    // These tests exercise durable stage execution; freshness selection is covered separately.
    formalDirecting: {
      getWorkspace: async (scene: { scriptSceneId: string }) => ({
        scenes: [{ scene, freshness: { freshness: 'fresh' } }],
      }),
    } as unknown as SceneCreationFormalReaders['formalDirecting'],
    formalShots: {
      getWorkspace: async () => ({
        state: 'ready',
        currentSequence: { validationReport: { readiness: 'ready' } },
      }),
    } as unknown as SceneCreationFormalReaders['formalShots'],
    directing: agents.directing as unknown as Pick<
      SceneDirectingAgentService,
      'adopt' | 'cancel' | 'getWorkspace' | 'reject' | 'start'
    >,
    logger,
    panels: agents.panels as unknown as Pick<
      StoryboardPanelAgentService,
      'adopt' | 'cancel' | 'getWorkspace' | 'reject' | 'start'
    >,
    pause: () => new Promise((resolve) => setTimeout(resolve, 1)),
    projectScopes: fixture.projects,
    releases: releases as unknown as Pick<
      StoryboardReleaseService,
      'createAnimatic' | 'evaluate' | 'getWorkspace' | 'hasCurrentFormalStoryboard' | 'publish'
    >,
    shots: agents.shots as unknown as Pick<
      SceneShotAgentService,
      'adopt' | 'cancel' | 'getWorkspace' | 'reject' | 'start'
    >,
  });
}

async function waitFor(predicate: () => boolean): Promise<void> {
  await expect.poll(predicate, { interval: 5, timeout: 2_000 }).toBe(true);
}

async function waitForRun(
  service: AutonomousSceneCreationService,
  projectId: string,
  scriptSceneId: string,
  runId: string,
  status: 'blocked' | 'completed',
) {
  let latest = await service.get({ projectId, runId, scriptSceneId });
  await expect
    .poll(
      async () => {
        latest = await service.get({ projectId, runId, scriptSceneId });
        return latest.status;
      },
      { interval: 5, timeout: 2_000 },
    )
    .toBe(status);
  return latest;
}
