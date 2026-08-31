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
import { AutonomousStoryCreationService } from './autonomous-story-creation-service';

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
  it('auto-adopts six generated stages, validates, and creates a durable script handoff', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, false);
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

  it('stops at a deterministic validation blocker and exposes its repair stage', async () => {
    const scope = await createScope();
    const fixture = createFixture(scope, true);
    const started = await fixture.service.start(startInput(scope.projectId));
    const blocked = await waitForStatus(fixture.service, scope.projectId, started.runId, [
      'blocked',
    ]);
    expect(blocked).toMatchObject({
      activeStageId: 'validation',
      blocked: {
        code: 'STORY_GRAPH_CONFLICT',
        remediationStageId: 'world_building',
      },
      completedStageIds: STAGES.slice(0, 6),
      status: 'blocked',
    });
    expect(fixture.createHandoff).not.toHaveBeenCalled();
    await fixture.service.close();
  });

  it('fences a child that finishes starting while cancellation is in flight', async () => {
    const scope = await createScope();
    let releaseStart = (): void => undefined;
    const startGate = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const fixture = createFixture(scope, false, startGate);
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
});

function createFixture(
  scope: { readonly projectId: string; readonly projectRoot: string },
  blocked: boolean,
  startGate: Promise<void> = Promise.resolve(),
) {
  const workflowCompletions = new Map<StoryWorkflowStageId, StoryWorkflowStageCompletion>();
  let activeStageId: StoryWorkflowStageId = 'creative_brief';
  let workflowVersion = 0;
  const candidates = new Map<
    StoryWorkflowStageId,
    {
      candidateId: string;
      runId: string;
      status: 'adopted' | 'pending';
    }
  >();
  let currentReport: Record<string, unknown> | null = null;
  let currentHandoff: Record<string, unknown> | null = null;

  const workflow = (): StoryDevelopmentWorkflow => ({
    activeStageId,
    definitionReleaseId: 'nos.workflow.story-development:v1',
    progress: { completed: workflowCompletions.size, stale: 0, total: 8 },
    projectId: scope.projectId,
    stages: STAGES.map((stageId) => ({
      completion: workflowCompletions.get(stageId) ?? null,
      description: stageId,
      isActive: stageId === activeStageId && workflowCompletions.size < 8,
      label: stageId,
      readiness: workflowCompletions.has(stageId)
        ? ('complete' as const)
        : stageId === activeStageId
          ? ('ready' as const)
          : ('blocked' as const),
      requirements: [],
      stageId,
      staleReason: null,
    })),
    status: workflowCompletions.size === 8 ? 'complete' : 'active',
    updatedAt: '2026-08-31T16:00:00.000Z',
    version: workflowVersion,
    workflowRunId: workflowVersion === 0 ? null : '11111111-1111-4111-8111-111111111111',
  });

  const completeAutomated = vi.fn(async (input: { readonly stageId: StoryWorkflowStageId }) => {
    workflowVersion += 1;
    workflowCompletions.set(input.stageId, completion(input.stageId, workflowVersion));
    return workflow();
  });
  const activate = vi.fn(async (input: { readonly stageId: StoryWorkflowStageId }) => {
    workflowVersion += 1;
    activeStageId = input.stageId;
    return workflow();
  });
  const startCurrentStage = vi.fn(async () => {
    await startGate;
    const runId = randomUUID();
    candidates.set(activeStageId, { candidateId: randomUUID(), runId, status: 'pending' });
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
    return {
      activeRun:
        candidate === null
          ? null
          : {
              errorCode: null,
              runId: candidate.runId,
              status: candidate.status === 'pending' ? 'reviewable' : 'reviewable',
            },
      candidateHistory: [],
      decisions: [],
      latestCandidate: candidate,
      messages: [],
      reviewReadiness:
        candidate?.status === 'pending'
          ? ({ state: 'actionable' } as const)
          : ({ state: 'closed' } as const),
      stageId,
    };
  };
  const adoptCandidate = vi.fn(async (input: { readonly candidateId: string }) => {
    const candidate = [...candidates.values()].find(
      (candidateState) => candidateState.candidateId === input.candidateId,
    );
    if (candidate === undefined) throw new Error('candidate missing');
    candidate.status = 'adopted';
    return {};
  });
  const cancel = vi.fn(async () => ({}));
  const runValidation = vi.fn(async () => {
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
    workflows: { activate, completeAutomated, get: async () => workflow() } as never,
  });
  return {
    adoptCandidate,
    createHandoff,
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
