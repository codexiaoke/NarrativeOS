import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  createNarrativeAnalyzePlotPlanRequest,
  createNarrativeCreatePropositionRequest,
  createNarrativeCreateStoryEntityRequest,
  createNarrativeGetPlotPlanRequest,
  createNarrativeInitializeRequest,
  createNarrativePublishPlotPlanRequest,
  createNarrativeSetAudienceDisclosureStateRequest,
  createNarrativeSetCharacterEpistemicStateRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
  type PlotPlanDraft,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import {
  dropPlotContractSchema,
  dropScreenplayAgentSchema,
} from '../../test-support/legacy-project-schema';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.story_video',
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

describe('Narrative Plot Plan persistence', () => {
  it('publishes immutable Plot Plan versions without changing the locked Story Baseline', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-plot-'));
    cleanupPaths.push(workspaceRoot);
    let service = await createKernelService({ logger, workspaceRoot });
    const projectId = await createProject(service, '剧情契约项目');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '侦探必须公开自己的过往，才能揭开伪造信件的真相。',
        mode: 'original',
        projectId,
        title: '雾港信件',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization failed.');
    }
    const context = initialized.result.currentStoryBaseline;
    const canonScopeId = initialized.result.targetCanon.canonScopeId;
    const character = await createEntity(
      service,
      projectId,
      canonScopeId,
      context.storyBaselineId,
      '沈砚',
      'nos.core.character',
    );
    const location = await createEntity(
      service,
      projectId,
      canonScopeId,
      character.baselineId,
      '旧档案室',
      'nos.core.location',
    );
    const proposition = await service.handle(
      createNarrativeCreatePropositionRequest(randomUUID(), {
        canonicalExpression: '沈砚位于旧档案室',
        canonScopeId,
        claim: {
          object: { kind: 'entity', storyEntityId: location.entityId },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
          subject: { kind: 'entity', storyEntityId: character.entityId },
        },
        evidence: [{ kind: 'author_decision', note: '剧情命题。' }],
        expectedStoryBaselineId: location.baselineId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '建立剧情披露命题。',
      }),
    );
    if (
      proposition?.ok !== true ||
      proposition.operation !== 'narrative.createProposition' ||
      proposition.result.changedProposition === null
    ) {
      throw new Error(`Proposition creation failed: ${JSON.stringify(proposition)}`);
    }
    const propositionId = proposition.result.changedProposition.propositionId;
    const epistemic = await service.handle(
      createNarrativeSetCharacterEpistemicStateRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        cause: { kind: 'author_decision', note: '开场只产生怀疑。' },
        confidence: 0.5,
        evidence: [{ kind: 'author_decision', note: '角色认知前置。' }],
        expectedStoryBaselineId: proposition.result.baseline.storyBaselineId,
        holderCharacterId: character.entityId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '设置剧情计划的角色认知前置。',
        stance: 'suspects',
        supersedesEpistemicStateId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      }),
    );
    if (epistemic?.ok !== true || epistemic.operation !== 'narrative.setCharacterEpistemicState') {
      throw new Error('Epistemic setup failed.');
    }
    const disclosure = await service.handle(
      createNarrativeSetAudienceDisclosureStateRequest(randomUUID(), {
        audienceScope: 'general',
        branchId: context.mainBranchId,
        canonScopeId,
        disclosureState: 'hidden',
        discourseRange: { endOrdinal: null, startOrdinal: 0 },
        evidence: [{ kind: 'author_decision', note: '观众披露前置。' }],
        expectedStoryBaselineId: epistemic.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '设置剧情计划的披露前置。',
        source: { kind: 'author_decision', note: '悬疑结构。' },
        supersedesDisclosureStateId: null,
      }),
    );
    if (
      disclosure?.ok !== true ||
      disclosure.operation !== 'narrative.setAudienceDisclosureState'
    ) {
      throw new Error('Disclosure setup failed.');
    }
    const lockedStoryBaselineId = disclosure.result.baseline.storyBaselineId;
    const planIds = createPlanIds();
    const planV1 = makePlan(
      planIds,
      character.entityId,
      location.entityId,
      propositionId,
      'opened',
    );
    const publishKey = randomUUID();
    const publishV1Request = createNarrativePublishPlotPlanRequest(randomUUID(), {
      branchId: context.mainBranchId,
      canonScopeId,
      expectedCurrentPlotPlanVersionId: null,
      idempotencyKey: publishKey,
      plan: planV1,
      projectId,
      realityFrameId: context.mainRealityFrameId,
      reason: '发布第一版剧情契约。',
      storyBaselineId: lockedStoryBaselineId,
    });
    const publishedV1 = await service.handle(publishV1Request);
    if (publishedV1?.ok !== true || publishedV1.operation !== 'narrative.publishPlotPlanVersion') {
      throw new Error(`Plot Plan v1 failed: ${JSON.stringify(publishedV1)}`);
    }
    expect(await service.handle(publishV1Request)).toMatchObject({
      ok: true,
      result: publishedV1.result,
    });
    expect(publishedV1.result).toMatchObject({
      contentHash: expect.stringMatching(/^[a-f0-9]{64}$/u),
      plotChangeSet: { fromPlotPlanVersionId: null },
      storyBaseline: { storyBaselineId: lockedStoryBaselineId },
      version: 1,
    });

    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        database
          .prepare(
            `SELECT current_story_baseline_id AS storyBaselineId
            FROM narrative_projects WHERE project_id = ?`,
          )
          .get(projectId),
      ).toEqual({ storyBaselineId: lockedStoryBaselineId });
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM narrative_plot_commands) AS commands,
              (SELECT count(*) FROM narrative_plot_audit_log) AS audits,
              (SELECT count(*) FROM narrative_plot_outbox) AS outbox`,
          )
          .get(),
      ).toEqual({ audits: 1, commands: 1, outbox: 1 });
      expect(
        database
          .prepare(
            `SELECT heading, elements_json AS elementsJson
            FROM narrative_scene_treatments WHERE plot_plan_version_id = ?`,
          )
          .get(publishedV1.result.plotPlanVersionId),
      ).toMatchObject({
        elementsJson: expect.stringContaining('沈砚把信纸贴近台灯'),
        heading: '内景 · 旧档案室 · 雨夜',
      });
    } finally {
      database.close();
    }

    const current = await service.handle(
      createNarrativeGetPlotPlanRequest(randomUUID(), projectId),
    );
    expect(current).toMatchObject({
      ok: true,
      result: {
        currentVersion: {
          episodeContracts: [
            {
              episodeContractId: planIds.episode,
              episodeNumber: 1,
              sceneContractIds: [planIds.scene],
              seasonNumber: 1,
            },
          ],
          plotPlanVersionId: publishedV1.result.plotPlanVersionId,
          sceneTreatments: [
            {
              sceneTreatmentId: planIds.treatment,
              elements: [{ sceneTreatmentElementId: planIds.treatmentElement }],
            },
          ],
          version: 1,
        },
        state: 'ready',
      },
    });
    await expectAnalysis(service, projectId, publishedV1.result.plotPlanVersionId, 0, 'pending');
    await expectAnalysis(service, projectId, publishedV1.result.plotPlanVersionId, 60, 'due');
    const overdue = await expectAnalysis(
      service,
      projectId,
      publishedV1.result.plotPlanVersionId,
      100,
      'overdue',
    );
    expect(overdue.result.diagnostics).toMatchObject([{ code: 'PLOT_OBLIGATION_OVERDUE' }]);

    const planV2 = makePlan(
      planIds,
      character.entityId,
      location.entityId,
      propositionId,
      'advanced',
    );
    const publishedV2 = await service.handle(
      createNarrativePublishPlotPlanRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        expectedCurrentPlotPlanVersionId: publishedV1.result.plotPlanVersionId,
        idempotencyKey: randomUUID(),
        plan: planV2,
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '推进核心伏笔。',
        storyBaselineId: lockedStoryBaselineId,
      }),
    );
    if (publishedV2?.ok !== true || publishedV2.operation !== 'narrative.publishPlotPlanVersion') {
      throw new Error(`Plot Plan v2 failed: ${JSON.stringify(publishedV2)}`);
    }
    expect(publishedV2.result).toMatchObject({
      plotChangeSet: { fromPlotPlanVersionId: publishedV1.result.plotPlanVersionId },
      plotPlanId: publishedV1.result.plotPlanId,
      version: 2,
    });

    const stale = await service.handle(
      createNarrativePublishPlotPlanRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        expectedCurrentPlotPlanVersionId: publishedV1.result.plotPlanVersionId,
        idempotencyKey: randomUUID(),
        plan: planV2,
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '过期发布测试。',
        storyBaselineId: lockedStoryBaselineId,
      }),
    );
    expect(stale).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const invalidCoordinates = await service.handle(
      createNarrativePublishPlotPlanRequest(randomUUID(), {
        branchId: randomUUID(),
        canonScopeId,
        expectedCurrentPlotPlanVersionId: publishedV2.result.plotPlanVersionId,
        idempotencyKey: randomUUID(),
        plan: planV2,
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '错误分支测试。',
        storyBaselineId: lockedStoryBaselineId,
      }),
    );
    expect(invalidCoordinates).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });

    const historical = await service.handle(
      createNarrativeGetPlotPlanRequest(
        randomUUID(),
        projectId,
        publishedV1.result.plotPlanVersionId,
      ),
    );
    expect(historical).toMatchObject({
      ok: true,
      result: {
        currentVersion: {
          dramaticObligations: [{ lifecycleState: 'opened' }],
          version: 1,
        },
      },
    });

    await service.close();
    service = await createKernelService({ logger, workspaceRoot });
    const afterRestart = await service.handle(
      createNarrativeGetPlotPlanRequest(randomUUID(), projectId),
    );
    expect(afterRestart).toMatchObject({
      ok: true,
      result: {
        currentVersion: {
          dramaticObligations: [{ lifecycleState: 'advanced' }],
          plotPlanVersionId: publishedV2.result.plotPlanVersionId,
          version: 2,
        },
      },
    });
    await service.close();
  });

  it('migrates a cognition project with an external backup and no implicit Plot Plan', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-plot-migrate-'));
    cleanupPaths.push(workspaceRoot);
    let service = await createKernelService({ logger, workspaceRoot });
    const projectId = await createProject(service, '十版剧情迁移');
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '升级剧情契约时不伪造作者计划。',
        mode: 'original',
        projectId,
        title: '剧情迁移',
      }),
    );
    await service.close();
    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropScreenplayAgentSchema(database);
      dropPlotContractSchema(database);
    } finally {
      database.close();
    }
    service = await createKernelService({ logger, workspaceRoot });
    expect(
      await service.handle(createNarrativeGetPlotPlanRequest(randomUUID(), projectId)),
    ).toMatchObject({
      ok: true,
      result: { currentVersion: null, state: 'not_initialized' },
    });
    await service.close();
    const manifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0011_project_plot_contracts',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(manifest).toMatchObject({
      beforeMigrationId: '0011_project_plot_contracts',
      sourceDatabaseMigrations: [
        '0001_project_metadata',
        '0002_project_setting_snapshots',
        '0003_project_setting_snapshot_ownership',
        '0004_project_artifact_store',
        '0005_project_format_neutral_narrative',
        '0006_project_creative_classification',
        '0007_project_delivery_classification',
        '0008_project_narrative_ontology_release',
        '0009_project_temporal_narrative_graph',
        '0010_project_epistemic_disclosure',
      ],
    });
  });
});

interface PlanIds {
  readonly arc: string;
  readonly beat: string;
  readonly climax: string;
  readonly obligation: string;
  readonly episode: string;
  readonly scene: string;
  readonly treatment: string;
  readonly treatmentElement: string;
  readonly thread: string;
}

function createPlanIds(): PlanIds {
  return {
    arc: randomUUID(),
    beat: randomUUID(),
    climax: randomUUID(),
    obligation: randomUUID(),
    episode: randomUUID(),
    scene: randomUUID(),
    treatment: randomUUID(),
    treatmentElement: randomUUID(),
    thread: randomUUID(),
  };
}

function makePlan(
  ids: PlanIds,
  characterId: string,
  locationId: string,
  propositionId: string,
  lifecycleState: 'advanced' | 'opened',
): PlotPlanDraft {
  return {
    arcContracts: [
      {
        arcContractId: ids.arc,
        cost: '失去同伴信任。',
        criticalChoice: '公开自己的错误判断。',
        desire: '独自破案。',
        endState: '愿意共同承担真相。',
        forbiddenStoryEventIds: [],
        need: '学会信任。',
        obstacle: '自我保护与错误线索。',
        obligationIds: [ids.obligation],
        requiredStoryEventIds: [],
        startState: '拒绝依赖同伴。',
        subject: { characterId, kind: 'character' },
        themeRelation: '真相需要共同承担。',
        turningPoints: ['发现信件时间被伪造。'],
      },
    ],
    beatContracts: [
      {
        action: '检查纸张与墨水。',
        beatContractId: ids.beat,
        goal: '验证信件时间。',
        informationChange: '确认寄信时间异常。',
        nextBeatContractId: null,
        order: 0,
        previousBeatContractId: null,
        reaction: '开始怀疑证人。',
        referencedStoryEventIds: [],
        sceneContractId: ids.scene,
        stateDeltaRequirements: [],
      },
    ],
    climaxContract: {
      activeChoice: '公开自己曾经隐瞒的证据。',
      aftermath: '真相公开，主角开始修复信任。',
      allowedUnresolvedObligationIds: [],
      climaxContractId: ids.climax,
      cost: '失去职业声誉。',
      failureRisk: '真凶继续伤害他人。',
      finalCharacterState: '接受诚实的长期代价。',
      irreversibleStateDeltaRequirements: [
        {
          fromState: 'advanced',
          kind: 'obligation_transition_required',
          obligationId: ids.obligation,
          toState: 'fulfilled',
        },
      ],
      mustResolveObligationIds: [ids.obligation],
      opposingForce: '真凶与主角对名誉受损的恐惧。',
      predecessorStoryEventIds: [],
      primaryPlotThreadId: ids.thread,
      protagonistCharacterId: characterId,
      requiredSetupObligationIds: [ids.obligation],
      themeQuestion: '真相是否值得个人声誉的代价？',
    },
    dramaticObligations: [
      {
        actualPayoffSceneContractId: null,
        authorReason: null,
        dramaticObligationId: ids.obligation,
        expectedPayoff: '伪造时间成为高潮指认关键。',
        importance: 5,
        kind: 'foreshadow',
        lifecycleState,
        payoffDiscourseRange: { endOrdinal: 100, startOrdinal: 50 },
        plotThreadId: ids.thread,
        setupSceneContractId: ids.scene,
        title: '信件时间异常',
      },
    ],
    episodeContracts: [
      {
        endingHook: '信件指向封闭仓库。',
        episodeContractId: ids.episode,
        episodeNumber: 1,
        logline: '主角验证旧信件并发现时间异常。',
        openingHook: '一封日期不可能成立的旧信出现。',
        sceneContractIds: [ids.scene],
        seasonNumber: 1,
        targetDurationSeconds: 90,
        title: '旧信',
      },
    ],
    plotThreads: [
      {
        arcContractIds: [ids.arc],
        conflict: '保护名誉与公开真相的冲突。',
        endSceneContractId: ids.scene,
        endingRequirement: '真相公开且主角承担代价。',
        goal: '揭开失踪案真相。',
        kind: 'primary',
        participantCharacterIds: [characterId],
        phase: lifecycleState === 'opened' ? 'setup' : 'rising',
        plotThreadId: ids.thread,
        startSceneContractId: ids.scene,
        title: '雾港失踪案',
      },
    ],
    sceneContracts: [
      {
        advancesObligationIds: [ids.obligation],
        closesObligationIds: [],
        disclosureContract: {
          allowedReveals: [
            {
              mode: 'discovery',
              propositionId,
              targetAfterState: 'hinted',
              targetBeforeState: 'hidden',
            },
          ],
          mustNotRevealPropositionIds: [],
        },
        discourseRange: { endOrdinal: 20, startOrdinal: 10 },
        exitState: '主角获得新的怀疑方向。',
        forbiddenStoryEventIds: [],
        goal: '验证旧信件。',
        hook: '纸张来自封闭仓库。',
        locationStoryEntityId: locationId,
        nextPreconditions: ['前往仓库。'],
        obstacle: '信件表面无明显破绽。',
        plotThreadIds: [ids.thread],
        povCharacterId: characterId,
        preconditions: ['主角持有旧信件。'],
        presentCharacterIds: [characterId],
        productionNotes: '',
        realizationConstraints: ['保持单一 POV。'],
        requiredActions: ['检查纸张与墨水。'],
        requiredChoices: [],
        requiredStoryEventIds: [],
        sceneContractId: ids.scene,
        stateDeltaRequirements: [
          {
            fromStance: 'suspects',
            holderCharacterId: characterId,
            kind: 'epistemic_transition_required',
            propositionId,
            toStance: 'knows',
          },
        ],
        title: '检查旧信件',
        turn: '寄信时间被证伪。',
        worldRange: { endOrdinal: 20, startOrdinal: 10 },
      },
    ],
    sceneTreatments: [
      {
        atmosphere: '潮湿的旧档案室里，雨声压住走廊脚步。',
        dramaticAction: '沈砚独自核验信件，并从纸张来源发现调查方向被人刻意引偏。',
        elements: [
          {
            kind: 'action',
            referencedStoryEventIds: [],
            sceneTreatmentElementId: ids.treatmentElement,
            text: '沈砚把信纸贴近台灯，盐粒沿着旧折痕落到桌面。',
          },
        ],
        exitHook: '门外脚步停下，档案室的门把手缓慢转动。',
        heading: '内景 · 旧档案室 · 雨夜',
        participants: [
          {
            characterId,
            exitChange: '从怀疑信件转为警觉有人正在监视调查。',
            hiddenGoal: '证明自己的旧判断没有害死同伴。',
            tactic: '用纸张和盐蚀痕迹交叉验证寄信时间。',
            visibleGoal: '确认旧信件的真实寄出时间。',
          },
        ],
        sceneContractId: ids.scene,
        sceneTreatmentId: ids.treatment,
        turn: '信件并非在标注日期寄出，证据链被人为改写。',
      },
    ],
    themeStatement: '公开真相意味着主动承担代价。',
  };
}

async function createProject(service: KernelService, name: string): Promise<string> {
  const response = await service.handle(
    createProjectCreateRequest(randomUUID(), {
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name,
    }),
  );
  if (response?.ok !== true || response.operation !== 'project.create') {
    throw new Error('Project creation failed.');
  }
  return response.result.projectId;
}

async function createEntity(
  service: KernelService,
  projectId: string,
  canonScopeId: string,
  expectedStoryBaselineId: string,
  displayName: string,
  entityTypeId: 'nos.core.character' | 'nos.core.location',
): Promise<{ readonly baselineId: string; readonly entityId: string }> {
  const response = await service.handle(
    createNarrativeCreateStoryEntityRequest(randomUUID(), {
      aliases: [],
      canonScopeId,
      description: `${displayName}。`,
      displayName,
      entityTypeId,
      expectedStoryBaselineId,
      idempotencyKey: randomUUID(),
      projectId,
      reason: `创建${displayName}。`,
    }),
  );
  if (
    response?.ok !== true ||
    response.operation !== 'narrative.createStoryEntity' ||
    response.result.changedEntity === null
  ) {
    throw new Error('Entity creation failed.');
  }
  return {
    baselineId: response.result.baseline.storyBaselineId,
    entityId: response.result.changedEntity.storyEntityId,
  };
}

async function expectAnalysis(
  service: KernelService,
  projectId: string,
  plotPlanVersionId: string,
  discourseOrdinal: number,
  expectedStatus: 'due' | 'overdue' | 'pending',
) {
  const response = await service.handle(
    createNarrativeAnalyzePlotPlanRequest(randomUUID(), {
      discourseOrdinal,
      plotPlanVersionId,
      projectId,
    }),
  );
  if (response?.ok !== true || response.operation !== 'narrative.analyzePlotPlanAt') {
    throw new Error(`Plot analysis failed: ${JSON.stringify(response)}`);
  }
  expect(response.result.obligations).toMatchObject([{ dueStatus: expectedStatus }]);
  return response;
}

function projectDatabasePath(workspaceRoot: string, projectId: string): string {
  return path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite');
}
