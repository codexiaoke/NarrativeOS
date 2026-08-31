import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  createNarrativeAnalyzeStructuredScriptRequest,
  createNarrativeAssessScriptReleaseImpactRequest,
  createNarrativeCreatePropositionRequest,
  createNarrativeCreateStoryEntityRequest,
  createNarrativeGetStructuredScriptRequest,
  createNarrativeGetScriptReleasesRequest,
  createNarrativeGetDialogueFlowRequest,
  createNarrativeInitializeRequest,
  createNarrativePublishPlotPlanRequest,
  createNarrativePublishScriptReleaseRequest,
  createNarrativeRevokeScriptReleaseRequest,
  createNarrativeSaveStructuredScriptRequest,
  createNarrativeSetAudienceDisclosureStateRequest,
  createNarrativeSetClassificationRequest,
  createProjectGetDeliveryBriefsRequest,
  createProjectPublishDeliveryBriefRequest,
  createProjectRevokeDeliveryBriefRequest,
  createProjectCreateRequest,
  createCreativeClassificationGetSnapshotRequest,
  createProductionGetVisualClassificationRequest,
  createProductionSetVisualClassificationRequest,
  VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
  type DeliveryClassificationSelection,
  type PlotPlanDraft,
  type StructuredScriptDraft,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import {
  dropContinuousDialogueSchema,
  dropDeliveryScriptReleaseSchema,
  dropScreenplayAgentSchema,
  dropStructuredScriptSchema,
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

    const baseScriptV2 = makeScript(
      scriptIds,
      plotIds,
      character.entityId,
      propositionId,
      '信件的时间不对。',
    );
    const scriptV2: StructuredScriptDraft = {
      ...baseScriptV2,
      dialogueInteractions: [
        {
          anchorDialogueLineId: scriptIds.dialogue,
          dialogueInteractionId: scriptIds.interaction,
          entrantDialogueLineId: scriptIds.dialogueReply,
          interactionIntent: 'chorus',
          overlapIntent: { kind: 'qualitative', value: 'brief' },
          reason: '两人同时确认异常。',
          timingRelation: 'same_start',
        },
      ],
      dialogueLines: [
        ...baseScriptV2.dialogueLines,
        {
          communicatedPropositionIds: [],
          continuationOfDialogueLineId: null,
          deliveryIntent: '立即接上。',
          dialogueLineId: scriptIds.dialogueReply,
          emotionalIntent: '确认。',
          isVoiceOver: false,
          language: 'zh-CN',
          order: 2,
          referencedStoryEventIds: [],
          scriptBeatId: scriptIds.beat,
          speakerCharacterId: character.entityId,
          speechPresentationIntent: 'on_screen',
          targetDurationMilliseconds: 700,
          text: '确实。',
        },
      ],
      performanceBeats: [
        {
          actionBlockId: null,
          audibility: 'audible',
          characterIds: [character.entityId],
          durationIntent: { kind: 'milliseconds', maximum: 800, minimum: 300, preferred: 500 },
          kind: 'reaction',
          note: '主角意识到判断成立。',
          order: 3,
          scriptBeatId: scriptIds.beat,
          scriptPerformanceBeatId: scriptIds.performanceBeat,
        },
      ],
    };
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
      dialogueInteractions: [{ dialogueInteractionId: scriptIds.interaction }],
      dialogueLines: [
        { dialogueLineId: scriptIds.dialogue, speechPresentationIntent: 'unspecified' },
        { dialogueLineId: scriptIds.dialogueReply, speechPresentationIntent: 'on_screen' },
      ],
      narrativeRealizationId: savedV1.result.narrativeRealizationId,
      performanceBeats: [{ scriptPerformanceBeatId: scriptIds.performanceBeat }],
      scriptChangeSet: {
        fromStructuredScriptVersionId: savedV1.result.structuredScriptVersionId,
      },
      version: 2,
    });
    expect(
      await service.handle(
        createNarrativeAnalyzeStructuredScriptRequest(randomUUID(), {
          projectId,
          structuredScriptVersionId: savedV2.result.structuredScriptVersionId,
        }),
      ),
    ).toMatchObject({
      ok: true,
      result: {
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            code: 'SCRIPT_REACTION_WITHOUT_ACTION',
            ownerId: scriptIds.performanceBeat,
            severity: 'info',
          }),
        ]),
      },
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

    const classification = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), {
        canonScopeId,
        expectedCurrentVersionId: null,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '发布剧本前确认目标分类。',
        selection: {
          primaryGenreTermId: 'nos.narrative.genre.suspense',
          secondaryGenreTermIds: [],
          settingTermIds: ['nos.narrative.setting.urban'],
          storyEraTermId: 'nos.narrative.era.contemporary',
          toneTermIds: ['nos.narrative.tone.restrained'],
          worldModeTermId: 'nos.narrative.world.real_world',
        },
        vocabularyReleaseId: 'nos.core.creative:v1',
      }),
    );
    expect(classification).toMatchObject({ ok: true, result: { version: 1 } });

    const deliveryBriefIdempotencyKey = randomUUID();
    const deliveryBriefV1Payload = {
      budget: {
        cloudExecutionRequiresApproval: true,
        currency: 'CNY',
        maximumCostMinorUnits: 100_000,
      },
      changeSummary: '建立首个交付锁版。',
      compatibilityDeclaration: '首版无兼容前身。',
      deliverySpecification: {
        audioCodec: 'aac',
        audioSampleRateHz: 48_000,
        channelLayout: 'stereo',
        colorSpace: 'rec709',
        container: 'mp4',
        frameRate: { denominator: 1_001, numerator: 24_000 },
        heightPixels: 1_080,
        videoCodec: 'h264',
        widthPixels: 1_920,
      },
      expectedCurrentDeliveryBriefReleaseId: null,
      idempotencyKey: deliveryBriefIdempotencyKey,
      projectId,
    } as const;
    const [deliveryBriefV1, deliveryBriefReplay] = await Promise.all([
      service.handle(
        createProjectPublishDeliveryBriefRequest(randomUUID(), deliveryBriefV1Payload),
      ),
      service.handle(
        createProjectPublishDeliveryBriefRequest(randomUUID(), deliveryBriefV1Payload),
      ),
    ]);
    if (
      deliveryBriefV1?.ok !== true ||
      deliveryBriefV1.operation !== 'project.publishDeliveryBriefRelease'
    ) {
      throw new Error(`Delivery Brief failed: ${JSON.stringify(deliveryBriefV1)}`);
    }
    expect(deliveryBriefV1.result).toMatchObject({
      lifecycle: 'released',
      manifestHash: expect.stringMatching(/^[a-f0-9]{64}$/u),
      releaseSequence: 1,
    });
    expect(deliveryBriefReplay).toMatchObject({
      ok: true,
      result: { deliveryBriefReleaseId: deliveryBriefV1.result.deliveryBriefReleaseId },
    });
    expect(
      await service.handle(
        createProjectPublishDeliveryBriefRequest(randomUUID(), {
          ...deliveryBriefV1Payload,
          budget: { ...deliveryBriefV1Payload.budget, maximumCostMinorUnits: 99_999 },
        }),
      ),
    ).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const scriptReleaseIdempotencyKey = randomUUID();
    const scriptReleasePayload = {
      changeSummary: '发布完整结构化剧本。',
      compatibilityDeclaration: '首版无兼容前身。',
      deliveryBriefReleaseId: deliveryBriefV1.result.deliveryBriefReleaseId,
      expectedCurrentScriptReleaseId: null,
      idempotencyKey: scriptReleaseIdempotencyKey,
      projectId,
      reason: '交接视觉开发。',
      structuredScriptVersionId: savedV2.result.structuredScriptVersionId,
    } as const;
    const [scriptRelease, scriptReleaseReplay] = await Promise.all([
      service.handle(
        createNarrativePublishScriptReleaseRequest(randomUUID(), scriptReleasePayload),
      ),
      service.handle(
        createNarrativePublishScriptReleaseRequest(randomUUID(), scriptReleasePayload),
      ),
    ]);
    if (
      scriptRelease?.ok !== true ||
      scriptRelease.operation !== 'narrative.publishScriptRelease'
    ) {
      throw new Error(`Script Release failed: ${JSON.stringify(scriptRelease)}`);
    }
    expect(scriptRelease.result).toMatchObject({
      deliveryBriefReleaseId: deliveryBriefV1.result.deliveryBriefReleaseId,
      dependencies: expect.arrayContaining([
        expect.objectContaining({
          upstreamVersionRef: {
            id: savedV2.result.structuredScriptVersionId,
            kind: 'structured_script',
            version: 2,
          },
        }),
      ]),
      lifecycle: 'released',
      releaseSequence: 1,
      schemaVersion: 2,
      dialogueFlowLock: {
        contentHash: expect.stringMatching(/^[a-f0-9]{64}$/u),
        memberVersionRefs: [
          {
            memberId: scriptIds.interaction,
            memberKind: 'dialogue_interaction',
            version: 2,
          },
          {
            memberId: scriptIds.performanceBeat,
            memberKind: 'performance_beat',
            version: 2,
          },
        ],
        ruleVersion: 'nos.dialogue-flow:v1',
      },
      structuredScriptVersionId: savedV2.result.structuredScriptVersionId,
    });
    expect(scriptReleaseReplay).toMatchObject({
      ok: true,
      result: { scriptReleaseId: scriptRelease.result.scriptReleaseId },
    });
    expect(
      await service.handle(
        createNarrativeGetDialogueFlowRequest(randomUUID(), {
          projectId,
          scriptReleaseId: scriptRelease.result.scriptReleaseId,
          scriptSceneId: scriptIds.scene,
        }),
      ),
    ).toMatchObject({
      ok: true,
      result: {
        contentHash: expect.stringMatching(/^[a-f0-9]{64}$/u),
        ruleVersion: 'nos.dialogue-flow:v1',
        scenes: [
          {
            dialogueInteractions: [{ dialogueInteractionId: scriptIds.interaction }],
            orderedElements: [
              { elementId: scriptIds.action, elementKind: 'action' },
              { elementId: scriptIds.dialogue, elementKind: 'dialogue' },
              { elementId: scriptIds.dialogueReply, elementKind: 'dialogue' },
              { elementId: scriptIds.performanceBeat, elementKind: 'performance_beat' },
            ],
            performanceBeats: [{ scriptPerformanceBeatId: scriptIds.performanceBeat }],
            scriptSceneId: scriptIds.scene,
          },
        ],
        scriptReleaseId: scriptRelease.result.scriptReleaseId,
        structuredScriptVersionId: savedV2.result.structuredScriptVersionId,
      },
    });
    expect(
      await service.handle(
        createNarrativePublishScriptReleaseRequest(randomUUID(), {
          ...scriptReleasePayload,
          reason: '复用键但改变意图。',
        }),
      ),
    ).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const visualClassification = await service.handle(
      createProductionSetVisualClassificationRequest(randomUUID(), {
        deliveryBriefReleaseId: deliveryBriefV1.result.deliveryBriefReleaseId,
        expectedCurrentVersionId: null,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '确认剧本交接后的视觉方向。',
        scriptReleaseId: scriptRelease.result.scriptReleaseId,
        selection: {
          motionStyleTermIds: ['nos.visual.motion.limited_animation'],
          paletteMoodTermIds: ['nos.visual.palette.muted'],
          realismLevelTermId: 'nos.visual.realism.stylized',
          renderTechniqueTermIds: ['nos.visual.render.cel_shaded'],
          styleFamilyTermIds: ['nos.visual.style.anime_inspired'],
          visualMediumTermId: 'nos.visual.medium.two_d_animation',
        },
        vocabularyReleaseId: VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
      }),
    );
    if (
      visualClassification?.ok !== true ||
      visualClassification.operation !== 'production.setVisualClassification'
    ) {
      throw new Error(`Visual Classification failed: ${JSON.stringify(visualClassification)}`);
    }
    expect(visualClassification.result).toMatchObject({
      deliveryBriefReleaseId: deliveryBriefV1.result.deliveryBriefReleaseId,
      dependencies: [{ dependencyKind: 'delivery_brief' }, { dependencyKind: 'script_release' }],
      scriptReleaseId: scriptRelease.result.scriptReleaseId,
      version: 1,
    });
    expect(
      await service.handle(
        createProductionGetVisualClassificationRequest(randomUUID(), {
          projectId,
          visualClassificationVersionId: null,
        }),
      ),
    ).toMatchObject({
      ok: true,
      result: {
        currentVersionId: visualClassification.result.visualClassificationVersionId,
        items: [
          {
            visualClassificationVersionId:
              visualClassification.result.visualClassificationVersionId,
          },
        ],
        state: 'ready',
      },
    });
    expect(
      await service.handle(createCreativeClassificationGetSnapshotRequest(randomUUID(), projectId)),
    ).toMatchObject({
      ok: true,
      result: {
        visual: {
          currentClassification: {
            visualClassificationVersionId:
              visualClassification.result.visualClassificationVersionId,
          },
          state: 'ready',
          vocabularyRelease: { vocabularyReleaseId: VISUAL_CREATIVE_VOCABULARY_RELEASE_ID },
        },
      },
    });

    const scriptV3: StructuredScriptDraft = {
      ...scriptV2,
      dialogueLines: [
        {
          ...requiredFirst(scriptV2.dialogueLines),
          targetDurationMilliseconds: 1_800,
          text: '这封信的时间，绝对不对。',
        },
        requiredAt(scriptV2.dialogueLines, 1),
      ],
    };
    const savedV3 = await service.handle(
      createNarrativeSaveStructuredScriptRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        expectedCurrentStructuredScriptVersionId: savedV2.result.structuredScriptVersionId,
        idempotencyKey: randomUUID(),
        narrativeRealizationId: savedV2.result.narrativeRealizationId,
        plotPlanVersionId: publishedPlot.result.plotPlanVersionId,
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '调整对白文本与时长。',
        script: scriptV3,
        storyBaselineId: lockedStoryBaselineId,
      }),
    );
    if (savedV3?.ok !== true || savedV3.operation !== 'narrative.saveStructuredScriptVersion') {
      throw new Error(`Script v3 failed: ${JSON.stringify(savedV3)}`);
    }
    expect(
      await service.handle(
        createNarrativePublishScriptReleaseRequest(randomUUID(), {
          changeSummary: '过期并发测试。',
          compatibilityDeclaration: '预期当前指针错误。',
          deliveryBriefReleaseId: deliveryBriefV1.result.deliveryBriefReleaseId,
          expectedCurrentScriptReleaseId: null,
          idempotencyKey: randomUUID(),
          projectId,
          reason: '验证乐观并发。',
          structuredScriptVersionId: savedV3.result.structuredScriptVersionId,
        }),
      ),
    ).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });
    const scriptReleaseV2 = await service.handle(
      createNarrativePublishScriptReleaseRequest(randomUUID(), {
        changeSummary: '发布对白节奏修订。',
        compatibilityDeclaration: '故事与场景结构不变。',
        deliveryBriefReleaseId: deliveryBriefV1.result.deliveryBriefReleaseId,
        expectedCurrentScriptReleaseId: scriptRelease.result.scriptReleaseId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '锁定对白修订。',
        structuredScriptVersionId: savedV3.result.structuredScriptVersionId,
      }),
    );
    if (
      scriptReleaseV2?.ok !== true ||
      scriptReleaseV2.operation !== 'narrative.publishScriptRelease'
    ) {
      throw new Error(`Script Release v2 failed: ${JSON.stringify(scriptReleaseV2)}`);
    }
    expect(scriptReleaseV2.result).toMatchObject({
      releaseSequence: 2,
      scriptReleaseChangeSet: {
        fromScriptReleaseId: scriptRelease.result.scriptReleaseId,
        changeItems: [
          {
            changeType: 'modified',
            dependencyKinds: ['audio', 'semantic', 'timing'],
            fieldPaths: ['dialogue.targetDurationMilliseconds', 'dialogue.text'],
            memberId: scriptIds.dialogue,
            memberKind: 'dialogue',
          },
        ],
      },
      structuredScriptVersionId: savedV3.result.structuredScriptVersionId,
    });
    expect(
      await service.handle(
        createNarrativeAssessScriptReleaseImpactRequest(randomUUID(), {
          candidateDeliveryBriefReleaseId: deliveryBriefV1.result.deliveryBriefReleaseId,
          idempotencyKey: randomUUID(),
          projectId,
          scriptReleaseId: scriptReleaseV2.result.scriptReleaseId,
        }),
      ),
    ).toMatchObject({
      ok: true,
      result: { freshness: 'current', overallResult: 'unaffected' },
    });

    const deliveryBriefV2 = await service.handle(
      createProjectPublishDeliveryBriefRequest(randomUUID(), {
        budget: {
          cloudExecutionRequiresApproval: true,
          currency: 'CNY',
          maximumCostMinorUnits: 120_000,
        },
        changeSummary: '提高技术交付分辨率预算。',
        compatibilityDeclaration: '不改变剧本选择器命中的交付语义。',
        deliverySpecification: {
          ...deliveryBriefV1.result.deliverySpecification,
          heightPixels: 2_160,
          widthPixels: 3_840,
        },
        expectedCurrentDeliveryBriefReleaseId: deliveryBriefV1.result.deliveryBriefReleaseId,
        idempotencyKey: randomUUID(),
        projectId,
      }),
    );
    if (
      deliveryBriefV2?.ok !== true ||
      deliveryBriefV2.operation !== 'project.publishDeliveryBriefRelease'
    ) {
      throw new Error(`Delivery Brief v2 failed: ${JSON.stringify(deliveryBriefV2)}`);
    }
    const compatibleImpact = await service.handle(
      createNarrativeAssessScriptReleaseImpactRequest(randomUUID(), {
        candidateDeliveryBriefReleaseId: deliveryBriefV2.result.deliveryBriefReleaseId,
        idempotencyKey: randomUUID(),
        projectId,
        scriptReleaseId: scriptReleaseV2.result.scriptReleaseId,
      }),
    );
    expect(compatibleImpact).toMatchObject({
      ok: true,
      result: { freshness: 'current', overallResult: 'compatible' },
    });

    expect(
      await service.handle(
        createNarrativePublishScriptReleaseRequest(randomUUID(), {
          changeSummary: '非当前交付简报测试。',
          compatibilityDeclaration: '不允许锁定已 superseded 的上游。',
          deliveryBriefReleaseId: deliveryBriefV1.result.deliveryBriefReleaseId,
          expectedCurrentScriptReleaseId: scriptReleaseV2.result.scriptReleaseId,
          idempotencyKey: randomUUID(),
          projectId,
          reason: '验证当前上游门禁。',
          structuredScriptVersionId: savedV3.result.structuredScriptVersionId,
        }),
      ),
    ).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const scriptV4: StructuredScriptDraft = {
      ...scriptV3,
      dialogueLines: [
        { ...requiredFirst(scriptV3.dialogueLines), communicatedPropositionIds: [] },
        requiredAt(scriptV3.dialogueLines, 1),
      ],
      performanceBeats: scriptV3.performanceBeats.map((beat) => ({
        ...beat,
        durationIntent: { kind: 'milliseconds', maximum: 2_500, minimum: 1_500, preferred: 2_000 },
        kind: 'silence',
      })),
    };
    const savedV4 = await service.handle(
      createNarrativeSaveStructuredScriptRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        expectedCurrentStructuredScriptVersionId: savedV3.result.structuredScriptVersionId,
        idempotencyKey: randomUUID(),
        narrativeRealizationId: savedV3.result.narrativeRealizationId,
        plotPlanVersionId: publishedPlot.result.plotPlanVersionId,
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '构造未实现披露的发布门禁测试。',
        script: scriptV4,
        storyBaselineId: lockedStoryBaselineId,
      }),
    );
    if (savedV4?.ok !== true || savedV4.operation !== 'narrative.saveStructuredScriptVersion') {
      throw new Error(`Script v4 failed: ${JSON.stringify(savedV4)}`);
    }
    expect(
      await service.handle(
        createNarrativePublishScriptReleaseRequest(randomUUID(), {
          changeSummary: '诊断阻断测试。',
          compatibilityDeclaration: '存在未实现披露时不得发布。',
          deliveryBriefReleaseId: deliveryBriefV2.result.deliveryBriefReleaseId,
          expectedCurrentScriptReleaseId: scriptReleaseV2.result.scriptReleaseId,
          idempotencyKey: randomUUID(),
          projectId,
          reason: '验证剧本诊断门禁。',
          structuredScriptVersionId: savedV4.result.structuredScriptVersionId,
        }),
      ),
    ).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const revokedBrief = await service.handle(
      createProjectRevokeDeliveryBriefRequest(randomUUID(), {
        deliveryBriefReleaseId: deliveryBriefV2.result.deliveryBriefReleaseId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '测试安全撤销。',
      }),
    );
    expect(revokedBrief).toMatchObject({ ok: true, result: { lifecycle: 'revoked' } });
    const blockedImpact = await service.handle(
      createNarrativeAssessScriptReleaseImpactRequest(randomUUID(), {
        candidateDeliveryBriefReleaseId: deliveryBriefV2.result.deliveryBriefReleaseId,
        idempotencyKey: randomUUID(),
        projectId,
        scriptReleaseId: scriptReleaseV2.result.scriptReleaseId,
      }),
    );
    expect(blockedImpact).toMatchObject({
      ok: true,
      result: { freshness: 'blocked', overallResult: 'blocked' },
    });
    expect(
      await service.handle(
        createProjectGetDeliveryBriefsRequest(randomUUID(), {
          deliveryBriefReleaseId: null,
          projectId,
        }),
      ),
    ).toMatchObject({
      ok: true,
      result: {
        currentReleaseId: null,
        items: [{ lifecycle: 'revoked' }, { lifecycle: 'superseded' }],
      },
    });
    expect(
      await service.handle(
        createNarrativeGetScriptReleasesRequest(randomUUID(), {
          projectId,
          scriptReleaseId: null,
        }),
      ),
    ).toMatchObject({
      ok: true,
      result: {
        currentReleaseId: scriptReleaseV2.result.scriptReleaseId,
        items: [{ lifecycle: 'released' }, { lifecycle: 'superseded' }],
        impactAssessments: expect.arrayContaining([
          expect.objectContaining({ freshness: 'blocked' }),
          expect.objectContaining({ freshness: 'current', overallResult: 'compatible' }),
          expect.objectContaining({ freshness: 'current', overallResult: 'unaffected' }),
        ]),
      },
    });
    const revokedScript = await service.handle(
      createNarrativeRevokeScriptReleaseRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        projectId,
        reason: '测试保留历史的撤销。',
        scriptReleaseId: scriptReleaseV2.result.scriptReleaseId,
      }),
    );
    expect(revokedScript).toMatchObject({ ok: true, result: { lifecycle: 'revoked' } });

    const releaseDatabase = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(releaseDatabase.pragma('foreign_key_check')).toEqual([]);
      expect(
        releaseDatabase
          .prepare(
            `SELECT
              (SELECT count(*) FROM project_delivery_brief_releases) AS deliveryReleases,
              (SELECT count(*) FROM project_delivery_brief_commands) AS deliveryCommands,
              (SELECT count(*) FROM project_delivery_brief_audit_log) AS deliveryAudits,
              (SELECT count(*) FROM project_delivery_brief_outbox) AS deliveryOutbox,
              (SELECT count(*) FROM narrative_script_releases) AS scriptReleases,
              (SELECT count(*) FROM narrative_script_release_members) AS scriptMembers,
              (SELECT count(*) FROM narrative_script_release_dependencies) AS dependencies,
              (SELECT count(*) FROM narrative_script_release_change_items) AS changeItems,
              (SELECT count(*) FROM narrative_script_release_flow_change_items) AS flowChangeItems,
              (SELECT count(*) FROM narrative_script_release_dialogue_flow_locks) AS flowLocks,
              (SELECT count(*) FROM narrative_script_release_flow_members) AS flowMembers,
              (SELECT count(*) FROM narrative_script_release_impact_assessments) AS assessments,
              (SELECT count(*) FROM narrative_script_release_commands) AS scriptCommands,
              (SELECT count(*) FROM narrative_script_release_audit_log) AS scriptAudits,
              (SELECT count(*) FROM narrative_script_release_outbox) AS scriptOutbox`,
          )
          .get(),
      ).toEqual({
        assessments: 3,
        changeItems: 7,
        deliveryAudits: 3,
        deliveryCommands: 3,
        deliveryOutbox: 3,
        deliveryReleases: 2,
        dependencies: 12,
        flowChangeItems: 2,
        flowLocks: 2,
        flowMembers: 4,
        scriptAudits: 6,
        scriptCommands: 6,
        scriptMembers: 10,
        scriptOutbox: 6,
        scriptReleases: 2,
      });
    } finally {
      releaseDatabase.close();
    }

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
      result: {
        items: [
          {
            dialogueLines: [
              { text: '这封信的时间，绝对不对。' },
              { speechPresentationIntent: 'on_screen', text: '确实。' },
            ],
            version: 4,
          },
        ],
      },
    });
    await service.close();

    const legacyDatabase = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropContinuousDialogueSchema(legacyDatabase);
      legacyDatabase
        .prepare(
          `UPDATE narrative_dialogue_lines SET is_voice_over = 1
          WHERE structured_script_version_id = ? AND dialogue_line_id = ?`,
        )
        .run(savedV2.result.structuredScriptVersionId, scriptIds.dialogue);
    } finally {
      legacyDatabase.close();
    }
    service = await createKernelService({ logger, workspaceRoot });
    expect(
      await service.handle(
        createNarrativeGetStructuredScriptRequest(randomUUID(), {
          narrativeRealizationId: null,
          projectId,
          structuredScriptVersionId: savedV2.result.structuredScriptVersionId,
        }),
      ),
    ).toMatchObject({
      ok: true,
      result: {
        items: [
          {
            dialogueLines: [
              { isVoiceOver: true, speechPresentationIntent: 'voice_over' },
              { isVoiceOver: false, speechPresentationIntent: 'unspecified' },
            ],
            dialogueInteractions: [],
            performanceBeats: [],
          },
        ],
      },
    });
    const migrationManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0021_project_continuous_dialogue',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as { readonly beforeMigrationId: string; readonly sourceDatabaseMigrations: string[] };
    expect(migrationManifest).toMatchObject({
      beforeMigrationId: '0021_project_continuous_dialogue',
      sourceDatabaseMigrations: expect.not.arrayContaining(['0021_project_continuous_dialogue']),
    });
    await service.close();
  }, 10_000);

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
      dropScreenplayAgentSchema(database);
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

  it('migrates a Structured Script project with an external backup and no implicit releases', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-release-migrate-'));
    cleanupPaths.push(workspaceRoot);
    let service = await createKernelService({ logger, workspaceRoot });
    const projectId = await createProject(service, '十二版发布迁移');
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '升级时不伪造交付简报或剧本发布。',
        mode: 'original',
        projectId,
        title: '发布迁移',
      }),
    );
    await service.close();
    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropScreenplayAgentSchema(database);
      dropDeliveryScriptReleaseSchema(database);
    } finally {
      database.close();
    }

    service = await createKernelService({ logger, workspaceRoot });
    expect(
      await service.handle(
        createProjectGetDeliveryBriefsRequest(randomUUID(), {
          deliveryBriefReleaseId: null,
          projectId,
        }),
      ),
    ).toMatchObject({ ok: true, result: { items: [], state: 'empty' } });
    expect(
      await service.handle(
        createNarrativeGetScriptReleasesRequest(randomUUID(), {
          projectId,
          scriptReleaseId: null,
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
          'before-0013_project_delivery_script_release',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as { readonly beforeMigrationId: string; readonly sourceDatabaseMigrations: string[] };
    expect(manifest).toMatchObject({
      beforeMigrationId: '0013_project_delivery_script_release',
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
        '0012_project_structured_script',
      ],
    });
  });
});

interface PlotIds {
  readonly arc: string;
  readonly beat: string;
  readonly climax: string;
  readonly obligation: string;
  readonly episode: string;
  readonly scene: string;
  readonly thread: string;
}

interface ScriptIds {
  readonly action: string;
  readonly beat: string;
  readonly dialogue: string;
  readonly dialogueReply: string;
  readonly interaction: string;
  readonly performanceBeat: string;
  readonly scene: string;
}

function createPlotIds(): PlotIds {
  return {
    arc: randomUUID(),
    beat: randomUUID(),
    climax: randomUUID(),
    obligation: randomUUID(),
    episode: randomUUID(),
    scene: randomUUID(),
    thread: randomUUID(),
  };
}

function createScriptIds(): ScriptIds {
  return {
    action: randomUUID(),
    beat: randomUUID(),
    dialogue: randomUUID(),
    dialogueReply: randomUUID(),
    interaction: randomUUID(),
    performanceBeat: randomUUID(),
    scene: randomUUID(),
  };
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
    sceneTreatments: [],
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
        continuationOfDialogueLineId: null,
        deliveryIntent: '压低声音。',
        dialogueLineId: ids.dialogue,
        emotionalIntent: '怀疑。',
        isVoiceOver: false,
        language: 'zh-CN',
        order: 1,
        referencedStoryEventIds: [],
        scriptBeatId: ids.beat,
        speakerCharacterId: characterId,
        speechPresentationIntent: 'unspecified',
        targetDurationMilliseconds: 1_500,
        text: dialogueText,
      },
    ],
    dialogueInteractions: [],
    language: 'zh-CN',
    performanceBeats: [],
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

function requiredAt<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error('Test fixture item is missing.');
  return item;
}

function projectDatabasePath(workspaceRoot: string, projectId: string): string {
  return path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite');
}
