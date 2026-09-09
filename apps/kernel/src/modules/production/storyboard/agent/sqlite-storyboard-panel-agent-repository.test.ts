import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type {
  DeliveryClassificationSelection,
  StoryboardPanelAgentProposal,
  StoryboardPanelAgentUpstream,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '../../../workspace-project';
import { SqliteStoryboardPanelAgentRepository } from './sqlite-storyboard-panel-agent-repository';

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

describe('SqliteStoryboardPanelAgentRepository', () => {
  it('keeps older pending candidates reviewable beyond later rejected history entries', async () => {
    const fixture = await createFixture();
    let repo = SqliteStoryboardPanelAgentRepository.open(fixture.scope);
    const pendingIds: string[] = [];
    for (let index = 0; index < 23; index++) {
      const runId = randomUUID(),
        attemptId = randomUUID(),
        candidateId = randomUUID();
      const at = new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
      repo.prepareRun({ ...preparedRun(fixture, runId, randomUUID()), createdAt: at });
      repo.startAttempt(attemptId, runId, 'test', at);
      repo.completeRun({
        attemptId,
        auditId: randomUUID(),
        candidateId,
        completedAt: at,
        eventId: randomUUID(),
        runId,
        proposal: createProposal(fixture),
      });
      if (index < 2) pendingIds.push(candidateId);
      else
        repo.rejectCandidate({
          auditId: randomUUID(),
          candidateId,
          eventId: randomUUID(),
          idempotencyKey: randomUUID(),
          occurredAt: at,
        });
    }
    await repo.close();
    repo = SqliteStoryboardPanelAgentRepository.open(fixture.scope);
    try {
      expect(repo.getWorkspace(fixture.sceneId)).toMatchObject({
        latestCandidate: { candidateId: pendingIds[1], status: 'pending' },
        reviewReadiness: { state: 'actionable' },
      });
      expect(repo.getWorkspace(fixture.sceneId).candidateHistory).toHaveLength(20);
      expect(
        repo.getWorkspace(fixture.sceneId).candidateHistory.every((c) => c.status === 'rejected'),
      ).toBe(true);
      expect(repo.listSceneIdsWithReviewActivity(50)).toEqual([fixture.sceneId]);
      for (const candidateId of [...pendingIds].reverse()) {
        expect(repo.getWorkspace(fixture.sceneId).latestCandidate?.candidateId).toBe(candidateId);
        repo.rejectCandidate({
          auditId: randomUUID(),
          candidateId,
          eventId: randomUUID(),
          idempotencyKey: randomUUID(),
          occurredAt: new Date().toISOString(),
        });
      }
      expect(repo.getWorkspace(fixture.sceneId).reviewReadiness).toEqual({ state: 'closed' });
      expect(repo.listSceneIdsWithReviewActivity(50)).toEqual([]);
    } finally {
      await repo.close();
      await fixture.projects.close();
    }
  });

  it('rejects a competing scene task with an actionable conflict and preserves the active run', async () => {
    const fixture = await createFixture();
    const first = SqliteStoryboardPanelAgentRepository.open(fixture.scope);
    const second = SqliteStoryboardPanelAgentRepository.open(fixture.scope);
    const runId = randomUUID();
    first.prepareRun(preparedRun(fixture, runId, randomUUID()));
    for (const status of ['prepared', 'running']) {
      if (status === 'running')
        first.startAttempt(randomUUID(), runId, 'nos.runtime.test:v1', new Date().toISOString());
      expect(() => second.prepareRun(preparedRun(fixture, randomUUID(), randomUUID()))).toThrow(
        expect.objectContaining({
          code: 'CONFLICT',
          retryable: true,
          message: expect.stringContaining(runId),
        }),
      );
      expect(second.getWorkspace(fixture.sceneId).activeRun).toMatchObject({ runId, status });
    }
    await second.close();
    await first.close();
    await fixture.projects.close();
  });

  it('recovers runs and persists reviewable artifact-free candidates', async () => {
    const fixture = await createFixture();
    const interruptedRunId = randomUUID();
    const first = SqliteStoryboardPanelAgentRepository.open(fixture.scope);
    first.prepareRun(preparedRun(fixture, interruptedRunId, randomUUID()));
    await first.close();

    const restarted = SqliteStoryboardPanelAgentRepository.open(fixture.scope);
    restarted.interruptActiveRuns(new Date().toISOString());
    expect(restarted.getWorkspace(fixture.sceneId).activeRun).toMatchObject({
      errorCode: 'KERNEL_RESTARTED',
      status: 'interrupted',
    });

    const runId = randomUUID();
    const startKey = randomUUID();
    const run = preparedRun(fixture, runId, startKey);
    restarted.prepareRun(run);
    expect(restarted.replayStart(startKey, run.intentHash)).toBe(true);
    expect(() => restarted.replayStart(startKey, 'f'.repeat(64))).toThrowError(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
    const attemptId = randomUUID();
    const execution = restarted.startAttempt(
      attemptId,
      runId,
      'nos.desktop.storyboard-panel-output:v1',
      new Date().toISOString(),
    );
    expect(execution.userPrompt).toBe('给第一场画一版分镜草图，动作转折多留两张。');
    expect(execution.userPrompt).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);

    const candidateId = randomUUID();
    restarted.completeRun({
      attemptId,
      auditId: randomUUID(),
      candidateId,
      completedAt: new Date().toISOString(),
      eventId: randomUUID(),
      proposal: createProposal(fixture),
      runId,
    });
    await restarted.close();

    const review = SqliteStoryboardPanelAgentRepository.open(fixture.scope);
    expect(review.getWorkspace(fixture.sceneId)).toMatchObject({
      latestCandidate: {
        candidateId,
        content: { panels: [{ artifact: null }] },
        status: 'pending',
      },
      reviewReadiness: { state: 'actionable' },
    });
    expect(review.listSceneIdsWithReviewActivity(50)).toEqual([fixture.sceneId]);
    const rejection = {
      auditId: randomUUID(),
      candidateId,
      eventId: randomUUID(),
      idempotencyKey: randomUUID(),
      occurredAt: new Date().toISOString(),
    };
    review.rejectCandidate(rejection);
    review.rejectCandidate(rejection);
    expect(review.getWorkspace(fixture.sceneId).reviewReadiness).toEqual({ state: 'closed' });
    expect(review.listSceneIdsWithReviewActivity(50)).toEqual([]);
    await review.close();

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_storyboard_panel_agent_runs')).toBe(2);
      expect(count(database, 'production_storyboard_panel_agent_attempts')).toBe(1);
      expect(count(database, 'production_storyboard_panel_agent_candidates')).toBe(1);
      expect(count(database, 'production_storyboard_panel_agent_review_commands')).toBe(1);
      expect(count(database, 'production_storyboard_panel_agent_audit_log')).toBe(2);
      expect(count(database, 'production_storyboard_panel_agent_outbox')).toBe(2);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }

    await fixture.projects.close();
  });
});

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-panel-agent-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '自然表达分镜板候选测试',
  });
  const scope = await projects.resolveProjectScope(project.projectId);
  const shotPlanVersionId = randomUUID();
  return {
    actionId: randomUUID(),
    beatId: randomUUID(),
    databasePath: path.join(scope.projectRoot, 'project.sqlite'),
    panelId: randomUUID(),
    projectId: project.projectId,
    projects,
    sceneId: randomUUID(),
    sequenceItemId: randomUUID(),
    shotId: randomUUID(),
    shotPlanVersionId,
    scope,
    upstream: {
      baseTimingPlanVersionId: null,
      shotPlanVersionIds: [shotPlanVersionId],
      shotSequenceVersionId: randomUUID(),
      shotUpstream: {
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
      },
    } satisfies StoryboardPanelAgentUpstream,
  };
}

function preparedRun(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  runId: string,
  idempotencyKey: string,
) {
  const contextJson = JSON.stringify({ shots: [{ purpose: '跟随顾鸣进入档案室。' }] });
  const systemPrompt = '你是分镜板设计师，只形成可供创作者审阅的关键画面候选。';
  const userPrompt = '给第一场画一版分镜草图，动作转折多留两张。';
  return {
    agentPresetVersionId: 'nos.agent.storyboard-panel-designer:v1',
    contextHash: hash(contextJson),
    contextJson,
    contextSnapshotId: randomUUID(),
    createdAt: new Date().toISOString(),
    credentialRef: null,
    dataOutboundApproved: false,
    idempotencyKey,
    intentHash: hash(`${fixture.sceneId}:${userPrompt}`),
    modelId: 'local-panel-designer',
    outputContractVersionId: 'nos.output.storyboard-panel-candidate:v1',
    promptHash: hash(`${systemPrompt}\n${userPrompt}`),
    promptTemplateVersionId: 'nos.prompt.storyboard-panel-designer:v1',
    providerBaseUrl: 'http://127.0.0.1:11434/v1',
    providerId: 'loopback_openai' as const,
    runId,
    scriptSceneId: fixture.sceneId,
    scriptSceneVersion: 1,
    systemPrompt,
    toolPolicyVersionId: 'nos.tool-policy.storyboard-panel-designer:v1',
    upstream: fixture.upstream,
    userPrompt,
  };
}

function createProposal(
  fixture: Awaited<ReturnType<typeof createFixture>>,
): StoryboardPanelAgentProposal {
  return {
    content: {
      panels: [
        {
          actionState: '顾鸣推开档案室门，脚步放慢。',
          anchors: {
            scriptActionBlockIds: [fixture.actionId],
            scriptBeatIds: [fixture.beatId],
            scriptDialogueLineIds: [],
            soundIntentOrdinals: [0],
          },
          artifact: null,
          caption: '顾鸣进入档案室。',
          expectedCurrentVersionId: null,
          framing: {
            angleConceptId: null,
            cameraState: '中景跟拍，门框和档案柜形成纵深。',
            compositionConceptIds: ['nos.cinema.composition.attention_target'],
            scaleConceptId: 'nos.cinema.camera.shot_scale.medium',
          },
          kind: 'start',
          panelId: fixture.panelId,
          relativeFrame: 0,
          shotId: fixture.shotId,
          shotPlanVersionId: fixture.shotPlanVersionId,
        },
      ],
      timingItems: [
        {
          durationFrames: 240,
          panelIds: [fixture.panelId],
          sequenceItemId: fixture.sequenceItemId,
          shotPlanVersionId: fixture.shotPlanVersionId,
          transitionInFrames: 0,
          transitionOutFrames: 0,
        },
      ],
    },
    openQuestions: ['推门后要不要让门外海风声立刻消失？'],
    summary: '以入场关键帧建立人物、门和档案柜的空间关系。',
  };
}

function count(database: Database.Database, table: string): number {
  const row = database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {
    readonly count: number;
  };
  return row.count;
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
