import { spatialCandidateHash } from './spatial-candidate-review';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type {
  DeliveryClassificationSelection,
  DirectingUpstreamSnapshot,
  SceneDirectingAgentProposal,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '../../../workspace-project';
import { SqliteSceneDirectingAgentRepository } from './sqlite-scene-directing-agent-repository';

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

describe('SqliteSceneDirectingAgentRepository', () => {
  it('rejects a competing scene task with an actionable conflict and preserves the active run', async () => {
    const fixture = await createFixture();
    const first = SqliteSceneDirectingAgentRepository.open(fixture.scope);
    const second = SqliteSceneDirectingAgentRepository.open(fixture.scope);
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

  it('persists interrupted runs, reviewable candidates and idempotent rejection', async () => {
    const fixture = await createFixture();
    const firstRunId = randomUUID();
    const first = SqliteSceneDirectingAgentRepository.open(fixture.scope);
    first.prepareRun(preparedRun(fixture, firstRunId, randomUUID()));
    expect(first.getWorkspace(fixture.sceneId).activeRun).toMatchObject({
      runId: firstRunId,
      status: 'prepared',
    });
    await first.close();

    const restarted = SqliteSceneDirectingAgentRepository.open(fixture.scope);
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
      'nos.desktop.dsh-structured-output:v1',
      new Date().toISOString(),
    );
    expect(execution.userPrompt).toContain('先别把真相说破');
    const candidateId = randomUUID();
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

    const review = SqliteSceneDirectingAgentRepository.open(fixture.scope);
    const workspace = review.getWorkspace(fixture.sceneId);
    expect(workspace).toMatchObject({
      latestCandidate: { candidateId, status: 'pending' },
      reviewReadiness: { state: 'actionable' },
    });
    expect(review.listSceneIdsWithReviewActivity(50)).toEqual([fixture.sceneId]);
    const rejectKey = randomUUID();
    const rejection = {
      auditId: randomUUID(),
      candidateId,
      eventId: randomUUID(),
      idempotencyKey: rejectKey,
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
      expect(count(database, 'production_scene_directing_agent_runs')).toBe(2);
      expect(count(database, 'production_scene_directing_agent_attempts')).toBe(1);
      expect(count(database, 'production_scene_directing_agent_candidates')).toBe(1);
      expect(count(database, 'production_scene_directing_agent_review_commands')).toBe(1);
      expect(count(database, 'production_scene_directing_agent_audit_log')).toBe(2);
      expect(count(database, 'production_scene_directing_agent_outbox')).toBe(2);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }

    await fixture.projects.close();
  });
});

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-directing-agent-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '自然表达导演候选测试',
  });
  const scope = await projects.resolveProjectScope(project.projectId);
  return {
    actionId: randomUUID(),
    beatId: randomUUID(),
    characterId: randomUUID(),
    databasePath: path.join(scope.projectRoot, 'project.sqlite'),
    dialogueId: randomUUID(),
    entryAnchorId: randomUUID(),
    movementId: randomUUID(),
    projectId: project.projectId,
    projects,
    propositionId: randomUUID(),
    sceneId: randomUUID(),
    scope,
    tableAnchorId: randomUUID(),
    upstream: {
      cinematicVocabularyReleaseId: 'nos.cinematic:v1',
      deliveryBriefReleaseId: randomUUID(),
      directingKnowledgeBindingVersionId: randomUUID(),
      directingRulePackReleaseId: 'nos.directing-rules:v1',
      scriptReleaseId: randomUUID(),
      visualBibleReleaseId: randomUUID(),
    } satisfies DirectingUpstreamSnapshot,
  };
}

function preparedRun(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  runId: string,
  idempotencyKey: string,
) {
  const contextJson = JSON.stringify({
    scene: { heading: '内景 灯塔 夜', summary: '顾鸣追问一份被改写的旧档案。' },
  });
  const systemPrompt = '你是场面导演，只形成可供用户审阅的结构化拍摄候选。';
  const userPrompt = '第一场我想更克制一点，先别把真相说破，让停顿和海风把压力撑起来。';
  return {
    agentPresetVersionId: 'nos.agent.scene-director:v1',
    baseCoveragePlanVersionId: null,
    baseDirectingProfileVersionId: null,
    baseSceneDramaticAnalysisVersionId: null,
    baseStagingPlanVersionId: null,
    contextHash: hash(contextJson),
    contextJson,
    contextSnapshotId: randomUUID(),
    createdAt: new Date().toISOString(),
    credentialRef: null,
    dataOutboundApproved: false,
    idempotencyKey,
    intentHash: hash(`${fixture.sceneId}:${userPrompt}`),
    modelId: 'local-director',
    outputContractVersionId: 'nos.output.scene-directing-candidate:v1',
    promptHash: hash(`${systemPrompt}\n${userPrompt}`),
    promptTemplateVersionId: 'nos.prompt.scene-director:v1',
    providerBaseUrl: 'http://127.0.0.1:11434/v1',
    providerId: 'loopback_openai' as const,
    runId,
    scriptSceneId: fixture.sceneId,
    scriptSceneVersion: 1,
    systemPrompt,
    toolPolicyVersionId: 'nos.tool-policy.scene-director:v1',
    upstream: fixture.upstream,
    userPrompt,
  };
}

function proposal(fixture: Awaited<ReturnType<typeof createFixture>>): SceneDirectingAgentProposal {
  const coverageUnitId = randomUUID();
  return {
    analysis: {
      audienceInformation: [
        {
          intent: 'hide',
          note: '这一场只确认档案被改过，不解释是谁改的。',
          propositionId: fixture.propositionId,
        },
      ],
      beatAnalyses: [
        {
          audienceIntent: 'anticipate',
          conflict: '顾鸣逼近真相，沈叔试图维持沉默。',
          objective: '让沈叔露出他知道档案被改过。',
          performanceActions: ['观察', '停顿', '把档案推近'],
          scriptBeatId: fixture.beatId,
          strategy: '让动作先于解释，让反应晚半拍出现。',
          subtext: '沈叔害怕的不是档案，而是档案背后的人。',
          turningPoint: '沈叔下意识挡住被重写的日期。',
        },
      ],
      conflict: '追问真相与保护旧秘密正面冲突。',
      exitState: '顾鸣确认沈叔在隐瞒，决定绕开他继续查。',
      mustPreserve: ['被改写的日期必须先被观众看见。'],
      objective: '确认档案确实被人动过。',
      pointOfViewCharacterIds: [fixture.characterId],
      prohibitedEarlyDisclosurePropositionIds: [fixture.propositionId],
      requiredDialogueLineIds: [fixture.dialogueId],
      valueShift: { from: '怀疑', to: '确认有人隐瞒' },
    },
    approach: '贴近顾鸣的观察，但不急着切特写；用海风停顿制造信息缺口。',
    coverage: {
      coverageUnits: [
        {
          alternativeStrategy: null,
          continuityProtections: ['axis', 'eyeline'],
          coverageType: 'master',
          coverageUnitId,
          coveredActionBlockIds: [fixture.actionId],
          coveredDialogueLineIds: [fixture.dialogueId],
          coveredScriptBeatIds: [fixture.beatId],
          performanceActions: ['保留挡日期之前的半拍迟疑。'],
          purpose: '在一个连续空间里保护追问、遮挡和确认。',
          required: true,
        },
      ],
      editorialRiskNotes: ['太早切日期特写会提前泄露转折。'],
    },
    openQuestions: ['海风是否在沈叔伸手时突然停一下？'],
    profile: {
      allowedTechniqueConceptIds: [],
      audienceRelationship: 'intimate',
      continuityStrategy: 'classical',
      forbiddenTechniqueConceptIds: [],
      narrativePov: 'single_character',
      performancePrinciples: ['所有情绪先通过迟疑和回避出现。'],
      pointOfViewCharacterIds: [fixture.characterId],
      rhythmStrategy: '前段压低节奏，遮挡动作出现后短暂加速。',
      soundPrinciples: ['海风承担持续压力，不使用解释性配乐。'],
      visualPrinciples: ['保留顾鸣与档案桌之间的负空间。'],
    },
    staging: {
      movements: [
        {
          description: '顾鸣从窗边走到档案桌，沈叔伸手挡住日期。',
          fromAnchorId: fixture.entryAnchorId,
          interactionEntityId: null,
          movementId: fixture.movementId,
          order: 0,
          scriptActionBlockId: fixture.actionId,
          scriptBeatId: fixture.beatId,
          storyEntityId: fixture.characterId,
          toAnchorId: fixture.tableAnchorId,
        },
      ],
      participants: [
        {
          entryAnchorId: fixture.entryAnchorId,
          exitAnchorId: fixture.tableAnchorId,
          finalFacing: 'camera_left',
          initialEyelineTargetEntityId: null,
          initialFacing: 'scene_front',
          storyEntityId: fixture.characterId,
        },
      ],
      spatialAnchors: [
        {
          anchorKind: 'entry',
          label: '旧窗边',
          spatialAnchorId: fixture.entryAnchorId,
          storyEntityId: null,
        },
        {
          anchorKind: 'prop_position',
          label: '档案桌',
          spatialAnchorId: fixture.tableAnchorId,
          storyEntityId: null,
        },
      ],
      spatialAxis: '旧窗到档案桌形成主轴，人物不跨轴。',
    },
    summary: '用停顿、遮挡和海风把真相压在画外。',
  };
}

function count(database: Database.Database, table: string): number {
  return (database.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number })
    .count;
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

it('requires exact successful spatial review proof before atomically creating a candidate', async () => {
  const fixture = await createFixture();
  const repo = SqliteSceneDirectingAgentRepository.open(fixture.scope);
  const runId = randomUUID(),
    attemptId = randomUUID();
  repo.prepareRun({
    ...preparedRun(fixture, runId, randomUUID()),
    promptTemplateVersionId: 'nos.prompt.scene-director:v9',
    contextJson: JSON.stringify({ directingScope: 'staging_spatial' }),
  });
  repo.startAttempt(attemptId, runId, 'test', new Date().toISOString());
  const content = proposal(fixture),
    candidateHash = spatialCandidateHash(content);
  const input = {
    runId,
    attemptId,
    content,
    auditId: randomUUID(),
    eventId: randomUUID(),
    candidateId: randomUUID(),
    completedAt: new Date().toISOString(),
  };
  expect(() => repo.completeRun(input)).toThrow('requires a successful review');
  expect(repo.getWorkspace(fixture.sceneId).latestCandidate).toBeNull();
  const proof = {
    candidateHash,
    reviews: [
      {
        candidateHash,
        sourceHash: 'source',
        report: { verdict: 'consistent' as const, findings: [] },
      },
    ],
  };
  expect(() =>
    repo.completeRun({ ...input, spatialReview: { ...proof, candidateHash: 'different' } }),
  ).toThrow('requires a successful review');
  expect(() =>
    repo.completeRun({
      ...input,
      spatialReview: {
        ...proof,
        structuralRepairUsed: true,
        reviews: [...proof.reviews, ...proof.reviews],
      },
    }),
  ).toThrow('requires a successful review');
  repo.completeRun({ ...input, spatialReview: { ...proof, structuralRepairUsed: true } });
  expect(repo.getWorkspace(fixture.sceneId).latestCandidate?.status).toBe('pending');
  await repo.close();
  await fixture.projects.close();
});
