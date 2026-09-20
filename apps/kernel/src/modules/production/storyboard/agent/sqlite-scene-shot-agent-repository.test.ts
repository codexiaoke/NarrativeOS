import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type {
  DeliveryClassificationSelection,
  SceneShotAgentProposal,
  ShotUpstreamSnapshot,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '../../../workspace-project';
import { migrateProjectDatabase } from '../../../workspace-project/infrastructure/migrations';
import { SqliteSceneShotAgentRepository } from './sqlite-scene-shot-agent-repository';
import { shotProposalHash, type SceneShotQualityReview } from './scene-shot-quality-review';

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

describe('SqliteSceneShotAgentRepository', () => {
  it('keeps older pending candidates reviewable beyond later rejected history entries', async () => {
    const fixture = await createFixture();
    let repo = SqliteSceneShotAgentRepository.open(fixture.scope);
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
        content: proposal(fixture),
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
    repo = SqliteSceneShotAgentRepository.open(fixture.scope);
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

  it.each(['medium', 'off', undefined] as const)(
    'retains the requested reasoning effort %s across repository reopen',
    async (reasoningEffort) => {
      const fixture = await createFixture();
      let repo = SqliteSceneShotAgentRepository.open(fixture.scope);
      const runId = randomUUID();
      repo.prepareRun({ ...preparedRun(fixture, runId, randomUUID()), reasoningEffort });
      await repo.close();
      repo = SqliteSceneShotAgentRepository.open(fixture.scope);
      try {
        const execution = repo.startAttempt(randomUUID(), runId, 'test', new Date().toISOString());
        expect(execution.reasoningEffort).toBe(reasoningEffort ?? null);
      } finally {
        await repo.close();
      }
    },
  );

  it.each(['consistent', 'blocked'] as const)(
    'retains %s source receipts across restart and never writes for canceled runs',
    async (verdict) => {
      const fixture = await createFixture();
      let repo = SqliteSceneShotAgentRepository.open(fixture.scope);
      const runId = randomUUID();
      const at = new Date().toISOString();
      repo.prepareRun(preparedRun(fixture, runId, randomUUID()));
      repo.startAttempt(randomUUID(), runId, 'test', at);
      const receipt = {
        reviewId: randomUUID(),
        runId,
        cacheKey: 'b'.repeat(64),
        review: {
          verdict,
          findings:
            verdict === 'consistent'
              ? []
              : [
                  {
                    kind: 'anchor_meaning_mismatch' as const,
                    movementIndices: [0],
                    participantIndices: [],
                    anchorIndices: [],
                    explanation: '人物进门前的位置已经写成室内。',
                  },
                ],
        },
        material: { original: '小林推门进来' },
        verification: {
          originalReview: { verdict: 'blocked', findings: [] },
          checks: [
            { findingIndex: 0, sourceRelation: 'compatible', evidence: '完整原文支持该动作。' },
          ],
        },
        modelPolicy: { id: 'test' },
        runtimeRunIds: [randomUUID()],
        occurredAt: at,
      };
      repo.recordStagingSourceReview(receipt);
      repo.useStagingSourceReview(runId, receipt.cacheKey, at);
      repo.cancelRun(runId, at);
      await repo.close();
      repo = SqliteSceneShotAgentRepository.open(fixture.scope);
      expect(repo.readStagingSourceReview(receipt.cacheKey)).toEqual({
        reviewId: receipt.reviewId,
        review: receipt.review,
      });
      expect(repo.readStagingSourceReview('c'.repeat(64))).toBeUndefined();
      expect(() =>
        repo.recordStagingSourceReview({
          ...receipt,
          reviewId: randomUUID(),
          cacheKey: 'd'.repeat(64),
        }),
      ).toThrow('no longer active');
      expect(() => repo.useStagingSourceReview(runId, receipt.cacheKey, at)).toThrow(
        'no longer active',
      );
      const nextRunId = randomUUID(),
        attemptId = randomUUID();
      repo.prepareRun({
        ...preparedRun(fixture, nextRunId, randomUUID()),
        agentPresetVersionId: 'nos.agent.scene-shot-designer:v3',
      });
      repo.startAttempt(attemptId, nextRunId, 'test', at);
      expect(repo.useStagingSourceReview(nextRunId, receipt.cacheKey, at)).toEqual({
        reviewId: receipt.reviewId,
        review: receipt.review,
      });
      expect(() =>
        repo.completeRun({
          attemptId,
          runId: nextRunId,
          content: proposal(fixture),
          auditId: randomUUID(),
          eventId: randomUUID(),
          candidateId: randomUUID(),
          completedAt: at,
        }),
      ).toThrow(
        verdict === 'blocked'
          ? 'Formal staging sources must pass review'
          : 'must pass semantic review',
      );
      await repo.close();
      const db = new Database(fixture.databasePath, { readonly: true });
      try {
        expect(count(db, 'production_scene_staging_source_reviews')).toBe(1);
        const stored = db
          .prepare(
            'SELECT payload_json FROM production_scene_staging_source_reviews WHERE review_id = ?',
          )
          .get(receipt.reviewId) as { payload_json: string };
        expect(JSON.parse(stored.payload_json).verification).toEqual(receipt.verification);
        expect(count(db, 'production_scene_staging_source_review_uses')).toBe(2);
        expect(count(db, 'production_scene_shot_agent_candidates')).toBe(0);
        expect(db.pragma('foreign_key_check')).toEqual([]);
      } finally {
        db.close();
      }
      await fixture.projects.close();
    },
  );

  it('upgrades a populated pre-review database without rewriting legacy candidates and can reopen twice', async () => {
    const fixture = await createFixture();
    const repo = SqliteSceneShotAgentRepository.open(fixture.scope);
    const runId = randomUUID();
    const attemptId = randomUUID();
    repo.prepareRun(preparedRun(fixture, runId, randomUUID()));
    repo.startAttempt(attemptId, runId, 'legacy-test', new Date().toISOString());
    repo.completeRun({
      attemptId,
      runId,
      content: proposal(fixture),
      auditId: randomUUID(),
      eventId: randomUUID(),
      candidateId: randomUUID(),
      completedAt: new Date().toISOString(),
    });
    await repo.close();
    const db = new Database(fixture.databasePath);
    try {
      db.exec(
        "DROP TABLE production_scene_shot_quality_reviews; DROP TABLE production_scene_staging_source_review_uses; DROP TABLE production_scene_staging_source_reviews; DELETE FROM schema_migrations WHERE migration_id IN ('0074_project_shot_quality_reviews', '0078_project_staging_source_reviews');",
      );
      const before = db.prepare('SELECT * FROM production_scene_shot_agent_candidates').all();
      migrateProjectDatabase(db);
      migrateProjectDatabase(db);
      expect(db.prepare('SELECT * FROM production_scene_shot_agent_candidates').all()).toEqual(
        before,
      );
      expect(count(db, 'production_scene_shot_quality_reviews')).toBe(0);
      expect(count(db, 'production_scene_staging_source_reviews')).toBe(0);
      expect(count(db, 'production_scene_staging_source_review_uses')).toBe(0);
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally {
      db.close();
    }
    await fixture.projects.close();
  });

  it.each(['v2', 'v3'])(
    'requires the latest review to accept the exact %s proposal and retains audit evidence across restart',
    async (version) => {
      const fixture = await createFixture();
      const runId = randomUUID();
      const attemptId = randomUUID();
      const repo = SqliteSceneShotAgentRepository.open(fixture.scope);
      const run = {
        ...preparedRun(fixture, runId, randomUUID()),
        agentPresetVersionId: `nos.agent.scene-shot-designer:${version}`,
      };
      repo.prepareRun(run);
      repo.startAttempt(attemptId, runId, 'test', new Date().toISOString());
      const content = proposal(fixture);
      const completion = {
        attemptId,
        runId,
        content,
        auditId: randomUUID(),
        eventId: randomUUID(),
        candidateId: randomUUID(),
        completedAt: new Date().toISOString(),
      };
      if (version === 'v3') {
        expect(() => repo.completeRun(completion)).toThrow(
          'Formal staging sources must pass review',
        );
        const source = {
          reviewId: randomUUID(),
          runId,
          cacheKey: 'a'.repeat(64),
          review: { verdict: 'consistent' as const, findings: [] },
          material: {},
          modelPolicy: {},
          runtimeRunIds: [randomUUID()],
          occurredAt: new Date().toISOString(),
        };
        repo.recordStagingSourceReview(source);
        // A cached result alone is insufficient: this run must use the receipt.
        expect(() => repo.completeRun(completion)).toThrow(
          'Formal staging sources must pass review',
        );
        repo.useStagingSourceReview(runId, source.cacheKey, source.occurredAt);
      }
      expect(() => repo.completeRun(completion)).toThrow('must pass semantic review');
      const review: SceneShotQualityReview = {
        batchReceipts: [{ inputHash: 'd'.repeat(64), reviewedShotIndices: [0], reusedPass: true }],
        checks: (
          ['source_fidelity', 'action_states', 'spatial_eyeline', 'props_looks', 'timing'] as const
        ).map((dimension) => ({
          dimension,
          reviewedShotIndices: [0],
          verdict: 'pass',
          evidence: [],
          explanation: '文字检查通过，未做影像验证。',
          correction: '',
        })),
      };
      const record = (content: SceneShotAgentProposal, review: SceneShotQualityReview) =>
        repo.recordQualityReview({
          runId,
          content,
          review,
          reviewId: randomUUID(),
          occurredAt: new Date().toISOString(),
        });
      const blocked = structuredClone(review);
      blocked.checks[0]!.verdict = 'blocking';
      blocked.checks[0]!.explanation = '人物动作与出口矛盾';
      blocked.checks[0]!.correction = '按实际行动修正出口';
      blocked.checks[0]!.evidence = [
        { shotIndex: 0, quote: content.shots[0]!.performanceActions[0]! },
      ];
      record(content, blocked);
      expect(() => repo.completeRun(completion)).toThrow('must pass semantic review');
      record({ ...content, summary: '另一份候选' }, review);
      expect(() => repo.completeRun(completion)).toThrow('must pass semantic review');
      record(content, review);
      repo.completeRun(completion);
      expect(() => record(content, review)).toThrow('no longer active');
      await repo.close();
      const reopened = SqliteSceneShotAgentRepository.open(fixture.scope);
      expect(reopened.getWorkspace(fixture.sceneId).latestCandidate?.content).toEqual(content);
      await reopened.close();
      const db = new Database(fixture.databasePath, { readonly: true });
      try {
        const rows = db
          .prepare(
            'SELECT payload_json AS payloadJson FROM production_scene_shot_quality_reviews ORDER BY rowid',
          )
          .all() as { payloadJson: string }[];
        expect(rows).toHaveLength(3);
        expect(JSON.parse(rows[2]!.payloadJson)).toMatchObject({
          contextHash: run.contextHash,
          proposalHash: shotProposalHash(content),
          modelId: run.modelId,
          providerId: run.providerId,
          review,
          proposal: content,
        });
        expect(JSON.parse(rows[0]!.payloadJson)).toMatchObject({ review: blocked });
      } finally {
        db.close();
      }
      await fixture.projects.close();
    },
  );

  it('rejects a competing scene task with an actionable conflict and preserves the active run', async () => {
    const fixture = await createFixture();
    const first = SqliteSceneShotAgentRepository.open(fixture.scope);
    const second = SqliteSceneShotAgentRepository.open(fixture.scope);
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

  it('retains exact correction feedback across repository restart', async () => {
    const fixture = await createFixture();
    const runId = randomUUID();
    const attemptId = randomUUID();
    const repo = SqliteSceneShotAgentRepository.open(fixture.scope);
    repo.prepareRun(preparedRun(fixture, runId, randomUUID()));
    repo.startAttempt(attemptId, runId, 'test-runtime', new Date().toISOString());
    const detail =
      'Missing continuity dimension action at afterShotIndex: 2, 6. Fix every missing dimension together.';
    repo.failRun(
      runId,
      attemptId,
      'MODEL_OUTPUT_GROUNDING_INVALID',
      new Date().toISOString(),
      detail,
    );
    await repo.close();
    const restarted = SqliteSceneShotAgentRepository.open(fixture.scope);
    expect(restarted.getWorkspace(fixture.sceneId).activeRun).toMatchObject({
      runId,
      status: 'failed',
      errorMessage: detail,
    });
    await restarted.close();
  });
  it('persists interrupted runs, reviewable candidates and idempotent rejection', async () => {
    const fixture = await createFixture();
    const firstRunId = randomUUID();
    const first = SqliteSceneShotAgentRepository.open(fixture.scope);
    first.prepareRun(preparedRun(fixture, firstRunId, randomUUID()));
    expect(first.getWorkspace(fixture.sceneId).activeRun).toMatchObject({
      runId: firstRunId,
      status: 'prepared',
    });
    await first.close();

    const restarted = SqliteSceneShotAgentRepository.open(fixture.scope);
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
      'nos.desktop.scene-shot-output:v1',
      new Date().toISOString(),
    );
    expect(execution.userPrompt).toBe('第一集第一场别切太碎，先用一个长镜头跟着他进档案室。');
    expect(execution.userPrompt).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);

    const candidateId = randomUUID();
    const invalid = structuredClone(proposal(fixture));
    invalid.shots[0]!.upstream.stagingPlanVersionId = randomUUID();
    expect(() =>
      restarted.completeRun({
        attemptId,
        auditId: randomUUID(),
        candidateId,
        completedAt: new Date().toISOString(),
        content: invalid,
        eventId: randomUUID(),
        runId,
      }),
    ).toThrow('must lock the run Scene, baseline and exact upstream');
    expect(restarted.getWorkspace(fixture.sceneId)).toMatchObject({
      activeRun: { runId, status: 'running' },
      latestCandidate: null,
    });
    restarted.completeRun({
      attemptId,
      auditId: randomUUID(),
      candidateId,
      completedAt: new Date().toISOString(),
      content: proposal(fixture),
      eventId: randomUUID(),
      runId,
    });
    await restarted.close();

    const review = SqliteSceneShotAgentRepository.open(fixture.scope);
    expect(review.getWorkspace(fixture.sceneId)).toMatchObject({
      latestCandidate: { candidateId, status: 'pending' },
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
    expect(review.getWorkspace(fixture.sceneId)).toMatchObject({
      latestCandidate: { status: 'rejected' },
      reviewReadiness: { state: 'closed' },
    });
    expect(review.listSceneIdsWithReviewActivity(50)).toEqual([]);
    await review.close();

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_scene_shot_agent_runs')).toBe(2);
      expect(count(database, 'production_scene_shot_agent_attempts')).toBe(1);
      expect(count(database, 'production_scene_shot_agent_candidates')).toBe(1);
      expect(count(database, 'production_scene_shot_agent_review_commands')).toBe(1);
      expect(count(database, 'production_scene_shot_agent_audit_log')).toBe(2);
      expect(count(database, 'production_scene_shot_agent_outbox')).toBe(2);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }

    await fixture.projects.close();
  });
});

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-shot-agent-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '自然表达分镜候选测试',
  });
  const scope = await projects.resolveProjectScope(project.projectId);
  return {
    actionId: randomUUID(),
    beatId: randomUUID(),
    characterId: randomUUID(),
    coverageUnitId: randomUUID(),
    databasePath: path.join(scope.projectRoot, 'project.sqlite'),
    dialogueId: randomUUID(),
    lookId: randomUUID(),
    projectId: project.projectId,
    projects,
    sceneId: randomUUID(),
    shotId: randomUUID(),
    spatialAnchorId: randomUUID(),
    scope,
    upstream: {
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
    } satisfies ShotUpstreamSnapshot,
  };
}

function preparedRun(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  runId: string,
  idempotencyKey: string,
) {
  const contextJson = JSON.stringify({
    scene: { heading: '内景 档案室 夜', summary: '顾鸣独自进入档案室寻找旧航海记录。' },
  });
  const systemPrompt = '你是分镜设计师，只形成可供创作者审阅的完整场景镜头候选。';
  const userPrompt = '第一集第一场别切太碎，先用一个长镜头跟着他进档案室。';
  return {
    agentPresetVersionId: 'nos.agent.scene-shot-designer:v1',
    baseShotSequenceVersionId: null,
    contextHash: hash(contextJson),
    contextJson,
    contextSnapshotId: randomUUID(),
    createdAt: new Date().toISOString(),
    credentialRef: null,
    dataOutboundApproved: false,
    idempotencyKey,
    intentHash: hash(`${fixture.sceneId}:${userPrompt}`),
    modelId: 'local-shot-designer',
    outputContractVersionId: 'nos.output.scene-shot-candidate:v1',
    promptHash: hash(`${systemPrompt}\n${userPrompt}`),
    promptTemplateVersionId: 'nos.prompt.scene-shot-designer:v1',
    providerBaseUrl: 'http://127.0.0.1:11434/v1',
    providerId: 'loopback_openai' as const,
    runId,
    scriptSceneId: fixture.sceneId,
    scriptSceneVersion: 1,
    systemPrompt,
    toolPolicyVersionId: 'nos.tool-policy.scene-shot-designer:v1',
    upstream: fixture.upstream,
    userPrompt,
  };
}

function proposal(fixture: Awaited<ReturnType<typeof createFixture>>): SceneShotAgentProposal {
  return {
    openQuestions: ['推门后是否让走廊的风声立刻消失？'],
    sequence: [
      {
        shotId: fixture.shotId,
        targetDurationFrames: 240,
        transitionIn: 'cut',
        transitionOut: 'cut',
      },
    ],
    shots: [
      {
        alternativeCoverageBoundary: '如果空间无法连续调度，只允许在顾鸣发现档案柜时切一次。',
        anchors: {
          coverageUnitIds: [fixture.coverageUnitId],
          scriptActionBlockIds: [fixture.actionId],
          scriptBeatIds: [fixture.beatId],
          scriptDialogueLineIds: [fixture.dialogueId],
        },
        attentionTargets: [
          { targetId: fixture.characterId, targetKind: 'story_entity' },
          { targetId: fixture.spatialAnchorId, targetKind: 'spatial_anchor' },
        ],
        baseSequenceVersionId: null,
        camera: {
          angleConceptId: null,
          axisStrategy: 'preserve',
          cameraHeight: 'eye_level',
          compositionConceptIds: [],
          depthOfFieldIntent: '让顾鸣清晰，远处柜门逐渐进入可辨认范围。',
          focusTarget: { targetId: fixture.characterId, targetKind: 'story_entity' },
          lensIntent: '中等焦段贴近人物移动，保留档案室纵深。',
          movementConceptIds: [],
          scaleConceptId: 'nos.cinematic.scale.medium',
          screenDirection: 'left_to_right',
        },
        capabilityRequirement: {
          cancellation: 'required',
          controlCapabilities: ['camera_path', 'character_reference', 'location_reference'],
          heightPixels: 1080,
          maximumReferenceCount: 4,
          privacy: 'local_only',
          targetMedia: 'storyboard_image',
          widthPixels: 1920,
        },
        continuityIntents: [
          {
            dimension: 'spatial',
            entryState: '顾鸣站在档案室门外。',
            exitState: '顾鸣停在目标档案柜前。',
            note: '一个连续运动交代门、过道和档案柜的相对位置。',
            transition: 'must_change',
          },
        ],
        directorRationale: '长镜头把空间探索和人物犹疑连在一起，避免过早碎切削弱压力。',
        emotionalTarget: '观众跟着顾鸣进入未知空间，逐步感到不安。',
        editorial: {
          cutInMotivation: '顾鸣推开档案室门。',
          cutOutMotivation: '他在目标柜前停住。',
          rhythmRole: 'establish',
          transitionIn: 'cut',
          transitionOut: 'cut',
        },
        expectedCurrentVersionId: null,
        eyelines: [
          {
            fromStoryEntityId: fixture.characterId,
            targetSpatialAnchorId: fixture.spatialAnchorId,
            targetStoryEntityId: null,
          },
        ],
        fallbackPolicy: {
          allowedDegradations: ['quality', 'resolution'],
          neverChangeDimensions: ['story', 'look', 'continuity'],
          note: '算力不足时只降低画质，不改变人物、空间和动作连续性。',
        },
        lockSet: {
          lockedDimensions: ['story', 'look', 'continuity'],
          lockedReferenceIds: [fixture.lookId],
        },
        mustCommunicatePropositionIds: [],
        performanceActions: ['顾鸣推门后放慢脚步，目光沿档案柜编号移动。'],
        purpose: '用一个连续镜头交代顾鸣进入档案室并锁定目标档案柜。',
        reviewState: 'approved',
        scriptSceneRef: { scriptSceneId: fixture.sceneId, version: 1 },
        shotId: fixture.shotId,
        sound: {
          ambienceIntent: '门外海风逐渐被室内低频嗡鸣取代。',
          audiblePerspective: 'subjective',
          dialogueLineIds: [fixture.dialogueId],
          postLapFrames: 0,
          preLapFrames: 0,
          silenceRequired: false,
          soundIntents: ['脚步声随人物深入变得更清晰。'],
        },
        spatialAnchorIds: [fixture.spatialAnchorId],
        subjectBindings: [
          {
            lookBindingVersionId: null,
            role: 'primary',
            storyEntityId: fixture.characterId,
            visualLookVersionId: fixture.lookId,
          },
        ],
        timing: {
          frameRate: { denominator: 1, numerator: 24 },
          handleInFrames: 12,
          handleOutFrames: 12,
          maximumDurationFrames: 288,
          minimumDurationFrames: 192,
          targetDurationFrames: 240,
        },
        upstream: fixture.upstream,
        variationPolicy: {
          allowedDimensions: ['camera', 'composition', 'lighting', 'timing'],
          candidateCount: 1,
          explorationDirections: ['可以调整跟拍距离，但保持完整空间运动。'],
          forbiddenDimensions: ['story', 'look', 'continuity'],
        },
      },
    ],
    summary: '以一个约十秒的连续跟拍镜头完成入场、空间建立和目标锁定。',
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
