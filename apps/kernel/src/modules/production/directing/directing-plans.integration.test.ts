import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
  FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
  sceneDramaticAnalysisContentSchema,
  stagingPlanContentSchema,
  coveragePlanContentSchema,
  type DeliveryClassificationSelection,
  type DeliveryBriefRelease,
  type ScriptRelease,
  type SceneDirectingAgentCandidate,
  type StructuredScriptVersion,
  type VisualBibleWorkspace,
  type WorldStateSnapshot,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createDirectingKnowledgeLibraryService } from '../../library';
import {
  createDirectingKnowledgeBindingService,
  createWorkspaceProjectService,
} from '../../workspace-project';
import { DirectingPlansService } from './application/directing-plans-service';
import {
  compileSceneDirectingModelOutput,
  createSceneDirectingOutputParameters,
  sceneDirectingOutputSchema,
} from './agent/scene-directing-model-output';

const cleanupPaths: string[] = [];
const logger = {
  error: () => undefined,
  info: () => undefined,
  warn: () => undefined,
};
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.film_previsualization',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 120 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('Production directing plans', () => {
  it('persists the governed profile-analysis-staging-coverage chain and exposes staleness', async () => {
    const fixture = await createFixture();
    const service = createService(fixture);

    const empty = await service.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: null,
    });
    expect(empty).toMatchObject({ state: 'empty', upstream: fixture.upstream });
    expect(empty.scenes).toHaveLength(1);

    const profileInput = {
      draft: {
        allowedTechniqueConceptIds: [fixture.conceptId],
        audienceRelationship: 'intimate' as const,
        continuityStrategy: 'classical' as const,
        directingProfileId: fixture.ids.profile,
        expectedCurrentVersionId: null,
        forbiddenTechniqueConceptIds: [],
        narrativePov: 'single_character' as const,
        performancePrinciples: ['表演保持克制，转折以停顿呈现。'],
        pointOfViewCharacterIds: [fixture.ids.character],
        rhythmStrategy: '先压低节奏，再在真相揭露时加速。',
        soundPrinciples: ['保留环境底噪作为情绪压力。'],
        visualPrinciples: ['维持人物与负空间之间的张力。'],
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立首版导演档案。',
      upstream: fixture.upstream,
    };
    const [profile, replay] = await Promise.all([
      service.createProfile(profileInput),
      service.createProfile(profileInput),
    ]);
    expect(replay).toEqual(profile);
    expect(profile).toMatchObject({ version: 1, upstream: fixture.upstream });
    expect(profile.dependencies).toHaveLength(6);
    await expect(
      service.createProfile({
        ...profileInput,
        draft: { ...profileInput.draft, rhythmStrategy: '复用同一幂等键的另一种意图。' },
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const analysis = await service.createAnalysis({
      draft: {
        audienceInformation: [
          {
            intent: 'understand',
            note: '观众在对白结束时确认失踪者仍然活着。',
            propositionId: fixture.ids.proposition,
          },
        ],
        beatAnalyses: [
          {
            audienceIntent: 'anticipate',
            conflict: '是否说出关键事实。',
            objective: '迫使对方承认真相。',
            performanceActions: ['观察', '试探', '确认'],
            scriptBeatId: fixture.ids.beat,
            strategy: '先回避再直接追问。',
            subtext: '角色已经接近答案但害怕确认。',
            turningPoint: '对方说出失踪者的名字。',
          },
        ],
        conflict: '求真与自我保护冲突。',
        directingProfileVersionId: profile.directingProfileVersionId,
        exitState: '角色决定立刻前往灯塔。',
        expectedCurrentVersionId: null,
        mustPreserve: ['名字出现前保持信息不确定。'],
        objective: '确认失踪者的位置。',
        pointOfViewCharacterIds: [fixture.ids.character],
        prohibitedEarlyDisclosurePropositionIds: [fixture.ids.proposition],
        requiredDialogueLineIds: [fixture.ids.dialogue],
        sceneDramaticAnalysisId: fixture.ids.analysis,
        sceneRef: { scriptSceneId: fixture.ids.scene, version: 1 },
        valueShift: { from: '怀疑', to: '确认' },
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '完成首场戏剧分析。',
    });

    const staging = await service.createStaging({
      draft: {
        expectedCurrentVersionId: null,
        movements: [
          {
            description: '角色从门口走到桌边，在听到名字后停下。',
            fromAnchorId: fixture.ids.entryAnchor,
            interactionEntityId: null,
            movementId: fixture.ids.movement,
            order: 0,
            scriptActionBlockId: fixture.ids.action,
            scriptBeatId: fixture.ids.beat,
            storyEntityId: fixture.ids.character,
            toAnchorId: fixture.ids.tableAnchor,
          },
        ],
        participants: [
          {
            entryAnchorId: fixture.ids.entryAnchor,
            exitAnchorId: fixture.ids.tableAnchor,
            finalFacing: 'camera_left' as const,
            initialEyelineTargetEntityId: null,
            initialFacing: 'scene_front' as const,
            storyEntityId: fixture.ids.character,
          },
        ],
        sceneDramaticAnalysisVersionId: analysis.sceneDramaticAnalysisVersionId,
        spatialAnchors: [
          {
            anchorKind: 'entry' as const,
            label: '灯塔入口',
            spatialAnchorId: fixture.ids.entryAnchor,
            storyEntityId: null,
          },
          {
            anchorKind: 'prop_position' as const,
            label: '旧木桌',
            spatialAnchorId: fixture.ids.tableAnchor,
            storyEntityId: null,
          },
        ],
        spatialAxis: '入口至窗户形成主轴，人物始终保持轴线同侧。',
        stagingPlanId: fixture.ids.staging,
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立首场调度。',
      visualBibleReleaseId: fixture.upstream.visualBibleReleaseId,
    });

    const incompleteCoverage = {
      draft: {
        coveragePlanId: fixture.ids.coverage,
        coverageUnits: [
          {
            alternativeStrategy: null,
            continuityProtections: ['axis' as const, 'eyeline' as const],
            coverageType: 'master' as const,
            coverageUnitId: fixture.ids.coverageUnit,
            coveredActionBlockIds: [],
            coveredDialogueLineIds: [fixture.ids.dialogue],
            coveredScriptBeatIds: [fixture.ids.beat],
            performanceActions: ['停顿后转身'],
            purpose: '保护整场节奏和对白。',
            required: true,
          },
        ],
        editorialRiskNotes: ['若缺少停顿动作，转折会失去可剪辑点。'],
        expectedCurrentVersionId: null,
        sceneDramaticAnalysisVersionId: analysis.sceneDramaticAnalysisVersionId,
        stagingPlanVersionId: staging.stagingPlanVersionId,
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '验证不完整覆盖会被拒绝。',
    };
    await expect(service.createCoverage(incompleteCoverage)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    const coverageUnit = incompleteCoverage.draft.coverageUnits[0];
    if (coverageUnit === undefined) throw new Error('Coverage fixture is missing.');

    const coverage = await service.createCoverage({
      ...incompleteCoverage,
      draft: {
        ...incompleteCoverage.draft,
        coverageUnits: [
          {
            ...coverageUnit,
            coveredActionBlockIds: [fixture.ids.action],
          },
        ],
      },
      idempotencyKey: randomUUID(),
      reason: '建立完整覆盖计划。',
    });
    expect(coverage.version).toBe(1);

    const ready = await service.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: fixture.ids.scene,
    });
    expect(ready).toMatchObject({ state: 'ready' });
    expect(ready.scenes[0]).toMatchObject({
      freshness: { freshness: 'fresh' },
      coveragePlan: { coveragePlanVersionId: coverage.coveragePlanVersionId },
    });

    const profile2 = await service.createProfile({
      ...profileInput,
      draft: {
        ...profileInput.draft,
        expectedCurrentVersionId: profile.directingProfileVersionId,
        rhythmStrategy: '前半保持停滞，转折后以连续动作加速。',
      },
      idempotencyKey: randomUUID(),
      reason: '调整全片节奏策略。',
    });
    expect(profile2).toMatchObject({
      parentVersionId: profile.directingProfileVersionId,
      version: 2,
    });
    await expect(
      service.createProfile({
        ...profileInput,
        draft: {
          ...profileInput.draft,
          expectedCurrentVersionId: profile2.directingProfileVersionId,
          rhythmStrategy: profile2.rhythmStrategy,
        },
        idempotencyKey: randomUUID(),
        reason: '无变化写入必须拒绝。',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      service.createProfile({
        ...profileInput,
        draft: {
          ...profileInput.draft,
          expectedCurrentVersionId: profile.directingProfileVersionId,
          rhythmStrategy: '以过期 expected-current 尝试覆盖。',
        },
        idempotencyKey: randomUUID(),
        reason: '过期并发写入必须拒绝。',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const restarted = createService(fixture);
    const stale = await restarted.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: null,
    });
    expect(stale).toMatchObject({ state: 'stale' });
    expect(stale.scenes[0]?.freshness).toMatchObject({ freshness: 'stale' });
    expect(stale.profileVersions).toHaveLength(2);

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_directing_plan_versions')).toBe(5);
      expect(count(database, 'production_directing_plan_commands')).toBe(5);
      expect(count(database, 'production_directing_plan_audit_log')).toBe(5);
      expect(count(database, 'production_directing_plan_outbox')).toBe(5);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }

    await fixture.library.close();
    await fixture.projects.close();
  });

  it('requires a reviewed profile after visual sources change and persists a fresh chain', async () => {
    const fixture = await createFixture();
    const service = createService(fixture);
    const first = insertPendingSceneDirectingCandidate(fixture);
    const adopted = await service.adoptSceneDirectingCandidate({
      candidate: first,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    const newReleaseId = randomUUID();
    fixture.visualWorkspace = {
      ...fixture.visualWorkspace,
      currentReleaseId: newReleaseId,
      releases: [{ ...fixture.visualWorkspace.releases[0]!, visualBibleReleaseId: newReleaseId }],
    };
    fixture.upstream.visualBibleReleaseId = newReleaseId;
    const context = await service.getSceneDirectingAgentContext(
      fixture.projectId,
      fixture.ids.scene,
    );
    expect(context.scene.freshness.freshness).toBe('stale');
    const candidate = {
      ...insertPendingSceneDirectingCandidate(fixture),
      baseDirectingProfileVersionId: adopted.profile.directingProfileVersionId,
      baseSceneDramaticAnalysisVersionId: adopted.analysis.sceneDramaticAnalysisVersionId,
      baseStagingPlanVersionId: adopted.staging.stagingPlanVersionId,
      baseCoveragePlanVersionId: adopted.coverage.coveragePlanVersionId,
    };
    await expect(
      service.adoptSceneDirectingCandidate({
        candidate: { ...candidate, content: { ...candidate.content, profile: null } },
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
      }),
    ).rejects.toMatchObject({
      code: 'DEPENDENCY_ERROR',
      message: expect.stringContaining('stale Directing Profile'),
    });
    const saved = await service.adoptSceneDirectingCandidate({
      candidate,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    expect(saved.profile.parentVersionId).toBe(adopted.profile.directingProfileVersionId);
    expect(saved.profile.upstream.visualBibleReleaseId).toBe(newReleaseId);
    expect(
      (
        await service.getWorkspace({
          projectId: fixture.projectId,
          scriptSceneId: fixture.ids.scene,
        })
      ).scenes[0]!.freshness.freshness,
    ).toBe('fresh');
    await fixture.library.close();
    await fixture.projects.close();
  });

  it('persists a precise movement description revision without reallocating spatial or coverage identities', async () => {
    const fixture = await createFixture();
    const service = createService(fixture);
    const first = await service.adoptSceneDirectingCandidate({
      candidate: insertPendingSceneDirectingCandidate(fixture),
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    const references = {
      actionBlockIds: [],
      cinematicConceptIds: [],
      dialogueLineIds: [],
      propositionIds: [],
      scriptBeatIds: [],
      storyEntityIds: [],
      currentPlans: {
        analysis: sceneDramaticAnalysisContentSchema.strip().parse(first.analysis),
        staging: stagingPlanContentSchema.strip().parse(first.staging),
        coverage: coveragePlanContentSchema.strip().parse(first.coverage),
      },
    };
    const current = references.currentPlans;
    expect(createSceneDirectingOutputParameters(references)).toHaveProperty('anyOf');
    const output = {
      proposalKind: 'staging_revision' as const,
      approach: '保持既有空间与表演节奏。',
      summary: '人物在既有位置完成动作。',
      openQuestions: [],
      movementChanges: [{ movementIndex: 0, description: '人物按既定路线移至对方身侧。' }],
    };
    const content = compileSceneDirectingModelOutput(
      sceneDirectingOutputSchema.parse(output),
      references,
    );
    expect(content.analysis).toEqual(current.analysis);
    expect(content.coverage).toEqual(current.coverage);
    expect(content.staging).toEqual({
      ...current.staging,
      movements: current.staging.movements.map((movement, index) =>
        index === 0
          ? { ...movement, description: output.movementChanges[0]!.description }
          : movement,
      ),
    });
    expect(current.staging.movements[0]?.description).not.toBe(
      output.movementChanges[0]!.description,
    );
    expect(() =>
      compileSceneDirectingModelOutput(
        { ...output, movementChanges: [{ movementIndex: 999, description: '错误索引' }] },
        references,
      ),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(() =>
      compileSceneDirectingModelOutput(
        {
          ...output,
          movementChanges: [
            { movementIndex: 0, description: current.staging.movements[0]!.description },
          ],
        },
        references,
      ),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(() =>
      sceneDirectingOutputSchema.parse({
        ...output,
        movementChanges: [{ ...output.movementChanges[0], fromAnchorId: randomUUID() }],
      }),
    ).toThrow();
    const pending = insertPendingSceneDirectingCandidate(fixture);
    const candidate = {
      ...pending,
      baseDirectingProfileVersionId: first.profile.directingProfileVersionId,
      baseSceneDramaticAnalysisVersionId: first.analysis.sceneDramaticAnalysisVersionId,
      baseStagingPlanVersionId: first.staging.stagingPlanVersionId,
      baseCoveragePlanVersionId: first.coverage.coveragePlanVersionId,
      content,
    };
    const command = { candidate, idempotencyKey: randomUUID(), projectId: fixture.projectId };
    const revised = await service.adoptSceneDirectingCandidate(command);
    await expect(service.adoptSceneDirectingCandidate(command)).resolves.toEqual(revised);
    expect(revised.profile.directingProfileVersionId).toBe(first.profile.directingProfileVersionId);
    expect(revised.analysis.sceneDramaticAnalysisVersionId).toBe(
      first.analysis.sceneDramaticAnalysisVersionId,
    );
    expect(revised.staging.parentVersionId).toBe(first.staging.stagingPlanVersionId);
    expect(revised.staging.spatialAnchors).toEqual(first.staging.spatialAnchors);
    expect(revised.staging.participants).toEqual(first.staging.participants);
    expect(revised.coverage.coverageUnits).toEqual(first.coverage.coverageUnits);
    expect(revised.staging.movements.map((movement) => movement.movementId)).toEqual(
      first.staging.movements.map((movement) => movement.movementId),
    );
    const reloaded = await createService(fixture).getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: fixture.ids.scene,
    });
    expect(reloaded.scenes[0]?.freshness.freshness).toBe('fresh');
    expect(reloaded.scenes[0]?.stagingPlan).toEqual(revised.staging);
    await fixture.library.close();
    await fixture.projects.close();
  });

  it('persists and replays a spatial patch while preserving existing action and coverage identities', async () => {
    const fixture = await createFixture();
    const service = createService(fixture);
    const first = await service.adoptSceneDirectingCandidate({
      candidate: insertPendingSceneDirectingCandidate(fixture),
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    const currentPlans = {
      analysis: sceneDramaticAnalysisContentSchema.strip().parse(first.analysis),
      staging: stagingPlanContentSchema.strip().parse(first.staging),
      coverage: coveragePlanContentSchema.strip().parse(first.coverage),
    };
    const content = compileSceneDirectingModelOutput(
      sceneDirectingOutputSchema.parse({
        proposalKind: 'staging_spatial_revision',
        approach: '人物从门内站位开始。',
        summary: '人物沿原路线行动。',
        openQuestions: [],
        anchorChanges: [{ anchorIndex: 0, label: '门内人物站位' }],
        addedAnchors: [],
        participantChanges: [],
        movementChanges: [],
      }),
      {
        currentPlans,
        actionBlockIds: [],
        cinematicConceptIds: [],
        dialogueLineIds: [],
        propositionIds: [],
        scriptBeatIds: [],
        storyEntityIds: [],
      },
    );
    const candidate = {
      ...insertPendingSceneDirectingCandidate(fixture),
      baseDirectingProfileVersionId: first.profile.directingProfileVersionId,
      baseSceneDramaticAnalysisVersionId: first.analysis.sceneDramaticAnalysisVersionId,
      baseStagingPlanVersionId: first.staging.stagingPlanVersionId,
      baseCoveragePlanVersionId: first.coverage.coveragePlanVersionId,
      content,
    };
    const command = { candidate, idempotencyKey: randomUUID(), projectId: fixture.projectId };
    const revised = await service.adoptSceneDirectingCandidate(command);
    await expect(createService(fixture).adoptSceneDirectingCandidate(command)).resolves.toEqual(
      revised,
    );
    expect(revised.analysis.sceneDramaticAnalysisVersionId).toBe(
      first.analysis.sceneDramaticAnalysisVersionId,
    );
    expect(revised.profile.directingProfileVersionId).toBe(first.profile.directingProfileVersionId);
    expect(revised.staging.parentVersionId).toBe(first.staging.stagingPlanVersionId);
    expect(revised.staging.spatialAnchors).toEqual(
      first.staging.spatialAnchors.map((item, index) =>
        index ? item : { ...item, label: '门内人物站位' },
      ),
    );
    expect(revised.staging.movements).toEqual(first.staging.movements);
    expect(revised.staging.participants).toEqual(first.staging.participants);
    expect(revised.coverage.coverageUnits).toEqual(first.coverage.coverageUnits);
    const stale = { ...candidate, candidateId: randomUUID() };
    await expect(
      service.adoptSceneDirectingCandidate({
        candidate: stale,
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
      }),
    ).rejects.toThrow();
    await fixture.library.close();
    await fixture.projects.close();
  });

  it('adopts one scene directing candidate as one replayable transaction', async () => {
    const fixture = await createFixture();
    const service = createService(fixture);
    const candidate = insertPendingSceneDirectingCandidate(fixture);
    const idempotencyKey = randomUUID();

    const [adopted, replay] = await Promise.all([
      service.adoptSceneDirectingCandidate({
        candidate,
        idempotencyKey,
        projectId: fixture.projectId,
      }),
      service.adoptSceneDirectingCandidate({
        candidate,
        idempotencyKey,
        projectId: fixture.projectId,
      }),
    ]);

    expect(replay).toEqual(adopted);
    expect(adopted).toMatchObject({
      analysis: { sceneRef: candidate.sceneRef, version: 1 },
      coverage: { version: 1 },
      profile: { version: 1 },
      staging: { version: 1 },
    });
    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_directing_plan_versions')).toBe(4);
      expect(count(database, 'production_directing_plan_commands')).toBe(4);
      expect(count(database, 'production_scene_directing_agent_adoptions')).toBe(1);
      expect(count(database, 'production_scene_directing_agent_review_commands')).toBe(1);
      expect(count(database, 'production_scene_directing_agent_audit_log')).toBe(1);
      expect(count(database, 'production_scene_directing_agent_outbox')).toBe(1);
      expect(
        database
          .prepare(
            'SELECT status, reviewed_at AS reviewedAt FROM production_scene_directing_agent_candidates WHERE candidate_id = ?',
          )
          .get(candidate.candidateId),
      ).toMatchObject({ status: 'adopted' });
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }

    await fixture.library.close();
    await fixture.projects.close();
  });
});

function insertPendingSceneDirectingCandidate(
  fixture: Awaited<ReturnType<typeof createFixture>>,
): SceneDirectingAgentCandidate {
  const runId = randomUUID();
  const candidate: SceneDirectingAgentCandidate = {
    baseCoveragePlanVersionId: null,
    baseDirectingProfileVersionId: null,
    baseSceneDramaticAnalysisVersionId: null,
    baseStagingPlanVersionId: null,
    candidateId: randomUUID(),
    content: {
      analysis: {
        audienceInformation: [
          {
            intent: 'understand',
            note: '对白结束时，观众确认失踪者仍然活着。',
            propositionId: fixture.ids.proposition,
          },
        ],
        beatAnalyses: [
          {
            audienceIntent: 'anticipate',
            conflict: '是否说出关键事实。',
            objective: '迫使对方承认真相。',
            performanceActions: ['观察', '试探', '确认'],
            scriptBeatId: fixture.ids.beat,
            strategy: '先回避，再直接追问。',
            subtext: '角色害怕确认已经接近的答案。',
            turningPoint: '对方说出失踪者的名字。',
          },
        ],
        conflict: '求真与自我保护发生冲突。',
        exitState: '角色决定立刻前往灯塔。',
        mustPreserve: ['名字出现前保持信息不确定。'],
        objective: '确认失踪者的位置。',
        pointOfViewCharacterIds: [fixture.ids.character],
        prohibitedEarlyDisclosurePropositionIds: [fixture.ids.proposition],
        requiredDialogueLineIds: [fixture.ids.dialogue],
        valueShift: { from: '怀疑', to: '确认' },
      },
      approach: '用克制的单人视点和固定轴线积累压力，转折只通过停顿与声音变化呈现。',
      coverage: {
        coverageUnits: [
          {
            alternativeStrategy: null,
            continuityProtections: ['axis', 'eyeline'],
            coverageType: 'master',
            coverageUnitId: fixture.ids.coverageUnit,
            coveredActionBlockIds: [fixture.ids.action],
            coveredDialogueLineIds: [fixture.ids.dialogue],
            coveredScriptBeatIds: [fixture.ids.beat],
            performanceActions: ['停顿后转身'],
            purpose: '完整保护动作、对白与转折节奏。',
            required: true,
          },
        ],
        editorialRiskNotes: ['若缺少停顿动作，转折会失去可剪辑点。'],
      },
      openQuestions: ['是否让灯塔机械声在名字出现时短暂停止？'],
      profile: {
        allowedTechniqueConceptIds: [fixture.conceptId],
        audienceRelationship: 'intimate',
        continuityStrategy: 'classical',
        forbiddenTechniqueConceptIds: [],
        narrativePov: 'single_character',
        performancePrinciples: ['表演保持克制，转折以停顿呈现。'],
        pointOfViewCharacterIds: [fixture.ids.character],
        rhythmStrategy: '先压低节奏，再在真相揭露时加速。',
        soundPrinciples: ['保留环境底噪作为情绪压力。'],
        visualPrinciples: ['维持人物与负空间之间的张力。'],
      },
      staging: {
        movements: [
          {
            description: '角色从入口走到旧木桌边，在听到名字后停下。',
            fromAnchorId: fixture.ids.entryAnchor,
            interactionEntityId: null,
            movementId: fixture.ids.movement,
            order: 0,
            scriptActionBlockId: fixture.ids.action,
            scriptBeatId: fixture.ids.beat,
            storyEntityId: fixture.ids.character,
            toAnchorId: fixture.ids.tableAnchor,
          },
        ],
        participants: [
          {
            entryAnchorId: fixture.ids.entryAnchor,
            exitAnchorId: fixture.ids.tableAnchor,
            finalFacing: 'camera_left',
            initialEyelineTargetEntityId: null,
            initialFacing: 'scene_front',
            storyEntityId: fixture.ids.character,
          },
        ],
        spatialAnchors: [
          {
            anchorKind: 'entry',
            label: '灯塔入口',
            spatialAnchorId: fixture.ids.entryAnchor,
            storyEntityId: null,
          },
          {
            anchorKind: 'prop_position',
            label: '旧木桌',
            spatialAnchorId: fixture.ids.tableAnchor,
            storyEntityId: null,
          },
        ],
        spatialAxis: '入口至窗户形成主轴，人物保持在轴线同侧。',
      },
      summary: '克制地拍摄灯塔质问，让停顿而不是解释承担转折。',
    },
    createdAt: new Date().toISOString(),
    runId,
    sceneRef: { scriptSceneId: fixture.ids.scene, version: 1 },
    status: 'pending',
    upstream: fixture.upstream,
  };
  const database = new Database(fixture.databasePath);
  try {
    database.pragma('foreign_keys = ON');
    const hash = '0'.repeat(64);
    database
      .prepare(
        `INSERT INTO production_scene_directing_agent_runs (
          run_id, project_id, script_scene_id, script_scene_version, upstream_json,
          base_directing_profile_version_id, base_scene_dramatic_analysis_version_id,
          base_staging_plan_version_id, base_coverage_plan_version_id,
          context_snapshot_id, context_json, context_hash, agent_preset_version_id,
          prompt_template_version_id, tool_policy_version_id, output_contract_version_id,
          system_prompt, user_prompt, prompt_hash, provider_kind, provider_base_url,
          model_id, credential_ref, data_outbound_approved, idempotency_key, intent_hash,
          status, attempt_count, error_code, created_at, completed_at
        ) VALUES (?, ?, ?, 1, ?, NULL, NULL, NULL, NULL, ?, '{}', ?, ?, ?, ?, ?, ?, ?, ?,
          'loopback_openai', 'http://127.0.0.1:11434/v1', 'fixture-model', NULL, 0, ?, ?,
          'reviewable', 1, NULL, ?, ?)`,
      )
      .run(
        runId,
        fixture.projectId,
        fixture.ids.scene,
        JSON.stringify(fixture.upstream),
        randomUUID(),
        hash,
        'nos.agent.scene-director:v1',
        'nos.prompt.scene-director:v1',
        'nos.tool-policy.scene-director:v1',
        'nos.output.scene-directing-candidate:v1',
        'System prompt fixture',
        'User prompt fixture',
        hash,
        randomUUID(),
        hash,
        candidate.createdAt,
        candidate.createdAt,
      );
    database
      .prepare(
        `INSERT INTO production_scene_directing_agent_candidates (
          candidate_id, run_id, project_id, content_json, content_hash, status,
          created_at, reviewed_at
        ) VALUES (?, ?, ?, ?, ?, 'pending', ?, NULL)`,
      )
      .run(
        candidate.candidateId,
        runId,
        fixture.projectId,
        JSON.stringify(candidate.content),
        hash,
        candidate.createdAt,
      );
  } finally {
    database.close();
  }
  return candidate;
}

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-directing-plans-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '导演计划集成测试',
  });
  const library = createDirectingKnowledgeLibraryService({ logger, workspaceRoot });
  const bindings = createDirectingKnowledgeBindingService({
    library,
    logger,
    projectScopes: projects,
  });
  const binding = await bindings.bind({
    cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
    directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
    expectedCurrentBindingVersionId: null,
    idempotencyKey: randomUUID(),
    projectId: project.projectId,
    reason: '锁定集成测试导演知识。',
  });
  const ids = {
    action: randomUUID(),
    analysis: randomUUID(),
    baseline: randomUUID(),
    beat: randomUUID(),
    branch: randomUUID(),
    canon: randomUUID(),
    character: randomUUID(),
    coverage: randomUUID(),
    coverageUnit: randomUUID(),
    dialogue: randomUUID(),
    entryAnchor: randomUUID(),
    movement: randomUUID(),
    profile: randomUUID(),
    proposition: randomUUID(),
    reality: randomUUID(),
    scene: randomUUID(),
    staging: randomUUID(),
    tableAnchor: randomUUID(),
  };
  const releaseIds = {
    delivery: randomUUID(),
    script: randomUUID(),
    structuredScript: randomUUID(),
    visualBible: randomUUID(),
    visualBibleVersion: randomUUID(),
  };
  const scriptRelease = {
    branchId: ids.branch,
    canonScopeId: ids.canon,
    deliveryBriefReleaseId: releaseIds.delivery,
    lifecycle: 'released',
    narrativeRealizationId: randomUUID(),
    realityFrameId: ids.reality,
    scriptReleaseId: releaseIds.script,
    storyBaselineId: ids.baseline,
    structuredScriptVersionId: releaseIds.structuredScript,
  } as ScriptRelease;
  const structuredScript = {
    actionBlocks: [
      {
        scriptActionBlockId: ids.action,
        scriptBeatId: ids.beat,
      },
    ],
    dialogueLines: [
      {
        communicatedPropositionIds: [ids.proposition],
        dialogueLineId: ids.dialogue,
        scriptBeatId: ids.beat,
        speakerCharacterId: ids.character,
      },
    ],
    scenes: [{ heading: '内景 灯塔 夜', order: 0, scriptSceneId: ids.scene, version: 1 }],
    scriptBeats: [{ scriptBeatId: ids.beat, scriptSceneId: ids.scene }],
    structuredScriptVersionId: releaseIds.structuredScript,
  } as StructuredScriptVersion;
  const visualWorkspace = {
    currentReleaseId: releaseIds.visualBible,
    releases: [
      {
        deliveryBriefReleaseId: releaseIds.delivery,
        lifecycle: 'released',
        scriptReleaseId: releaseIds.script,
        visualBibleReleaseId: releaseIds.visualBible,
        visualBibleVersionId: releaseIds.visualBibleVersion,
      },
    ],
    versions: [
      {
        looks: [{ storyEntityId: ids.character }],
        visualBibleVersionId: releaseIds.visualBibleVersion,
      },
    ],
  } as VisualBibleWorkspace;
  const catalog = library.getCatalog();
  const upstream = {
    cinematicVocabularyReleaseId: binding.cinematicVocabularyReleaseId,
    deliveryBriefReleaseId: releaseIds.delivery,
    directingKnowledgeBindingVersionId: binding.bindingVersionId,
    directingRulePackReleaseId: binding.directingRulePackReleaseId,
    scriptReleaseId: releaseIds.script,
    visualBibleReleaseId: releaseIds.visualBible,
  };
  return {
    bindings,
    catalog,
    conceptId: catalog.vocabularyRelease.concepts[0]!.conceptId,
    databasePath: path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    ),
    deliveryBriefs: {
      get: () =>
        Promise.resolve({
          currentReleaseId: releaseIds.delivery,
          items: [
            {
              deliveryBriefReleaseId: releaseIds.delivery,
              lifecycle: 'released',
            } as DeliveryBriefRelease,
          ],
        }),
    },
    ids,
    library,
    projectId: project.projectId,
    projects,
    scriptRelease,
    structuredScript,
    upstream,
    visualWorkspace,
  };
}

function createService(fixture: Awaited<ReturnType<typeof createFixture>>): DirectingPlansService {
  return new DirectingPlansService({
    clock: { now: () => new Date().toISOString() },
    deliveryBriefs: fixture.deliveryBriefs,
    directingBindings: fixture.bindings,
    directingKnowledge: { getCatalog: () => fixture.catalog },
    idGenerator: { generate: randomUUID },
    logger,
    projectScopes: fixture.projects,
    scriptReleases: {
      get: () =>
        Promise.resolve({
          currentReleaseId: fixture.scriptRelease.scriptReleaseId,
          items: [fixture.scriptRelease],
        }),
    },
    structuredScripts: {
      get: () =>
        Promise.resolve({
          items: [fixture.structuredScript],
          projectId: fixture.projectId,
          state: 'ready',
        }),
    },
    visualBibles: { get: () => Promise.resolve(fixture.visualWorkspace) },
    worldState: {
      getWorldState: () =>
        Promise.resolve({
          entities: [
            {
              displayName: '沈砚',
              entityTypeId: 'nos.core.character',
              storyEntityId: fixture.ids.character,
              storyEntityVersionId: randomUUID(),
            },
          ],
        } as WorldStateSnapshot),
    },
  });
}

function count(database: Database.Database, table: string): number {
  return (database.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number })
    .count;
}
