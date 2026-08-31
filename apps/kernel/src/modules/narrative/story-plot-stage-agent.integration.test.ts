import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createNarrativeActivateStoryWorkflowStageRequest,
  createNarrativeAdoptStoryPlotStageAgentCandidateRequest,
  createNarrativeCompleteStoryWorkflowStageRequest,
  createNarrativeCreateStoryEntityRequest,
  createNarrativeGetStoryPlotStageAgentWorkspaceRequest,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeInitializeRequest,
  createNarrativeRecordStoryEventRequest,
  createNarrativeStartStoryPlotStageAgentRunRequest,
  createNarrativeRunStoryValidationRequest,
  createNarrativeGetStoryFinalizationWorkspaceRequest,
  createNarrativeCreateScriptHandoffRequest,
  createNarrativeStartScreenplayGenerationBatchRequest,
  createNarrativeGetScreenplayAgentWorkspaceRequest,
  createNarrativeAdoptScreenplayAgentCandidateRequest,
  createNarrativeGetStructuredScriptRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
  type PlotPlanDraft,
} from '@narrativeos/contracts';
import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResponse,
} from '@narrativeos/contracts/internal';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import type { AgentRuntimePort } from '../../platform/agent-runtime/agent-runtime-port';
import { confirmTargetNarrativeClassification } from '../../test-support/narrative-classification';
import { dropStoryKnowledgeSchema } from '../../test-support/legacy-project-schema';
import { seedCompleteStoryCore } from '../../test-support/story-core';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const delivery: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.story_video',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'hybrid',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'series', targetEpisodeCount: 2, targetEpisodeDurationSeconds: 90 },
};

afterEach(async () => {
  for (const target of cleanupPaths.splice(0)) await rm(target, { force: true, recursive: true });
});

describe('plot and scene planning stage agents', () => {
  it('backs up a v36 project before adding durable plot-stage conversation', async () => {
    const runtime = new DeferredRuntime();
    const { projectId, service, workspaceRoot } = await createService(runtime);
    await service.close();
    const databasePath = path.join(
      workspaceRoot,
      'projects',
      `${projectId}.nosproj`,
      'project.sqlite',
    );
    const database = new Database(databasePath);
    try {
      dropStoryKnowledgeSchema(database);
      database.exec(`
        DELETE FROM schema_migrations
          WHERE migration_id = '0049_project_agent_provider_profile_ids';
        DROP TABLE production_scene_media_generation_handoff_commands;
        DROP TABLE production_scene_media_generation_handoff_versions;
        DROP TABLE production_scene_media_generation_handoff_heads;
        DROP TABLE production_scene_media_generation_handoff_audit_log;
        DROP TABLE production_scene_media_generation_handoff_outbox;
        DELETE FROM schema_migrations
          WHERE migration_id = '0048_project_scene_media_generation_handoff';
        DROP TABLE production_storyboard_panel_agent_adoption_panels;
        DROP TABLE production_storyboard_panel_agent_adoptions;
        DROP TABLE production_storyboard_panel_agent_review_commands;
        DROP TABLE production_storyboard_panel_agent_candidates;
        DROP TABLE production_storyboard_panel_agent_attempts;
        DROP TABLE production_storyboard_panel_agent_runs;
        DROP TABLE production_storyboard_panel_agent_audit_log;
        DROP TABLE production_storyboard_panel_agent_outbox;
        DELETE FROM schema_migrations
          WHERE migration_id = '0047_project_storyboard_panel_agent';
        DROP TABLE production_scene_shot_agent_adoption_plans;
        DROP TABLE production_scene_shot_agent_adoptions;
        DROP TABLE production_scene_shot_agent_review_commands;
        DROP TABLE production_scene_shot_agent_candidates;
        DROP TABLE production_scene_shot_agent_attempts;
        DROP TABLE production_scene_shot_agent_runs;
        DROP TABLE production_scene_shot_agent_audit_log;
        DROP TABLE production_scene_shot_agent_outbox;
        DELETE FROM schema_migrations
          WHERE migration_id = '0046_project_scene_shot_agent';
        DROP TABLE production_scene_directing_agent_adoptions;
        DROP TABLE production_scene_directing_agent_review_commands;
        DROP TABLE production_scene_directing_agent_candidates;
        DROP TABLE production_scene_directing_agent_attempts;
        DROP TABLE production_scene_directing_agent_runs;
        DROP TABLE production_scene_directing_agent_audit_log;
        DROP TABLE production_scene_directing_agent_outbox;
        DELETE FROM schema_migrations
          WHERE migration_id = '0045_project_scene_directing_agent';
        DELETE FROM schema_migrations
          WHERE migration_id = '0044_project_legacy_scene_planning_candidate_cleanup';
        DELETE FROM schema_migrations
          WHERE migration_id = '0043_project_legacy_plot_stage_candidate_cleanup';
        DELETE FROM schema_migrations
          WHERE migration_id = '0042_project_episodic_screenplay_binding_repair';
        DROP TABLE narrative_screenplay_generation_retry_commands;
        DROP TABLE narrative_screenplay_generation_attempts;
        DROP TABLE narrative_screenplay_generation_entries;
        DROP TABLE narrative_screenplay_generation_batches;
        DROP TABLE narrative_screenplay_agent_run_episodes;
        DROP TABLE narrative_screenplay_episode_bindings;
        DELETE FROM schema_migrations
          WHERE migration_id = '0041_project_episodic_screenplay';
        DROP TABLE narrative_episode_contracts;
        DELETE FROM schema_migrations
          WHERE migration_id = '0040_project_episode_contracts';
        DROP TABLE narrative_scene_treatments;
        DELETE FROM schema_migrations
          WHERE migration_id = '0039_project_scene_treatments';
        DROP TABLE narrative_screenplay_agent_outbox;
        DROP TABLE narrative_screenplay_agent_audit_log;
        DROP TABLE narrative_screenplay_agent_review_commands;
        DROP TABLE narrative_screenplay_agent_adoptions;
        DROP TABLE narrative_screenplay_agent_messages;
        DROP TABLE narrative_screenplay_agent_candidates;
        DROP TABLE narrative_screenplay_agent_runs;
        DELETE FROM schema_migrations
          WHERE migration_id = '0038_project_screenplay_agent';
        DROP TABLE narrative_plot_stage_agent_messages;
        DELETE FROM schema_migrations
          WHERE migration_id = '0037_project_plot_stage_conversation';
      `);
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ agentRuntime: runtime, logger, workspaceRoot });
    await restarted.handle(
      createNarrativeGetStoryPlotStageAgentWorkspaceRequest(randomUUID(), {
        projectId,
        stageId: 'plot_structure',
      }),
    );
    await restarted.close();

    const manifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0037_project_plot_stage_conversation',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(manifest).toMatchObject({
      beforeMigrationId: '0037_project_plot_stage_conversation',
    });
    expect(manifest.sourceDatabaseMigrations.at(-1)).toBe(
      '0036_project_causal_storyline_changesets',
    );
  });

  it('publishes reviewed plans and keeps plot completion current after scene-only refinement', async () => {
    const runtime = new DeferredRuntime();
    const { projectId, service, workspaceRoot } = await createService(runtime);
    const context = await enterPlotStructure(service, projectId, workspaceRoot);
    const firstPlan = plan(context);
    const revisedPlan: PlotPlanDraft = {
      ...firstPlan,
      climaxContract: {
        ...firstPlan.climaxContract,
        activeChoice: '林舟主动向同伴发出求援信号，并与同伴共同点亮灯塔。',
      },
    };

    await start(service, projectId, 'plot_structure');
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    runtime.complete({
      decisionProposals: [
        {
          allowCustom: true,
          context: '高潮中主角是否独自完成点灯，会改变人物弧与主题落点。',
          options: [
            {
              description: '林舟独自完成点灯。',
              impact: '突出个人承担，但削弱接受同伴帮助的弧光。',
              label: '独自点灯',
              optionId: 'solo_light',
            },
            {
              description: '林舟接受同伴帮助共同完成点灯。',
              impact: '让外部行动完成内部弧光。',
              label: '共同点灯',
              optionId: 'shared_light',
            },
          ],
          question: '高潮由林舟独自点灯，还是与同伴共同完成？',
          recommendationReason: '共同点灯能兑现人物从独自承担到信任同伴的变化。',
          recommendedOptionId: 'shared_light',
        },
      ],
      plan: firstPlan,
      rationale: '把事件组织为主线、义务、人物弧、高潮和可细化场景骨架。',
      stageId: 'plot_structure',
      summary: '灯塔风暴主线',
    });
    const firstPlotCandidate = await waitCandidate(service, projectId, 'plot_structure');
    const firstWorkspace = await getPlotWorkspace(service, projectId, 'plot_structure');
    expect(firstWorkspace.messages.map(({ role }) => role)).toEqual(['user', 'assistant']);
    expect(firstWorkspace.candidateHistory).toHaveLength(1);
    expect(firstWorkspace.decisions).toMatchObject([
      { question: '高潮由林舟独自点灯，还是与同伴共同完成？', status: 'pending' },
    ]);

    await start(
      service,
      projectId,
      'plot_structure',
      '我选择剧情结构决策“高潮由林舟独自点灯，还是与同伴共同完成？”中的方案“共同点灯”（shared_light）。请落实到完整候选。',
    );
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.latestUserPrompt).toContain('高潮由林舟独自点灯，还是与同伴共同完成？');
    runtime.complete({
      plan: revisedPlan,
      rationale: '把用户选择落实为高潮行动，并保持其他剧情契约。',
      stageId: 'plot_structure',
      summary: '共同点灯的灯塔风暴主线',
    });
    const plotCandidate = await waitCandidate(
      service,
      projectId,
      'plot_structure',
      firstPlotCandidate,
    );
    const revisedWorkspace = await getPlotWorkspace(service, projectId, 'plot_structure');
    expect(revisedWorkspace.messages).toHaveLength(4);
    expect(revisedWorkspace.candidateHistory).toHaveLength(2);
    expect(revisedWorkspace.decisions[0]).toMatchObject({ status: 'resolved' });
    const adoptedPlot = await service.handle(
      createNarrativeAdoptStoryPlotStageAgentCandidateRequest(randomUUID(), {
        candidateId: plotCandidate,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'plot_structure',
      }),
    );
    if (
      adoptedPlot?.ok !== true ||
      adoptedPlot.operation !== 'narrative.adoptStoryPlotStageAgentCandidate'
    ) {
      throw new Error(`Plot adoption failed: ${JSON.stringify(adoptedPlot)}`);
    }
    expect(adoptedPlot.result.plotPlan.version).toBe(1);
    expect(adoptedPlot.result.workspace.reviewReadiness).toEqual({ state: 'closed' });

    const workflow = await getWorkflow(service, projectId);
    expect(workflow.stages.find(({ stageId }) => stageId === 'plot_structure')).toMatchObject({
      isActive: true,
      readiness: 'ready',
    });
    const completed = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: workflow.version,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '确认剧情结构。',
        stageId: 'plot_structure',
      }),
    );
    if (completed?.ok !== true || completed.operation !== 'narrative.completeStoryDevelopmentStage')
      throw new Error('Plot completion failed.');
    const activated = await service.handle(
      createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: completed.result.version,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'scene_planning',
      }),
    );
    if (activated?.ok !== true) throw new Error('Scene activation failed.');

    const anchorScene = revisedPlan.sceneContracts[0];
    const anchorBeat = revisedPlan.beatContracts[0];
    const anchorEpisode = revisedPlan.episodeContracts[0];
    const anchorCharacterId = anchorScene?.presentCharacterIds[0];
    if (anchorScene === undefined || anchorBeat === undefined || anchorEpisode === undefined)
      throw new Error('Anchor is missing.');
    if (anchorCharacterId === undefined) throw new Error('Anchor character is missing.');
    const validSceneProposal = {
      changeSet: {
        beatContractUpserts: [
          {
            action: '林舟在狂风中检查灯芯，并发现燃料被人为污染。',
            beatContractId: anchorBeat.beatContractId,
            goal: anchorBeat.goal,
            informationChange: '破坏并非意外，而是有人阻止灯塔点亮。',
            order: anchorBeat.order,
            reaction: anchorBeat.reaction,
            sceneContractId: anchorBeat.sceneContractId,
          },
        ],
        removedBeatContractIds: [],
        removedSceneContractIds: [],
        removedSceneTreatmentIds: [],
        sceneContractUpserts: [
          {
            advancesObligationIds: anchorScene.advancesObligationIds,
            closesObligationIds: anchorScene.closesObligationIds,
            discourseStartOrdinal: 999,
            episodeContractId: anchorEpisode.episodeContractId,
            exitState: anchorScene.exitState,
            goal: anchorScene.goal,
            hook: '污染燃料留下陌生船队的封蜡。',
            locationStoryEntityId: anchorScene.locationStoryEntityId,
            obstacle: anchorScene.obstacle,
            plotThreadIds: anchorScene.plotThreadIds,
            povCharacterId: anchorScene.povCharacterId,
            presentCharacterIds: anchorScene.presentCharacterIds,
            requiredActions: anchorScene.requiredActions,
            sceneContractId: anchorScene.sceneContractId,
            title: '风暴前的破坏痕迹',
            turn: anchorScene.turn,
            worldStartOrdinal: 999,
          },
        ],
        sceneTreatmentUpserts: [
          {
            atmosphere: '风暴压低灯塔的光，空气里满是潮湿煤油味。',
            dramaticAction: '林舟检查灯芯，在同伴注视下确认燃料被污染。',
            elements: [
              {
                kind: 'action',
                referencedStoryEventIds: [],
                sceneTreatmentElementId: randomUUID(),
                text: '林舟拆开灯芯，把发黑的燃料抹在白布上。',
              },
            ],
            exitHook: '陌生船队的封蜡粘在油桶底部。',
            heading: '内景·风暴灯塔·夜',
            participants: [
              {
                characterId: anchorCharacterId,
                exitChange: '确认破坏不是意外。',
                hiddenGoal: '证明自己能够承担守塔责任。',
                tactic: '用现场痕迹说服同伴。',
                visibleGoal: '在风暴前恢复灯火。',
              },
            ],
            sceneContractId: anchorScene.sceneContractId,
            sceneTreatmentId: randomUUID(),
            turn: '燃料污染把自然事故变成了人为阻挠。',
          },
        ],
      },
      coverage: { nextScope: null, scope: '完整短篇场景', status: 'complete' },
      rationale: '细化场景行动和信息变化，不改变结构语义。',
      stageId: 'scene_planning',
      summary: '灯塔场景细化',
    };
    const validTreatment = validSceneProposal.changeSet.sceneTreatmentUpserts[0];
    if (validTreatment === undefined) throw new Error('Treatment is missing.');

    await start(service, projectId, 'scene_planning');
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    runtime.complete({
      ...validSceneProposal,
      changeSet: {
        ...validSceneProposal.changeSet,
        sceneTreatmentUpserts: [
          {
            ...validTreatment,
            elements: [
              {
                addresseeCharacterIds: [anchorCharacterId],
                kind: 'dialogue',
                preservation: 'preserve_exact',
                purpose: 'reveal',
                referencedStoryEventIds: [],
                sceneTreatmentElementId: randomUUID(),
                speakerCharacterId: randomUUID(),
                subtext: '不在场的父亲通过旧录音表达关心。',
                text: '风大，路上慢点。到了，给爸回个电话。',
              },
            ],
          },
        ],
      },
    });
    await vi.waitFor(async () => {
      const failedWorkspace = await getPlotWorkspace(service, projectId, 'scene_planning');
      expect(failedWorkspace.activeRun).toMatchObject({
        errorCode: 'AGENT_OUTPUT_REJECTED',
        status: 'failed',
      });
      expect(failedWorkspace.latestCandidate).toBeNull();
    });

    await start(service, projectId, 'scene_planning');
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    runtime.complete(validSceneProposal);
    const sceneCandidate = await waitCandidate(service, projectId, 'scene_planning');
    const reviewableSceneWorkspace = await getPlotWorkspace(service, projectId, 'scene_planning');
    expect(reviewableSceneWorkspace.latestCandidate?.content).toMatchObject({
      changeSet: {
        sceneContractUpserts: [
          {
            discourseStartOrdinal: anchorScene.discourseRange.startOrdinal,
            worldStartOrdinal: anchorScene.worldRange.startOrdinal,
          },
        ],
      },
    });
    const adoptedScene = await service.handle(
      createNarrativeAdoptStoryPlotStageAgentCandidateRequest(randomUUID(), {
        candidateId: sceneCandidate,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'scene_planning',
      }),
    );
    expect(adoptedScene).toMatchObject({ ok: true, result: { plotPlan: { version: 2 } } });
    if (
      adoptedScene?.ok !== true ||
      adoptedScene.operation !== 'narrative.adoptStoryPlotStageAgentCandidate'
    ) {
      throw new Error('Scene adoption result missing.');
    }
    expect(adoptedScene.result.plotPlan.sceneTreatments).toHaveLength(2);
    const afterScene = await getWorkflow(service, projectId);
    expect(afterScene.stages.find(({ stageId }) => stageId === 'plot_structure')?.readiness).toBe(
      'complete',
    );
    expect(afterScene.stages.find(({ stageId }) => stageId === 'scene_planning')?.readiness).toBe(
      'ready',
    );
    const sceneCompleted = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: afterScene.version,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '确认场景规划。',
        stageId: 'scene_planning',
      }),
    );
    if (
      sceneCompleted?.ok !== true ||
      sceneCompleted.operation !== 'narrative.completeStoryDevelopmentStage'
    )
      throw new Error('Scene completion failed.');
    const validationActivated = await service.handle(
      createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: sceneCompleted.result.version,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'validation',
      }),
    );
    if (validationActivated?.ok !== true) throw new Error('Validation activation failed.');
    if (
      adoptedScene?.ok !== true ||
      adoptedScene.operation !== 'narrative.adoptStoryPlotStageAgentCandidate'
    )
      throw new Error('Scene adoption result missing.');
    const validationKey = randomUUID();
    const report = await service.handle(
      createNarrativeRunStoryValidationRequest(randomUUID(), {
        expectedCurrentValidationReportVersionId: null,
        expectedPlotPlanVersionId: adoptedScene.result.plotPlan.plotPlanVersionId,
        expectedStoryBaselineId: adoptedScene.result.plotPlan.storyBaseline.storyBaselineId,
        idempotencyKey: validationKey,
        projectId,
        reason: '执行故事锁定验证。',
      }),
    );
    if (report?.ok !== true || report.operation !== 'narrative.runStoryValidation')
      throw new Error(`Validation failed: ${JSON.stringify(report)}`);
    expect(report).toMatchObject({ ok: true, result: { status: 'passing', version: 1 } });
    const reportReplay = await service.handle(
      createNarrativeRunStoryValidationRequest(randomUUID(), {
        expectedCurrentValidationReportVersionId: null,
        expectedPlotPlanVersionId: adoptedScene.result.plotPlan.plotPlanVersionId,
        expectedStoryBaselineId: adoptedScene.result.plotPlan.storyBaseline.storyBaselineId,
        idempotencyKey: validationKey,
        projectId,
        reason: '执行故事锁定验证。',
      }),
    );
    expect(reportReplay).toMatchObject({
      ok: true,
      result: { validationReportVersionId: report.result.validationReportVersionId },
    });
    const database = new Database(
      path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite'),
    );
    database
      .prepare(
        `UPDATE narrative_story_validation_report_versions
         SET findings_json = ?
         WHERE validation_report_version_id = ?`,
      )
      .run(
        JSON.stringify([
          {
            code: 'PLOT_DIAGNOSTIC',
            message: '旧报告中的剧情软诊断。',
            ownerId: adoptedScene.result.plotPlan.plotPlanVersionId,
            ownerKind: 'plot_plan',
            severity: 'soft',
          },
        ]),
        report.result.validationReportVersionId,
      );
    database.close();
    const upgradedLegacyReport = await service.handle(
      createNarrativeGetStoryFinalizationWorkspaceRequest(randomUUID(), projectId),
    );
    expect(upgradedLegacyReport).toMatchObject({
      ok: true,
      result: {
        currentReport: {
          findings: [
            {
              code: 'PLOT_DIAGNOSTIC',
              remediation: { stageId: 'plot_structure' },
            },
          ],
        },
      },
    });
    const validationWorkflow = await getWorkflow(service, projectId);
    expect(
      validationWorkflow.stages.find(({ stageId }) => stageId === 'validation')?.readiness,
    ).toBe('ready');
    const validationCompleted = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: validationWorkflow.version,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '确认验证报告中的软诊断。',
        stageId: 'validation',
      }),
    );
    if (
      validationCompleted?.ok !== true ||
      validationCompleted.operation !== 'narrative.completeStoryDevelopmentStage'
    )
      throw new Error('Validation completion failed.');
    const handoffActivated = await service.handle(
      createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: validationCompleted.result.version,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'script_handoff',
      }),
    );
    if (handoffActivated?.ok !== true) throw new Error('Handoff activation failed.');
    const handoff = await service.handle(
      createNarrativeCreateScriptHandoffRequest(randomUUID(), {
        expectedCurrentScriptHandoffVersionId: null,
        expectedPlotPlanVersionId: adoptedScene.result.plotPlan.plotPlanVersionId,
        expectedStoryBaselineId: adoptedScene.result.plotPlan.storyBaseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '冻结输入并交给剧本工作台。',
        validationReportVersionId: report.result.validationReportVersionId,
      }),
    );
    expect(handoff).toMatchObject({ ok: true, result: { status: 'ready', version: 1 } });
    const finalization = await service.handle(
      createNarrativeGetStoryFinalizationWorkspaceRequest(randomUUID(), projectId),
    );
    expect(finalization).toMatchObject({
      ok: true,
      result: { handoffIsCurrent: true, reportIsCurrent: true },
    });
    const handoffWorkflow = await getWorkflow(service, projectId);
    const workflowCompleted = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: handoffWorkflow.version,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '确认剧本交接。',
        stageId: 'script_handoff',
      }),
    );
    expect(workflowCompleted).toMatchObject({
      ok: true,
      result: { progress: { completed: 8, stale: 0, total: 8 }, status: 'complete' },
    });

    const screenplayEpisode = adoptedScene.result.plotPlan.episodeContracts[0];
    const secondScreenplayEpisode = adoptedScene.result.plotPlan.episodeContracts[1];
    if (screenplayEpisode === undefined || secondScreenplayEpisode === undefined)
      throw new Error('Episodes are missing.');
    const screenplayStart = await service.handle(
      createNarrativeStartScreenplayGenerationBatchRequest(randomUUID(), {
        episodeContractIds: [
          screenplayEpisode.episodeContractId,
          secondScreenplayEpisode.episodeContractId,
        ],
        idempotencyKey: randomUUID(),
        instruction: '把第一场写成可拍摄的动作与对白，保持克制。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local',
          providerId: 'loopback_openai',
        },
      }),
    );
    if (screenplayStart?.ok !== true) {
      throw new Error(`Screenplay start failed: ${JSON.stringify(screenplayStart)}`);
    }
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.latestUserPrompt).toContain('scriptHandoffVersionId');
    expect(runtime.latestUserPrompt).toContain(context.characterId);
    expect(runtime.latestUserPrompt).toContain(anchorScene.sceneContractId);
    const scriptSceneId = randomUUID();
    const scriptBeatId = randomUUID();
    runtime.complete({
      coverage: {
        nextScope: null,
        sceneContractIds: [anchorScene.sceneContractId],
        status: 'complete',
      },
      rationale: '把剧情契约落实为连续动作与角色对白，不新增故事事实。',
      script: {
        actionBlocks: [
          {
            order: 0,
            referencedStoryEventIds: [context.eventId],
            scriptActionBlockId: randomUUID(),
            scriptBeatId,
            text: '狂风推开锈蚀的门。林舟护住灯箱，逐一检查被污染的燃料罐。',
          },
        ],
        dialogueInteractions: [],
        dialogueLines: [
          {
            communicatedPropositionIds: [],
            continuationOfDialogueLineId: null,
            deliveryIntent: '压低声音，确认自己的判断。',
            dialogueLineId: randomUUID(),
            emotionalIntent: '克制警觉',
            isVoiceOver: false,
            language: 'zh-CN',
            order: 1,
            referencedStoryEventIds: [],
            scriptBeatId,
            speakerCharacterId: context.characterId,
            speechPresentationIntent: 'on_screen',
            targetDurationMilliseconds: 1800,
            text: '不是风吹的。',
          },
        ],
        language: 'zh-CN',
        performanceBeats: [],
        scenes: [
          {
            entryText: '风暴前夜。',
            exitText: '封蜡在灯下显出陌生船队的印记。',
            heading: '内景·灯塔灯室·夜',
            order: 0,
            productionNotes: '',
            sceneContractId: anchorScene.sceneContractId,
            scriptSceneId,
            summary: '林舟发现燃料被人为污染。',
          },
        ],
        scriptBeats: [
          {
            beatContractId: anchorBeat.beatContractId,
            order: 0,
            realizationSummary: '检查灯芯并确认破坏痕迹。',
            scriptBeatId,
            scriptSceneId,
          },
        ],
        title: '最后的灯塔',
      },
      summary: '第一场剧本候选',
    });
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    const secondPlotScene = adoptedScene.result.plotPlan.sceneContracts.find((scene) =>
      secondScreenplayEpisode.sceneContractIds.includes(scene.sceneContractId),
    );
    const secondPlotBeat = adoptedScene.result.plotPlan.beatContracts.find(
      (beat) => beat.sceneContractId === secondPlotScene?.sceneContractId,
    );
    if (secondPlotScene === undefined || secondPlotBeat === undefined)
      throw new Error('Second episode plan is missing.');
    const secondScriptSceneId = randomUUID();
    const secondScriptBeatId = randomUUID();
    runtime.complete({
      coverage: {
        nextScope: null,
        sceneContractIds: [secondPlotScene.sceneContractId],
        status: 'complete',
      },
      rationale: '把第二集的点灯行动落实为独立剧本候选。',
      script: {
        actionBlocks: [
          {
            order: 0,
            referencedStoryEventIds: [context.eventId],
            scriptActionBlockId: randomUUID(),
            scriptBeatId: secondScriptBeatId,
            text: '林舟把最后一桶燃料推到灯芯旁，向同伴伸出手。',
          },
        ],
        dialogueInteractions: [],
        dialogueLines: [
          {
            communicatedPropositionIds: [],
            continuationOfDialogueLineId: null,
            deliveryIntent: '坚定而简短。',
            dialogueLineId: randomUUID(),
            emotionalIntent: '信任',
            isVoiceOver: false,
            language: 'zh-CN',
            order: 1,
            referencedStoryEventIds: [],
            scriptBeatId: secondScriptBeatId,
            speakerCharacterId: context.characterId,
            speechPresentationIntent: 'on_screen',
            targetDurationMilliseconds: 1200,
            text: '一起点亮它。',
          },
        ],
        language: 'zh-CN',
        performanceBeats: [],
        scenes: [
          {
            entryText: '风暴中心。',
            exitText: '海面回应灯光。',
            heading: '内景·灯塔灯室·风暴夜',
            order: 0,
            productionNotes: '',
            sceneContractId: secondPlotScene.sceneContractId,
            scriptSceneId: secondScriptSceneId,
            summary: '林舟与同伴共同点亮灯塔。',
          },
        ],
        scriptBeats: [
          {
            beatContractId: secondPlotBeat.beatContractId,
            order: 0,
            realizationSummary: '共同完成点灯。',
            scriptBeatId: secondScriptBeatId,
            scriptSceneId: secondScriptSceneId,
          },
        ],
        title: '最后的灯',
      },
      summary: '第二集剧本候选',
    });
    let screenplayCandidateId: string | undefined;
    await vi.waitFor(async () => {
      const workspace = await service.handle(
        createNarrativeGetScreenplayAgentWorkspaceRequest(randomUUID(), {
          episodeContractId: screenplayEpisode.episodeContractId,
          projectId,
        }),
      );
      if (
        workspace?.ok === true &&
        workspace.operation === 'narrative.getScreenplayAgentWorkspace'
      ) {
        screenplayCandidateId = workspace.result.latestCandidate?.candidateId;
        expect(workspace.result.reviewReadiness).toEqual({ state: 'actionable' });
        expect(workspace.result.generationBatch).toMatchObject({
          entries: [{ status: 'reviewable' }, { status: 'reviewable' }],
          status: 'completed',
        });
      }
      expect(screenplayCandidateId).toBeDefined();
    });
    if (screenplayCandidateId === undefined) throw new Error('Screenplay candidate missing.');
    const adoptedScript = await service.handle(
      createNarrativeAdoptScreenplayAgentCandidateRequest(randomUUID(), {
        candidateId: screenplayCandidateId,
        idempotencyKey: randomUUID(),
        projectId,
      }),
    );
    expect(adoptedScript).toMatchObject({
      ok: true,
      result: { script: { dialogueLines: [{ text: '不是风吹的。' }], version: 1 } },
    });
    const secondWorkspace = await service.handle(
      createNarrativeGetScreenplayAgentWorkspaceRequest(randomUUID(), {
        episodeContractId: secondScreenplayEpisode.episodeContractId,
        projectId,
      }),
    );
    if (
      secondWorkspace?.ok !== true ||
      secondWorkspace.operation !== 'narrative.getScreenplayAgentWorkspace' ||
      secondWorkspace.result.latestCandidate === null
    ) {
      throw new Error('Second screenplay candidate missing.');
    }
    const adoptedSecondScript = await service.handle(
      createNarrativeAdoptScreenplayAgentCandidateRequest(randomUUID(), {
        candidateId: secondWorkspace.result.latestCandidate.candidateId,
        idempotencyKey: randomUUID(),
        projectId,
      }),
    );
    if (adoptedSecondScript?.ok !== true) {
      throw new Error(`Second screenplay adoption failed: ${JSON.stringify(adoptedSecondScript)}`);
    }
    expect(adoptedSecondScript).toMatchObject({
      ok: true,
      result: { script: { dialogueLines: [{ text: '一起点亮它。' }], version: 1 } },
    });
    if (
      adoptedScript?.ok !== true ||
      adoptedScript.operation !== 'narrative.adoptScreenplayAgentCandidate' ||
      adoptedSecondScript?.ok !== true ||
      adoptedSecondScript.operation !== 'narrative.adoptScreenplayAgentCandidate'
    ) {
      throw new Error('Episodic screenplay adoption failed.');
    }
    expect(adoptedSecondScript.result.script.narrativeRealizationId).not.toBe(
      adoptedScript.result.script.narrativeRealizationId,
    );
    const formalScript = await service.handle(
      createNarrativeGetStructuredScriptRequest(randomUUID(), {
        narrativeRealizationId: null,
        projectId,
        structuredScriptVersionId: null,
      }),
    );
    expect(formalScript).toMatchObject({ ok: true, result: { state: 'ready' } });
    await service.close();
  }, 15_000);

  it('adopts Delivery-matching Episodes while preserving historical Episode durations', async () => {
    const runtime = new DeferredRuntime();
    const { projectId, service, workspaceRoot } = await createService(runtime);
    const context = await enterPlotStructure(service, projectId, workspaceRoot);
    const initialPlan = plan(context);
    const historicalPlan: PlotPlanDraft = {
      ...initialPlan,
      episodeContracts: initialPlan.episodeContracts.map((episode) => ({
        ...episode,
        targetDurationSeconds: 60,
      })),
    };

    await start(service, projectId, 'plot_structure');
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    runtime.complete({
      plan: historicalPlan,
      rationale: '建立含历史时长的正式剧情计划。',
      stageId: 'plot_structure',
      summary: '历史剧情计划',
    });
    const initialCandidateId = await waitCandidate(service, projectId, 'plot_structure');
    const initialAdoption = await service.handle(
      createNarrativeAdoptStoryPlotStageAgentCandidateRequest(randomUUID(), {
        candidateId: initialCandidateId,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'plot_structure',
      }),
    );
    if (
      initialAdoption?.ok !== true ||
      initialAdoption.operation !== 'narrative.adoptStoryPlotStageAgentCandidate'
    ) {
      throw new Error(`Initial adoption failed: ${JSON.stringify(initialAdoption)}`);
    }

    const started = await service.handle(
      createNarrativeStartStoryPlotStageAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '把作品扩展到 5 集，只规划下一批连续分集。',
        intent: { kind: 'expand_episodes', targetEpisodeCount: 5 },
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local',
          providerId: 'loopback_openai',
        },
        stageId: 'plot_structure',
      }),
    );
    if (started?.ok !== true) throw new Error(`Expansion failed: ${JSON.stringify(started)}`);
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.latestUserPrompt).toContain('"targetEpisodeDurationSeconds":90');
    runtime.complete({
      changeSet: {
        episodeContractUpserts: [3, 4, 5].map((episodeNumber) => ({
          endingHook: `第 ${episodeNumber} 集结尾推动下一步调查。`,
          episodeContractId: randomUUID(),
          episodeNumber,
          logline: `林舟在第 ${episodeNumber} 集继续调查灯塔旧案。`,
          openingHook: `第 ${episodeNumber} 集以新证据开场。`,
          sceneContractIds: [],
          seasonNumber: 1,
          targetDurationSeconds: 90,
          title: `灯塔旧案 ${episodeNumber}`,
        })),
        targetEpisodeCount: 5,
      },
      coverage: {
        fromEpisodeNumber: 3,
        nextEpisodeNumber: null,
        status: 'complete',
        throughEpisodeNumber: 5,
      },
      openQuestions: [],
      proposalKind: 'episode_expansion',
      rationale: '按项目交付时长追加连续分集。',
      stageId: 'plot_structure',
      summary: '追加第 3 至 5 集',
    });
    const expansionCandidateId = await waitCandidate(service, projectId, 'plot_structure');
    const executionCountBeforeAdoption = runtime.executeCount;

    const adopted = await service.handle(
      createNarrativeAdoptStoryPlotStageAgentCandidateRequest(randomUUID(), {
        candidateId: expansionCandidateId,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'plot_structure',
      }),
    );
    if (
      adopted?.ok !== true ||
      adopted.operation !== 'narrative.adoptStoryPlotStageAgentCandidate'
    ) {
      throw new Error(`Episode adoption failed: ${JSON.stringify(adopted)}`);
    }
    expect(runtime.executeCount).toBe(executionCountBeforeAdoption);
    expect(
      adopted.result.plotPlan.episodeContracts.map((episode) => episode.targetDurationSeconds),
    ).toEqual([60, 60, 90, 90, 90]);
    expect(
      adopted.result.plotPlan.episodeContracts.slice(0, 2).map((episode) => ({
        episodeContractId: episode.episodeContractId,
        episodeNumber: episode.episodeNumber,
        sceneContractIds: episode.sceneContractIds,
        targetDurationSeconds: episode.targetDurationSeconds,
        title: episode.title,
      })),
    ).toEqual(
      initialAdoption.result.plotPlan.episodeContracts.map((episode) => ({
        episodeContractId: episode.episodeContractId,
        episodeNumber: episode.episodeNumber,
        sceneContractIds: episode.sceneContractIds,
        targetDurationSeconds: episode.targetDurationSeconds,
        title: episode.title,
      })),
    );
    await service.close();
  }, 15_000);
});

class DeferredRuntime implements AgentRuntimePort {
  #requestId = '';
  #resolve: ((response: AgentRuntimeExecuteResponse) => void) | undefined;
  public executeCount = 0;
  public latestUserPrompt = '';
  public cancel(): Promise<boolean> {
    return Promise.resolve(false);
  }
  public execute(request: AgentRuntimeExecuteRequest): Promise<AgentRuntimeExecuteResponse> {
    this.executeCount += 1;
    this.#requestId = request.requestId;
    this.latestUserPrompt = request.payload.userPrompt;
    return new Promise((resolve) => {
      this.#resolve = resolve;
    });
  }
  public get ready(): boolean {
    return this.#resolve !== undefined;
  }
  public complete(output: Record<string, unknown>): void {
    const resolve = this.#resolve;
    if (resolve === undefined) throw new Error('Runtime not ready.');
    this.#resolve = undefined;
    resolve({
      ok: true,
      operation: 'agent-runtime.execute',
      requestId: this.#requestId,
      result: { output, stopReason: 'completed' },
    } as AgentRuntimeExecuteResponse);
  }
}

async function createService(runtime: AgentRuntimePort) {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-plot-agent-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createKernelService({ agentRuntime: runtime, logger, workspaceRoot });
  const created = await service.handle(
    createProjectCreateRequest(randomUUID(), {
      creationSource: 'blank',
      deliveryClassification: delivery,
      idempotencyKey: randomUUID(),
      name: '剧情 Agent 测试',
    }),
  );
  if (created?.ok !== true || created.operation !== 'project.create')
    throw new Error('Create failed.');
  return { projectId: created.result.projectId, service, workspaceRoot };
}

async function enterPlotStructure(
  service: KernelService,
  projectId: string,
  workspaceRoot: string,
) {
  const initialized = await service.handle(
    createNarrativeInitializeRequest(randomUUID(), {
      idempotencyKey: randomUUID(),
      logline: '守塔人必须在风暴前修好最后一盏灯。',
      mode: 'original',
      projectId,
      title: '最后的灯塔',
    }),
  );
  if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize')
    throw new Error('Initialize failed.');
  await confirmTargetNarrativeClassification(service, projectId);
  seedCompleteStoryCore(workspaceRoot, projectId);
  let version = 0;
  version = await complete(service, projectId, version, 'creative_brief');
  version = await activate(service, projectId, version, 'story_core');
  version = await complete(service, projectId, version, 'story_core');
  version = await activate(service, projectId, version, 'world_building');
  let baselineId = initialized.result.currentStoryBaseline.storyBaselineId;
  const character = await service.handle(
    createNarrativeCreateStoryEntityRequest(randomUUID(), {
      aliases: [],
      canonScopeId: initialized.result.currentStoryBaseline.canonScopeId,
      description: '守塔人。',
      displayName: '林舟',
      entityTypeId: 'nos.core.character',
      narrativeProfile: {
        appearance: {
          everydayStyle: '旧防水外套和工装裤。',
          hairAndMakeup: '短发，面部带长期值夜的疲惫。',
          identityMarkers: ['旧铜哨'],
          stablePhysicalTraits: ['左眉浅疤'],
          states: [],
        },
        arcDirection: '从独自承担转向信任同伴。',
        centralConflict: '修复灯塔会唤起失败救援的记忆。',
        externalGoal: '在风暴前修好灯塔。',
        internalNeed: '接受同伴的帮助。',
        personalityTraits: ['克制', '固执'],
        profileKind: 'character',
        secrets: ['隐瞒失败救援的责任。'],
        speechStyle: '使用简短明确的指令。',
        storyFunction: '推动灯塔修复与救援冲突。',
      },
      expectedStoryBaselineId: baselineId,
      idempotencyKey: randomUUID(),
      projectId,
      reason: '创建主角。',
    }),
  );
  if (
    character?.ok !== true ||
    character.operation !== 'narrative.createStoryEntity' ||
    character.result.changedEntity === null
  )
    throw new Error('Character failed.');
  baselineId = character.result.baseline.storyBaselineId;
  const location = await service.handle(
    createNarrativeCreateStoryEntityRequest(randomUUID(), {
      aliases: [],
      canonScopeId: initialized.result.currentStoryBaseline.canonScopeId,
      description: '最后的灯塔。',
      displayName: '旧灯塔',
      entityTypeId: 'nos.core.location',
      expectedStoryBaselineId: baselineId,
      idempotencyKey: randomUUID(),
      projectId,
      reason: '创建地点。',
    }),
  );
  if (
    location?.ok !== true ||
    location.operation !== 'narrative.createStoryEntity' ||
    location.result.changedEntity === null
  )
    throw new Error('Location failed.');
  baselineId = location.result.baseline.storyBaselineId;
  version = await complete(service, projectId, version, 'world_building');
  version = await activate(service, projectId, version, 'storyline');
  const event = await service.handle(
    createNarrativeRecordStoryEventRequest(randomUUID(), {
      branchId: initialized.result.currentStoryBaseline.mainBranchId,
      canonScopeId: initialized.result.currentStoryBaseline.canonScopeId,
      discourseRange: { endOrdinal: 2, startOrdinal: 1 },
      eventType: 'action',
      evidence: [{ kind: 'author_decision', note: '故事开端。' }],
      expectedStoryBaselineId: baselineId,
      idempotencyKey: randomUUID(),
      locationEntityId: location.result.changedEntity.storyEntityId,
      participants: [
        { role: 'actor', storyEntityId: character.result.changedEntity.storyEntityId },
      ],
      projectId,
      realityFrameId: initialized.result.currentStoryBaseline.mainRealityFrameId,
      reason: '记录故事事件。',
      title: '风暴前检查灯塔',
      worldRange: { endOrdinal: 2, startOrdinal: 1 },
    }),
  );
  if (
    event?.ok !== true ||
    event.operation !== 'narrative.recordStoryEvent' ||
    event.result.changedEvent === null
  )
    throw new Error('Event failed.');
  version = await complete(service, projectId, version, 'storyline');
  await activate(service, projectId, version, 'plot_structure');
  return {
    characterId: character.result.changedEntity.storyEntityId,
    eventId: event.result.changedEvent.storyEventId,
    locationId: location.result.changedEntity.storyEntityId,
  };
}

function plan(ids: { characterId: string; eventId: string; locationId: string }): PlotPlanDraft {
  const thread = randomUUID(),
    obligation = randomUUID(),
    arc = randomUUID(),
    episode = randomUUID(),
    secondEpisode = randomUUID(),
    scene = randomUUID(),
    secondScene = randomUUID(),
    beat = randomUUID(),
    secondBeat = randomUUID();
  return {
    arcContracts: [
      {
        arcContractId: arc,
        cost: '失去归航机会。',
        criticalChoice: '留下点灯。',
        desire: '平安归航。',
        endState: '主动承担守护责任。',
        forbiddenStoryEventIds: [],
        need: '接受责任。',
        obstacle: '风暴与破坏者。',
        obligationIds: [obligation],
        requiredStoryEventIds: [ids.eventId],
        startState: '只想离开。',
        subject: { characterId: ids.characterId, kind: 'character' },
        themeRelation: '守护意味着承担代价。',
        turningPoints: ['发现灯塔被破坏。'],
      },
    ],
    beatContracts: [
      {
        action: '林舟检查灯芯。',
        beatContractId: beat,
        goal: '修复灯塔。',
        informationChange: '发现燃料不足。',
        nextBeatContractId: null,
        order: 0,
        previousBeatContractId: null,
        reaction: '决定留下。',
        referencedStoryEventIds: [ids.eventId],
        sceneContractId: scene,
        stateDeltaRequirements: [],
      },
      {
        action: '林舟带着备用燃料返回灯室。',
        beatContractId: secondBeat,
        goal: '点亮灯塔。',
        informationChange: '林舟接受同伴帮助并完成守护。',
        nextBeatContractId: null,
        order: 0,
        previousBeatContractId: null,
        reaction: '共同点灯。',
        referencedStoryEventIds: [ids.eventId],
        sceneContractId: secondScene,
        stateDeltaRequirements: [],
      },
    ],
    climaxContract: {
      activeChoice: '留下点亮灯塔。',
      aftermath: '船队获救。',
      allowedUnresolvedObligationIds: [],
      climaxContractId: randomUUID(),
      cost: '错过归航船。',
      failureRisk: '船队触礁。',
      finalCharacterState: '成为真正守塔人。',
      irreversibleStateDeltaRequirements: [
        {
          fromState: 'advanced',
          kind: 'obligation_transition_required',
          obligationId: obligation,
          toState: 'fulfilled',
        },
      ],
      mustResolveObligationIds: [obligation],
      opposingForce: '风暴。',
      predecessorStoryEventIds: [ids.eventId],
      primaryPlotThreadId: thread,
      protagonistCharacterId: ids.characterId,
      requiredSetupObligationIds: [obligation],
      themeQuestion: '责任是否值得牺牲？',
    },
    dramaticObligations: [
      {
        actualPayoffSceneContractId: secondScene,
        authorReason: null,
        dramaticObligationId: obligation,
        expectedPayoff: '灯塔最终被点亮。',
        importance: 5,
        kind: 'promise',
        lifecycleState: 'fulfilled',
        payoffDiscourseRange: { endOrdinal: 20, startOrdinal: 10 },
        plotThreadId: thread,
        setupSceneContractId: scene,
        title: '点亮灯塔',
      },
    ],
    episodeContracts: [
      {
        endingHook: '燃料不足迫使林舟做出选择。',
        episodeContractId: episode,
        episodeNumber: 1,
        logline: '林舟在风暴前发现灯塔被人为破坏。',
        openingHook: '风暴将至，灯塔却无法点亮。',
        sceneContractIds: [scene],
        seasonNumber: 1,
        targetDurationSeconds: 90,
        title: '风暴前夜',
      },
      {
        endingHook: '远处船队回应灯光，新的航线浮现。',
        episodeContractId: secondEpisode,
        episodeNumber: 2,
        logline: '林舟返回灯室，与同伴共同点亮最后的灯。',
        openingHook: '备用燃料只够维持到风暴中心。',
        sceneContractIds: [secondScene],
        seasonNumber: 1,
        targetDurationSeconds: 90,
        title: '最后的灯',
      },
    ],
    plotThreads: [
      {
        arcContractIds: [arc],
        conflict: '归航愿望与守护责任冲突。',
        endSceneContractId: secondScene,
        endingRequirement: '灯塔点亮且主角承担代价。',
        goal: '在风暴前点亮灯塔。',
        kind: 'primary',
        participantCharacterIds: [ids.characterId],
        phase: 'setup',
        plotThreadId: thread,
        startSceneContractId: scene,
        title: '风暴守望',
      },
    ],
    sceneContracts: [
      {
        advancesObligationIds: [obligation],
        closesObligationIds: [],
        disclosureContract: { allowedReveals: [], mustNotRevealPropositionIds: [] },
        discourseRange: { endOrdinal: 2, startOrdinal: 1 },
        exitState: '林舟决定留下。',
        forbiddenStoryEventIds: [],
        goal: '检查灯塔。',
        hook: '燃料不足。',
        locationStoryEntityId: ids.locationId,
        nextPreconditions: ['寻找燃料。'],
        obstacle: '风暴逼近。',
        plotThreadIds: [thread],
        povCharacterId: ids.characterId,
        preconditions: ['风暴将至。'],
        presentCharacterIds: [ids.characterId],
        productionNotes: '',
        realizationConstraints: [],
        requiredActions: ['检查灯芯。'],
        requiredChoices: ['是否留下。'],
        requiredStoryEventIds: [ids.eventId],
        sceneContractId: scene,
        stateDeltaRequirements: [],
        title: '风暴前的灯塔',
        turn: '发现人为破坏。',
        worldRange: { endOrdinal: 2, startOrdinal: 1 },
      },
      {
        advancesObligationIds: [],
        closesObligationIds: [obligation],
        disclosureContract: { allowedReveals: [], mustNotRevealPropositionIds: [] },
        discourseRange: { endOrdinal: 4, startOrdinal: 3 },
        exitState: '林舟与同伴共同完成点灯。',
        forbiddenStoryEventIds: [],
        goal: '点亮灯塔。',
        hook: '备用燃料即将耗尽。',
        locationStoryEntityId: ids.locationId,
        nextPreconditions: [],
        obstacle: '风暴进入中心。',
        plotThreadIds: [thread],
        povCharacterId: ids.characterId,
        preconditions: ['已经找到备用燃料。'],
        presentCharacterIds: [ids.characterId],
        productionNotes: '',
        realizationConstraints: [],
        requiredActions: ['带回燃料并点灯。'],
        requiredChoices: ['接受同伴帮助。'],
        requiredStoryEventIds: [ids.eventId],
        sceneContractId: secondScene,
        stateDeltaRequirements: [],
        title: '风暴中心的点灯',
        turn: '林舟接受帮助。',
        worldRange: { endOrdinal: 2, startOrdinal: 1 },
      },
    ],
    sceneTreatments: [
      {
        atmosphere: '风暴包围灯室，玻璃被雨水打得发白。',
        dramaticAction: '林舟带回燃料，与同伴共同点亮灯塔。',
        elements: [
          {
            kind: 'action',
            referencedStoryEventIds: [ids.eventId],
            sceneTreatmentElementId: randomUUID(),
            text: '林舟把最后一桶燃料推到灯芯旁，向同伴伸出手。',
          },
        ],
        exitHook: '海面上出现回应灯光。',
        heading: '内景·灯塔灯室·风暴夜',
        participants: [
          {
            characterId: ids.characterId,
            exitChange: '从独自承担转为接受帮助。',
            hiddenGoal: '证明自己值得守塔人的身份。',
            tactic: '主动分配点灯动作。',
            visibleGoal: '让灯塔重新发光。',
          },
        ],
        sceneContractId: secondScene,
        sceneTreatmentId: randomUUID(),
        turn: '独自承担变为共同完成。',
      },
    ],
    themeStatement: '守护意味着主动承担失去。',
  };
}

async function start(
  service: KernelService,
  projectId: string,
  stageId: 'plot_structure' | 'scene_planning',
  instruction = '生成当前阶段候选。',
) {
  const response = await service.handle(
    createNarrativeStartStoryPlotStageAgentRunRequest(randomUUID(), {
      idempotencyKey: randomUUID(),
      instruction,
      projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local',
        providerId: 'loopback_openai',
      },
      stageId,
    }),
  );
  if (response?.ok !== true) throw new Error(`Start failed: ${JSON.stringify(response)}`);
}
async function waitCandidate(
  service: KernelService,
  projectId: string,
  stageId: 'plot_structure' | 'scene_planning',
  previousCandidateId?: string,
) {
  let id: string | undefined;
  await vi.waitFor(async () => {
    const response = await service.handle(
      createNarrativeGetStoryPlotStageAgentWorkspaceRequest(randomUUID(), { projectId, stageId }),
    );
    if (
      response?.ok === true &&
      response.operation === 'narrative.getStoryPlotStageAgentWorkspace'
    ) {
      const nextId = response.result.latestCandidate?.candidateId;
      id = nextId === previousCandidateId ? undefined : nextId;
      if (id !== undefined)
        expect(response.result.reviewReadiness).toEqual({ state: 'actionable' });
    }
    expect(id).toBeDefined();
  });
  if (id === undefined) throw new Error('Candidate missing.');
  return id;
}
async function getPlotWorkspace(
  service: KernelService,
  projectId: string,
  stageId: 'plot_structure' | 'scene_planning',
) {
  const response = await service.handle(
    createNarrativeGetStoryPlotStageAgentWorkspaceRequest(randomUUID(), { projectId, stageId }),
  );
  if (response?.ok !== true || response.operation !== 'narrative.getStoryPlotStageAgentWorkspace')
    throw new Error('Plot workspace failed.');
  return response.result;
}
async function getWorkflow(service: KernelService, projectId: string) {
  const response = await service.handle(
    createNarrativeGetStoryWorkflowRequest(randomUUID(), projectId),
  );
  if (response?.ok !== true || response.operation !== 'narrative.getStoryDevelopmentWorkflow')
    throw new Error('Workflow failed.');
  return response.result;
}
async function complete(
  service: KernelService,
  projectId: string,
  version: number,
  stageId: 'creative_brief' | 'story_core' | 'world_building' | 'storyline',
) {
  const response = await service.handle(
    createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
      expectedWorkflowVersion: version,
      idempotencyKey: randomUUID(),
      projectId,
      reason: '测试确认。',
      stageId,
    }),
  );
  if (response?.ok !== true || response.operation !== 'narrative.completeStoryDevelopmentStage')
    throw new Error(`Complete failed: ${JSON.stringify(response)}`);
  return response.result.version;
}
async function activate(
  service: KernelService,
  projectId: string,
  version: number,
  stageId: 'story_core' | 'world_building' | 'storyline' | 'plot_structure' | 'scene_planning',
) {
  const response = await service.handle(
    createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
      expectedWorkflowVersion: version,
      idempotencyKey: randomUUID(),
      projectId,
      stageId,
    }),
  );
  if (response?.ok !== true || response.operation !== 'narrative.activateStoryDevelopmentStage')
    throw new Error(`Activate failed: ${JSON.stringify(response)}`);
  return response.result.version;
}
