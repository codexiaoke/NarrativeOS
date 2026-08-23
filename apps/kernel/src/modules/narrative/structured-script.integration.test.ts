import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  createNarrativeAnalyzeStructuredScriptRequest,
  createNarrativeCreatePropositionRequest,
  createNarrativeCreateStoryEntityRequest,
  createNarrativeGetStructuredScriptRequest,
  createNarrativeInitializeRequest,
  createNarrativePublishPlotPlanRequest,
  createNarrativeSaveStructuredScriptRequest,
  createNarrativeSetAudienceDisclosureStateRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
  type PlotPlanDraft,
  type StructuredScriptDraft,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import { dropStructuredScriptSchema } from '../../test-support/legacy-project-schema';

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

describe('Structured Script persistence', () => {
  it('saves immutable Script versions locked to Plot Contracts without changing Story Truth', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-script-'));
    cleanupPaths.push(workspaceRoot);
    let service = await createKernelService({ logger, workspaceRoot });
    const projectId = await createProject(service, '结构化剧本项目');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '侦探在旧档案室发现时间线索。',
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
        evidence: [{ kind: 'author_decision', note: '剧本披露命题。' }],
        expectedStoryBaselineId: location.baselineId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '建立剧本披露命题。',
      }),
    );
    if (
      proposition?.ok !== true ||
      proposition.operation !== 'narrative.createProposition' ||
      proposition.result.changedProposition === null
    ) {
      throw new Error('Proposition creation failed.');
    }
    const propositionId = proposition.result.changedProposition.propositionId;
    const disclosure = await service.handle(
      createNarrativeSetAudienceDisclosureStateRequest(randomUUID(), {
        audienceScope: 'general',
        branchId: context.mainBranchId,
        canonScopeId,
        disclosureState: 'hidden',
        discourseRange: { endOrdinal: null, startOrdinal: 0 },
        evidence: [{ kind: 'author_decision', note: '开场对观众隐藏。' }],
        expectedStoryBaselineId: proposition.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '设置剧本披露前置。',
        source: { kind: 'author_decision', note: '悬疑设计。' },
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
    const plotIds = createPlotIds();
    const publishedPlot = await service.handle(
      createNarrativePublishPlotPlanRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        expectedCurrentPlotPlanVersionId: null,
        idempotencyKey: randomUUID(),
        plan: makePlot(plotIds, character.entityId, location.entityId, propositionId),
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '发布剧本上游契约。',
        storyBaselineId: lockedStoryBaselineId,
      }),
    );
    if (
      publishedPlot?.ok !== true ||
      publishedPlot.operation !== 'narrative.publishPlotPlanVersion'
    ) {
      throw new Error(`Plot publication failed: ${JSON.stringify(publishedPlot)}`);
    }

    const scriptIds = createScriptIds();
    const initialScript = makeScript(
      scriptIds,
      plotIds,
      character.entityId,
      propositionId,
      '时间不对。',
    );
    const scriptV1: StructuredScriptDraft = { ...initialScript, dialogueLines: [] };
    const saveKey = randomUUID();
    const saveV1Request = createNarrativeSaveStructuredScriptRequest(randomUUID(), {
      branchId: context.mainBranchId,
      canonScopeId,
      expectedCurrentStructuredScriptVersionId: null,
      idempotencyKey: saveKey,
      narrativeRealizationId: null,
      plotPlanVersionId: publishedPlot.result.plotPlanVersionId,
      projectId,
      realityFrameId: context.mainRealityFrameId,
      reason: '保存第一版结构化剧本。',
      script: scriptV1,
      storyBaselineId: lockedStoryBaselineId,
    });
    const savedV1 = await service.handle(saveV1Request);
    if (savedV1?.ok !== true || savedV1.operation !== 'narrative.saveStructuredScriptVersion') {
      throw new Error(`Script v1 failed: ${JSON.stringify(savedV1)}`);
    }
    expect(await service.handle(saveV1Request)).toMatchObject({ ok: true, result: savedV1.result });
    expect(savedV1.result).toMatchObject({
      contentHash: expect.stringMatching(/^[a-f0-9]{64}$/u),
      reviewStatus: 'draft',
      scriptChangeSet: { fromStructuredScriptVersionId: null },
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
              (SELECT count(*) FROM narrative_script_commands) AS commands,
              (SELECT count(*) FROM narrative_script_audit_log) AS audits,
              (SELECT count(*) FROM narrative_script_outbox) AS outbox`,
          )
          .get(),
      ).toEqual({ audits: 1, commands: 1, outbox: 1 });
    } finally {
      database.close();
    }

    expect(
      await service.handle(
        createNarrativeGetStructuredScriptRequest(randomUUID(), {
          narrativeRealizationId: savedV1.result.narrativeRealizationId,
          projectId,
          structuredScriptVersionId: null,
        }),
      ),
    ).toMatchObject({
      ok: true,
      result: { items: [{ structuredScriptVersionId: savedV1.result.structuredScriptVersionId }] },
    });
    const analysis = await service.handle(
      createNarrativeAnalyzeStructuredScriptRequest(randomUUID(), {
        projectId,
        structuredScriptVersionId: savedV1.result.structuredScriptVersionId,
      }),
    );
    expect(analysis).toMatchObject({
      ok: true,
      result: { diagnostics: [{ code: 'SCRIPT_ALLOWED_REVEAL_UNIMPLEMENTED' }] },
    });

    const scriptV2 = makeScript(
      scriptIds,
      plotIds,
      character.entityId,
      propositionId,
      '信件的时间不对。',
    );
    const savedV2 = await service.handle(
      createNarrativeSaveStructuredScriptRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        expectedCurrentStructuredScriptVersionId: savedV1.result.structuredScriptVersionId,
        idempotencyKey: randomUUID(),
        narrativeRealizationId: savedV1.result.narrativeRealizationId,
        plotPlanVersionId: publishedPlot.result.plotPlanVersionId,
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '修订对白文本。',
        script: scriptV2,
        storyBaselineId: lockedStoryBaselineId,
      }),
    );
    if (savedV2?.ok !== true || savedV2.operation !== 'narrative.saveStructuredScriptVersion') {
      throw new Error(`Script v2 failed: ${JSON.stringify(savedV2)}`);
    }
    expect(savedV2.result).toMatchObject({
      narrativeRealizationId: savedV1.result.narrativeRealizationId,
      scriptChangeSet: {
        fromStructuredScriptVersionId: savedV1.result.structuredScriptVersionId,
      },
      version: 2,
    });

    const stale = await service.handle(
      createNarrativeSaveStructuredScriptRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        expectedCurrentStructuredScriptVersionId: savedV1.result.structuredScriptVersionId,
        idempotencyKey: randomUUID(),
        narrativeRealizationId: savedV1.result.narrativeRealizationId,
        plotPlanVersionId: publishedPlot.result.plotPlanVersionId,
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '过期剧本保存。',
        script: scriptV2,
        storyBaselineId: lockedStoryBaselineId,
      }),
    );
    expect(stale).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const invalidSpeakerScript: StructuredScriptDraft = {
      ...scriptV2,
      dialogueLines: [
        { ...requiredFirst(scriptV2.dialogueLines), speakerCharacterId: randomUUID() },
      ],
    };
    const invalidSpeaker = await service.handle(
      createNarrativeSaveStructuredScriptRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        expectedCurrentStructuredScriptVersionId: savedV2.result.structuredScriptVersionId,
        idempotencyKey: randomUUID(),
        narrativeRealizationId: savedV2.result.narrativeRealizationId,
        plotPlanVersionId: publishedPlot.result.plotPlanVersionId,
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '错误说话者测试。',
        script: invalidSpeakerScript,
        storyBaselineId: lockedStoryBaselineId,
      }),
    );
    expect(invalidSpeaker).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });

    const registeredRealizationId = randomUUID();
    const registrationDatabase = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      registrationDatabase
        .prepare(
          `INSERT INTO narrative_realizations (
            narrative_realization_id, narrative_project_id, canon_scope_id,
            realization_type, title, created_at
          ) SELECT ?, narrative_project_id, ?, 'screenplay', ?, ?
          FROM narrative_projects WHERE project_id = ?`,
        )
        .run(
          registeredRealizationId,
          canonScopeId,
          '已登记剧本载体',
          '2026-08-23T10:30:00.000Z',
          projectId,
        );
    } finally {
      registrationDatabase.close();
    }
    const attachedScript = await service.handle(
      createNarrativeSaveStructuredScriptRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        expectedCurrentStructuredScriptVersionId: null,
        idempotencyKey: randomUUID(),
        narrativeRealizationId: registeredRealizationId,
        plotPlanVersionId: publishedPlot.result.plotPlanVersionId,
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '为已登记 screenplay 附加结构化剧本。',
        script: makeScript(
          createScriptIds(),
          plotIds,
          character.entityId,
          propositionId,
          '证据已经确认。',
        ),
        storyBaselineId: lockedStoryBaselineId,
      }),
    );
    expect(attachedScript).toMatchObject({
      ok: true,
      result: { narrativeRealizationId: registeredRealizationId, version: 1 },
    });

    const historical = await service.handle(
      createNarrativeGetStructuredScriptRequest(randomUUID(), {
        narrativeRealizationId: null,
        projectId,
        structuredScriptVersionId: savedV1.result.structuredScriptVersionId,
      }),
    );
    expect(historical).toMatchObject({
      ok: true,
      result: { items: [{ dialogueLines: [], version: 1 }] },
    });

    await service.close();
    service = await createKernelService({ logger, workspaceRoot });
    expect(
      await service.handle(
        createNarrativeGetStructuredScriptRequest(randomUUID(), {
          narrativeRealizationId: savedV2.result.narrativeRealizationId,
          projectId,
          structuredScriptVersionId: null,
        }),
      ),
    ).toMatchObject({
      ok: true,
      result: { items: [{ dialogueLines: [{ text: '信件的时间不对。' }], version: 2 }] },
    });
    await service.close();
  });

  it('migrates a Plot Contract project with an external backup and no implicit script', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-script-migrate-'));
    cleanupPaths.push(workspaceRoot);
    let service = await createKernelService({ logger, workspaceRoot });
    const projectId = await createProject(service, '十一版剧本迁移');
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '升级时不伪造剧本。',
        mode: 'original',
        projectId,
        title: '剧本迁移',
      }),
    );
    await service.close();
    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropStructuredScriptSchema(database);
    } finally {
      database.close();
    }
    service = await createKernelService({ logger, workspaceRoot });
    expect(
      await service.handle(
        createNarrativeGetStructuredScriptRequest(randomUUID(), {
          narrativeRealizationId: null,
          projectId,
          structuredScriptVersionId: null,
        }),
      ),
    ).toMatchObject({ ok: true, result: { items: [], state: 'empty' } });
    await service.close();
    const manifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0012_project_structured_script',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as { readonly beforeMigrationId: string; readonly sourceDatabaseMigrations: string[] };
    expect(manifest).toMatchObject({
      beforeMigrationId: '0012_project_structured_script',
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
        '0011_project_plot_contracts',
      ],
    });
  });
});

interface PlotIds {
  readonly arc: string;
  readonly beat: string;
  readonly climax: string;
  readonly obligation: string;
  readonly scene: string;
  readonly thread: string;
}

interface ScriptIds {
  readonly action: string;
  readonly beat: string;
  readonly dialogue: string;
  readonly scene: string;
}

function createPlotIds(): PlotIds {
  return {
    arc: randomUUID(),
    beat: randomUUID(),
    climax: randomUUID(),
    obligation: randomUUID(),
    scene: randomUUID(),
    thread: randomUUID(),
  };
}

function createScriptIds(): ScriptIds {
  return { action: randomUUID(), beat: randomUUID(), dialogue: randomUUID(), scene: randomUUID() };
}

function makePlot(
  ids: PlotIds,
  characterId: string,
  locationId: string,
  propositionId: string,
): PlotPlanDraft {
  return {
    arcContracts: [
      {
        arcContractId: ids.arc,
        cost: '失去同伴信任。',
        criticalChoice: '公开错误判断。',
        desire: '独自破案。',
        endState: '愿意共同承担真相。',
        forbiddenStoryEventIds: [],
        need: '学会信任。',
        obstacle: '自我保护。',
        obligationIds: [ids.obligation],
        requiredStoryEventIds: [],
        startState: '拒绝依赖同伴。',
        subject: { characterId, kind: 'character' },
        themeRelation: '真相需要共同承担。',
        turningPoints: ['发现时间异常。'],
      },
    ],
    beatContracts: [
      {
        action: '检查纸张。',
        beatContractId: ids.beat,
        goal: '验证时间。',
        informationChange: '确认时间异常。',
        nextBeatContractId: null,
        order: 0,
        previousBeatContractId: null,
        reaction: '开始怀疑。',
        referencedStoryEventIds: [],
        sceneContractId: ids.scene,
        stateDeltaRequirements: [],
      },
    ],
    climaxContract: {
      activeChoice: '公开隐瞒的证据。',
      aftermath: '真相公开。',
      allowedUnresolvedObligationIds: [],
      climaxContractId: ids.climax,
      cost: '失去职业声誉。',
      failureRisk: '真凶继续伤害他人。',
      finalCharacterState: '接受诚实的代价。',
      irreversibleStateDeltaRequirements: [
        {
          fromState: 'advanced',
          kind: 'obligation_transition_required',
          obligationId: ids.obligation,
          toState: 'fulfilled',
        },
      ],
      mustResolveObligationIds: [ids.obligation],
      opposingForce: '真凶与恐惧。',
      predecessorStoryEventIds: [],
      primaryPlotThreadId: ids.thread,
      protagonistCharacterId: characterId,
      requiredSetupObligationIds: [ids.obligation],
      themeQuestion: '真相是否值得代价？',
    },
    dramaticObligations: [
      {
        actualPayoffSceneContractId: null,
        authorReason: null,
        dramaticObligationId: ids.obligation,
        expectedPayoff: '时间异常成为关键。',
        importance: 5,
        kind: 'foreshadow',
        lifecycleState: 'opened',
        payoffDiscourseRange: { endOrdinal: 100, startOrdinal: 50 },
        plotThreadId: ids.thread,
        setupSceneContractId: ids.scene,
        title: '时间异常',
      },
    ],
    plotThreads: [
      {
        arcContractIds: [ids.arc],
        conflict: '名誉与真相冲突。',
        endSceneContractId: ids.scene,
        endingRequirement: '真相公开且承担代价。',
        goal: '揭开真相。',
        kind: 'primary',
        participantCharacterIds: [characterId],
        phase: 'setup',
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
              mode: 'dialogue',
              propositionId,
              targetAfterState: 'hinted',
              targetBeforeState: 'hidden',
            },
          ],
          mustNotRevealPropositionIds: [],
        },
        discourseRange: { endOrdinal: 20, startOrdinal: 0 },
        exitState: '主角获得怀疑方向。',
        forbiddenStoryEventIds: [],
        goal: '验证旧信件。',
        hook: '纸张来自封闭仓库。',
        locationStoryEntityId: locationId,
        nextPreconditions: ['前往仓库。'],
        obstacle: '信件表面无破绽。',
        plotThreadIds: [ids.thread],
        povCharacterId: characterId,
        preconditions: ['主角持有信件。'],
        presentCharacterIds: [characterId],
        productionNotes: '',
        realizationConstraints: ['保持单一 POV。'],
        requiredActions: ['检查纸张。'],
        requiredChoices: [],
        requiredStoryEventIds: [],
        sceneContractId: ids.scene,
        stateDeltaRequirements: [],
        title: '检查旧信件',
        turn: '时间被证伪。',
        worldRange: { endOrdinal: 20, startOrdinal: 0 },
      },
    ],
    themeStatement: '公开真相意味着承担代价。',
  };
}

function makeScript(
  ids: ScriptIds,
  plotIds: PlotIds,
  characterId: string,
  propositionId: string,
  dialogueText: string,
): StructuredScriptDraft {
  return {
    actionBlocks: [
      {
        order: 0,
        referencedStoryEventIds: [],
        scriptActionBlockId: ids.action,
        scriptBeatId: ids.beat,
        text: '沈砚将信纸举到灯下。',
      },
    ],
    dialogueLines: [
      {
        communicatedPropositionIds: [propositionId],
        deliveryIntent: '压低声音。',
        dialogueLineId: ids.dialogue,
        emotionalIntent: '怀疑。',
        isVoiceOver: false,
        language: 'zh-CN',
        order: 1,
        referencedStoryEventIds: [],
        scriptBeatId: ids.beat,
        speakerCharacterId: characterId,
        targetDurationMilliseconds: 1_500,
        text: dialogueText,
      },
    ],
    language: 'zh-CN',
    scenes: [
      {
        entryText: '夜色压低。',
        exitText: '沈砚带走信件。',
        heading: '内景 旧档案室 夜',
        order: 0,
        productionNotes: '',
        sceneContractId: plotIds.scene,
        scriptSceneId: ids.scene,
        summary: '沈砚发现信件时间异常。',
      },
    ],
    scriptBeats: [
      {
        beatContractId: plotIds.beat,
        order: 0,
        realizationSummary: '检查信件并产生怀疑。',
        scriptBeatId: ids.beat,
        scriptSceneId: ids.scene,
      },
    ],
    title: '雾港信件',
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

function requiredFirst<T>(items: readonly T[]): T {
  const item = items[0];
  if (item === undefined) throw new Error('Test fixture is empty.');
  return item;
}

function projectDatabasePath(workspaceRoot: string, projectId: string): string {
  return path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite');
}
