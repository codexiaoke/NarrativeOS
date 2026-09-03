import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type {
  AutonomousStoryCreationRun,
  StoryDevelopmentWorkflow,
  StoryWorkflowStageCompletion,
  StoryWorkflowStageId,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { migrateProjectDatabase } from '../../workspace-project/infrastructure/migrations';
import {
  AutonomousStoryCreationService,
  buildAutonomousStageInstruction,
  requireCurrentWorkflowRef,
} from './autonomous-story-creation-service';

const roots: string[] = [];
const STAGES: readonly StoryWorkflowStageId[] = [
  'creative_brief',
  'story_core',
  'world_building',
  'storyline',
  'plot_structure',
  'scene_planning',
  'validation',
  'script_handoff',
];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

describe('AutonomousStoryCreationService', () => {
  it('turns a generic storyline ontology failure into an actionable repair instruction', () => {
    const instruction = buildAutonomousStageInstruction(
      '完成三集故事。',
      'storyline',
      'MODEL_OUTPUT_ONTOLOGY_INVALID',
    );

    expect(instruction).toContain('每个正式人物名和别名');
    expect(instruction).toContain('加入该事件 participants');
    expect(instruction).toContain('不得只写在正文里而漏掉结构化参与者');
  });

  it('tells the model not to stringify arrays after a schema failure', () => {
    const instruction = buildAutonomousStageInstruction(
      '完成人物与世界。',
      'world_building',
      'MODEL_OUTPUT_SCHEMA_INVALID',
    );

    expect(instruction).toContain('数组必须直接提交为数组');
    expect(instruction).toContain('不能序列化成 JSON 字符串');
  });

  it('turns a duplicate cross-episode scene into an explicit unique ownership repair', () => {
    const instruction = buildAutonomousStageInstruction(
      '完成三集剧情结构。',
      'plot_structure',
      'VALIDATION_ERROR: A Scene Contract can belong to only one Episode Contract.',
    );

    expect(instruction).toContain('跨集去重');
    expect(instruction).toContain('必须且只能归属一个 Episode Contract');
    expect(instruction).toContain('绝不能复制同一 ID');
  });

  it('preserves literal user prohibitions and requires a concrete ending cost', () => {
    const instruction = buildAutonomousStageInstruction(
      '不要隐藏遗产、托付现金或巧合救场。',
      'story_core',
      null,
    );

    expect(instruction).toContain('不得改名、弱化或换中间人后重新引入');
    expect(instruction).toContain('不可撤销的外部或关系损失');
    expect(instruction).toContain('不能只写心理醒悟');
    expect(instruction).toContain('不要隐藏遗产、托付现金或巧合救场');
  });

  it('turns a story authority failure into a targeted rights-chain repair', () => {
    const instruction = buildAutonomousStageInstruction(
      '明确产权、租约、两天期限和不可逆外部损失。',
      'story_core',
      'STORY_CORE_AUTHORITY_CONSTRAINT_FAILED',
    );

    expect(instruction).toContain('房屋归谁、租约如何约定房租收款人');
    expect(instruction).toContain('未经授权且构成违约');
  });

  it('turns a false permanence failure into an exact deletion directive', () => {
    const instruction = buildAutonomousStageInstruction(
      '不能把一次拒绝写成永久失联。',
      'story_core',
      'STORY_CORE_PERMANENCE_CONSTRAINT_FAILED',
    );

    expect(instruction).toContain('删除所有用“永远、永久、最后、唯一”');
    expect(instruction).toContain('弟弟拒绝联系只能是当下关系结果');
    expect(instruction).toContain('债务违约作为不可逆外部损失');
  });

  it('turns a resource-source failure into a cross-field consistency repair', () => {
    const instruction = buildAutonomousStageInstruction(
      '保留老周把部分房租转给弟弟的钩子。',
      'story_core',
      'STORY_CORE_RESOURCE_CONSTRAINT_FAILED',
    );

    expect(instruction).toContain('本应支付给小禾的部分房租转给小树');
    expect(instruction).toContain('删除“老周用自己的工资、收入或积蓄另行寄钱”');
    expect(instruction).toContain('逐字段统一 premise、opposition、stakes');
  });

  it('never takes an immutable input reference from a stale downstream completion', () => {
    const currentPlotPlanVersionId = randomUUID();
    const stalePlotPlanVersionId = randomUUID();
    const workflow: StoryDevelopmentWorkflow = {
      activeStageId: 'validation',
      definitionReleaseId: 'nos.workflow.story-development:v1',
      progress: { completed: 1, stale: 1, total: 8 },
      projectId: randomUUID(),
      stages: STAGES.map((stageId) => {
        const isCurrentScenePlan = stageId === 'scene_planning';
        const isStaleValidation = stageId === 'validation';
        const stageCompletion =
          isCurrentScenePlan || isStaleValidation ? completion(stageId, 1) : null;
        return {
          completion:
            stageCompletion === null
              ? null
              : {
                  ...stageCompletion,
                  output: {
                    ...stageCompletion.output,
                    refs: [
                      {
                        kind: 'plot_plan_version' as const,
                        refId: isCurrentScenePlan
                          ? currentPlotPlanVersionId
                          : stalePlotPlanVersionId,
                      },
                    ],
                  },
                },
          description: stageId,
          isActive: stageId === 'validation',
          label: stageId,
          readiness: isCurrentScenePlan
            ? ('complete' as const)
            : isStaleValidation
              ? ('stale' as const)
              : ('blocked' as const),
          requirements: [],
          stageId,
          staleReason: isStaleValidation ? '正式资产已经变化。' : null,
        };
      }),
      status: 'active',
      updatedAt: '2026-08-31T16:00:00.000Z',
      version: 9,
      workflowRunId: randomUUID(),
    };

    expect(requireCurrentWorkflowRef(workflow, 'plot_plan_version')).toBe(currentPlotPlanVersionId);
  });

  it('auto-adopts six generated stages, validates, and creates a durable script handoff', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, 0);
    const started = await fixture.service.start(startInput(scope.projectId));
    expect(started.status).toBe('running');

    const completed = await waitForStatus(fixture.service, scope.projectId, started.runId, [
      'completed',
    ]);
    expect(completed).toMatchObject({
      activeStageId: null,
      completedStageIds: STAGES,
      progress: { completed: 8, total: 8 },
      status: 'completed',
    });
    expect(fixture.startCurrentStage).toHaveBeenCalledTimes(6);
    expect(fixture.adoptCandidate).toHaveBeenCalledTimes(6);
    expect(fixture.createHandoff).toHaveBeenCalledOnce();
    expect(
      [...fixture.workflowCompletions.values()].every(
        (completion) => completion.completedBy === 'automation',
      ),
    ).toBe(true);
    await fixture.service.close();
  });

  it('stops after auto-adopting the two story-core stages', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, 0);
    const started = await fixture.service.start({
      ...startInput(scope.projectId),
      target: 'story_core',
    });

    const completed = await waitForStatus(fixture.service, scope.projectId, started.runId, [
      'completed',
    ]);

    expect(completed).toMatchObject({
      activeStageId: null,
      completedStageIds: ['creative_brief', 'story_core'],
      progress: { completed: 2, total: 2 },
      status: 'completed',
      target: 'story_core',
    });
    expect(fixture.startCurrentStage).toHaveBeenCalledTimes(2);
    expect(fixture.adoptCandidate).toHaveBeenCalledTimes(2);
    expect(fixture.activate).toHaveBeenCalledOnce();
    expect(fixture.activate).not.toHaveBeenCalledWith(
      expect.objectContaining({ stageId: 'world_building' }),
    );
    expect(fixture.runValidation).not.toHaveBeenCalled();
    expect(fixture.createHandoff).not.toHaveBeenCalled();
    await fixture.service.close();
  });

  it('reopens and regenerates story core when the two-step story is already complete', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, 0, { initiallyComplete: true });
    const started = await fixture.service.start({
      ...startInput(scope.projectId),
      instruction: '重写故事核心，不要用隐藏资金救场。',
      target: 'story_core',
    });

    const completed = await waitForStatus(fixture.service, scope.projectId, started.runId, [
      'completed',
    ]);

    expect(completed).toMatchObject({
      completedStageIds: ['creative_brief', 'story_core'],
      progress: { completed: 2, total: 2 },
      status: 'completed',
    });
    expect(fixture.activate).toHaveBeenCalledWith(
      expect.objectContaining({ stageId: 'story_core' }),
    );
    expect(fixture.startCurrentStage).toHaveBeenCalledOnce();
    expect(fixture.adoptCandidate).toHaveBeenCalledOnce();
    await fixture.service.close();
  });

  it('repairs a deterministic validation blocker and completes without user intervention', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, 1);
    const started = await fixture.service.start(startInput(scope.projectId));
    const completed = await waitForStatus(fixture.service, scope.projectId, started.runId, [
      'completed',
    ]);
    expect(completed).toMatchObject({
      activeStageId: null,
      completedStageIds: STAGES,
      status: 'completed',
    });
    expect(fixture.runValidation).toHaveBeenCalledTimes(2);
    expect(fixture.startCurrentStage).toHaveBeenCalledTimes(10);
    expect(
      fixture.startCurrentStage.mock.calls.some(([input]) =>
        input.instruction.includes('人物在同一时刻位于两个地点'),
      ),
    ).toBe(true);
    expect(fixture.createHandoff).toHaveBeenCalledOnce();
    await fixture.service.close();
  });

  it('reopens a completed workflow when a downstream screenplay exposes a scene-plan defect', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, 0, {
      deterministicSceneRepair: true,
      initiallyComplete: true,
    });

    const started = await fixture.service.repairFromDownstream({
      ...startInput(scope.projectId),
      reason: 'Dialogue speaker must be present in the mapped Scene Contract.',
      remediationStageId: 'scene_planning',
    });
    const completed = await waitForStatus(fixture.service, scope.projectId, started.runId, [
      'completed',
    ]);

    expect(completed).toMatchObject({ completedStageIds: STAGES, status: 'completed' });
    expect(fixture.repairSceneEventParticipants).toHaveBeenCalledOnce();
    expect(fixture.startCurrentStage).not.toHaveBeenCalled();
    expect(fixture.runValidation).toHaveBeenCalledOnce();
    expect(fixture.createHandoff).toHaveBeenCalledOnce();
    await fixture.service.close();
  });

  it('blocks only after exhausting bounded validation self-repair', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, 3);
    const started = await fixture.service.start(startInput(scope.projectId));
    const blocked = await waitForStatus(fixture.service, scope.projectId, started.runId, [
      'blocked',
    ]);
    expect(blocked).toMatchObject({
      activeStageId: 'validation',
      blocked: {
        code: 'VALIDATION_REPAIR_LIMIT_REACHED',
        remediationStageId: 'world_building',
      },
      completedStageIds: STAGES.slice(0, 6),
      status: 'blocked',
    });
    expect(fixture.runValidation).toHaveBeenCalledTimes(3);
    expect(fixture.createHandoff).not.toHaveBeenCalled();
    await fixture.service.close();
  });

  it('blocks a timed-out stage without repeating the same expensive model call', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, 0, { stageFailureCode: 'AGENT_RUNTIME_TIMEOUT' });
    const started = await fixture.service.start(startInput(scope.projectId));
    const blocked = await waitForStatus(fixture.service, scope.projectId, started.runId, [
      'blocked',
    ]);

    expect(blocked).toMatchObject({
      activeStageId: 'creative_brief',
      blocked: {
        code: 'AGENT_RUNTIME_TIMEOUT',
        message: '“创作设定”执行未完成：AGENT_RUNTIME_TIMEOUT',
        remediationStageId: 'creative_brief',
      },
      stageAttempt: 1,
      status: 'blocked',
    });
    expect(fixture.startCurrentStage).toHaveBeenCalledOnce();
    await fixture.service.close();
  });

  it('fences a child that finishes starting while cancellation is in flight', async () => {
    const scope = await createScope();
    let releaseStart = (): void => undefined;
    const startGate = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const fixture = createFixture(scope, 0, { startGate });
    const started = await fixture.service.start(startInput(scope.projectId));
    await vi.waitFor(() => expect(fixture.startCurrentStage).toHaveBeenCalledOnce());

    const cancelledPromise = fixture.service.cancel({
      idempotencyKey: randomUUID(),
      projectId: scope.projectId,
      runId: started.runId,
    });
    releaseStart();
    const cancelled = await cancelledPromise;

    expect(cancelled.status).toBe('cancelled');
    expect(fixture.adoptCandidate).not.toHaveBeenCalled();
    await fixture.service.close();
  });

  it('stabilizes ref-only lineage refreshes before running validation', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, 0, { lineageRefreshesAtValidation: 2 });
    const started = await fixture.service.start(startInput(scope.projectId));

    const completed = await waitForStatus(fixture.service, scope.projectId, started.runId, [
      'completed',
    ]);

    expect(completed.status).toBe('completed');
    expect(fixture.runValidation).toHaveBeenCalledOnce();
    expect(fixture.refreshAutomatedLineage).toHaveBeenCalled();
    await fixture.service.close();
  });

  it('rewinds to the earliest semantic stale stage before continuing finalization', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, 0, { injectSemanticDriftAtValidation: true });
    const started = await fixture.service.start(startInput(scope.projectId));

    const completed = await waitForStatus(fixture.service, scope.projectId, started.runId, [
      'completed',
    ]);

    expect(completed.status).toBe('completed');
    expect(fixture.startCurrentStage).toHaveBeenCalledTimes(8);
    expect(fixture.activate).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: scope.projectId, stageId: 'plot_structure' }),
    );
    expect(fixture.runValidation).toHaveBeenCalledOnce();
    await fixture.service.close();
  });
});

function createFixture(
  scope: { readonly projectId: string; readonly projectRoot: string },
  validationBlocksBeforePass: number,
  options: {
    readonly deterministicSceneRepair?: boolean;
    readonly initiallyComplete?: boolean;
    readonly injectSemanticDriftAtValidation?: boolean;
    readonly lineageRefreshesAtValidation?: number;
    readonly stageFailureCode?: string;
    readonly startGate?: Promise<void>;
  } = {},
) {
  const workflowCompletions = new Map<StoryWorkflowStageId, StoryWorkflowStageCompletion>();
  let activeStageId: StoryWorkflowStageId = 'creative_brief';
  let workflowVersion = 0;
  const candidates = new Map<
    StoryWorkflowStageId,
    {
      candidateId: string;
      errorCode: string | null;
      runId: string;
      status: 'adopted' | 'failed' | 'pending';
    }
  >();
  const staleStages = new Set<StoryWorkflowStageId>();
  let currentReport: Record<string, unknown> | null = null;
  let currentHandoff: Record<string, unknown> | null = null;
  let repairStartIndex: number | null = null;
  let validationAttempt = 0;
  let pendingLineageRefreshes = options.lineageRefreshesAtValidation ?? 0;
  let semanticDriftInjected = false;

  if (options.initiallyComplete === true) {
    STAGES.forEach((stageId, index) => {
      workflowCompletions.set(stageId, completion(stageId, index + 1));
    });
    activeStageId = 'script_handoff';
    workflowVersion = STAGES.length;
    currentReport = {
      findings: [],
      status: 'passing',
      validationReportVersionId: '66666666-6666-4666-8666-666666666666',
    };
    currentHandoff = {
      scriptHandoffVersionId: '77777777-7777-4777-8777-777777777777',
      status: 'ready',
    };
  }

  const workflow = (): StoryDevelopmentWorkflow => {
    const completed = [...workflowCompletions.keys()].filter(
      (stageId) => !staleStages.has(stageId),
    ).length;
    return {
      activeStageId,
      definitionReleaseId: 'nos.workflow.story-development:v1',
      progress: { completed, stale: staleStages.size, total: 8 },
      projectId: scope.projectId,
      stages: STAGES.map((stageId) => ({
        completion: workflowCompletions.get(stageId) ?? null,
        description: stageId,
        isActive: stageId === activeStageId && completed < 8,
        label: stageId,
        readiness: staleStages.has(stageId)
          ? ('stale' as const)
          : workflowCompletions.has(stageId)
            ? ('complete' as const)
            : stageId === activeStageId
              ? ('ready' as const)
              : ('blocked' as const),
        requirements: [],
        stageId,
        staleReason: staleStages.has(stageId) ? '上游正式资产已经变化。' : null,
      })),
      status: completed === 8 ? 'complete' : 'active',
      updatedAt: '2026-08-31T16:00:00.000Z',
      version: workflowVersion,
      workflowRunId: workflowVersion === 0 ? null : '11111111-1111-4111-8111-111111111111',
    };
  };

  const completeAutomated = vi.fn(async (input: { readonly stageId: StoryWorkflowStageId }) => {
    workflowVersion += 1;
    staleStages.delete(input.stageId);
    workflowCompletions.set(input.stageId, completion(input.stageId, workflowVersion));
    return workflow();
  });
  const activate = vi.fn(async (input: { readonly stageId: StoryWorkflowStageId }) => {
    const nextIndex = STAGES.indexOf(input.stageId);
    if (workflowCompletions.has(input.stageId)) {
      repairStartIndex = nextIndex;
      for (const staleStageId of STAGES.slice(nextIndex)) {
        if (workflowCompletions.has(staleStageId)) staleStages.add(staleStageId);
      }
      currentReport = null;
      currentHandoff = null;
    }
    workflowVersion += 1;
    activeStageId = input.stageId;
    return workflow();
  });
  const startCurrentStage = vi.fn(async (input: { readonly instruction: string }) => {
    await (options.startGate ?? Promise.resolve());
    if (input.instruction.length === 0) throw new Error('instruction missing');
    const runId = randomUUID();
    candidates.set(activeStageId, {
      candidateId: randomUUID(),
      errorCode: options.stageFailureCode ?? null,
      runId,
      status: options.stageFailureCode === undefined ? 'pending' : 'failed',
    });
    return {
      contractVersion: 1 as const,
      message: 'started',
      reviewState: 'pending_user_confirmation' as const,
      runId,
      stageId: activeStageId,
      status: 'started' as const,
    };
  });
  const workspace = (stageId: StoryWorkflowStageId) => {
    const candidate = candidates.get(stageId) ?? null;
    const failed = candidate?.status === 'failed';
    return {
      activeRun:
        candidate === null
          ? null
          : {
              errorCode: candidate.errorCode,
              runId: candidate.runId,
              status: failed ? ('failed' as const) : ('reviewable' as const),
            },
      candidateHistory: [],
      decisions: [],
      latestCandidate: failed ? null : candidate,
      messages: [],
      reviewReadiness:
        candidate?.status === 'pending'
          ? ({ state: 'actionable' } as const)
          : ({ state: 'closed' } as const),
      stageId,
    };
  };
  const adoptCandidate = vi.fn(async (input: { readonly candidateId: string }) => {
    const candidateEntry = [...candidates.entries()].find(
      ([, candidateState]) => candidateState.candidateId === input.candidateId,
    );
    if (candidateEntry === undefined) throw new Error('candidate missing');
    const [stageId, candidate] = candidateEntry;
    candidate.status = 'adopted';
    if (repairStartIndex === STAGES.indexOf(stageId)) {
      for (const staleStageId of STAGES.slice(repairStartIndex)) {
        if (workflowCompletions.has(staleStageId)) staleStages.add(staleStageId);
      }
      repairStartIndex = null;
    }
    return {};
  });
  const cancel = vi.fn(async () => ({}));
  const runValidation = vi.fn(async () => {
    if (pendingLineageRefreshes > 0) {
      throw new Error('Validation started before immutable lineage stabilized.');
    }
    validationAttempt += 1;
    const blocked = validationAttempt <= validationBlocksBeforePass;
    currentReport = {
      findings: blocked
        ? [
            {
              code: 'STORY_GRAPH_CONFLICT',
              message: '人物在同一时刻位于两个地点。',
              remediation: {
                instruction: '修复人物时间事实。',
                stageId: 'world_building',
              },
              severity: 'hard',
            },
          ]
        : [],
      status: blocked ? 'blocked' : 'passing',
      validationReportVersionId: '66666666-6666-4666-8666-666666666666',
    };
    return currentReport;
  });
  const createHandoff = vi.fn(async () => {
    currentHandoff = {
      scriptHandoffVersionId: '77777777-7777-4777-8777-777777777777',
      status: 'ready',
    };
    return currentHandoff;
  });
  const repairSceneEventParticipants = vi.fn(async () => {
    if (options.deterministicSceneRepair !== true) {
      return {
        plotPlanVersionId: '33333333-3333-4333-8333-333333333333',
        repaired: false,
      };
    }
    for (const staleStageId of STAGES.slice(STAGES.indexOf('scene_planning'))) {
      staleStages.add(staleStageId);
    }
    currentReport = null;
    currentHandoff = null;
    return {
      plotPlanVersionId: '88888888-8888-4888-8888-888888888888',
      repaired: true,
    };
  });
  const refreshAutomatedLineage = vi.fn(async () => {
    if (
      activeStageId === 'validation' &&
      options.injectSemanticDriftAtValidation === true &&
      !semanticDriftInjected
    ) {
      semanticDriftInjected = true;
      for (const staleStageId of STAGES.slice(STAGES.indexOf('plot_structure'))) {
        staleStages.add(staleStageId);
      }
      return workflow();
    }
    if (activeStageId === 'validation' && pendingLineageRefreshes > 0) {
      pendingLineageRefreshes -= 1;
      workflowVersion += 1;
    }
    return workflow();
  });
  const service = new AutonomousStoryCreationService({
    creativeBriefs: {
      adopt: adoptCandidate,
      cancel,
      getWorkspace: async () => workspace('creative_brief'),
    } as never,
    currentStages: { start: startCurrentStage } as never,
    finalization: {
      createHandoff,
      getWorkspace: async () => ({
        currentHandoff,
        currentReport,
        handoffIsCurrent: currentHandoff !== null,
        projectId: scope.projectId,
        reportIsCurrent: currentReport !== null,
      }),
      repairSceneEventParticipants,
      runValidation,
    } as never,
    logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    now: () => new Date().toISOString(),
    pause: async () => Promise.resolve(),
    plotStages: {
      adopt: adoptCandidate,
      cancel,
      getWorkspace: async (_projectId: string, stageId: StoryWorkflowStageId) => workspace(stageId),
    } as never,
    projectScopes: { resolveProjectScope: async () => scope },
    storyCore: {
      adopt: adoptCandidate,
      cancel,
      getWorkspace: async () => workspace('story_core'),
    } as never,
    storyStages: {
      adopt: adoptCandidate,
      cancel,
      getWorkspace: async (_projectId: string, stageId: StoryWorkflowStageId) => workspace(stageId),
    } as never,
    workflows: {
      activate,
      completeAutomated,
      get: async () => workflow(),
      refreshAutomatedLineage,
    } as never,
  });
  return {
    activate,
    adoptCandidate,
    createHandoff,
    runValidation,
    refreshAutomatedLineage,
    repairSceneEventParticipants,
    service,
    startCurrentStage,
    workflowCompletions,
  };
}

function completion(
  stageId: StoryWorkflowStageId,
  workflowVersion: number,
): StoryWorkflowStageCompletion {
  const refs =
    stageId === 'story_core'
      ? [{ kind: 'story_baseline' as const, refId: '22222222-2222-4222-8222-222222222222' }]
      : stageId === 'plot_structure' || stageId === 'scene_planning'
        ? [{ kind: 'plot_plan_version' as const, refId: '33333333-3333-4333-8333-333333333333' }]
        : stageId === 'validation'
          ? [
              {
                kind: 'validation_report_version' as const,
                refId: '66666666-6666-4666-8666-666666666666',
              },
            ]
          : stageId === 'script_handoff'
            ? [
                {
                  kind: 'script_handoff_version' as const,
                  refId: '77777777-7777-4777-8777-777777777777',
                },
              ]
            : [];
  return {
    completedAt: '2026-08-31T16:00:00.000Z',
    completedBy: 'automation',
    completionId: randomUUID(),
    output: { fingerprint: 'a'.repeat(64), metrics: {}, refs },
    reason: '自动门禁通过。',
    stageId,
    workflowVersion,
  };
}

function startInput(projectId: string) {
  return {
    idempotencyKey: randomUUID(),
    instruction: '暴雨夜，女孩收到三年前自己寄来的储物柜钥匙。',
    projectId,
    provider: {
      baseUrl: 'http://127.0.0.1:43124/v1' as const,
      modelId: 'local-story-model',
      providerId: 'loopback_openai' as const,
    },
    target: 'story_handoff' as const,
  };
}

async function waitForStatus(
  service: AutonomousStoryCreationService,
  projectId: string,
  runId: string,
  statuses: readonly AutonomousStoryCreationRun['status'][],
): Promise<AutonomousStoryCreationRun> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const run = await service.get({ projectId, runId });
    if (statuses.includes(run.status)) return run;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`Run did not reach ${statuses.join(', ')}.`);
}

async function createScope() {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-autonomous-service-'));
  roots.push(projectRoot);
  const projectId = randomUUID();
  const database = new Database(path.join(projectRoot, 'project.sqlite'));
  migrateProjectDatabase(database);
  database
    .prepare(
      `INSERT INTO project_metadata (
        project_id, name, status, format_version, created_at
      ) VALUES (?, '自动故事服务测试', 'active', 1, '2026-08-31T16:00:00.000Z')`,
    )
    .run(projectId);
  database.close();
  return { projectId, projectRoot };
}
