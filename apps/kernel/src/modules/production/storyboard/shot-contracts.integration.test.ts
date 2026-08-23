import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type {
  DeliveryBriefRelease,
  DeliveryClassificationSelection,
  DirectingWorkspace,
  ShotPlanDraft,
  VisualBibleWorkspace,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createDirectingKnowledgeLibraryService } from '../../library';
import { createWorkspaceProjectService } from '../../workspace-project';
import { dropShotContractsSchema } from '../../../test-support/legacy-project-schema';
import { ShotContractsService } from './application/shot-contracts-service';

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

describe('Production Shot contracts', () => {
  it('persists create, reorder, split and merge as immutable traced versions', async () => {
    const fixture = await createFixture();
    const service = createService(fixture);
    const planIntent = {
      draft: createDraft(fixture, fixture.ids.shotA),
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立主镜头合同。',
    };
    const [planA, replay] = await Promise.all([
      service.createPlan(planIntent),
      service.createPlan(planIntent),
    ]);
    expect(replay).toEqual(planA);
    await expect(
      service.createPlan({
        ...planIntent,
        draft: { ...planIntent.draft, purpose: '复用幂等键的另一意图。' },
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const planB = await service.createPlan({
      draft: createDraft(fixture, fixture.ids.shotB),
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立反应镜头合同。',
    });
    const sequence = await service.createSequence({
      draft: {
        expectedCurrentVersionId: null,
        items: [planA, planB].map((plan) => ({
          existingSequenceItemId: null,
          shotPlanVersionId: plan.shotPlanVersionId,
          targetDurationFrames: plan.timing.targetDurationFrames,
          transitionIn: 'cut' as const,
          transitionOut: 'cut' as const,
        })),
        scriptSceneRef: { scriptSceneId: fixture.ids.scene, version: 1 },
        shotSequenceId: fixture.ids.sequence,
      },
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '建立场景镜头序列。',
    });
    expect(sequence.items.map((item) => item.productionCode)).toEqual(['SH001', 'SH002']);

    const reordered = await service.reorder({
      expectedCurrentVersionId: sequence.shotSequenceVersionId,
      idempotencyKey: randomUUID(),
      orderedSequenceItemIds: [...sequence.items].reverse().map((item) => item.sequenceItemId),
      projectId: fixture.projectId,
      reason: '将反应镜头提前。',
      shotSequenceId: sequence.shotSequenceId,
    });
    expect(reordered).toMatchObject({
      parentVersionId: sequence.shotSequenceVersionId,
      version: 2,
    });
    expect(reordered.items.map((item) => item.shotPlanVersionId)).toEqual([
      planB.shotPlanVersionId,
      planA.shotPlanVersionId,
    ]);

    const sourceItem = reordered.items.find(
      (item) => item.shotPlanVersionId === planA.shotPlanVersionId,
    );
    if (sourceItem === undefined) throw new Error('Split source fixture is missing.');
    const childA = createDraft(fixture, fixture.ids.splitA, reordered.shotSequenceVersionId);
    const childB = createDraft(fixture, fixture.ids.splitB, reordered.shotSequenceVersionId);
    const split = await service.split({
      childDrafts: [
        { ...childA, purpose: '保护拿起证据的动作。' },
        { ...childB, purpose: '保护确认真相后的反应。' },
      ],
      expectedCurrentSequenceVersionId: reordered.shotSequenceVersionId,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '拆分动作与反应。',
      sourceSequenceItemId: sourceItem.sequenceItemId,
    });
    expect(split.createdPlans).toHaveLength(2);
    expect(split.createdPlans.map((plan) => plan.lineage)).toEqual([
      { kind: 'split', sourceShotIds: [planA.shotId] },
      { kind: 'split', sourceShotIds: [planA.shotId] },
    ]);
    expect(split.sequence).toMatchObject({
      parentVersionId: reordered.shotSequenceVersionId,
      version: 3,
    });

    const splitPlanIds = new Set(split.createdPlans.map((plan) => plan.shotPlanVersionId));
    const splitItems = split.sequence.items.filter((item) =>
      splitPlanIds.has(item.shotPlanVersionId),
    );
    expect(splitItems).toHaveLength(2);
    expect(splitItems.every((item) => !splitPlanIds.has(item.sequenceItemId))).toBe(true);
    const mergedDraft = createDraft(
      fixture,
      fixture.ids.merged,
      split.sequence.shotSequenceVersionId,
    );
    const merged = await service.merge({
      expectedCurrentSequenceVersionId: split.sequence.shotSequenceVersionId,
      idempotencyKey: randomUUID(),
      mergedDraft: { ...mergedDraft, purpose: '恢复动作与反应的完整表演镜头。' },
      projectId: fixture.projectId,
      reason: '合并为连续表演镜头。',
      sourceSequenceItemIds: [
        required(splitItems[0]).sequenceItemId,
        required(splitItems[1]).sequenceItemId,
      ],
    });
    expect(merged.createdPlans[0]?.lineage).toEqual({
      kind: 'merge',
      sourceShotIds: split.createdPlans.map((plan) => plan.shotId),
    });
    expect(merged.sequence).toMatchObject({
      parentVersionId: split.sequence.shotSequenceVersionId,
      version: 4,
    });

    const workspace = await service.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: fixture.ids.scene,
    });
    expect(workspace).toMatchObject({
      currentSequence: { shotSequenceVersionId: merged.sequence.shotSequenceVersionId },
      state: 'ready',
      upstream: fixture.shotUpstream,
    });
    expect(workspace.planVersions).toHaveLength(5);
    expect(workspace.sequenceVersions).toHaveLength(4);

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_shot_plan_versions')).toBe(5);
      expect(count(database, 'production_shot_sequence_versions')).toBe(4);
      expect(count(database, 'production_shot_commands')).toBe(6);
      expect(count(database, 'production_shot_audit_log')).toBe(9);
      expect(count(database, 'production_shot_outbox')).toBe(9);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await fixture.library.close();
    await fixture.projects.close();
  });

  it('rejects incomplete coverage, stale upstream and unknown continuity', async () => {
    const fixture = await createFixture();
    const service = createService(fixture);
    await expect(
      service.createPlan({
        draft: {
          ...createDraft(fixture, fixture.ids.shotA),
          anchors: {
            ...createDraft(fixture, fixture.ids.shotA).anchors,
            scriptActionBlockIds: [],
          },
        },
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
        reason: '验证 Coverage Unit 的 Action 义务不可省略。',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      service.createPlan({
        draft: {
          ...createDraft(fixture, fixture.ids.shotA),
          continuityIntents: [
            {
              dimension: 'action',
              entryState: null,
              exitState: null,
              note: '未决连续性不得进入生产。',
              transition: 'unknown',
            },
          ],
        },
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
        reason: '验证 unknown 阻断。',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      service.createPlan({
        draft: {
          ...createDraft(fixture, fixture.ids.shotA),
          upstream: { ...fixture.shotUpstream, coveragePlanVersionId: randomUUID() },
        },
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
        reason: '验证过期上游阻断。',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    await fixture.library.close();
    await fixture.projects.close();
  });

  it('backs up and migrates a v17 project before appending Shot storage', async () => {
    const fixture = await createFixture();
    await fixture.library.close();
    await fixture.projects.close();
    const database = new Database(fixture.databasePath);
    try {
      database.pragma('foreign_keys = OFF');
      dropShotContractsSchema(database);
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({
      logger,
      workspaceRoot: fixture.workspaceRoot,
    });
    await expect(restarted.openProject(fixture.projectId)).resolves.toMatchObject({
      projectId: fixture.projectId,
    });
    await restarted.close();

    const backupRoot = path.join(
      fixture.workspaceRoot,
      'backups',
      'migrations',
      'projects',
      fixture.projectId,
      'before-0018_project_shot_contracts',
    );
    const manifest = JSON.parse(
      await readFile(path.join(backupRoot, 'backup-manifest.json'), 'utf8'),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(manifest.beforeMigrationId).toBe('0018_project_shot_contracts');
    expect(manifest.sourceDatabaseMigrations.at(-1)).toBe('0017_project_directing_plans');
    const migrated = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(tableExists(migrated, 'production_shots')).toBe(true);
      expect(migrated.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migrated.close();
    }
  });
});

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-shot-contracts-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '镜头合同集成测试',
  });
  const library = createDirectingKnowledgeLibraryService({ logger, workspaceRoot });
  const conceptId = required(library.getCatalog().vocabularyRelease.concepts[0]).conceptId;
  const ids = {
    action: randomUUID(),
    analysisVersion: randomUUID(),
    beat: randomUUID(),
    bindingVersion: randomUUID(),
    character: randomUUID(),
    coverageUnit: randomUUID(),
    coverageVersion: randomUUID(),
    dialogue: randomUUID(),
    lookVersion: randomUUID(),
    merged: randomUUID(),
    profileVersion: randomUUID(),
    proposition: randomUUID(),
    scene: randomUUID(),
    sequence: randomUUID(),
    shotA: randomUUID(),
    shotB: randomUUID(),
    spatial: randomUUID(),
    splitA: randomUUID(),
    splitB: randomUUID(),
    stagingVersion: randomUUID(),
  };
  const upstream = {
    cinematicVocabularyReleaseId: randomUUID(),
    deliveryBriefReleaseId: randomUUID(),
    directingKnowledgeBindingVersionId: randomUUID(),
    directingRulePackReleaseId: randomUUID(),
    scriptReleaseId: randomUUID(),
    visualBibleReleaseId: randomUUID(),
  };
  const shotUpstream = {
    ...upstream,
    coveragePlanVersionId: ids.coverageVersion,
    directingProfileVersionId: ids.profileVersion,
    sceneDramaticAnalysisVersionId: ids.analysisVersion,
    stagingPlanVersionId: ids.stagingVersion,
  };
  const directingWorkspace = {
    currentProfile: { directingProfileVersionId: ids.profileVersion },
    projectId: project.projectId,
    scenes: [
      {
        coveragePlan: {
          coveragePlanVersionId: ids.coverageVersion,
          coverageUnits: [
            {
              coverageUnitId: ids.coverageUnit,
              coveredActionBlockIds: [ids.action],
              coveredDialogueLineIds: [ids.dialogue],
              coveredScriptBeatIds: [ids.beat],
              required: true,
            },
          ],
        },
        dramaticAnalysis: { sceneDramaticAnalysisVersionId: ids.analysisVersion },
        freshness: { freshness: 'fresh' },
        scene: {
          actionBlockIds: [ids.action],
          dialogueLineIds: [ids.dialogue],
          propositionIds: [ids.proposition],
          scriptBeatIds: [ids.beat],
          scriptSceneId: ids.scene,
          version: 1,
        },
        stagingPlan: {
          participants: [{ storyEntityId: ids.character }],
          spatialAnchors: [{ spatialAnchorId: ids.spatial }],
          stagingPlanVersionId: ids.stagingVersion,
        },
      },
    ],
    state: 'ready',
    upstream,
  } as DirectingWorkspace;
  const delivery = {
    deliveryBriefReleaseId: upstream.deliveryBriefReleaseId,
    deliveryClassification,
    deliverySpecification: {
      frameRate: { denominator: 1_001, numerator: 24_000 },
      heightPixels: 1_080,
      widthPixels: 1_920,
    },
    lifecycle: 'released',
  } as DeliveryBriefRelease;
  const visualWorkspace = {
    currentReleaseId: upstream.visualBibleReleaseId,
    releases: [
      {
        lifecycle: 'released',
        visualBibleReleaseId: upstream.visualBibleReleaseId,
        visualBibleVersionId: randomUUID(),
      },
    ],
    versions: [],
  } as unknown as VisualBibleWorkspace;
  const release = required(visualWorkspace.releases[0]);
  (visualWorkspace.versions as unknown as object[]).push({
    lookBindings: [
      {
        lookBindingVersionId: ids.bindingVersion,
        sceneRef: { scriptSceneId: ids.scene, version: 1 },
        storyEntityId: ids.character,
        visualLookVersionId: ids.lookVersion,
      },
    ],
    looks: [{ storyEntityId: ids.character, visualLookVersionId: ids.lookVersion }],
    visualBibleVersionId: release.visualBibleVersionId,
  });
  return {
    conceptId,
    databasePath: path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    ),
    delivery,
    directingWorkspace,
    ids,
    library,
    projectId: project.projectId,
    projects,
    shotUpstream,
    visualWorkspace,
    workspaceRoot,
  };
}

function createService(fixture: Awaited<ReturnType<typeof createFixture>>): ShotContractsService {
  return new ShotContractsService({
    clock: { now: () => new Date().toISOString() },
    deliveryBriefs: {
      get: () =>
        Promise.resolve({
          currentReleaseId: fixture.delivery.deliveryBriefReleaseId,
          items: [fixture.delivery],
        }),
    },
    directingKnowledge: { getCatalog: () => fixture.library.getCatalog() },
    directingPlans: { getWorkspace: () => Promise.resolve(fixture.directingWorkspace) },
    idGenerator: { generate: randomUUID },
    logger,
    projectScopes: fixture.projects,
    visualBibles: { get: () => Promise.resolve(fixture.visualWorkspace) },
  });
}

function createDraft(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  shotId: string,
  baseSequenceVersionId: string | null = null,
): ShotPlanDraft {
  return {
    alternativeCoverageBoundary: '必要时扩大景别，但不得改变信息和动作顺序。',
    anchors: {
      coverageUnitIds: [fixture.ids.coverageUnit],
      scriptActionBlockIds: [fixture.ids.action],
      scriptBeatIds: [fixture.ids.beat],
      scriptDialogueLineIds: [fixture.ids.dialogue],
    },
    attentionTargets: [{ targetId: fixture.ids.character, targetKind: 'story_entity' }],
    baseSequenceVersionId,
    camera: {
      angleConceptId: null,
      axisStrategy: 'preserve',
      cameraHeight: 'eye_level',
      compositionConceptIds: [fixture.conceptId],
      depthOfFieldIntent: '人物与证据保持可读。',
      focusTarget: { targetId: fixture.ids.character, targetKind: 'story_entity' },
      lensIntent: '保持自然空间关系。',
      movementConceptIds: [],
      scaleConceptId: fixture.conceptId,
      screenDirection: 'left_to_right',
    },
    capabilityRequirement: {
      cancellation: 'required',
      controlCapabilities: ['character_reference', 'layout'],
      heightPixels: 1_080,
      maximumReferenceCount: 4,
      privacy: 'local_only',
      targetMedia: 'video',
      widthPixels: 1_920,
    },
    continuityIntents: [
      {
        dimension: 'action',
        entryState: '人物拿起证据。',
        exitState: '人物确认真相。',
        note: '动作必须完整可剪。',
        transition: 'must_change',
      },
    ],
    directorRationale: '保护关键表演和信息转折。',
    emotionalTarget: '从怀疑转为确认。',
    editorial: {
      cutInMotivation: '触碰证据时切入。',
      cutOutMotivation: '确认并产生反应后切出。',
      rhythmRole: 'emphasis',
      transitionIn: 'cut',
      transitionOut: 'cut',
    },
    expectedCurrentVersionId: null,
    eyelines: [
      {
        fromStoryEntityId: fixture.ids.character,
        targetSpatialAnchorId: fixture.ids.spatial,
        targetStoryEntityId: null,
      },
    ],
    fallbackPolicy: {
      allowedDegradations: ['candidate_count', 'resolution'],
      neverChangeDimensions: ['story', 'look'],
      note: '身份、故事与动作不可降级。',
    },
    lockSet: {
      lockedDimensions: ['story', 'look'],
      lockedReferenceIds: [fixture.ids.lookVersion, fixture.ids.bindingVersion],
    },
    mustCommunicatePropositionIds: [fixture.ids.proposition],
    performanceActions: ['拿起', '停顿', '确认'],
    purpose: '让观众与角色同时确认关键证据。',
    reviewState: 'approved',
    scriptSceneRef: { scriptSceneId: fixture.ids.scene, version: 1 },
    shotId,
    sound: {
      ambienceIntent: '保留房间底噪。',
      audiblePerspective: 'subjective',
      dialogueLineIds: [fixture.ids.dialogue],
      postLapFrames: 0,
      preLapFrames: 0,
      silenceRequired: false,
      soundIntents: ['对白前降低环境声。'],
    },
    spatialAnchorIds: [fixture.ids.spatial],
    subjectBindings: [
      {
        lookBindingVersionId: fixture.ids.bindingVersion,
        role: 'primary',
        storyEntityId: fixture.ids.character,
        visualLookVersionId: fixture.ids.lookVersion,
      },
    ],
    timing: {
      frameRate: { denominator: 1_001, numerator: 24_000 },
      handleInFrames: 12,
      handleOutFrames: 12,
      maximumDurationFrames: 96,
      minimumDurationFrames: 48,
      targetDurationFrames: 72,
    },
    upstream: fixture.shotUpstream,
    variationPolicy: {
      allowedDimensions: ['composition', 'lighting'],
      candidateCount: 4,
      explorationDirections: ['探索构图和光线，但保持身份与动作。'],
      forbiddenDimensions: ['story', 'look'],
    },
  };
}

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Integration fixture is incomplete.');
  return value;
}

function count(database: Database.Database, table: string): number {
  return (database.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number })
    .count;
}

function tableExists(database: Database.Database, table: string): boolean {
  return (
    database.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table) !==
    undefined
  );
}
